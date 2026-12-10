package lunch

import "testing"

// The tariffs of the club website for 2025/26.
var club = Pricing{
	ShortUntil: "14:00", NonMemberCents: 200, MealCents: 2500,
	Tariffs: []Tariff{
		{"Mini", 3, 0, 5000}, {"Normal", 5, 0, 6000}, {"Flex", 2, 2, 8000}, {"Vario", 5, 2, 9500}, {"Hausi", 5, 4, 11500},
	},
}

func plan(ends ...string) Plan {
	p := Plan{}
	for i, e := range ends {
		if e != "" {
			p[[]string{"mo", "tu", "we", "th", "fr"}[i]] = Day{End: e, Meal: "kein"}
		}
	}
	return p
}

func TestQuotePicksCheapestCoveringTariff(t *testing.T) {
	for _, c := range []struct {
		plan Plan
		want string
	}{
		{plan("14:00", "14:00"), "Mini"},
		{plan("14:00", "14:00", "14:00", "14:00"), "Normal"},
		{plan("16:00", "16:00"), "Flex"},
		{plan("16:00", "14:00", "14:00"), "Vario"},
		{plan("16:00", "16:00", "16:00", "14:00", "14:00"), "Hausi"},
		{plan("16:00", "16:00", "16:00", "16:00", "14:00"), "Hausi"},
	} {
		q, ok := club.Quote(c.plan, true)
		if !ok || q.Tariff != c.want {
			t.Errorf("%v: got %q, want %q", c.plan, q.Tariff, c.want)
		}
	}
}

func TestQuoteAddsMealsAndSurcharge(t *testing.T) {
	p := plan("16:00", "14:00", "14:00")
	p["mo"] = Day{End: "16:00", Meal: "vegetarisch"}
	p["tu"] = Day{End: "14:00", Meal: "nicht_vegetarisch"}
	q, _ := club.Quote(p, false)
	if q.TariffCents != 9700 || q.MealCents != 5000 || q.TotalCents != 14700 {
		t.Fatal(q)
	}
}

func TestQuoteWithoutCoveringTariff(t *testing.T) {
	p := Pricing{ShortUntil: "14:00", Tariffs: []Tariff{{"Mini", 3, 0, 5000}}}
	if _, ok := p.Quote(plan("16:00"), true); ok {
		t.Fatal("a long day must not fit Mini")
	}
	if _, ok := (Pricing{}).Quote(plan("16:00"), true); !ok {
		t.Fatal("no tariffs must not block")
	}
}

func TestPricingValidate(t *testing.T) {
	if err := club.Validate(); err != nil {
		t.Fatal(err)
	}
	bad := Pricing{ShortUntil: "x", Tariffs: []Tariff{{"A", 2, 3, 100}, {"a", 0, 0, -1}}}
	if bad.Validate() == nil {
		t.Fatal("want errors")
	}
	if (Pricing{ShortUntil: "x"}).Validate() == nil {
		t.Fatal("kurz_bis must be a time even without tariffs")
	}
}
