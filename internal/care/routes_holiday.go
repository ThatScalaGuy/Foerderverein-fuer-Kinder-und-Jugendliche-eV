package care

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/care/entry"
	"github.com/thatscalaguy/foerderverein/internal/care/holiday"
	"github.com/thatscalaguy/foerderverein/internal/care/period"
	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
	"github.com/thatscalaguy/foerderverein/internal/platform/xlsx"
)

func registerHolidayInternal(s *app.Service, in *auth.Internal, d func() *Domain) {
	in.GET("/ferien/zeitraeume", team, func(e *core.RequestEvent, p *access.Person) error {
		recs, err := s.App.FindRecordsByFilter("holiday_periods", "id != ''", "-created", 0, 0)
		if err != nil {
			return err
		}
		out := []map[string]any{}
		for _, r := range recs {
			if visible(r, p) {
				out = append(out, periodJSON(s, r))
			}
		}
		return e.JSON(200, out)
	})
	in.POST("/ferien/zeitraeume", lead, func(e *core.RequestEvent, p *access.Person) error {
		col, _ := s.App.FindCachedCollectionByNameOrId("holiday_periods")
		return savePeriod(s, e, p, "holiday_periods", core.NewRecord(col), false)
	})
	in.GET("/ferien/zeitraeume/{id}", team, func(e *core.RequestEvent, p *access.Person) error {
		r, err := periodFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		return e.JSON(200, periodJSON(s, r))
	})
	in.PATCH("/ferien/zeitraeume/{id}", lead, func(e *core.RequestEvent, p *access.Person) error {
		r, err := periodFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		return savePeriod(s, e, p, "holiday_periods", r, false)
	})
	in.POST("/ferien/zeitraeume/{id}/status", lead, func(e *core.RequestEvent, p *access.Person) error {
		r, err := periodFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		return setStatus(s, e, p, r, DataHoliday)
	})
	in.PUT("/ferien/zeitraeume/{id}/tage", lead, func(e *core.RequestEvent, p *access.Person) error {
		r, err := periodFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		var specs []holiday.DaySpec
		if err := web.Read(e, &specs); err != nil {
			return err
		}
		if err := holiday.SetDays(s.App, r, specs, p); err != nil {
			return err
		}
		return e.JSON(200, periodJSON(s, r))
	})
	in.PATCH("/ferien/tage/{id}", lead, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Capacity int `json:"kapazitaet"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		if err := holiday.SetCapacity(s.App, e.Request.PathValue("id"), b.Capacity, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.GET("/ferien/zeitraeume/{id}/belegung", team, func(e *core.RequestEvent, p *access.Person) error {
		r, err := periodFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		days, err := holiday.Days(s.App, r, true)
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]any{"erstellt": s.Clock().UTC(), "tage": days})
	})
	in.GET("/ferien/zeitraeume/{id}/buchungen", team, func(e *core.RequestEvent, p *access.Person) error {
		r, err := periodFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		q := e.Request.URL.Query()
		rows, err := holiday.Bookings(s.App, r, holiday.Filter{Child: q.Get("kind"), Day: q.Get("tag"), End: q.Get("ende")})
		if err != nil {
			return err
		}
		return e.JSON(200, rows)
	})
	in.POST("/ferien/zeitraeume/{id}/buchungen", team, func(e *core.RequestEvent, p *access.Person) error {
		r, err := periodFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		var b holiday.BookingInput
		if err := web.Read(e, &b); err != nil {
			return err
		}
		res, err := d().Holiday.Book(s.App, r.Id, b, p)
		if err != nil {
			return err
		}
		return e.JSON(201, res)
	})

	bookingFor := func(id string, p *access.Person) (*core.Record, *core.Record, error) {
		b, err := s.App.FindRecordById("holiday_bookings", id)
		if err != nil {
			return nil, nil, web.NotFound()
		}
		r, err := periodFor(s, b.GetString("period"), p)
		if err != nil {
			return nil, nil, err
		}
		return b, r, nil
	}
	in.GET("/ferien/buchungen/{id}", team, func(e *core.RequestEvent, p *access.Person) error {
		b, r, err := bookingFor(e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		m := entry.JSON(b)
		m["buchungsnummer"] = b.GetString("booking_number")
		m["zeitraum"] = periodJSON(s, r)
		var places []holiday.PlaceInfo
		var rows []struct {
			ID     string `db:"id"`
			Day    string `db:"day"`
			Date   string `db:"date"`
			End    string `db:"end_time"`
			Status string `db:"status"`
		}
		_ = s.App.DB().NewQuery("SELECT pl.id, pl.day, d.date, pl.end_time, pl.status FROM holiday_places pl JOIN holiday_days d ON d.id = pl.day WHERE pl.booking = {:b} ORDER BY d.date").
			Bind(dbx.Params{"b": b.Id}).All(&rows)
		for _, x := range rows {
			places = append(places, holiday.PlaceInfo{ID: x.ID, Day: x.Day, Date: x.Date, End: x.End, Status: map[string]string{"booked": "belegt", "cancelled": "storniert", "waitlist": "warteliste"}[x.Status]})
		}
		m["plaetze"] = places
		return e.JSON(200, m)
	})
	in.PATCH("/ferien/buchungen/{id}", team, func(e *core.RequestEvent, p *access.Person) error {
		b, r, err := bookingFor(e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		if !period.Writable(r) {
			return web.Closed("Der Zeitraum ist archiviert.")
		}
		return correct(s, e, p, b)
	})
	in.POST("/ferien/buchungen/{id}/storno", team, func(e *core.RequestEvent, p *access.Person) error {
		if _, _, err := bookingFor(e.Request.PathValue("id"), p); err != nil {
			return err
		}
		var b struct {
			Days []string `json:"tage"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		n, err := d().Holiday.Cancel(s.App, e.Request.PathValue("id"), b.Days, p)
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]int{"storniert": n})
	})
	in.POST("/ferien/buchungen/{id}/umbuchen", team, func(e *core.RequestEvent, p *access.Person) error {
		if _, _, err := bookingFor(e.Request.PathValue("id"), p); err != nil {
			return err
		}
		var b struct {
			From string `json:"von"`
			To   string `json:"nach"`
			End  string `json:"ende"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		if err := d().Holiday.Move(s.App, e.Request.PathValue("id"), b.From, b.To, b.End, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})
	// Bulk cancel against blocked places (BET-04): the lead marks bookings and cancels them in one step.
	in.POST("/ferien/sammelstorno", lead, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Bookings []string `json:"buchungen"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		total := 0
		for _, id := range b.Bookings {
			if _, _, err := bookingFor(id, p); err != nil {
				return err
			}
			n, err := d().Holiday.Cancel(s.App, id, nil, p)
			if err != nil {
				return err
			}
			total += n
		}
		return e.JSON(200, map[string]int{"storniert": total})
	})
	in.POST("/ferien/plaetze/{id}/nachruecken", team, func(e *core.RequestEvent, p *access.Person) error {
		pl, err := s.App.FindRecordById("holiday_places", e.Request.PathValue("id"))
		if err != nil {
			return web.NotFound()
		}
		if _, _, err := bookingFor(pl.GetString("booking"), p); err != nil {
			return err
		}
		if err := d().Holiday.Promote(s.App, pl.Id, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})

	dayFor := func(id string, p *access.Person) (*core.Record, *core.Record, error) {
		day, err := s.App.FindRecordById("holiday_days", id)
		if err != nil {
			return nil, nil, web.NotFound()
		}
		r, err := periodFor(s, day.GetString("period"), p)
		if err != nil {
			return nil, nil, err
		}
		return day, r, nil
	}
	in.GET("/ferien/tagesliste", team, func(e *core.RequestEvent, p *access.Person) error {
		day, r, err := dayFor(e.Request.URL.Query().Get("tag"), p)
		if err != nil {
			return err
		}
		list, err := holiday.DayList(s.App, day.Id, true)
		if err != nil {
			return err
		}
		booked, _ := holiday.Occupancy(s.App, day.Id)
		return e.JSON(200, map[string]any{
			"datum": day.GetString("date"), "zeitraum": r.GetString("title"), "kapazitaet": day.GetInt("capacity"),
			"gebucht": booked, "frei": max(day.GetInt("capacity")-booked, 0), "erstellt": s.Clock().UTC(), "teilnehmer": list,
		})
	})
	in.GET("/ferien/export/{liste}", team, func(e *core.RequestEvent, p *access.Person) error {
		q := e.Request.URL.Query()
		stamp := "Stand " + s.Clock().In(clock.Berlin).Format("02.01.2006 15:04")
		switch e.Request.PathValue("liste") {
		case "tagesliste.xlsx":
			day, _, err := dayFor(q.Get("tag"), p)
			if err != nil {
				return err
			}
			list, err := holiday.DayList(s.App, day.Id, false)
			if err != nil {
				return err
			}
			rows := [][]any{}
			for _, x := range list {
				rows = append(rows, []any{x.End, x.LastName, x.FirstName, x.Class, x.Contact, x.Phone, x.Phone2, x.Number})
			}
			rows = append(rows, []any{}, []any{stamp})
			_ = audit.Log(s.App, p, "export_tagesliste", "holiday_days", day.Id)
			return xlsx.Send(e, "ferien-tagesliste-"+day.GetString("date")+".xlsx", "Tagesliste",
				[]string{"Ende", "Nachname", "Vorname", "Klasse", "Kontakt", "Telefon", "Telefon 2", "Buchung"}, rows)
		case "buchungen.xlsx":
			if !p.Has(RoleLead) {
				return web.Forbidden()
			}
			r, err := periodFor(s, q.Get("zeitraum"), p)
			if err != nil {
				return err
			}
			list, err := holiday.Bookings(s.App, r, holiday.Filter{Child: q.Get("kind"), Day: q.Get("tag"), End: q.Get("ende")})
			if err != nil {
				return err
			}
			rows := [][]any{}
			for _, b := range list {
				for _, pl := range b.Places {
					rows = append(rows, []any{b.Number, b.LastName, b.FirstName, b.Class, pl.Date, pl.End, pl.Status, b.Contact, b.Email, b.Phone, b.Source, b.Duplicate})
				}
			}
			rows = append(rows, []any{}, []any{stamp})
			_ = audit.Log(s.App, p, "export_buchungen", "holiday_periods", r.Id)
			return xlsx.Send(e, "ferien-buchungen-"+r.GetString("slug")+".xlsx", "Buchungen",
				[]string{"Buchung", "Nachname", "Vorname", "Klasse", "Tag", "Ende", "Status", "Kontakt", "E-Mail", "Telefon", "Quelle", "Mögliche Doppelbuchung"}, rows)
		}
		return web.NotFound()
	})
}
