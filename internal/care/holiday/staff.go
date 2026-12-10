package holiday

import (
	"errors"
	"slices"
	"sort"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/care/period"
	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

func writableBooking(tx core.App, id string) (*core.Record, *core.Record, error) {
	b, err := tx.FindRecordById("holiday_bookings", id)
	if err != nil {
		return nil, nil, web.NotFound()
	}
	p, err := tx.FindRecordById("holiday_periods", b.GetString("period"))
	if err != nil {
		return nil, nil, err
	}
	if !period.Writable(p) {
		return nil, nil, web.Closed("Der Zeitraum ist archiviert.")
	}
	return b, p, nil
}

// Cancel sets the named days of a booking from booked (or waitlist) to cancelled.
// Days already cancelled stay unchanged, so a repeated cancel frees nothing twice.
func (h *Holiday) Cancel(app core.App, bookingID string, dayIDs []string, who *access.Person) (int, error) {
	changed := 0
	err := app.RunInTransaction(func(tx core.App) error {
		b, p, err := writableBooking(tx, bookingID)
		if err != nil {
			return err
		}
		places, err := tx.FindRecordsByFilter("holiday_places", "booking = {:b}", "", 0, 0, dbx.Params{"b": b.Id})
		if err != nil {
			return err
		}
		var ids, dates []string
		for _, pl := range places {
			if len(dayIDs) > 0 && !slices.Contains(dayIDs, pl.GetString("day")) {
				continue
			}
			if pl.GetString("status") == "cancelled" {
				continue
			}
			pl.Set("status", "cancelled")
			pl.Set("cancelled_at", h.Clock().UTC())
			pl.Set("changed_by", who.Name)
			if err := tx.Save(pl); err != nil {
				return err
			}
			ids = append(ids, pl.Id)
			if d, err := tx.FindRecordById("holiday_days", pl.GetString("day")); err == nil {
				dates = append(dates, d.GetString("date"))
			}
		}
		changed = len(ids)
		if changed == 0 {
			return nil
		}
		sort.Strings(ids)
		sort.Strings(dates)
		if err := h.Outbox.Add(tx, outbox.Job{
			Key: "holiday:" + b.Id + ":cancelled:" + strings.Join(ids, "-"), Recipient: b.GetString("contact1_email"), Template: "holiday_cancelled",
			Data: map[string]any{"number": b.GetString("booking_number"), "period": p.GetString("title"), "days": formatDays(dates), "contact": h.Notify},
		}); err != nil && !errors.Is(err, outbox.ErrDuplicate) {
			return err
		}
		return audit.Log(tx, who, "ferienplatz_storniert", "holiday_bookings", b.Id, "status")
	})
	return changed, err
}

// Move books the target day and cancels the source day in one transaction. If the target is full, nothing changes.
func (h *Holiday) Move(app core.App, bookingID, fromDay, toDay, end string, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		b, p, err := writableBooking(tx, bookingID)
		if err != nil {
			return err
		}
		src, err := tx.FindFirstRecordByFilter("holiday_places", "booking = {:b} && day = {:d} && status = 'booked'", dbx.Params{"b": b.Id, "d": fromDay})
		if err != nil {
			return web.Invalid(map[string]string{"von": "ungueltig"})
		}
		target, err := tx.FindRecordById("holiday_days", toDay)
		if err != nil || target.GetString("period") != p.Id || toDay == fromDay {
			return web.Invalid(map[string]string{"nach": "ungueltig"})
		}
		if end == "" {
			end = src.GetString("end_time")
		}
		if !slices.Contains(EndTimes(p, target), end) {
			return web.Invalid(map[string]string{"ende": "zeit_ungueltig"})
		}
		n, err := Occupancy(tx, toDay)
		if err != nil {
			return err
		}
		if n >= target.GetInt("capacity") {
			return web.FullyBooked().With("tage", []string{target.GetString("date")})
		}
		dst, err := tx.FindFirstRecordByFilter("holiday_places", "booking = {:b} && day = {:d}", dbx.Params{"b": b.Id, "d": toDay})
		if err == nil && dst.GetString("status") == "booked" {
			return web.Conflict("Das Kind ist an diesem Tag bereits gebucht.")
		}
		if err != nil {
			col, _ := tx.FindCachedCollectionByNameOrId("holiday_places")
			dst = core.NewRecord(col)
			dst.Set("booking", b.Id)
			dst.Set("day", toDay)
		}
		dst.Set("status", "booked")
		dst.Set("end_time", end)
		dst.Set("changed_by", who.Name)
		dst.Set("cancelled_at", nil)
		if err := tx.Save(dst); err != nil {
			return err
		}
		src.Set("status", "cancelled")
		src.Set("cancelled_at", h.Clock().UTC())
		src.Set("changed_by", who.Name)
		if err := tx.Save(src); err != nil {
			return err
		}
		fromRec, _ := tx.FindRecordById("holiday_days", fromDay)
		if err := h.Outbox.Add(tx, outbox.Job{
			Key: "holiday:" + b.Id + ":moved:" + src.Id + ":" + dst.Id + ":" + clock.DB(h.Clock()), Recipient: b.GetString("contact1_email"), Template: "holiday_moved",
			Data: map[string]any{"number": b.GetString("booking_number"), "period": p.GetString("title"), "from": formatDays([]string{fromRec.GetString("date")}), "to": formatDays([]string{target.GetString("date")}), "contact": h.Notify},
		}); err != nil && !errors.Is(err, outbox.ErrDuplicate) {
			return err
		}
		return audit.Log(tx, who, "ferienplatz_umgebucht", "holiday_bookings", b.Id, "day")
	})
}

