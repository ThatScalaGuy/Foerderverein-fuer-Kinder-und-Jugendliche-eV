package care_test

import (
	"strings"
	"testing"
	"time"

	"github.com/thatscalaguy/foerderverein/internal/care"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/testutil"
)

type lunchFixture struct {
	env  *testutil.Env
	lead testutil.Session
	team testutil.Session
	year string
}

func setupLunch(t *testing.T) *lunchFixture {
	t.Helper()
	env := testutil.New(t, care.Definition(), now)
	f := &lunchFixture{env: env, lead: env.Login("leitung", lead), team: env.Login("team", team)}
	ops := env.Login("betrieb", care.RoleOps)
	env.Do("PUT", "/api/v1/internal/ops/retention/lunch_registrations", map[string]any{"tage": 365, "beschlossen_am": "2027-01-10"}, &ops).Expect(t, 204)
	y := env.Do("POST", "/api/v1/internal/lunch/school-years", map[string]any{
		"kennung": "2026-27", "bezeichnung": "Schuljahr 2026/27", "beginn": "2026-09-14", "ende": "2027-07-30",
		"anmeldung_von": now.Add(-time.Hour), "anmeldung_bis": now.Add(240 * time.Hour),
		"zeiten_je_tag": map[string][]string{"mo": {"14:00", "16:00"}, "tu": {"14:00"}, "we": {"14:00"}, "th": {"14:00"}, "fr": {"13:00"}},
		"essenstage":    []string{"mo", "we"},
	}, &f.lead).Expect(t, 201).JSON(t)
	f.year = y["id"].(string)
	env.Do("POST", "/api/v1/internal/lunch/school-years/"+f.year+"/status", map[string]string{"status": "offen"}, &f.lead).Expect(t, 200)
	return f
}

func registration(k, child string, plan map[string]map[string]string) map[string]any {
	return map[string]any{
		"vorgang":  k,
		"kind":     map[string]string{"vorname": child, "nachname": "Muster", "klasse": "1a"},
		"kontakte": []map[string]string{{"name": "Eltern " + child, "telefon": "0931 1", "email": child + "@example.org"}},
		"beginn":   "2027-03-01", "wochenplan": plan, "bemerkung": "", "datenschutz_fassung": 0,
	}
}

func (f *lunchFixture) register(t *testing.T, k, child string, plan map[string]map[string]string) string {
	r := f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", registration(k, child, plan), nil).Expect(t, 201).JSON(t)
	id := r["id"].(string)
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+id+"/accept", nil, &f.lead).Expect(t, 204)
	return id
}

func TestLunchDayListAndMeals(t *testing.T) {
	f := setupLunch(t)
	f.register(t, key(1), "Anna", map[string]map[string]string{"mo": {"ende": "16:00", "essen": "vegetarisch"}})
	f.register(t, key(2), "Ben", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "nicht_vegetarisch"}})
	f.register(t, key(3), "Cem", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "kein"}, "fr": {"ende": "13:00", "essen": "kein"}})
	// Received but not accepted: not in lists.
	f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", registration(key(4), "Dora", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "kein"}}), nil).Expect(t, 201)

	mon := f.env.Do("GET", "/api/v1/internal/lunch/day-list?schuljahr="+f.year+"&datum=2027-03-01", nil, &f.team).Expect(t, 200).JSON(t)
	list := mon["teilnehmer"].([]any)
	if len(list) != 3 {
		t.Fatalf("monday %d", len(list))
	}
	// Sorted by end time, then name.
	if list[0].(map[string]any)["vorname"] != "Ben" || list[2].(map[string]any)["vorname"] != "Anna" {
		t.Fatal(list)
	}
	meals := mon["essen"].(map[string]any)
	if meals["vegetarisch"].(float64) != 1 || meals["nicht_vegetarisch"].(float64) != 1 || meals["gesamt"].(float64) != 2 {
		t.Fatal(meals)
	}
	tue := f.env.Do("GET", "/api/v1/internal/lunch/day-list?schuljahr="+f.year+"&datum=2027-03-02", nil, &f.team).Expect(t, 200).JSON(t)
	if len(tue["teilnehmer"].([]any)) != 0 {
		t.Fatal("tuesday not empty")
	}
	week := f.env.Do("GET", "/api/v1/internal/lunch/meals?schuljahr="+f.year+"&woche=2027-03-03", nil, &f.team).Expect(t, 200).JSON(t)
	if len(week["tage"].([]any)) != 5 || week["woche"] != "2027-03-01" {
		t.Fatal(week)
	}
	f.env.Do("GET", "/api/v1/internal/lunch/export/meals.xlsx?schuljahr="+f.year+"&woche=2027-03-01", nil, &f.team).Expect(t, 200)
	f.env.Do("GET", "/api/v1/internal/lunch/export/registrations.xlsx?schuljahr="+f.year, nil, &f.team).Expect(t, 403)
	f.env.Do("GET", "/api/v1/internal/lunch/export/registrations.xlsx?schuljahr="+f.year, nil, &f.lead).Expect(t, 200)
}

