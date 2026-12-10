package care

import (
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/care/entry"
	"github.com/thatscalaguy/foerderverein/internal/care/holiday"
	"github.com/thatscalaguy/foerderverein/internal/care/lunch"
	"github.com/thatscalaguy/foerderverein/internal/care/period"
	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
	"github.com/thatscalaguy/foerderverein/internal/platform/xlsx"
)

// visible hides archived periods from the team: only the lead reads the archive (F10).
func visible(r *core.Record, p *access.Person) bool {
	return r.GetString("status") != "archived" || p.Has(RoleLead)
}

func yearFor(s *app.Service, id string, p *access.Person) (*core.Record, error) {
	y, err := lunch.FindYear(s.App, id)
	if err != nil || !visible(y, p) {
		return nil, web.NotFound()
	}
	return y, nil
}

func periodFor(s *app.Service, id string, p *access.Person) (*core.Record, error) {
	r, err := holiday.FindPeriod(s.App, id)
	if err != nil || !visible(r, p) {
		return nil, web.NotFound()
	}
	return r, nil
}

// periodBody is the body to create or change a school year or holiday period. Pointers mark given fields.
type periodBody struct {
	Slug      *string              `json:"kennung"`
	Title     *string              `json:"bezeichnung"`
	OpenFrom  *time.Time           `json:"anmeldung_von"`
	OpenUntil *time.Time           `json:"anmeldung_bis"`
	Notice    *string              `json:"hinweis"`
	Starts    *string              `json:"beginn"`
	Ends      *string              `json:"ende"`
	LunchEnds *map[string][]string `json:"zeiten_je_tag"`
	MealDays  *[]string            `json:"essenstage"`
	Homework  *[]string            `json:"hausaufgaben_tage"`
	Closed    *[]string            `json:"schliesstage"`
	Ends2     *[]string            `json:"zeiten"`
	Waitlist  *bool                `json:"warteliste"`
	ByLink    *bool                `json:"bestaetigung_per_link"`
	HoldHours *int                 `json:"haltezeit_stunden"`
	Reminder  *reminderBody        `json:"erinnerung"`
}

