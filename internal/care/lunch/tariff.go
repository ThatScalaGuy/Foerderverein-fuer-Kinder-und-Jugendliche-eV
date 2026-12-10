package lunch

import (
	"strconv"
	"strings"

	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Tariff covers up to Days care days a week, of which up to LongDays end after Pricing.ShortUntil.
type Tariff struct {
	Name     string `json:"name"`
	Days     int    `json:"tage"`
	LongDays int    `json:"lange_tage"`
	Cents    int    `json:"preis_cent"`
}

// Pricing is the tariff setup of a school year (D33). Prices are information for parents; billing is outside the system.
type Pricing struct {
	Tariffs        []Tariff `json:"tarife"`
	ShortUntil     string   `json:"kurz_bis"`
	NonMemberCents int      `json:"aufpreis_nichtmitglied_cent"`
	MealCents      int      `json:"essen_je_tag_cent"`
}

// Quote is the monthly amount of one weekly plan.
type Quote struct {
	Tariff      string `json:"name"`
	TariffCents int    `json:"tarif_cent"` // with the surcharge for non-members
	MealCents   int    `json:"essen_cent"`
	TotalCents  int    `json:"gesamt_cent"`
}

// PricingOf returns the pricing of a school year. No tariffs means the year shows no tariff.
func PricingOf(y *core.Record) Pricing {
	var p Pricing
	_ = y.UnmarshalJSONField("pricing", &p)
	if p.Tariffs == nil {
		p.Tariffs = []Tariff{}
	}
	return p
}

// HomeworkDays returns the weekdays with homework care.
func HomeworkDays(y *core.Record) []string {
	var d []string
	_ = y.UnmarshalJSONField("homework_days", &d)
	if d == nil {
		d = []string{}
	}
	return d
}

// Validate checks a pricing setup before it is stored.
func (p Pricing) Validate() error {
	f := web.Fields{}
	f.If(len(p.Tariffs) > 20, "tarife", "zu_viele")
	// kurz_bis also limits homework care, so it is checked even without tariffs.
	f.If((len(p.Tariffs) > 0 || p.ShortUntil != "") && !clock.TimeOfDay(p.ShortUntil), "kurz_bis", "ungueltig")
	f.If(p.NonMemberCents < 0 || p.NonMemberCents > 100000, "aufpreis_nichtmitglied_cent", "ungueltig")
	f.If(p.MealCents < 0 || p.MealCents > 100000, "essen_je_tag_cent", "ungueltig")
	names := map[string]bool{}
	for i, t := range p.Tariffs {
		key := "tarife." + strconv.Itoa(i)
		name := strings.TrimSpace(t.Name)
		f.If(name == "" || len(name) > 40 || names[strings.ToLower(name)], key+".name", "ungueltig")
		names[strings.ToLower(name)] = true
		f.If(t.Days < 1 || t.Days > 5, key+".tage", "ungueltig")
		f.If(t.LongDays < 0 || t.LongDays > t.Days, key+".lange_tage", "ungueltig")
		f.If(t.Cents < 0 || t.Cents > 100000, key+".preis_cent", "ungueltig")
	}
	return f.Err()
}

// counts returns the care days, the long days and the days with a meal of a plan.
func (p Pricing) counts(plan Plan) (days, long, meals int) {
	for _, wd := range clock.Weekdays {
		d, ok := plan[wd]
		if !ok || d.End == "" {
			continue
		}
		days++
		if d.End > p.ShortUntil {
			long++
		}
		if d.Meal != "" && d.Meal != "kein" {
			meals++
		}
	}
	return
}

// Quote picks the cheapest tariff that covers the plan; on equal price the first in the list.
// ok is false when the year has tariffs and none covers the plan.
func (p Pricing) Quote(plan Plan, member bool) (q Quote, ok bool) {
	if len(p.Tariffs) == 0 {
		return Quote{}, true
	}
	days, long, meals := p.counts(plan)
	best := -1
	for i, t := range p.Tariffs {
		if t.Days >= days && t.LongDays >= long && (best < 0 || t.Cents < p.Tariffs[best].Cents) {
			best = i
		}
	}
	if best < 0 {
		return Quote{}, false
	}
	t := p.Tariffs[best]
	q = Quote{Tariff: t.Name, TariffCents: t.Cents, MealCents: meals * p.MealCents}
	if !member {
		q.TariffCents += p.NonMemberCents
	}
	q.TotalCents = q.TariffCents + q.MealCents
	return q, true
}

// homeworkFits tells if homework care fits a day ending at end: it needs a long day. Without kurz_bis every day fits.
func (p Pricing) homeworkFits(end string) bool {
	return end != "" && (p.ShortUntil == "" || end > p.ShortUntil)
}