func TestLunchValidation(t *testing.T) {
	f := setupLunch(t)
	cases := []map[string]map[string]string{
		{"tu": {"ende": "14:00", "essen": "vegetarisch"}}, // no meal on Tuesday
		{"mo": {"ende": "15:00", "essen": "kein"}},        // end time not offered
		{"sa": {"ende": "14:00", "essen": "kein"}},        // weekend
		{}, // no day
	}
	for i, plan := range cases {
		f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", registration(key(10+i), "X", plan), nil).Expect(t, 422)
	}
	b := registration(key(20), "X", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "kein"}})
	b["beginn"] = "2027-08-15"
	f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", b, nil).Expect(t, 422)
}

func TestLunchPlanChangeKeepsHistory(t *testing.T) {
	f := setupLunch(t)
	id := f.register(t, key(1), "Anna", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "vegetarisch"}})
	newPlan := map[string]any{"gueltig_ab": "2027-03-08", "wochenplan": map[string]map[string]string{"tu": {"ende": "14:00", "essen": "kein"}}}
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+id+"/plans", newPlan, &f.team).Expect(t, 201)
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+id+"/plans", newPlan, &f.team).Expect(t, 409)

	day := func(d string) int {
		r := f.env.Do("GET", "/api/v1/internal/lunch/day-list?schuljahr="+f.year+"&datum="+d, nil, &f.team).Expect(t, 200).JSON(t)
		return len(r["teilnehmer"].([]any))
	}
	if day("2027-03-01") != 1 || day("2027-03-08") != 0 || day("2027-03-09") != 1 {
		t.Fatal("plan history wrong")
	}
	// Past start only for the lead.
	f.env.Now = now.Add(48 * time.Hour)
	f.team, f.lead = f.env.Login("team3", team), f.env.Login("leitung3", lead)
	past := map[string]any{"gueltig_ab": "2027-03-02", "wochenplan": map[string]map[string]string{"we": {"ende": "14:00", "essen": "kein"}}}
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+id+"/plans", past, &f.team).Expect(t, 422)
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+id+"/plans", past, &f.lead).Expect(t, 201)
	if day("2027-03-02") != 0 || day("2027-03-03") != 1 {
		t.Fatal("past plan not applied")
	}

	// End: after the last day the child is gone, earlier days stay.
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+id+"/end", map[string]string{"letzter_tag": "2027-03-09"}, &f.team).Expect(t, 204)
	if day("2027-03-09") != 1 || day("2027-03-16") != 0 {
		t.Fatal("end not applied")
	}
}

func TestLunchTeamCannotDecide(t *testing.T) {
	f := setupLunch(t)
	r := f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", registration(key(1), "A", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "kein"}}), nil).Expect(t, 201).JSON(t)
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+r["id"].(string)+"/accept", nil, &f.team).Expect(t, 403)
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+r["id"].(string)+"/reject", nil, &f.lead).Expect(t, 204)
	f.env.Do("POST", "/api/v1/internal/lunch/registrations/"+r["id"].(string)+"/accept", nil, &f.lead).Expect(t, 409)
}

