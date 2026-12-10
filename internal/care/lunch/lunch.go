// Package lunch handles the yearly lunch care registration with a weekly plan instead of single bookings.
//
// Collections: school_years, lunch_registrations, lunch_plans.
// A change creates a new plan with a start day and leaves older plans untouched,
// so earlier day lists stay correct (E12).
package lunch

import (
	"errors"
	"slices"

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

// Lunch holds the dependencies.
type Lunch struct {
	Outbox *outbox.Outbox
	Clock  clock.Clock
	Notify string
}

// Meal values: API (German) ↔ database (English).
var mealAPI = map[string]string{"none": "kein", "vegetarian": "vegetarisch", "regular": "nicht_vegetarisch"}

func mealFromAPI(s string) string {
	for k, v := range mealAPI {
		if v == s {
			return k
		}
	}
	return ""
}

// Day is the plan of one weekday. An empty End means no care on this weekday.
type Day struct {
	End      string `json:"ende"`
	Meal     string `json:"essen"`
	Homework bool   `json:"hausaufgaben,omitempty"`
}

// Plan maps "mo".."fr" to the plan of that weekday. Missing weekdays have no care.
type Plan map[string]Day

// Input is the body of POST /api/v1/mittag/{schuljahr}/anmeldungen.
type Input struct {
	entry.Details
	Start  string `json:"beginn"`
	Plan   Plan   `json:"wochenplan"`
	Member *bool  `json:"mitglied,omitempty"` // required when the school year has tariffs; omitempty keeps older request hashes
}

// FindYear accepts slug or id.
func FindYear(app core.App, key string) (*core.Record, error) {
	if r, err := app.FindFirstRecordByData("school_years", "slug", key); err == nil {
		return r, nil
	}
	r, err := app.FindRecordById("school_years", key)
	if err != nil {
		return nil, web.NotFound()
	}
	return r, nil
}

// EndTimes returns the selectable end times per weekday of a school year.
func EndTimes(y *core.Record) map[string][]string {
	m := map[string][]string{}
	_ = y.UnmarshalJSONField("end_times", &m)
	if m == nil {
		m = map[string][]string{}
	}
	return m
}

// MealDays returns the weekdays with lunch offered.
func MealDays(y *core.Record) []string {
	var d []string
	_ = y.UnmarshalJSONField("meal_days", &d)
	if d == nil {
		d = []string{}
	}
	return d
}

// ClosedDays returns the closing days of a school year, sorted.
func ClosedDays(y *core.Record) []string {
	var d []string
	_ = y.UnmarshalJSONField("closed_days", &d)
	if d == nil {
		d = []string{}
	}
	return d
}

// validatePlan checks end times, meals and homework against the school year (E3 to E6).
func validatePlan(y *core.Record, plan Plan, f web.Fields) {
	ends, meals, homework, pricing := EndTimes(y), MealDays(y), HomeworkDays(y), PricingOf(y)
	any := false
	for wd, d := range plan {
		if !slices.Contains(clock.Weekdays, wd) {
			f.Set("wochenplan", "ungueltig")
			continue
		}
		key := "wochenplan." + wd
		if d.End == "" {
			f.If(d.Meal != "" && d.Meal != "kein", key+".essen", "ohne_betreuung")
			f.If(d.Homework, key+".hausaufgaben", "ohne_betreuung")
			continue
		}
		f.If(d.Homework && (!slices.Contains(homework, wd) || !pricing.homeworkFits(d.End)), key+".hausaufgaben", "nicht_moeglich")
		any = true
		f.If(!slices.Contains(ends[wd], d.End), key+".ende", "ungueltig")
		meal := mealFromAPI(d.Meal)
		switch {
		case meal == "":
			f.Set(key+".essen", "pflicht")
		case meal != "none" && !slices.Contains(meals, wd):
			f.Set(key+".essen", "kein_essenstag")
		}
	}
	if !any {
		f.Set("wochenplan", "pflicht")
	}
}

// quotePlan prices a plan. It fails with a field error when the year has tariffs and none covers the plan.
func quotePlan(y *core.Record, plan Plan, member bool, f web.Fields) Quote {
	q, ok := PricingOf(y).Quote(plan, member)
	f.If(!ok, "wochenplan", "kein_tarif")
	return q
}

// storePlan keeps the tariff with the plan, so a later price change does not rewrite it.
func storePlan(r *core.Record, plan Plan, q Quote) {
	for _, wd := range clock.Weekdays {
		d := plan[wd]
		r.Set(wd+"_end", d.End)
		meal := ""
		if d.End != "" {
			meal = mealFromAPI(d.Meal)
		}
		r.Set(wd+"_meal", meal)
		r.Set(wd+"_homework", d.End != "" && d.Homework)
	}
	r.Set("tariff", q.Tariff)
	r.Set("tariff_cents", q.TariffCents)
	r.Set("meal_cents", q.MealCents)
}

// PlanJSON returns a stored plan in API form.
func PlanJSON(r *core.Record) map[string]any {
	plan := Plan{}
	for _, wd := range clock.Weekdays {
		if end := r.GetString(wd + "_end"); end != "" {
			plan[wd] = Day{End: end, Meal: mealAPI[r.GetString(wd+"_meal")], Homework: r.GetBool(wd + "_homework")}
		}
	}
	m := map[string]any{"id": r.Id, "gueltig_ab": r.GetString("valid_from"), "wochenplan": plan, "erfasst_von": r.GetString("entered_by")}
	if name := r.GetString("tariff"); name != "" {
		t, meal := r.GetInt("tariff_cents"), r.GetInt("meal_cents")
		m["tarif"] = Quote{Tariff: name, TariffCents: t, MealCents: meal, TotalCents: t + meal}
	}
	return m
}

// Result of a registration.
type Result struct {
	ID string `json:"id"`
}

// Register stores a registration with its first weekly plan. team is nil for the public form.
func (l *Lunch) Register(app core.App, yearKey string, in Input, team *access.Person) (Result, error) {
	if err := guard.Honeypot(in.Honeypot); err != nil {
		return Result{}, err
	}
	in.Normalize()
	f := web.Fields{}
	in.Details.Validate(f)
	in.Details.CheckPrivacy(app, f, team != nil)
	f.If(!clock.Valid(in.Start), "beginn", "ungueltig")
	if err := f.Err(); err != nil {
		return Result{}, err
	}
	hash := guard.Hash(in)
	now := l.Clock()
	var res Result
	err := app.RunInTransaction(func(tx core.App) error {
		if prev, err := tx.FindFirstRecordByData("lunch_registrations", "request_key", in.RequestKey); err == nil {
			if prev.GetString("content_hash") != hash {
				return web.Conflict("Dieser Vorgang wurde bereits mit anderen Angaben gesendet. Bitte laden Sie das Formular neu.")
			}
			res = Result{ID: prev.Id}
			return nil
		}
		y, err := FindYear(tx, yearKey)
		if err != nil {
			return err
		}
		if team == nil && !period.AcceptsPublic(y, now) {
			return web.Closed("Die Anmeldung für dieses Schuljahr ist geschlossen.")
		}
		if team != nil && !period.Writable(y) {
			return web.Closed("Das Schuljahr ist archiviert.")
		}
		f := web.Fields{}
		f.If(in.Start < y.GetString("starts_on") || in.Start > y.GetString("ends_on"), "beginn", "ausserhalb")
		validatePlan(y, in.Plan, f)
		priced := len(PricingOf(y).Tariffs) > 0
		f.If(priced && in.Member == nil, "mitglied", "pflicht")
		q := quotePlan(y, in.Plan, in.Member != nil && *in.Member, f)
		if err := f.Err(); err != nil {
			return err
		}
		col, err := tx.FindCachedCollectionByNameOrId("lunch_registrations")
		if err != nil {
			return err
		}
		r := core.NewRecord(col)
		in.Details.Store(r, map[bool]string{true: "team", false: "form"}[team != nil])
		r.Set("school_year", y.Id)
		r.Set("status", "received")
		r.Set("starts_on", in.Start)
		r.Set("request_key", in.RequestKey)
		r.Set("content_hash", hash)
		if priced {
			r.Set("member", map[bool]string{true: "yes", false: "no"}[*in.Member])
		}
		if err := tx.Save(r); err != nil {
			return err
		}
		pcol, err := tx.FindCachedCollectionByNameOrId("lunch_plans")
		if err != nil {
			return err
		}
		p := core.NewRecord(pcol)
		p.Set("registration", r.Id)
		p.Set("valid_from", in.Start)
		storePlan(p, in.Plan, q)
		if team != nil {
			p.Set("entered_by", team.Name)
		}
		if err := tx.Save(p); err != nil {
			return err
		}
		if err := l.Outbox.Add(tx, outbox.Job{
			Key: "lunch:" + r.Id + ":received", Recipient: r.GetString("contact1_email"), Template: "lunch_received",
			Data: map[string]any{"year": y.GetString("title"), "contact": l.Notify}, Confirmation: team == nil,
		}); err != nil {
			return err
		}
		if team != nil {
			if err := audit.Log(tx, team, "mittagsanmeldung_erfasst", "lunch_registrations", r.Id); err != nil {
				return err
			}
		}
		res = Result{ID: r.Id}
		return nil
	})
	return res, err
}

func writableRegistration(tx core.App, id string) (*core.Record, *core.Record, error) {
	r, err := tx.FindRecordById("lunch_registrations", id)
	if err != nil {
		return nil, nil, web.NotFound()
	}
	y, err := tx.FindRecordById("school_years", r.GetString("school_year"))
	if err != nil {
		return nil, nil, err
	}
	if !period.Writable(y) {
		return nil, nil, web.Closed("Das Schuljahr ist archiviert.")
	}
	return r, y, nil
}

// Decide accepts or rejects a received registration (lead only). Only accepted registrations appear in lists.
func (l *Lunch) Decide(app core.App, id string, accept bool, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		r, y, err := writableRegistration(tx, id)
		if err != nil {
			return err
		}
		if r.GetString("status") != "received" {
			return web.Conflict("Die Anmeldung wurde bereits entschieden.")
		}
		to, tpl := "accepted", "lunch_accepted"
		if !accept {
			to, tpl = "rejected", "lunch_rejected"
		}
		r.Set("status", to)
		if err := tx.Save(r); err != nil {
			return err
		}
		if err := l.Outbox.Add(tx, outbox.Job{
			Key: "lunch:" + r.Id + ":" + to, Recipient: r.GetString("contact1_email"), Template: tpl,
			Data: map[string]any{"year": y.GetString("title"), "start": formatDay(r.GetString("starts_on")), "contact": l.Notify},
		}); err != nil && !errors.Is(err, outbox.ErrDuplicate) {
			return err
		}
		return audit.Log(tx, who, "mittagsanmeldung_"+to, "lunch_registrations", r.Id, "status")
	})
}