// Promote turns a waitlist place into a booked place after a capacity check (extension: waitlist).
func (h *Holiday) Promote(app core.App, placeID string, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		pl, err := tx.FindRecordById("holiday_places", placeID)
		if err != nil || pl.GetString("status") != "waitlist" {
			return web.NotFound()
		}
		b, p, err := writableBooking(tx, pl.GetString("booking"))
		if err != nil {
			return err
		}
		d, err := tx.FindRecordById("holiday_days", pl.GetString("day"))
		if err != nil {
			return err
		}
		n, err := Occupancy(tx, d.Id)
		if err != nil {
			return err
		}
		if n >= d.GetInt("capacity") {
			return web.FullyBooked().With("tage", []string{d.GetString("date")})
		}
		pl.Set("status", "booked")
		pl.Set("changed_by", who.Name)
		if err := tx.Save(pl); err != nil {
			return err
		}
		if err := h.Outbox.Add(tx, outbox.Job{
			Key: "holiday:" + b.Id + ":promoted:" + pl.Id, Recipient: b.GetString("contact1_email"), Template: "holiday_promoted",
			Data: map[string]any{"number": b.GetString("booking_number"), "period": p.GetString("title"), "days": formatDays([]string{d.GetString("date")}), "contact": h.Notify},
		}); err != nil && !errors.Is(err, outbox.ErrDuplicate) {
			return err
		}
		return audit.Log(tx, who, "warteliste_nachgerueckt", "holiday_bookings", b.Id, "status")
	})
}

// SetCapacity changes the capacity of a day. It may not fall below the occupancy.
func SetCapacity(app core.App, dayID string, capacity int, who *access.Person) error {
	if capacity < 0 || capacity > 1000 {
		return web.Invalid(map[string]string{"kapazitaet": "ungueltig"})
	}
	return app.RunInTransaction(func(tx core.App) error {
		d, err := tx.FindRecordById("holiday_days", dayID)
		if err != nil {
			return web.NotFound()
		}
		p, err := tx.FindRecordById("holiday_periods", d.GetString("period"))
		if err != nil || !period.Writable(p) {
			return web.Closed("Der Zeitraum ist archiviert.")
		}
		n, err := Occupancy(tx, dayID)
		if err != nil {
			return err
		}
		if capacity < n {
			return web.Conflict("Die Kapazität darf nicht unter die Zahl der gebuchten Plätze sinken.").With("gebucht", n)
		}
		d.Set("capacity", capacity)
		if err := tx.Save(d); err != nil {
			return err
		}
		return audit.Log(tx, who, "kapazitaet_geaendert", "holiday_days", d.Id, "capacity")
	})
}

// DaySpec is one day in PUT …/days.
type DaySpec struct {
	Date     string   `json:"datum"`
	Capacity int      `json:"kapazitaet"`
	EndTimes []string `json:"zeiten,omitempty"`
}