// A reminder goes out once per deadline, holds only the general link and reaches only the audience.
func TestDeadlineReminder(t *testing.T) {
	f := setupLunch(t)
	f.register(t, key(1), "Anna", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "kein"}})
	f.env.Do("PATCH", "/api/v1/internal/lunch/school-years/"+f.year, map[string]any{"erinnerung": map[string]any{"zielgruppe": "mittag:x", "tage_vorher": 3}}, &f.lead).Expect(t, 422)
	f.env.Do("PATCH", "/api/v1/internal/lunch/school-years/"+f.year, map[string]any{"erinnerung": map[string]any{"zielgruppe": "mittag:" + f.year, "tage_vorher": 3}}, &f.lead).Expect(t, 200)
	if _, err := f.env.S.Outbox.Run(f.env.App); err != nil { // confirmations of the registration
		t.Fatal(err)
	}
	run := func() int {
		before := f.env.Mail.Count()
		if err := care.SendReminders(f.env.S, clock.Today(f.env.Clock())); err != nil {
			t.Fatal(err)
		}
		if _, err := f.env.S.Outbox.Run(f.env.App); err != nil {
			t.Fatal(err)
		}
		return f.env.Mail.Count() - before
	}
	if n := run(); n != 0 {
		t.Fatalf("too early: %d", n)
	}
	f.env.Now = now.Add(8 * 24 * time.Hour) // deadline is now + 10 days
	if n := run(); n != 1 {
		t.Fatalf("sent %d", n)
	}
	m := f.env.Mail.Sent[len(f.env.Mail.Sent)-1]
	if !strings.Contains(m.Text, "/mittag/2026-27") || strings.Contains(m.Text, "Anna") || m.To[0].Address != "anna@example.org" {
		t.Fatal(m.Text)
	}
	if n := run(); n != 0 {
		t.Fatalf("sent twice: %d", n)
	}
}

// A period whose audience is gone does not stop the reminders of the others.
func TestReminderSkipsBrokenAudience(t *testing.T) {
	f := setupLunch(t)
	f.register(t, key(1), "Anna", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "kein"}})
	p := f.env.Do("POST", "/api/v1/internal/holiday/periods", map[string]any{"kennung": "aaa", "bezeichnung": "Ostern",
		"anmeldung_von": now.Add(-time.Hour), "anmeldung_bis": now.Add(240 * time.Hour)}, &f.lead).Expect(t, 201).JSON(t)
	pid := p["id"].(string)
	ops := f.env.Login("betrieb", care.RoleOps)
	f.env.Do("PUT", "/api/v1/internal/ops/retention/holiday_bookings", map[string]any{"tage": 90, "beschlossen_am": "2027-01-10"}, &ops).Expect(t, 204)
	f.env.Do("PUT", "/api/v1/internal/holiday/periods/"+pid+"/days", []map[string]any{{"datum": "2027-03-29", "kapazitaet": 5}}, &f.lead).Expect(t, 200)
	f.env.Do("POST", "/api/v1/internal/holiday/periods/"+pid+"/status", map[string]string{"status": "offen"}, &f.lead).Expect(t, 200)
	day := f.env.Do("GET", "/api/v1/internal/holiday/periods/"+pid, nil, &f.lead).Expect(t, 200).JSON(t)["tage"].([]any)[0].(map[string]any)["id"].(string)
	// School years run first, so the broken one is the school year.
	f.env.Do("PATCH", "/api/v1/internal/lunch/school-years/"+f.year, map[string]any{"erinnerung": map[string]any{"zielgruppe": "ferientag:" + day, "tage_vorher": 3}}, &f.lead).Expect(t, 200)
	f.env.Do("PATCH", "/api/v1/internal/holiday/periods/"+pid, map[string]any{"erinnerung": map[string]any{"zielgruppe": "mittag:" + f.year, "tage_vorher": 3}}, &f.lead).Expect(t, 200)
	f.env.Do("PUT", "/api/v1/internal/holiday/periods/"+pid+"/days", []map[string]any{}, &f.lead).Expect(t, 200) // the audience day is gone
	f.env.Now = now.Add(8 * 24 * time.Hour)
	f.lead = f.env.Login("leitung", lead)
	if err := care.SendReminders(f.env.S, clock.Today(f.env.Clock())); err == nil {
		t.Fatal("broken audience not reported")
	}
	h := f.env.Do("GET", "/api/v1/internal/holiday/periods/"+pid, nil, &f.lead).Expect(t, 200).JSON(t)
	if h["erinnerung"].(map[string]any)["gesendet_fuer"] == "" {
		t.Fatal("holiday reminder blocked", h["erinnerung"])
	}
}