func (b periodBody) apply(a core.App, r *core.Record, isYear bool) ([]string, error) {
	f := web.Fields{}
	var changed []string
	set := func(field string, v any) {
		r.Set(field, v)
		changed = append(changed, field)
	}
	if b.Slug != nil {
		v := strings.TrimSpace(*b.Slug)
		ok := v != "" && len(v) <= 40
		for _, c := range v {
			ok = ok && (c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-')
		}
		f.If(!ok, "kennung", "ungueltig")
		set("slug", v)
	}
	if b.Title != nil {
		f.Required("bezeichnung", strings.TrimSpace(*b.Title))
		set("title", strings.TrimSpace(*b.Title))
	}
	if b.OpenFrom != nil {
		set("open_from", b.OpenFrom.UTC())
	}
	if b.OpenUntil != nil {
		set("open_until", b.OpenUntil.UTC())
	}
	if b.Notice != nil {
		set("notice", *b.Notice)
	}
	if isYear {
		if b.Starts != nil {
			f.If(!clock.Valid(*b.Starts), "beginn", "ungueltig")
			set("starts_on", *b.Starts)
		}
		if b.Ends != nil {
			f.If(!clock.Valid(*b.Ends), "ende", "ungueltig")
			set("ends_on", *b.Ends)
		}
		if b.LunchEnds != nil {
			for wd, times := range *b.LunchEnds {
				f.If(!strings.Contains("mo tu we th fr", wd) || len(wd) != 2, "zeiten_je_tag", "ungueltig")
				for _, t := range times {
					f.If(!clock.TimeOfDay(t), "zeiten_je_tag", "ungueltig")
				}
			}
			set("end_times", *b.LunchEnds)
		}
		if b.MealDays != nil {
			for _, wd := range *b.MealDays {
				f.If(!strings.Contains("mo tu we th fr", wd) || len(wd) != 2, "essenstage", "ungueltig")
			}
			set("meal_days", *b.MealDays)
		}
		if b.Homework != nil {
			days := []string{} // weekday order, no duplicates
			for _, wd := range *b.Homework {
				f.If(!slices.Contains(clock.Weekdays, wd), "hausaufgaben_tage", "ungueltig")
			}
			for _, wd := range clock.Weekdays {
				if slices.Contains(*b.Homework, wd) {
					days = append(days, wd)
				}
			}
			set("homework_days", days)
		}
		if b.Closed != nil {
			days := slices.Clone(*b.Closed)
			for _, d := range days {
				f.If(!clock.Valid(d), "schliesstage", "ungueltig")
			}
			slices.Sort(days)
			set("closed_days", slices.Compact(days))
		}
		if r.GetString("starts_on") != "" && r.GetString("ends_on") != "" && r.GetString("starts_on") > r.GetString("ends_on") {
			f.Set("ende", "vor_beginn")
		}
	} else {
		if b.Ends2 != nil {
			for _, t := range *b.Ends2 {
				f.If(!clock.TimeOfDay(t), "zeiten", "ungueltig")
			}
			set("end_times", *b.Ends2)
		}
		if b.Waitlist != nil {
			set("waitlist", *b.Waitlist)
		}
		if b.ByLink != nil {
			set("confirm_by_link", *b.ByLink)
		}
		if b.HoldHours != nil {
			f.If(*b.HoldHours < 1 || *b.HoldHours > 168, "haltezeit_stunden", "ungueltig")
			set("hold_hours", *b.HoldHours)
		}
	}
	if b.Reminder != nil {
		f.If(b.Reminder.Audience != "" && (b.Reminder.Days < 1 || b.Reminder.Days > 60), "erinnerung.tage_vorher", "ungueltig")
		f.If(b.Reminder.Audience != "" && (audiences{}).Check(a, b.Reminder.Audience) != nil, "erinnerung.zielgruppe", "ungueltig")
		set("reminder_audience", b.Reminder.Audience)
		set("reminder_days", b.Reminder.Days)
	}
	if !r.GetDateTime("open_from").IsZero() && !r.GetDateTime("open_until").IsZero() && !r.GetDateTime("open_from").Before(r.GetDateTime("open_until")) {
		f.Set("anmeldung_bis", "vor_beginn")
	}
	return changed, f.Err()
}

func savePeriod(s *app.Service, e *core.RequestEvent, p *access.Person, coll string, r *core.Record, isYear bool) error {
	var b periodBody
	if err := web.Read(e, &b); err != nil {
		return err
	}
	if r.IsNew() {
		f := web.Fields{}
		f.If(b.Slug == nil, "kennung", "pflicht")
		f.If(b.Title == nil, "bezeichnung", "pflicht")
		if isYear {
			f.If(b.Starts == nil, "beginn", "pflicht")
			f.If(b.Ends == nil, "ende", "pflicht")
		}
		if err := f.Err(); err != nil {
			return err
		}
		r.Set("status", "draft")
	} else if !period.Writable(r) {
		return web.Closed("Archivierte Zeiträume sind schreibgeschützt.")
	}
	changed, err := b.apply(s.App, r, isYear)
	if err != nil {
		return err
	}
	if n, _ := s.App.CountRecords(coll, dbx.And(dbx.HashExp{"slug": r.GetString("slug")}, dbx.Not(dbx.HashExp{"id": r.Id}))); n > 0 {
		return web.Invalid(map[string]string{"kennung": "vergeben"})
	}
	status := 200
	if r.IsNew() {
		status = 201
	}
	err = s.App.RunInTransaction(func(tx core.App) error {
		if err := tx.Save(r); err != nil {
			return err
		}
		return audit.Log(tx, p, coll+"_gespeichert", coll, r.Id, changed...)
	})
	if err != nil {
		return err
	}
	if isYear {
		return e.JSON(status, yearJSON(r))
	}
	return e.JSON(status, periodJSON(s, r))
}

func yearJSON(y *core.Record) map[string]any {
	m := period.JSON(y)
	m["beginn"], m["ende"] = y.GetString("starts_on"), y.GetString("ends_on")
	m["zeiten_je_tag"], m["essenstage"] = lunch.EndTimes(y), lunch.MealDays(y)
	m["erinnerung"] = reminderJSON(y)
	m["schliesstage"] = lunch.ClosedDays(y)
	m["hausaufgaben_tage"], m["preise"] = lunch.HomeworkDays(y), lunch.PricingOf(y)
	return m
}

func periodJSON(s *app.Service, p *core.Record) map[string]any {
	m := period.JSON(p)
	m["zeiten"], m["warteliste"] = holiday.PeriodEndTimes(p), p.GetBool("waitlist")
	m["erinnerung"] = reminderJSON(p)
	m["bestaetigung_per_link"] = p.GetBool("confirm_by_link")
	m["haltezeit_stunden"] = holiday.HoldHours(p)
	days, _ := holiday.Days(s.App, p, true)
	m["tage"] = days
	return m
}

func setStatus(s *app.Service, e *core.RequestEvent, p *access.Person, r *core.Record, dataType string) error {
	var b struct {
		Status string `json:"status"`
	}
	if err := web.Read(e, &b); err != nil {
		return err
	}
	to := period.StatusFromAPI(b.Status)
	if to == "" {
		return web.Invalid(map[string]string{"status": "ungueltig"})
	}
	lastDay := r.GetString("ends_on")
	if r.Collection().Name == "holiday_periods" {
		_ = s.App.DB().NewQuery("SELECT COALESCE(MAX(date), '') FROM holiday_days WHERE period = {:p}").Bind(dbx.Params{"p": r.Id}).Row(&lastDay)
	}
	err := s.App.RunInTransaction(func(tx core.App) error {
		if err := period.SetStatus(tx, r, to, dataType, lastDay, clock.Today(s.Clock)); err != nil {
			return err
		}
		return audit.Log(tx, p, "status_"+to, r.Collection().Name, r.Id, "status")
	})
	if err != nil {
		return err
	}
	return e.JSON(200, period.JSON(r))
}

func filename(base string) string { return url.PathEscape(base) + ".xlsx" }

func registerInternal(s *app.Service, in *auth.Internal) {
	d := func() *Domain { return domainOf(s) }

	in.GET("/today", team, func(e *core.RequestEvent, p *access.Person) error {
		today := clock.Today(s.Clock)
		out := map[string]any{"datum": today}
		years, err := s.App.FindRecordsByFilter("school_years", "status != 'archived' && status != 'draft' && starts_on <= {:t} && ends_on >= {:t}", "-starts_on", 1, 0, dbx.Params{"t": today})
		if err != nil {
			return err
		}
		if len(years) == 1 {
			y := years[0]
			list, err := lunch.DayList(s.App, y.Id, today)
			if err != nil {
				return err
			}
			meals, err := lunch.CountMeals(s.App, y.Id, today)
			if err != nil {
				return err
			}
			newRegs, _ := s.App.CountRecords("lunch_registrations", dbx.HashExp{"school_year": y.Id, "status": "received"})
			out["schuljahr"] = yearJSON(y)
			out["tagesliste"] = list
			out["essen"] = meals
			out["neue_anmeldungen"] = newRegs
		}
		var next []struct {
			ID       string `db:"id" json:"id"`
			Date     string `db:"date" json:"datum"`
			Title    string `db:"title" json:"zeitraum"`
			Capacity int    `db:"capacity" json:"kapazitaet"`
			Booked   int    `db:"booked" json:"gebucht"`
		}
		err = s.App.DB().NewQuery(`SELECT d.id, d.date, p.title, d.capacity,
			(SELECT COUNT(*) FROM holiday_places pl WHERE pl.day = d.id AND pl.status = 'booked') AS booked
			FROM holiday_days d JOIN holiday_periods p ON p.id = d.period
			WHERE p.status != 'archived' AND d.date >= {:t} AND d.date <= {:u} ORDER BY d.date LIMIT 14`).
			Bind(dbx.Params{"t": today, "u": clock.Add(today, 14)}).All(&next)
		if err != nil {
			return err
		}
		out["naechste_ferientage"] = next
		return e.JSON(200, out)
	})

	// --- lunch: school years
	in.GET("/lunch/school-years", teamOrOps, func(e *core.RequestEvent, p *access.Person) error {
		recs, err := s.App.FindRecordsByFilter("school_years", "id != ''", "-starts_on", 0, 0)
		if err != nil {
			return err
		}
		out := []map[string]any{}
		for _, r := range recs {
			if visible(r, p) {
				out = append(out, yearJSON(r))
			}
		}
		return e.JSON(200, out)
	})
	in.POST("/lunch/school-years", lead, func(e *core.RequestEvent, p *access.Person) error {
		col, _ := s.App.FindCachedCollectionByNameOrId("school_years")
		return savePeriod(s, e, p, "school_years", core.NewRecord(col), true)
	})
	in.GET("/lunch/school-years/{id}", teamOrOps, func(e *core.RequestEvent, p *access.Person) error {
		y, err := yearFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		return e.JSON(200, yearJSON(y))
	})
	// Tariffs and prices belong to the operations group only (D33).
	in.PUT("/lunch/school-years/{id}/pricing", []string{RoleOps}, func(e *core.RequestEvent, p *access.Person) error {
		y, err := yearFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		if !period.Writable(y) {
			return web.Closed("Das Schuljahr ist archiviert.")
		}
		var b lunch.Pricing
		if err := web.Read(e, &b); err != nil {
			return err
		}
		for i := range b.Tariffs {
			b.Tariffs[i].Name = strings.TrimSpace(b.Tariffs[i].Name)
		}
		if err := b.Validate(); err != nil {
			return err
		}
		y.Set("pricing", b)
		if err := s.App.Save(y); err != nil {
			return err
		}
		if err := audit.Log(s.App, p, "tarife_geaendert", "school_years", y.Id, "pricing"); err != nil {
			return err
		}
		return e.JSON(200, yearJSON(y))
	})
	in.PATCH("/lunch/school-years/{id}", lead, func(e *core.RequestEvent, p *access.Person) error {
		y, err := yearFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		return savePeriod(s, e, p, "school_years", y, true)
	})
	in.POST("/lunch/school-years/{id}/status", lead, func(e *core.RequestEvent, p *access.Person) error {
		y, err := yearFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		return setStatus(s, e, p, y, DataLunch)
	})
	in.GET("/lunch/school-years/{id}/registrations", team, func(e *core.RequestEvent, p *access.Person) error {
		y, err := yearFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		rows, err := lunch.Registrations(s.App, y.Id, lunchFilter(s, e))
		if err != nil {
			return err
		}
		return e.JSON(200, rows)
	})
	in.POST("/lunch/school-years/{id}/registrations", team, func(e *core.RequestEvent, p *access.Person) error {
		y, err := yearFor(s, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		var body lunch.Input
		if err := web.Read(e, &body); err != nil {
			return err
		}
		res, err := d().Lunch.Register(s.App, y.Id, body, p)
		if err != nil {
			return err
		}
		return e.JSON(201, res)
	})

	// --- lunch: registrations
	regFor := func(id string, p *access.Person) (*core.Record, *core.Record, error) {
		r, err := s.App.FindRecordById("lunch_registrations", id)
		if err != nil {
			return nil, nil, web.NotFound()
		}
		y, err := yearFor(s, r.GetString("school_year"), p)
		if err != nil {
			return nil, nil, err
		}
		return r, y, nil
	}
	in.GET("/lunch/registrations/{id}", team, func(e *core.RequestEvent, p *access.Person) error {
		r, y, err := regFor(e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		m := entry.JSON(r)
		m["schuljahr"] = yearJSON(y)
		m["status"] = lunch.StatusAPI[r.GetString("status")]
		m["beginn"], m["beendet_zum"] = r.GetString("starts_on"), r.GetString("ended_on")
		m["mitglied"] = lunch.MemberAPI(r)
		plans, _ := s.App.FindRecordsByFilter("lunch_plans", "registration = {:r}", "valid_from", 0, 0, dbx.Params{"r": r.Id})
		var ps []map[string]any
		for _, pl := range plans {
			ps = append(ps, lunch.PlanJSON(pl))
		}
		m["plaene"] = ps
		return e.JSON(200, m)
	})
	in.PATCH("/lunch/registrations/{id}", team, func(e *core.RequestEvent, p *access.Person) error {
		r, y, err := regFor(e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		if !period.Writable(y) {
			return web.Closed("Das Schuljahr ist archiviert.")
		}
		return correct(s, e, p, r)
	})
	decide := func(accept bool) auth.Handler {
		return func(e *core.RequestEvent, p *access.Person) error {
			if _, _, err := regFor(e.Request.PathValue("id"), p); err != nil {
				return err
			}
			if err := d().Lunch.Decide(s.App, e.Request.PathValue("id"), accept, p); err != nil {
				return err
			}
			return e.NoContent(204)
		}
	}
	in.POST("/lunch/registrations/{id}/accept", lead, decide(true))
	in.POST("/lunch/registrations/{id}/reject", lead, decide(false))
	in.POST("/lunch/registrations/{id}/plans", team, func(e *core.RequestEvent, p *access.Person) error {
		if _, _, err := regFor(e.Request.PathValue("id"), p); err != nil {
			return err
		}
		var b struct {
			ValidFrom string     `json:"gueltig_ab"`
			Plan      lunch.Plan `json:"wochenplan"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		if err := d().Lunch.NewPlan(s.App, e.Request.PathValue("id"), b.ValidFrom, b.Plan, p, p.Has(RoleLead)); err != nil {
			return err
		}
		return e.NoContent(201)
	})
	in.POST("/lunch/registrations/{id}/end", team, func(e *core.RequestEvent, p *access.Person) error {
		if _, _, err := regFor(e.Request.PathValue("id"), p); err != nil {
			return err
		}
		var b struct {
			LastDay string `json:"letzter_tag"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		if err := d().Lunch.End(s.App, e.Request.PathValue("id"), b.LastDay, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})

	// --- lunch: lists
	listYear := func(e *core.RequestEvent, p *access.Person) (*core.Record, string, error) {
		q := e.Request.URL.Query()
		y, err := yearFor(s, q.Get("schuljahr"), p)
		if err != nil {
			return nil, "", err
		}
		date := q.Get("datum")
		if date == "" {
			date = q.Get("woche")
		}
		if date == "" {
			date = clock.Today(s.Clock)
		}
		if !clock.Valid(date) {
			return nil, "", web.Invalid(map[string]string{"datum": "ungueltig"})
		}
		return y, date, nil
	}
	in.GET("/lunch/day-list", team, func(e *core.RequestEvent, p *access.Person) error {
		y, date, err := listYear(e, p)
		if err != nil {
			return err
		}
		list, err := lunch.DayList(s.App, y.Id, date)
		if err != nil {
			return err
		}
		meals, err := lunch.CountMeals(s.App, y.Id, date)
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]any{"datum": date, "erstellt": s.Clock().UTC(), "teilnehmer": list, "essen": meals})
	})
	in.GET("/lunch/meals", team, func(e *core.RequestEvent, p *access.Person) error {
		y, date, err := listYear(e, p)
		if err != nil {
			return err
		}
		if e.Request.URL.Query().Get("woche") != "" {
			week, err := lunch.WeekMeals(s.App, y.Id, date)
			if err != nil {
				return err
			}
			return e.JSON(200, map[string]any{"woche": clock.Monday(date), "erstellt": s.Clock().UTC(), "tage": week})
		}
		m, err := lunch.CountMeals(s.App, y.Id, date)
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]any{"erstellt": s.Clock().UTC(), "tage": []lunch.Meals{m}})
	})
	in.GET("/lunch/export/{liste}", team, func(e *core.RequestEvent, p *access.Person) error {
		y, date, err := listYear(e, p)
		if err != nil {
			return err
		}
		stamp := "Stand " + s.Clock().In(clock.Berlin).Format("02.01.2006 15:04")
		switch e.Request.PathValue("liste") {
		case "day-list.xlsx":
			list, err := lunch.DayList(s.App, y.Id, date)
			if err != nil {
				return err
			}
			rows := [][]any{}
			for _, x := range list {
				rows = append(rows, []any{x.End, x.LastName, x.FirstName, x.Class, x.Meal, yesNo(x.Homework), x.Phone})
			}
			rows = append(rows, []any{}, []any{stamp})
			_ = audit.Log(s.App, p, "export_tagesliste", "school_years", y.Id)
			return xlsx.Send(e, "mittag-tagesliste-"+date+".xlsx", "Tagesliste", []string{"Ende", "Nachname", "Vorname", "Klasse", "Essen", "Hausaufgaben", "Telefon"}, rows)
		case "meals.xlsx":
			week, err := lunch.WeekMeals(s.App, y.Id, date)
			if err != nil {
				return err
			}
			rows := [][]any{}
			for _, m := range week {
				rows = append(rows, []any{m.Date, m.Vegetarian, m.Regular, m.Total})
			}
			rows = append(rows, []any{}, []any{stamp})
			_ = audit.Log(s.App, p, "export_essen", "school_years", y.Id)
			return xlsx.Send(e, "mittag-essen-"+clock.Monday(date)+".xlsx", "Essen", []string{"Datum", "vegetarisch", "nicht vegetarisch", "gesamt"}, rows)
		case "registrations.xlsx":
			if !p.Has(RoleLead) {
				return web.Forbidden()
			}
			list, err := lunch.Registrations(s.App, y.Id, lunchFilter(s, e))
			if err != nil {
				return err
			}
			rows := [][]any{}
			for _, r := range list {
				row := []any{r.LastName, r.FirstName, r.Class, r.Status, r.Start, r.Ended, r.Contact, r.Email, r.Phone, r.Member}
				tariff, tariffEuro, mealEuro := "", "", ""
				if q, ok := r.Plan["tarif"].(lunch.Quote); ok {
					tariff, tariffEuro, mealEuro = q.Tariff, euro(q.TariffCents), euro(q.MealCents)
				}
				row = append(row, tariff, tariffEuro, mealEuro)
				for _, wd := range clock.Weekdays {
					end, meal, homework := "", "", ""
					if r.Plan != nil {
						if day, ok := r.Plan["wochenplan"].(lunch.Plan)[wd]; ok {
							end, meal, homework = day.End, day.Meal, yesNo(day.Homework)
						}
					}
					row = append(row, end, meal, homework)
				}
				rows = append(rows, row)
			}
			rows = append(rows, []any{}, []any{stamp})
			_ = audit.Log(s.App, p, "export_anmeldungen", "school_years", y.Id)
			head := []string{"Nachname", "Vorname", "Klasse", "Status", "Beginn", "Beendet zum", "Kontakt", "E-Mail", "Telefon", "Mitglied",
				"Tarif", "Tarif Euro im Monat", "Essen Euro im Monat"}
			for _, wd := range []string{"Mo", "Di", "Mi", "Do", "Fr"} {
				head = append(head, wd+" Ende", wd+" Essen", wd+" Hausaufgaben")
			}
			return xlsx.Send(e, "mittag-anmeldungen-"+y.GetString("slug")+".xlsx", "Anmeldungen", head, rows)
		}
		return web.NotFound()
	})

	registerHolidayInternal(s, in, d)
}

func lunchFilter(s *app.Service, e *core.RequestEvent) lunch.Filter {
	q := e.Request.URL.Query()
	date := q.Get("datum")
	if !clock.Valid(date) {
		date = clock.Today(s.Clock)
	}
	return lunch.Filter{Child: q.Get("kind"), Weekday: q.Get("wochentag"), End: q.Get("ende"), Status: q.Get("status"), Date: date}
}

func correct(s *app.Service, e *core.RequestEvent, p *access.Person, r *core.Record) error {
	var c entry.Correction
	if err := web.Read(e, &c); err != nil {
		return err
	}
	changed, err := c.Apply(r)
	if err != nil {
		return err
	}
	err = s.App.RunInTransaction(func(tx core.App) error {
		if err := tx.Save(r); err != nil {
			return err
		}
		return audit.Log(tx, p, "angaben_korrigiert", r.Collection().Name, r.Id, changed...)
	})
	if err != nil {
		return err
	}
	return e.JSON(200, entry.JSON(r))
}

func yesNo(b bool) string {
	if b {
		return "ja"
	}
	return ""
}

// euro formats cents for the export: "95,00".
func euro(c int) string {
	return fmt.Sprintf("%d,%02d", c/100, c%100)
}