// SetDays replaces the days of a period. Days with bookings cannot be removed, and capacity cannot fall below occupancy.
func SetDays(app core.App, p *core.Record, specs []DaySpec, who *access.Person) error {
	f := web.Fields{}
	seen := map[string]bool{}
	for _, s := range specs {
		f.If(!clock.Valid(s.Date) || seen[s.Date], "tage", "ungueltig")
		f.If(s.Capacity < 0 || s.Capacity > 1000, "tage", "ungueltig")
		for _, t := range s.EndTimes {
			f.If(!clock.TimeOfDay(t), "tage", "zeit_ungueltig")
		}
		seen[s.Date] = true
	}
	if err := f.Err(); err != nil {
		return err
	}
	return app.RunInTransaction(func(tx core.App) error {
		if !period.Writable(p) {
			return web.Closed("Der Zeitraum ist archiviert.")
		}
		existing, err := tx.FindRecordsByFilter("holiday_days", "period = {:p}", "", 0, 0, dbx.Params{"p": p.Id})
		if err != nil {
			return err
		}
		byDate := map[string]*core.Record{}
		for _, d := range existing {
			byDate[d.GetString("date")] = d
		}
		col, _ := tx.FindCachedCollectionByNameOrId("holiday_days")
		for _, s := range specs {
			d := byDate[s.Date]
			delete(byDate, s.Date)
			if d == nil {
				d = core.NewRecord(col)
				d.Set("period", p.Id)
				d.Set("date", s.Date)
			} else if n, err := Occupancy(tx, d.Id); err != nil {
				return err
			} else if s.Capacity < n {
				return web.Conflict("Die Kapazität am " + formatDays([]string{s.Date}) + " darf nicht unter die Zahl der gebuchten Plätze sinken.")
			}
			d.Set("capacity", s.Capacity)
			if s.EndTimes == nil {
				s.EndTimes = []string{}
			}
			d.Set("end_times", s.EndTimes)
			if err := tx.Save(d); err != nil {
				return err
			}
		}
		for date, d := range byDate {
			n, err := tx.CountRecords("holiday_places", dbx.HashExp{"day": d.Id})
			if err != nil {
				return err
			}
			if n > 0 {
				return web.Conflict("Der " + formatDays([]string{date}) + " hat Buchungen und kann nicht entfernt werden.")
			}
			if err := tx.Delete(d); err != nil {
				return err
			}
			if err := retention.RecordManual(tx, "holiday_days", d.Id); err != nil {
				return err
			}
		}
		return audit.Log(tx, who, "ferientage_gesetzt", "holiday_periods", p.Id, "days")
	})
}

// Participant is one line of a day list.
type Participant struct {
	BookingID string `db:"BookingID" json:"buchung"`
	Number    string `db:"Number" json:"buchungsnummer"`
	FirstName string `db:"FirstName" json:"vorname"`
	LastName  string `db:"LastName" json:"nachname"`
	Class     string `db:"Class" json:"klasse"`
	End       string `db:"End" json:"ende"`
	Contact   string `db:"Contact" json:"kontakt"`
	Phone     string `db:"Phone" json:"telefon"`
	Phone2    string `db:"Phone2" json:"telefon2,omitempty"`
	Status    string `db:"Status" json:"status"`
}

// DayList returns the booked children of a day, sorted by end time, then name.
// The view, the printout and the export use this function.
func DayList(app core.App, dayID string, withWaitlist bool) ([]Participant, error) {
	statuses := "('booked')"
	if withWaitlist {
		statuses = "('booked','waitlist')"
	}
	var out []Participant
	err := app.DB().NewQuery(`SELECT b.id AS BookingID, b.booking_number AS Number, b.child_first_name AS FirstName, b.child_last_name AS LastName,
		b.class AS Class, pl.end_time AS End, b.contact1_name AS Contact, b.contact1_phone AS Phone, b.contact2_phone AS Phone2, pl.status AS Status
		FROM holiday_places pl JOIN holiday_bookings b ON b.id = pl.booking
		WHERE pl.day = {:d} AND pl.status IN ` + statuses + `
		ORDER BY pl.status, CASE WHEN pl.status = 'waitlist' THEN pl.created ELSE '' END, pl.end_time, b.child_last_name, b.child_first_name`).Bind(dbx.Params{"d": dayID}).All(&out)
	for i := range out {
		out[i].Status = statusAPI[out[i].Status]
	}
	return out, err
}

var statusAPI = map[string]string{"booked": "belegt", "cancelled": "storniert", "waitlist": "warteliste"}

// BookingRow is one booking in the list of a period.
type BookingRow struct {
	ID        string      `json:"id"`
	Number    string      `json:"buchungsnummer"`
	FirstName string      `json:"vorname"`
	LastName  string      `json:"nachname"`
	Class     string      `json:"klasse"`
	Contact   string      `json:"kontakt"`
	Email     string      `json:"email"`
	Phone     string      `json:"telefon"`
	Source    string      `json:"quelle"`
	Places    []PlaceInfo `json:"plaetze"`
	Duplicate bool        `json:"moegliche_doppelbuchung"`
	Created   string      `json:"eingang"`
	Pending   bool        `json:"unbestaetigt,omitempty"`
}