// On a closing day the day list is empty and the kitchen orders nothing.
func TestClosedDay(t *testing.T) {
	f := setupLunch(t)
	f.register(t, key(1), "Anna", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "vegetarisch"}, "we": {"ende": "14:00", "essen": "vegetarisch"}})
	f.env.Do("PATCH", "/api/v1/internal/lunch/school-years/"+f.year, map[string]any{"schliesstage": []string{"2027-02-30"}}, &f.lead).Expect(t, 422)
	y := f.env.Do("PATCH", "/api/v1/internal/lunch/school-years/"+f.year, map[string]any{"schliesstage": []string{"2027-03-03", "2027-03-03"}}, &f.lead).Expect(t, 200).JSON(t)
	if len(y["schliesstage"].([]any)) != 1 {
		t.Fatal(y["schliesstage"])
	}
	day := f.env.Do("GET", "/api/v1/internal/lunch/day-list?schuljahr="+f.year+"&datum=2027-03-03", nil, &f.team).Expect(t, 200).JSON(t)
	if len(day["teilnehmer"].([]any)) != 0 || day["essen"].(map[string]any)["geschlossen"] != true {
		t.Fatal(day)
	}
	week := f.env.Do("GET", "/api/v1/internal/lunch/meals?schuljahr="+f.year+"&woche=2027-03-01", nil, &f.team).Expect(t, 200).JSON(t)
	days := week["tage"].([]any)
	if days[0].(map[string]any)["gesamt"].(float64) != 1 || days[2].(map[string]any)["gesamt"].(float64) != 0 {
		t.Fatal(days)
	}
}

// WEB-02: after the deadline an old link from a mail creates no registration, and the page says so.
func TestLunchOldLinkAfterDeadline(t *testing.T) {
	f := setupLunch(t)
	f.env.Now = now.Add(241 * time.Hour)
	y := f.env.Do("GET", "/api/v1/mittag/2026-27", nil, nil).Expect(t, 200).JSON(t)
	if y["offen"] != false {
		t.Fatal(y["offen"])
	}
	r := f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", registration(key(1), "Anna", map[string]map[string]string{"mo": {"ende": "14:00", "essen": "kein"}}), nil).Expect(t, 409).JSON(t)
	if r["fehler"] != "geschlossen" {
		t.Fatal(r)
	}
	if n, _ := f.env.App.CountRecords("lunch_registrations"); n != 0 {
		t.Fatal("stored", n)
	}
}