// NewPlan adds a weekly plan valid from a day. Existing plans stay. A start in the past is only allowed for the lead.
func (l *Lunch) NewPlan(app core.App, id, validFrom string, plan Plan, who *access.Person, lead bool) error {
	f := web.Fields{}
	f.If(!clock.Valid(validFrom), "gueltig_ab", "ungueltig")
	if err := f.Err(); err != nil {
		return err
	}
	if validFrom < clock.Today(l.Clock) && !lead {
		return web.Invalid(map[string]string{"gueltig_ab": "vergangenheit"})
	}
	return app.RunInTransaction(func(tx core.App) error {
		r, y, err := writableRegistration(tx, id)
		if err != nil {
			return err
		}
		f := web.Fields{}
		f.If(validFrom < r.GetString("starts_on") || validFrom > y.GetString("ends_on"), "gueltig_ab", "ausserhalb")
		validatePlan(y, plan, f)
		q := quotePlan(y, plan, r.GetString("member") == "yes", f)
		if err := f.Err(); err != nil {
			return err
		}
		if n, _ := tx.CountRecords("lunch_plans", dbx.HashExp{"registration": r.Id, "valid_from": validFrom}); n > 0 {
			return web.Conflict("Für diesen Tag gibt es bereits einen Wochenplan.")
		}
		col, _ := tx.FindCachedCollectionByNameOrId("lunch_plans")
		p := core.NewRecord(col)
		p.Set("registration", r.Id)
		p.Set("valid_from", validFrom)
		p.Set("entered_by", who.Name)
		storePlan(p, plan, q)
		if err := tx.Save(p); err != nil {
			return err
		}
		return audit.Log(tx, who, "wochenplan_geaendert", "lunch_registrations", r.Id, "lunch_plans")
	})
}

