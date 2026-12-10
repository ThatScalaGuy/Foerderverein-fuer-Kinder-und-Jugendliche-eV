package lunch

import (
	"slices"
	"sort"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
)

// Participant is one child on a day list.
type Participant struct {
	RegistrationID string `json:"anmeldung"`
	FirstName      string `json:"vorname"`
	LastName       string `json:"nachname"`
	Class          string `json:"klasse"`
	End            string `json:"ende"`
	Meal           string `json:"essen"`
	Homework       bool   `json:"hausaufgaben"`
	Phone          string `json:"telefon"`
}

type regRow struct {
	ID        string `db:"id"`
	FirstName string `db:"child_first_name"`
	LastName  string `db:"child_last_name"`
	Class     string `db:"class"`
	Phone     string `db:"contact1_phone"`
}

// DayList returns the children of a school year on a date (F4). Weekends give an empty list.
// Day list, meal counts, export and print use this function.
func DayList(app core.App, yearID, date string) ([]Participant, error) {
	wd := clock.Weekday(date)
	if !strings.Contains("mo tu we th fr", wd) || wd == "" || closed(app, yearID, date) {
		return []Participant{}, nil
	}
	var regs []regRow
	err := app.DB().NewQuery(`SELECT id, child_first_name, child_last_name, class, contact1_phone FROM lunch_registrations
		WHERE school_year = {:y} AND status IN ('accepted','ended') AND starts_on <= {:d} AND (ended_on = '' OR ended_on >= {:d})`).
		Bind(dbx.Params{"y": yearID, "d": date}).All(&regs)
	if err != nil {
		return nil, err
	}
	out := []Participant{}
	for _, r := range regs {
		// The plan with the latest start that is not after the date.
		var plans []*core.Record
		err := app.RecordQuery("lunch_plans").
			AndWhere(dbx.HashExp{"registration": r.ID}).
			AndWhere(dbx.NewExp("valid_from <= {:d}", dbx.Params{"d": date})).
			OrderBy("valid_from DESC").Limit(1).All(&plans)
		if err != nil {
			return nil, err
		}
		if len(plans) == 0 {
			continue
		}
		end := plans[0].GetString(wd + "_end")
		if end == "" {
			continue
		}
		out = append(out, Participant{RegistrationID: r.ID, FirstName: r.FirstName, LastName: r.LastName, Class: r.Class,
			End: end, Meal: mealAPI[plans[0].GetString(wd+"_meal")], Homework: plans[0].GetBool(wd + "_homework"), Phone: r.Phone})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].End != out[j].End {
			return out[i].End < out[j].End
		}
		if out[i].LastName != out[j].LastName {
			return out[i].LastName < out[j].LastName
		}
		return out[i].FirstName < out[j].FirstName
	})
	return out, nil
}

// Meals are the order quantities of one day. "kein" does not count. No names.
type Meals struct {
	Date       string `json:"datum"`
	Vegetarian int    `json:"vegetarisch"`
	Regular    int    `json:"nicht_vegetarisch"`
	Total      int    `json:"gesamt"`
	Children   int    `json:"kinder"`
	Closed     bool   `json:"geschlossen"`
}

func closed(app core.App, yearID, date string) bool {
	y, err := app.FindRecordById("school_years", yearID)
	return err == nil && slices.Contains(ClosedDays(y), date)
}

// CountMeals counts the day list by meal.
func CountMeals(app core.App, yearID, date string) (Meals, error) {
	list, err := DayList(app, yearID, date)
	if err != nil {
		return Meals{}, err
	}
	m := Meals{Date: date, Children: len(list), Closed: closed(app, yearID, date)}
	for _, p := range list {
		switch p.Meal {
		case "vegetarisch":
			m.Vegetarian++
		case "nicht_vegetarisch":
			m.Regular++
		}
	}
	m.Total = m.Vegetarian + m.Regular
	return m, nil
}