// PlaceInfo is one place of a booking.
type PlaceInfo struct {
	ID     string `json:"id"`
	Day    string `json:"tag"`
	Date   string `json:"datum"`
	End    string `json:"ende"`
	Status string `json:"status"`
}

// Filter for the booking list (D6, F3).
type Filter struct {
	Child string // part of first or last name
	Day   string // day id
	End   string
}

type bookingJoin struct {
	ID        string `db:"ID"`
	Number    string `db:"Number"`
	FirstName string `db:"FirstName"`
	LastName  string `db:"LastName"`
	Class     string `db:"Class"`
	Contact   string `db:"Contact"`
	Email     string `db:"Email"`
	Phone     string `db:"Phone"`
	Source    string `db:"Source"`
	Created   string `db:"Created"`
	Pending   bool   `db:"Pending"`
	PlaceID   string `db:"PlaceID"`
	DayID     string `db:"DayID"`
	Date      string `db:"Date"`
	End       string `db:"End"`
	Status    string `db:"Status"`
}

// Bookings lists the bookings of a period and marks possible double bookings
// (same first name, last name and class on the same booked day in two bookings).
func Bookings(app core.App, p *core.Record, flt Filter) ([]BookingRow, error) {
	var rows []bookingJoin
	err := app.DB().NewQuery(`SELECT b.id AS ID, b.booking_number AS Number, b.child_first_name AS FirstName, b.child_last_name AS LastName,
		b.class AS Class, b.contact1_name AS Contact, b.contact1_email AS Email, b.contact1_phone AS Phone, b.source AS Source, b.created AS Created,
		(b.confirm_hash != '' AND b.confirmed_at = '') AS Pending, pl.id AS PlaceID, pl.day AS DayID, d.date AS Date, pl.end_time AS End, pl.status AS Status
		FROM holiday_bookings b JOIN holiday_places pl ON pl.booking = b.id JOIN holiday_days d ON d.id = pl.day
		WHERE b.period = {:p} ORDER BY b.child_last_name, b.child_first_name, b.id, d.date`).Bind(dbx.Params{"p": p.Id}).All(&rows)
	if err != nil {
		return nil, err
	}
	var out []BookingRow
	idx := map[string]int{}
	type key struct{ first, last, class, day string }
	seen := map[key][]string{}
	for _, r := range rows {
		i, ok := idx[r.ID]
		if !ok {
			created := r.Created
			if len(created) >= 19 {
				created = strings.Replace(created[:19], " ", "T", 1) + "Z"
			}
			out = append(out, BookingRow{ID: r.ID, Number: r.Number, FirstName: r.FirstName, LastName: r.LastName, Class: r.Class,
				Contact: r.Contact, Email: r.Email, Phone: r.Phone, Source: map[string]string{"form": "formular", "team": "team"}[r.Source], Created: created, Pending: r.Pending})
			i = len(out) - 1
			idx[r.ID] = i
		}
		out[i].Places = append(out[i].Places, PlaceInfo{ID: r.PlaceID, Day: r.DayID, Date: r.Date, End: r.End, Status: statusAPI[r.Status]})
		if r.Status == "booked" {
			k := key{strings.ToLower(r.FirstName), strings.ToLower(r.LastName), strings.ToLower(r.Class), r.DayID}
			seen[k] = append(seen[k], r.ID)
		}
	}
	for _, ids := range seen {
		if len(ids) > 1 {
			for _, id := range ids {
				out[idx[id]].Duplicate = true
			}
		}
	}
	q := strings.ToLower(strings.TrimSpace(flt.Child))
	filtered := make([]BookingRow, 0, len(out))
	for _, b := range out {
		if q != "" && !strings.Contains(strings.ToLower(b.FirstName+" "+b.LastName), q) {
			continue
		}
		if flt.Day != "" || flt.End != "" {
			match := false
			for _, pl := range b.Places {
				if pl.Status == "belegt" && (flt.Day == "" || pl.Day == flt.Day) && (flt.End == "" || pl.End == flt.End) {
					match = true
				}
			}
			if !match {
				continue
			}
		}
		filtered = append(filtered, b)
	}
	return filtered, nil
}

// CloseExpired sets open periods whose window has ended to closed (nightly job).
func CloseExpired(app core.App, now string) error {
	_, err := app.DB().NewQuery("UPDATE holiday_periods SET status = 'closed' WHERE status = 'open' AND open_until != '' AND open_until <= {:n}").
		Bind(dbx.Params{"n": now}).Execute()
	return err
}
