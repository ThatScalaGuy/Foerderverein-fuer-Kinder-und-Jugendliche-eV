// Package holiday books holiday care days. A shown free place is not a promise:
// only the result of the booking transaction counts.
//
// Collections: holiday_periods, holiday_days, holiday_bookings, holiday_places.
// Occupancy of a day is the number of places with this day and status "booked".
// Display, booking, day list and export count the same rows.
package holiday

import (
	"crypto/rand"
	"errors"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/care/entry"
	"github.com/thatscalaguy/foerderverein/internal/care/period"
	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/guard"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Holiday holds the dependencies of the booking logic.
type Holiday struct {
	Outbox *outbox.Outbox
	Clock  clock.Clock
	Notify string // mailbox of the care lead
	// BaseURL of the service, for the confirmation link.
	BaseURL string
	// Burst: more than BurstMax form bookings in BurstWindow send a notice to the lead.
	BurstMax    int
	BurstWindow time.Duration

	mu       sync.Mutex
	rejected map[string]int
}

func New(o *outbox.Outbox, c clock.Clock, notify string) *Holiday {
	return &Holiday{Outbox: o, Clock: c, Notify: notify, BurstMax: 10, BurstWindow: 10 * time.Minute, rejected: map[string]int{}}
}

// Rejected returns the count of rejected bookings per reason since start (operations page, no names).
func (h *Holiday) Rejected() map[string]int {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := map[string]int{}
	for k, v := range h.rejected {
		out[k] = v
	}
	return out
}

func (h *Holiday) reject(err error) error {
	var f *web.Error
	if errors.As(err, &f) {
		h.mu.Lock()
		h.rejected[f.Code]++
		h.mu.Unlock()
	}
	return err
}

// DayChoice is one chosen day with end time.
type DayChoice struct {
	Day string `json:"tag"`
	End string `json:"ende"`
}

// BookingInput is the body of POST /api/v1/ferien/{zeitraum}/buchungen.
type BookingInput struct {
	entry.Details
	Days []DayChoice `json:"tage"`
	// Waitlist asks for a waitlist place on full days instead of rejecting (only if the period has a waitlist).
	Waitlist bool `json:"warteliste,omitempty"`
}

// Result of a successful booking.
type Result struct {
	ID            string   `json:"id,omitempty"`
	BookingNumber string   `json:"buchungsnummer"`
	Days          []string `json:"tage"`
	Waitlist      []string `json:"warteliste,omitempty"`
	// Pending: the places are held until ConfirmUntil and need the link in the mail.
	Pending      bool       `json:"vorlaeufig,omitempty"`
	ConfirmUntil *time.Time `json:"bestaetigen_bis,omitempty"`
}

// FindPeriod accepts slug or id.
func FindPeriod(app core.App, key string) (*core.Record, error) {
	r, err := app.FindFirstRecordByData("holiday_periods", "slug", key)
	if err == nil {
		return r, nil
	}
	r, err = app.FindRecordById("holiday_periods", key)
	if err != nil {
		return nil, web.NotFound()
	}
	return r, nil
}

// EndTimes returns the allowed end times of a day: the day override or the period default.
func EndTimes(p, d *core.Record) []string {
	var ends []string
	_ = d.UnmarshalJSONField("end_times", &ends)
	if len(ends) == 0 {
		return PeriodEndTimes(p)
	}
	return ends
}

// PeriodEndTimes returns the default end times of a period, never nil.
func PeriodEndTimes(p *core.Record) []string {
	ends := []string{}
	_ = p.UnmarshalJSONField("end_times", &ends)
	if ends == nil {
		ends = []string{}
	}
	return ends
}

// Occupancy counts booked places of a day.
func Occupancy(app core.App, dayID string) (int, error) {
	var n int
	err := app.DB().NewQuery("SELECT COUNT(*) FROM holiday_places WHERE day = {:d} AND status = 'booked'").
		Bind(dbx.Params{"d": dayID}).Row(&n)
	return n, err
}

// DayInfo is the public availability of a day. No names.
type DayInfo struct {
	ID       string   `json:"id"`
	Date     string   `json:"datum"`
	Capacity int      `json:"kapazitaet"`
	Free     int      `json:"frei"`
	EndTimes []string `json:"zeiten"`
	Booked   int      `json:"gebucht,omitempty"`
	Waitlist int      `json:"warteliste,omitempty"`
}

// Days returns the days of a period with occupancy. internal adds booked and waitlist counts.
func Days(app core.App, p *core.Record, internal bool) ([]DayInfo, error) {
	days, err := app.FindRecordsByFilter("holiday_days", "period = {:p}", "date", 0, 0, dbx.Params{"p": p.Id})
	if err != nil {
		return nil, err
	}
	var counts []struct {
		Day    string `db:"day"`
		Status string `db:"status"`
		N      int    `db:"n"`
	}
	err = app.DB().NewQuery(`SELECT pl.day AS day, pl.status AS status, COUNT(*) AS n FROM holiday_places pl
		JOIN holiday_days d ON d.id = pl.day WHERE d.period = {:p} GROUP BY pl.day, pl.status`).
		Bind(dbx.Params{"p": p.Id}).All(&counts)
	if err != nil {
		return nil, err
	}
	booked, waiting := map[string]int{}, map[string]int{}
	for _, c := range counts {
		switch c.Status {
		case "booked":
			booked[c.Day] = c.N
		case "waitlist":
			waiting[c.Day] = c.N
		}
	}
	out := make([]DayInfo, 0, len(days))
	for _, d := range days {
		info := DayInfo{ID: d.Id, Date: d.GetString("date"), Capacity: d.GetInt("capacity"), EndTimes: EndTimes(p, d)}
		info.Free = max(info.Capacity-booked[d.Id], 0)
		if internal {
			info.Booked, info.Waitlist = booked[d.Id], waiting[d.Id]
		}
		out = append(out, info)
	}
	return out, nil
}

const numberAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

func bookingNumber() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	for i := range b {
		b[i] = numberAlphabet[int(b[i])%len(numberAlphabet)]
	}
	return string(b)
}