// WeekMeals counts Monday to Friday of the week of date.
func WeekMeals(app core.App, yearID, date string) ([]Meals, error) {
	mon := clock.Monday(date)
	out := make([]Meals, 0, 5)
	for i := range 5 {
		m, err := CountMeals(app, yearID, clock.Add(mon, i))
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, nil
}

// RegistrationRow is one registration in the table with its current plan.
type RegistrationRow struct {
	ID        string         `json:"id"`
	FirstName string         `json:"vorname"`
	LastName  string         `json:"nachname"`
	Class     string         `json:"klasse"`
	Contact   string         `json:"kontakt"`
	Email     string         `json:"email"`
	Phone     string         `json:"telefon"`
	Status    string         `json:"status"`
	Member    string         `json:"mitglied,omitempty"` // ja, nein or empty when not asked
	Start     string         `json:"beginn"`
	Ended     string         `json:"beendet_zum,omitempty"`
	Plan      map[string]any `json:"aktueller_plan"`
	Received  string         `json:"eingang"`
}

// memberAPI maps the stored member answer to the API.
var memberAPI = map[string]string{"yes": "ja", "no": "nein"}

// MemberAPI returns the member answer of a registration for the API.
func MemberAPI(r *core.Record) string { return memberAPI[r.GetString("member")] }

// StatusAPI maps registration states to API values.
var StatusAPI = map[string]string{"received": "eingegangen", "accepted": "uebernommen", "rejected": "abgelehnt", "ended": "beendet"}

// Filter of the registration table (E8, E9, F3).
type Filter struct {
	Child   string
	Weekday string // mo..fr: only children with care on this weekday in the current plan
	End     string
	Status  string // API value
	Date    string // reference day for the current plan, default today
}

// Registrations lists the registrations of a school year with the plan valid at the reference day.
func Registrations(app core.App, yearID string, f Filter) ([]RegistrationRow, error) {
	recs, err := app.FindRecordsByFilter("lunch_registrations", "school_year = {:y}", "child_last_name,child_first_name", 0, 0, dbx.Params{"y": yearID})
	if err != nil {
		return nil, err
	}
	q := strings.ToLower(strings.TrimSpace(f.Child))
	out := []RegistrationRow{}
	for _, r := range recs {
		status := StatusAPI[r.GetString("status")]
		if f.Status != "" && f.Status != status {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(r.GetString("child_first_name")+" "+r.GetString("child_last_name")), q) {
			continue
		}
		ref := f.Date
		if ref == "" || ref < r.GetString("starts_on") {
			ref = max(ref, r.GetString("starts_on"))
		}
		var plans []*core.Record
		_ = app.RecordQuery("lunch_plans").AndWhere(dbx.HashExp{"registration": r.Id}).
			AndWhere(dbx.NewExp("valid_from <= {:d}", dbx.Params{"d": ref})).OrderBy("valid_from DESC").Limit(1).All(&plans)
		var plan map[string]any
		if len(plans) == 1 {
			plan = PlanJSON(plans[0])
			if f.Weekday != "" {
				end := plans[0].GetString(f.Weekday + "_end")
				if end == "" || (f.End != "" && end != f.End) {
					continue
				}
			} else if f.End != "" {
				found := false
				for _, wd := range clock.Weekdays {
					found = found || plans[0].GetString(wd+"_end") == f.End
				}
				if !found {
					continue
				}
			}
		} else if f.Weekday != "" || f.End != "" {
			continue
		}
		out = append(out, RegistrationRow{
			ID: r.Id, FirstName: r.GetString("child_first_name"), LastName: r.GetString("child_last_name"), Class: r.GetString("class"),
			Contact: r.GetString("contact1_name"), Email: r.GetString("contact1_email"), Phone: r.GetString("contact1_phone"),
			Status: status, Member: memberAPI[r.GetString("member")], Start: r.GetString("starts_on"), Ended: r.GetString("ended_on"), Plan: plan,
			Received: r.GetDateTime("created").Time().Format("2006-01-02T15:04:05Z"),
		})
	}
	return out, nil
}