// End sets the last care day of an accepted registration.
func (l *Lunch) End(app core.App, id, lastDay string, who *access.Person) error {
	if !clock.Valid(lastDay) {
		return web.Invalid(map[string]string{"letzter_tag": "ungueltig"})
	}
	return app.RunInTransaction(func(tx core.App) error {
		r, _, err := writableRegistration(tx, id)
		if err != nil {
			return err
		}
		if r.GetString("status") != "accepted" {
			return web.Conflict("Nur übernommene Anmeldungen können beendet werden.")
		}
		if lastDay < r.GetString("starts_on") {
			return web.Invalid(map[string]string{"letzter_tag": "vor_beginn"})
		}
		r.Set("ended_on", lastDay)
		if err := tx.Save(r); err != nil {
			return err
		}
		return audit.Log(tx, who, "mittagsanmeldung_beendet", "lunch_registrations", r.Id, "ended_on")
	})
}

// EndPast sets accepted registrations to ended after their last care day (nightly job).
func EndPast(app core.App, today string) error {
	_, err := app.DB().NewQuery("UPDATE lunch_registrations SET status = 'ended' WHERE status = 'accepted' AND ended_on != '' AND ended_on < {:t}").
		Bind(dbx.Params{"t": today}).Execute()
	return err
}

// CloseExpired closes school years whose window has ended (nightly job).
func CloseExpired(app core.App, now string) error {
	_, err := app.DB().NewQuery("UPDATE school_years SET status = 'closed' WHERE status = 'open' AND open_until != '' AND open_until <= {:n}").
		Bind(dbx.Params{"n": now}).Execute()
	return err
}

func formatDay(d string) string {
	if t, err := clock.Parse(d); err == nil {
		return t.Format("02.01.2006")
	}
	return d
}