func TestLunchTariffs(t *testing.T) {
	f := setupLunch(t)
	ops := f.env.Login("betrieb", care.RoleOps)
	f.env.Do("PATCH", "/api/v1/internal/lunch/school-years/"+f.year, map[string]any{"hausaufgaben_tage": []string{"o "}}, &f.lead).Expect(t, 422)
	f.env.Do("PATCH", "/api/v1/internal/lunch/school-years/"+f.year, map[string]any{"hausaufgaben_tage": []string{"mo", "mo"}}, &f.lead).Expect(t, 200)
	pricing := map[string]any{"kurz_bis": "14:00", "aufpreis_nichtmitglied_cent": 200, "essen_je_tag_cent": 2500,
		"tarife": []map[string]any{{"name": "Mini", "tage": 3, "lange_tage": 0, "preis_cent": 5000}, {"name": "Flex", "tage": 2, "lange_tage": 2, "preis_cent": 8000}}}
	// Only the operations group sets prices.
	f.env.Do("PUT", "/api/v1/internal/lunch/school-years/"+f.year+"/pricing", pricing, &f.lead).Expect(t, 403)
	f.env.Do("PUT", "/api/v1/internal/lunch/school-years/"+f.year+"/pricing", pricing, &ops).Expect(t, 200)

	pub := f.env.Do("GET", "/api/v1/mittag/2026-27", nil, nil).Expect(t, 200).JSON(t)
	if len(pub["preise"].(map[string]any)["tarife"].([]any)) != 2 {
		t.Fatal(pub["preise"])
	}
	body := func(k string, member any, plan map[string]any) map[string]any {
		b := registration(k, "Anna", nil)
		b["wochenplan"], b["mitglied"] = plan, member
		return b
	}
	long := map[string]any{"mo": map[string]any{"ende": "16:00", "essen": "vegetarisch", "hausaufgaben": true}}
	// The member answer is required once tariffs exist.
	r := f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", body(key(1), nil, long), nil).Expect(t, 422).JSON(t)
	if r["felder"].(map[string]any)["mitglied"] != "pflicht" {
		t.Fatal(r)
	}
	// Homework only on a homework weekday with a long day.
	short := map[string]any{"mo": map[string]any{"ende": "14:00", "essen": "kein", "hausaufgaben": true}}
	r = f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", body(key(2), true, short), nil).Expect(t, 422).JSON(t)
	if r["felder"].(map[string]any)["wochenplan.mo.hausaufgaben"] != "nicht_moeglich" {
		t.Fatal(r)
	}
	// Four days do not fit any tariff.
	four := map[string]any{}
	for _, wd := range []string{"mo", "tu", "we", "th"} {
		four[wd] = map[string]any{"ende": "14:00", "essen": "kein"}
	}
	r = f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", body(key(3), true, four), nil).Expect(t, 422).JSON(t)
	if r["felder"].(map[string]any)["wochenplan"] != "kein_tarif" {
		t.Fatal(r)
	}

	id := f.env.Do("POST", "/api/v1/mittag/2026-27/anmeldungen", body(key(4), false, long), nil).Expect(t, 201).JSON(t)["id"].(string)
	reg := f.env.Do("GET", "/api/v1/internal/lunch/registrations/"+id, nil, &f.team).Expect(t, 200).JSON(t)
	plan := reg["plaene"].([]any)[0].(map[string]any)
	q := plan["tarif"].(map[string]any)
	if reg["mitglied"] != "nein" || q["name"] != "Flex" || q["tarif_cent"].(float64) != 8200 || q["essen_cent"].(float64) != 2500 || q["gesamt_cent"].(float64) != 10700 {
		t.Fatal(reg)
	}
	if plan["wochenplan"].(map[string]any)["mo"].(map[string]any)["hausaufgaben"] != true {
		t.Fatal(plan)
	}
	// A later price change keeps the stored tariff.
	pricing["tarife"].([]map[string]any)[1]["preis_cent"] = 9000
	f.env.Do("PUT", "/api/v1/internal/lunch/school-years/"+f.year+"/pricing", pricing, &ops).Expect(t, 200)
	reg = f.env.Do("GET", "/api/v1/internal/lunch/registrations/"+id, nil, &f.team).Expect(t, 200).JSON(t)
	if reg["plaene"].([]any)[0].(map[string]any)["tarif"].(map[string]any)["tarif_cent"].(float64) != 8200 {
		t.Fatal("stored tariff changed")
	}
}