// Validate checks the shape of the input before the transaction.
func (in *BookingInput) Validate() error {
	in.Normalize()
	f := web.Fields{}
	in.Details.Validate(f)
	if len(in.Days) == 0 {
		f.Set("tage", "pflicht")
	}
	f.If(len(in.Days) > 60, "tage", "zu_viele")
	seen := map[string]bool{}
	for _, d := range in.Days {
		f.If(d.Day == "" || seen[d.Day], "tage", "ungueltig")
		f.If(!clock.TimeOfDay(d.End), "tage", "ungueltig")
		seen[d.Day] = true
	}
	return f.Err()
}

// Book stores a booking for one child. It is the only write path for new places:
// the public form and staff entry both call it. team is nil for the public form.
func (h *Holiday) Book(app core.App, periodKey string, in BookingInput, team *access.Person) (Result, error) {
	if err := guard.Honeypot(in.Honeypot); err != nil {
		return Result{}, h.reject(err)
	}
	if err := in.Validate(); err != nil {
		return Result{}, h.reject(err)
	}
	f := web.Fields{}
	in.Details.CheckPrivacy(app, f, team != nil)
	if err := f.Err(); err != nil {
		return Result{}, h.reject(err)
	}
	hash := guard.Hash(in)
	now := h.Clock()
	var res Result
	var full []string
	err := app.RunInTransaction(func(tx core.App) error {
		// 1. Known request key: same content returns the stored result, other content is a conflict.
		if prev, err := tx.FindFirstRecordByData("holiday_bookings", "request_key", in.RequestKey); err == nil {
			if prev.GetString("content_hash") != hash {
				return web.Conflict("Dieser Vorgang wurde bereits mit anderen Angaben gesendet. Bitte laden Sie das Formular neu.")
			}
			res = storedResult(tx, prev)
			return nil
		}
		p, err := FindPeriod(tx, periodKey)
		if err != nil {
			return err
		}
		// 2. Period open and inside the window. Staff entries ignore the window, but not the archive.
		if team == nil && !period.AcceptsPublic(p, now) {
			return web.Closed("Die Anmeldung für diesen Zeitraum ist geschlossen.")
		}
		if team != nil && !period.Writable(p) {
			return web.Closed("Der Zeitraum ist archiviert.")
		}
		// 3. Every day belongs to the period and the end time is allowed for it.
		f := web.Fields{}
		days := make([]*core.Record, len(in.Days))
		for i, c := range in.Days {
			d, err := tx.FindRecordById("holiday_days", c.Day)
			if err != nil || d.GetString("period") != p.Id {
				f.Set("tage", "ungueltig")
				continue
			}
			if !slices.Contains(EndTimes(p, d), c.End) {
				f.Set("tage", "zeit_ungueltig")
			}
			days[i] = d
		}
		if err := f.Err(); err != nil {
			return err
		}
		// 4. Occupancy per day. Waitlist only if the period has one and the parent asked for it.
		status := make([]string, len(days))
		for i, d := range days {
			n, err := Occupancy(tx, d.Id)
			if err != nil {
				return err
			}
			status[i] = "booked"
			if n >= d.GetInt("capacity") {
				if in.Waitlist && p.GetBool("waitlist") {
					status[i] = "waitlist"
				} else {
					full = append(full, d.GetString("date"))
				}
			}
		}
		// 5. Any full day: nothing is booked, not even the free days.
		if len(full) > 0 {
			sort.Strings(full)
			return web.FullyBooked().With("tage", full)
		}
		// 6. Store booking, places and the confirmation job together.
		col, err := tx.FindCachedCollectionByNameOrId("holiday_bookings")
		if err != nil {
			return err
		}
		b := core.NewRecord(col)
		in.Details.Store(b, map[bool]string{true: "team", false: "form"}[team != nil])
		b.Set("period", p.Id)
		b.Set("request_key", in.RequestKey)
		b.Set("content_hash", hash)
		token := ""
		if team == nil && p.GetBool("confirm_by_link") {
			// The link mail is the only way to confirm, so it cannot be skipped like a receipt:
			// an address over the daily limit gets no booking at all.
			if over, err := h.Outbox.OverLimit(tx, in.Details.Contacts[0].Email); err != nil {
				return err
			} else if over {
				return &web.Error{Status: 429, Code: "zu_viele_anfragen", Message: "An diese E-Mail-Adresse gingen heute schon zu viele Bestätigungen. Bitte buchen Sie morgen oder wenden Sie sich an die Ferienleitung."}
			}
			var th string
			token, th = newToken()
			b.Set("confirm_hash", th)
			b.Set("confirm_until", holdUntil(p, now))
		}
		for range 5 {
			nr := bookingNumber()
			if n, _ := tx.CountRecords("holiday_bookings", dbx.HashExp{"booking_number": nr}); n == 0 {
				b.Set("booking_number", nr)
				break
			}
		}
		if err := tx.Save(b); err != nil {
			return err
		}
		pcol, err := tx.FindCachedCollectionByNameOrId("holiday_places")
		if err != nil {
			return err
		}
		res = Result{ID: b.Id, BookingNumber: b.GetString("booking_number")}
		for i, d := range days {
			pl := core.NewRecord(pcol)
			pl.Set("booking", b.Id)
			pl.Set("day", d.Id)
			pl.Set("end_time", in.Days[i].End)
			pl.Set("status", status[i])
			if team != nil {
				pl.Set("changed_by", team.Name)
			}
			if err := tx.Save(pl); err != nil {
				return err
			}
			if status[i] == "booked" {
				res.Days = append(res.Days, d.GetString("date"))
			} else {
				res.Waitlist = append(res.Waitlist, d.GetString("date"))
			}
		}
		sort.Strings(res.Days)
		sort.Strings(res.Waitlist)
		job := outbox.Job{
			Key: "holiday:" + b.Id + ":confirmed", Recipient: b.GetString("contact1_email"), Template: "holiday_confirmed",
			Data:         map[string]any{"number": res.BookingNumber, "period": p.GetString("title"), "days": formatDays(res.Days), "waitlist": formatDays(res.Waitlist), "contact": h.Notify},
			Confirmation: team == nil,
		}
		if token != "" {
			until := b.GetDateTime("confirm_until").Time()
			res.Pending, res.ConfirmUntil = true, &until
			// The token sits in the fragment: it never reaches a server log, and the page asks for a click.
			job.Key, job.Template = "holiday:"+b.Id+":pending", "holiday_pending"
			job.Data["secret_link"] = h.BaseURL + "/ferien/bestaetigen#" + token
			job.Data["until"] = until.In(clock.Berlin).Format("02.01.2006 15:04")
		}
		if err := h.Outbox.Add(tx, job); err != nil {
			return err
		}
		if team != nil {
			if err := audit.Log(tx, team, "ferienbuchung_erfasst", "holiday_bookings", b.Id); err != nil {
				return err
			}
		} else if err := h.burstNotice(tx, now); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		var fe *web.Error
		if errors.As(err, &fe) && fe.Code == "ausgebucht" {
			if p, perr := FindPeriod(app, periodKey); perr == nil {
				if fresh, derr := Days(app, p, false); derr == nil {
					fe.With("verfuegbarkeit", fresh)
				}
			}
		}
		return Result{}, h.reject(err)
	}
	return res, nil
}

func storedResult(app core.App, b *core.Record) Result {
	res := Result{ID: b.Id, BookingNumber: b.GetString("booking_number")}
	if pending(b) {
		until := b.GetDateTime("confirm_until").Time()
		res.Pending, res.ConfirmUntil = true, &until
	}
	var rows []struct {
		Date   string `db:"date"`
		Status string `db:"status"`
	}
	_ = app.DB().NewQuery("SELECT d.date AS date, pl.status AS status FROM holiday_places pl JOIN holiday_days d ON d.id = pl.day WHERE pl.booking = {:b} ORDER BY d.date").
		Bind(dbx.Params{"b": b.Id}).All(&rows)
	for _, r := range rows {
		switch r.Status {
		case "booked":
			res.Days = append(res.Days, r.Date)
		case "waitlist":
			res.Waitlist = append(res.Waitlist, r.Date)
		}
	}
	return res
}

// burstNotice queues one notice per window when many form bookings arrive.
func (h *Holiday) burstNotice(tx core.App, now time.Time) error {
	if h.Notify == "" || h.BurstMax <= 0 {
		return nil
	}
	var n int
	err := tx.DB().NewQuery("SELECT COUNT(*) FROM holiday_bookings WHERE source = 'form' AND created >= {:s}").
		Bind(dbx.Params{"s": clock.DB(now.Add(-h.BurstWindow))}).Row(&n)
	if err != nil || n <= h.BurstMax {
		return err
	}
	bucket := now.UTC().Truncate(h.BurstWindow).Format("200601021504")
	err = h.Outbox.Add(tx, outbox.Job{Key: "holiday:burst:" + bucket, Recipient: h.Notify, Template: "holiday_burst", Data: map[string]any{"count": n}})
	if errors.Is(err, outbox.ErrDuplicate) {
		return nil
	}
	return err
}

func formatDays(days []string) string {
	out := make([]string, 0, len(days))
	for _, d := range days {
		if t, err := clock.Parse(d); err == nil {
			out = append(out, t.Format("02.01.2006"))
		}
	}
	return strings.Join(out, ", ")
}
