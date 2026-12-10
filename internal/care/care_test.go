package care_test

import (
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pocketbase/dbx"

	"github.com/thatscalaguy/foerderverein/internal/care"
	"github.com/thatscalaguy/foerderverein/internal/platform/testutil"
)

// Monday 2027-03-01, 10:00 Berlin.
var now = time.Date(2027, 3, 1, 9, 0, 0, 0, time.UTC)

const (
	lead = "betreuung-leitung"
	team = "betreuung-team"
)

type fixture struct {
	env    *testutil.Env
	lead   testutil.Session
	team   testutil.Session
	period string
	days   []string // ids
	dates  []string
}

func setup(t *testing.T, capacity ...int) *fixture {
	t.Helper()
	env := testutil.New(t, care.Definition(), now)
	return setupOn(t, env, capacity...)
}

func setupOn(t *testing.T, env *testutil.Env, capacity ...int) *fixture {
	f := &fixture{env: env, lead: env.Login("leitung", lead), team: env.Login("team", team)}
	ops := env.Login("betrieb", care.RoleOps)
	env.Do("PUT", "/api/v1/internal/ops/retention/holiday_bookings", map[string]any{"tage": 90, "beschlossen_am": "2027-01-10"}, &ops).Expect(t, 204)
	p := env.Do("POST", "/api/v1/internal/holiday/periods", map[string]any{
		"kennung": "ostern-2027", "bezeichnung": "Ostern 2027", "zeiten": []string{"12:00", "14:00"},
		"anmeldung_von": now.Add(-time.Hour), "anmeldung_bis": now.Add(48 * time.Hour),
	}, &f.lead).Expect(t, 201).JSON(t)
	f.period = p["id"].(string)
	var specs []map[string]any
	for i, c := range capacity {
		specs = append(specs, map[string]any{"datum": fmt.Sprintf("2027-03-%02d", 29+i), "kapazitaet": c})
	}
	got := env.Do("PUT", "/api/v1/internal/holiday/periods/"+f.period+"/days", specs, &f.lead).Expect(t, 200).JSON(t)
	for _, d := range got["tage"].([]any) {
		f.days = append(f.days, d.(map[string]any)["id"].(string))
		f.dates = append(f.dates, d.(map[string]any)["datum"].(string))
	}
	env.Do("POST", "/api/v1/internal/holiday/periods/"+f.period+"/status", map[string]string{"status": "offen"}, &f.lead).Expect(t, 200)
	return f
}

func booking(key, child string, days []string, end string) map[string]any {
	var choices []map[string]string
	for _, d := range days {
		choices = append(choices, map[string]string{"tag": d, "ende": end})
	}
	return map[string]any{
		"vorgang":  key,
		"kind":     map[string]string{"vorname": child, "nachname": "Beispiel", "klasse": "2b"},
		"kontakte": []map[string]string{{"name": "Erika Beispiel", "telefon": "0151 0000000", "email": "erika@example.org"}},
		"tage":     choices, "bemerkung": "", "datenschutz_fassung": 0,
	}
}

func key(i int) string { return fmt.Sprintf("vorgang-%04d-abcdefghijk", i) }

func (f *fixture) free(t *testing.T) []float64 {
	var out []float64
	for _, d := range f.env.Do("GET", "/api/v1/ferien/ostern-2027/tage", nil, nil).Expect(t, 200).List(t) {
		out = append(out, d["frei"].(float64))
	}
	return out
}

func TestFiftyConcurrentRequestsForOnePlace(t *testing.T) {
	f := setup(t, 1)
	var wg sync.WaitGroup
	statuses := make([]int, 50)
	for i := range 50 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			end := []string{"12:00", "14:00"}[i%2] // different end times do not create places
			statuses[i] = f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(i), fmt.Sprintf("Kind%d", i), f.days, end), nil).Status
		}()
	}
	wg.Wait()
	ok, conflict := 0, 0
	for _, s := range statuses {
		switch s {
		case 201:
			ok++
		case 409:
			conflict++
		default:
			t.Fatalf("unexpected status %d", s)
		}
	}
	if ok != 1 || conflict != 49 {
		t.Fatalf("ok %d conflict %d", ok, conflict)
	}
	if got := f.free(t); got[0] != 0 {
		t.Fatalf("free %v", got)
	}
	list := f.env.Do("GET", "/api/v1/internal/holiday/day-list?tag="+f.days[0], nil, &f.team).Expect(t, 200).JSON(t)
	if len(list["teilnehmer"].([]any)) != 1 {
		t.Fatal("day list does not match")
	}
}

func TestConcurrentMultiDayAndRestart(t *testing.T) {
	f := setup(t, 1, 3)
	var wg sync.WaitGroup
	for i := range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(i), "Kind", f.days, "12:00"), nil)
		}()
	}
	wg.Wait()
	// Only one booking gets both days. The second day keeps two free places: no partial booking.
	if got := f.free(t); got[0] != 0 || got[1] != 2 {
		t.Fatalf("free %v", got)
	}
	n, _ := f.env.App.CountRecords("holiday_bookings")
	if n != 1 {
		t.Fatalf("bookings %d", n)
	}
	// Restart on the same data directory: same state.
	dir := f.env.Dir()
	_ = f.env.App.ResetBootstrapState()
	env2 := testutil.Open(t, care.Definition(), now, dir)
	resp := env2.Do("GET", "/api/v1/ferien/ostern-2027/tage", nil, nil).Expect(t, 200).List(t)
	if resp[0]["frei"].(float64) != 0 || resp[1]["frei"].(float64) != 2 {
		t.Fatalf("after restart %v", resp)
	}
}

func TestFullDayRejectsWholeRequest(t *testing.T) {
	f := setup(t, 1, 5)
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(1), "A", f.days[:1], "12:00"), nil).Expect(t, 201)
	r := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(2), "B", f.days, "14:00"), nil).Expect(t, 409).JSON(t)
	if r["fehler"] != "ausgebucht" || len(r["tage"].([]any)) != 1 || r["verfuegbarkeit"] == nil {
		t.Fatal(r)
	}
	if got := f.free(t); got[1] != 5 {
		t.Fatalf("Tuesday booked partially: %v", got)
	}
	if f.env.Mail.Count() != 0 {
		t.Fatal("mail sent directly")
	}
	if n, _ := f.env.App.CountRecords("outbox"); n != 1 {
		t.Fatalf("outbox jobs %d", n)
	}
}

func TestRepeatedSubmitAndConflict(t *testing.T) {
	f := setup(t, 3)
	b := booking(key(1), "A", f.days, "12:00")
	first := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", b, nil).Expect(t, 201).JSON(t)
	again := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", b, nil).Expect(t, 201).JSON(t)
	if first["buchungsnummer"] != again["buchungsnummer"] {
		t.Fatal("different result for the same request")
	}
	if got := f.free(t); got[0] != 2 {
		t.Fatalf("double booked: %v", got)
	}
	b["bemerkung"] = "anders"
	if r := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", b, nil).Expect(t, 409).JSON(t); r["fehler"] != "konflikt" {
		t.Fatal(r)
	}
}

func TestValidationAndWindow(t *testing.T) {
	f := setup(t, 3)
	b := booking(key(1), "", f.days, "13:00")
	r := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", b, nil).Expect(t, 422).JSON(t)
	if r["felder"].(map[string]any)["kind.vorname"] != "pflicht" {
		t.Fatal(r)
	}
	b = booking(key(2), "A", f.days, "13:00")
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", b, nil).Expect(t, 422)
	b = booking(key(3), "A", f.days, "12:00")
	b["webseite"] = "http://spam"
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", b, nil).Expect(t, 422)
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", []byte(`{"unbekannt":1}`), nil).Expect(t, 422)

	// After the deadline an old link cannot book; staff can still enter bookings.
	f.env.Now = now.Add(72 * time.Hour)
	tm := f.env.Login("team2", team)
	r = f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(4), "A", f.days, "12:00"), nil).Expect(t, 409).JSON(t)
	if r["fehler"] != "geschlossen" {
		t.Fatal(r)
	}
	f.env.Do("POST", "/api/v1/internal/holiday/periods/"+f.period+"/bookings", booking(key(5), "A", f.days, "12:00"), &tm).Expect(t, 201)
}

func TestOriginAndRateLimit(t *testing.T) {
	f := setup(t, 100)
	req := testutil.Request("POST", "/api/v1/ferien/ostern-2027/buchungen")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "https://boese.example")
	if r := f.env.Raw(req); r.Status != 403 {
		t.Fatalf("foreign origin %d", r.Status)
	}
	f.env.S.Guard.PerSender.Max = 11
	for i := range 11 {
		f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(i), "A", f.days, "12:00"), nil).Expect(t, 201)
	}
	r := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(12), "A", f.days, "12:00"), nil).Expect(t, 429).JSON(t)
	if r["fehler"] != "zu_viele_anfragen" {
		t.Fatal(r)
	}
	// More than 10 bookings in 10 minutes notify the lead once. Confirmations to one address stop at 5 a day.
	n, _ := f.env.App.CountRecords("outbox")
	if n != 6 {
		t.Fatalf("outbox %d (5 confirmations + 1 notice expected)", n)
	}
}

func TestCancelMoveCapacity(t *testing.T) {
	f := setup(t, 1, 1)
	a := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(1), "A", f.days[:1], "12:00"), nil).Expect(t, 201)
	_ = a
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(2), "B", f.days[1:], "12:00"), nil).Expect(t, 201)
	list := f.env.Do("GET", "/api/v1/internal/holiday/periods/"+f.period+"/bookings?kind=a", nil, &f.team).Expect(t, 200).List(t)
	if len(list) != 1 {
		t.Fatal(list)
	}
	id := list[0]["id"].(string)

	// Move to a full day leaves everything unchanged.
	f.env.Do("POST", "/api/v1/internal/holiday/bookings/"+id+"/move", map[string]string{"von": f.days[0], "nach": f.days[1]}, &f.team).Expect(t, 409)
	if got := f.free(t); got[0] != 0 || got[1] != 0 {
		t.Fatal(got)
	}
	// Capacity cannot fall below occupancy.
	f.env.Do("PATCH", "/api/v1/internal/holiday/days/"+f.days[0], map[string]int{"kapazitaet": 0}, &f.lead).Expect(t, 409)
	f.env.Do("PATCH", "/api/v1/internal/holiday/days/"+f.days[0], map[string]int{"kapazitaet": 2}, &f.team).Expect(t, 403)

	// Cancel twice frees exactly one place.
	r := f.env.Do("POST", "/api/v1/internal/holiday/bookings/"+id+"/cancel", map[string]any{"tage": []string{f.days[0]}}, &f.team).Expect(t, 200).JSON(t)
	r2 := f.env.Do("POST", "/api/v1/internal/holiday/bookings/"+id+"/cancel", map[string]any{"tage": []string{f.days[0]}}, &f.team).Expect(t, 200).JSON(t)
	if r["storniert"].(float64) != 1 || r2["storniert"].(float64) != 0 {
		t.Fatal(r, r2)
	}
	if got := f.free(t); got[0] != 1 {
		t.Fatal(got)
	}
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(3), "C", f.days[:1], "12:00"), nil).Expect(t, 201)
}

func TestWaitlist(t *testing.T) {
	f := setup(t, 1)
	f.env.Do("PATCH", "/api/v1/internal/holiday/periods/"+f.period, map[string]any{"warteliste": true}, &f.lead).Expect(t, 200)
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(1), "A", f.days, "12:00"), nil).Expect(t, 201)
	b := booking(key(2), "B", f.days, "12:00")
	b["warteliste"] = true
	r := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", b, nil).Expect(t, 201).JSON(t)
	if days, _ := r["tage"].([]any); len(days) != 0 || len(r["warteliste"].([]any)) != 1 {
		t.Fatal(r)
	}
	if got := f.free(t); got[0] != 0 {
		t.Fatal("waitlist counted as booked", got)
	}
	list := f.env.Do("GET", "/api/v1/internal/holiday/periods/"+f.period+"/bookings", nil, &f.team).Expect(t, 200).List(t)
	var first, waiting string
	for _, b := range list {
		pl := b["plaetze"].([]any)[0].(map[string]any)
		if pl["status"] == "warteliste" {
			waiting = pl["id"].(string)
		} else {
			first = b["id"].(string)
		}
	}
	f.env.Do("POST", "/api/v1/internal/holiday/places/"+waiting+"/promote", nil, &f.team).Expect(t, 409)
	f.env.Do("POST", "/api/v1/internal/holiday/bookings/"+first+"/cancel", map[string]any{}, &f.team).Expect(t, 200)
	f.env.Do("POST", "/api/v1/internal/holiday/places/"+waiting+"/promote", nil, &f.team).Expect(t, 204)
	if got := f.free(t); got[0] != 0 {
		t.Fatal(got)
	}
}

func TestDoubleBookingMarkedAndBulkCancel(t *testing.T) {
	f := setup(t, 5)
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(1), "Mia", f.days, "12:00"), nil).Expect(t, 201)
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(2), "mia", f.days, "14:00"), nil).Expect(t, 201)
	list := f.env.Do("GET", "/api/v1/internal/holiday/periods/"+f.period+"/bookings", nil, &f.team).Expect(t, 200).List(t)
	ids := []string{}
	for _, b := range list {
		if b["moegliche_doppelbuchung"] != true {
			t.Fatal("not marked", b)
		}
		ids = append(ids, b["id"].(string))
	}
	f.env.Do("POST", "/api/v1/internal/holiday/bulk-cancel", map[string]any{"buchungen": ids}, &f.team).Expect(t, 403)
	f.env.Do("POST", "/api/v1/internal/holiday/bulk-cancel", map[string]any{"buchungen": ids}, &f.lead).Expect(t, 200)
	if got := f.free(t); got[0] != 5 {
		t.Fatal(got)
	}
}

func TestExportsAndRoles(t *testing.T) {
	f := setup(t, 2)
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(1), "A", f.days, "12:00"), nil).Expect(t, 201)
	r := f.env.Do("GET", "/api/v1/internal/holiday/export/day-list.xlsx?tag="+f.days[0], nil, &f.team).Expect(t, 200)
	if !strings.Contains(r.Header.Get("Content-Disposition"), "attachment") {
		t.Fatal(r.Header)
	}
	f.env.Do("GET", "/api/v1/internal/holiday/export/bookings.xlsx?zeitraum="+f.period, nil, &f.team).Expect(t, 403)
	f.env.Do("GET", "/api/v1/internal/holiday/export/bookings.xlsx?zeitraum="+f.period, nil, &f.lead).Expect(t, 200)
	// Archive: the team no longer sees the period.
	f.env.Do("POST", "/api/v1/internal/holiday/periods/"+f.period+"/status", map[string]string{"status": "geschlossen"}, &f.lead).Expect(t, 200)
	// Archiving waits until the last day is over.
	f.env.Do("POST", "/api/v1/internal/holiday/periods/"+f.period+"/status", map[string]string{"status": "archiviert"}, &f.lead).Expect(t, 409)
	last, _ := time.Parse("2006-01-02", f.dates[len(f.dates)-1])
	f.env.Now = last.Add(36 * time.Hour)
	f.lead, f.team = f.env.Login("leitung", lead), f.env.Login("team", team)
	f.env.Do("POST", "/api/v1/internal/holiday/periods/"+f.period+"/status", map[string]string{"status": "archiviert"}, &f.lead).Expect(t, 200)
	f.env.Do("GET", "/api/v1/internal/holiday/periods/"+f.period, nil, &f.team).Expect(t, 404)
	f.env.Do("GET", "/api/v1/internal/holiday/periods/"+f.period, nil, &f.lead).Expect(t, 200)
	f.env.Do("GET", "/api/v1/ferien/ostern-2027/tage", nil, nil).Expect(t, 404)
}

func TestOpeningNeedsRetentionPeriod(t *testing.T) {
	env := testutil.New(t, care.Definition(), now)
	l := env.Login("leitung", lead)
	p := env.Do("POST", "/api/v1/internal/holiday/periods", map[string]any{"kennung": "sommer", "bezeichnung": "Sommer"}, &l).Expect(t, 201).JSON(t)
	env.Do("POST", "/api/v1/internal/holiday/periods/"+p["id"].(string)+"/status", map[string]string{"status": "offen"}, &l).Expect(t, 409)
}

func TestHolidayMailing(t *testing.T) {
	f := setup(t, 5, 5)
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(1), "A", f.days[:1], "12:00"), nil).Expect(t, 201)
	b := booking(key(2), "B", f.days[1:], "12:00")
	b["kontakte"] = []map[string]string{{"name": "X", "telefon": "1", "email": "x@example.org"}}
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", b, nil).Expect(t, 201)
	r := f.env.Do("GET", "/api/v1/internal/mailings/recipients?zielgruppe=ferientag:"+f.days[0], nil, &f.lead).Expect(t, 200).JSON(t)
	if r["anzahl"].(float64) != 1 {
		t.Fatal(r)
	}
	r = f.env.Do("GET", "/api/v1/internal/mailings/recipients?zielgruppe=ferien:"+f.period, nil, &f.lead).Expect(t, 200).JSON(t)
	if r["anzahl"].(float64) != 2 {
		t.Fatal(r)
	}
}

// The UI reads lists without null checks: a new period and an empty booking list must be [] not null.
func TestNewPeriodAndSchoolYearReturnEmptyLists(t *testing.T) {
	env := testutil.New(t, care.Definition(), now)
	l := env.Login("leitung", lead)
	p := env.Do("POST", "/api/v1/internal/holiday/periods", map[string]any{"kennung": "neu-2027", "bezeichnung": "Neu"}, &l).Expect(t, 201).JSON(t)
	got := string(env.Do("GET", "/api/v1/internal/holiday/periods/neu-2027", nil, &l).Expect(t, 200).Body)
	if !strings.Contains(got, `"zeiten":[]`) || !strings.Contains(got, `"tage":[]`) {
		t.Fatalf("period: %s", got)
	}
	if b := string(env.Do("GET", "/api/v1/internal/holiday/periods/"+p["id"].(string)+"/bookings", nil, &l).Expect(t, 200).Body); b != "[]" {
		t.Fatalf("bookings: %s", b)
	}
	env.Do("POST", "/api/v1/internal/lunch/school-years", map[string]any{"kennung": "2027-28", "bezeichnung": "SJ", "beginn": "2027-09-14", "ende": "2028-07-30"}, &l).Expect(t, 201)
	y := string(env.Do("GET", "/api/v1/internal/lunch/school-years/2027-28", nil, &l).Expect(t, 200).Body)
	if !strings.Contains(y, `"essenstage":[]`) || !strings.Contains(y, `"zeiten_je_tag":{}`) {
		t.Fatalf("school year: %s", y)
	}
}

// With confirmation by link, a form booking holds its places; only the mailed link makes it final,
// and an unconfirmed booking frees its places after the hold time.
func TestConfirmByLink(t *testing.T) {
	f := setup(t, 1, 1)
	f.env.Do("PATCH", "/api/v1/internal/holiday/periods/"+f.period, map[string]any{"bestaetigung_per_link": true, "haltezeit_stunden": 0}, &f.lead).Expect(t, 422)
	f.env.Do("PATCH", "/api/v1/internal/holiday/periods/"+f.period, map[string]any{"bestaetigung_per_link": true, "haltezeit_stunden": 24}, &f.lead).Expect(t, 200)
	if _, err := f.env.S.Outbox.Run(f.env.App); err != nil {
		t.Fatal(err)
	}
	mailToken := func() string {
		if _, err := f.env.S.Outbox.Run(f.env.App); err != nil {
			t.Fatal(err)
		}
		m := f.env.Mail.Sent[len(f.env.Mail.Sent)-1]
		_, tok, ok := strings.Cut(m.Text, "/ferien/bestaetigen#")
		if !ok {
			t.Fatal(m.Text)
		}
		return strings.Fields(tok)[0]
	}

	r := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(1), "Anna", f.days[:1], "12:00"), nil).Expect(t, 201).JSON(t)
	if r["vorlaeufig"] != true || r["bestaetigen_bis"] == nil {
		t.Fatal(r)
	}
	tok := mailToken()
	// Only the hash stays: the sent outbox row no longer holds the link.
	if n, _ := f.env.App.CountRecords("outbox", dbx.NewExp("data LIKE {:t}", dbx.Params{"t": "%" + tok + "%"})); n != 0 {
		t.Fatal("token kept in outbox")
	}
	if strings.Contains(string(f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(1), "Anna", f.days[:1], "12:00"), nil).Body), tok) {
		t.Fatal("token in response")
	}
	// The held place counts as occupied.
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(2), "Ben", f.days[:1], "12:00"), nil).Expect(t, 409)
	f.env.Do("POST", "/api/v1/ferien/bestaetigung", map[string]string{"token": tok + "x"}, nil).Expect(t, 404)
	c := f.env.Do("POST", "/api/v1/ferien/bestaetigung", map[string]string{"token": tok}, nil).Expect(t, 200).JSON(t)
	if c["vorlaeufig"] == true || len(c["tage"].([]any)) != 1 {
		t.Fatal(c)
	}
	f.env.Do("POST", "/api/v1/ferien/bestaetigung", map[string]string{"token": tok}, nil).Expect(t, 200) // second click

	// Staff entries need no link.
	s := f.env.Do("POST", "/api/v1/internal/holiday/periods/"+f.period+"/bookings", booking(key(3), "Cem", f.days[1:], "12:00"), &f.team).Expect(t, 201).JSON(t)
	if s["vorlaeufig"] == true {
		t.Fatal(s)
	}
	f.env.Do("POST", "/api/v1/internal/holiday/bookings/"+s["id"].(string)+"/cancel", map[string]any{"tage": f.days[1:]}, &f.team)

	// Not confirmed in time: the place is free again, and the old link no longer works.
	f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(4), "Dora", f.days[1:], "12:00"), nil).Expect(t, 201)
	tok2 := mailToken()
	if got := f.free(t); got[1] != 0 {
		t.Fatal(got)
	}
	d := care.DomainOf(f.env.S)
	f.env.Now = now.Add(23 * time.Hour)
	if n, _ := d.Holiday.ExpireUnconfirmed(f.env.App); n != 0 {
		t.Fatal("expired too early")
	}
	f.env.Now = now.Add(25 * time.Hour)
	// A confirmation that lands after the job read its list wins: Expire checks the booking again.
	lb, err := f.env.App.FindFirstRecordByFilter("holiday_bookings", "confirm_hash != '' && confirmed_at = ''")
	if err != nil {
		t.Fatal(err)
	}
	lb.Set("confirmed_at", f.env.Now)
	if err := f.env.App.Save(lb); err != nil {
		t.Fatal(err)
	}
	if done, err := d.Holiday.Expire(f.env.App, lb.Id); done || err != nil {
		t.Fatal("expired a confirmed booking", err)
	}
	lb.Set("confirmed_at", "")
	if err := f.env.App.Save(lb); err != nil {
		t.Fatal(err)
	}
	f.env.Do("POST", "/api/v1/ferien/bestaetigung", map[string]string{"token": tok2}, nil).Expect(t, 409)
	if n, err := d.Holiday.ExpireUnconfirmed(f.env.App); n != 1 || err != nil {
		t.Fatal(n, err)
	}
	if n, _ := d.Holiday.ExpireUnconfirmed(f.env.App); n != 0 {
		t.Fatal("expired twice")
	}
	if got := f.free(t); got[1] != 1 {
		t.Fatal(got)
	}
	f.env.Do("POST", "/api/v1/ferien/bestaetigung", map[string]string{"token": tok2}, nil).Expect(t, 404)
}

// With confirmation by link the link mail cannot be skipped, so an address over the daily
// limit of confirmations gets no booking and no held place.
func TestConfirmByLinkRespectsAddressLimit(t *testing.T) {
	f := setup(t, 20)
	f.env.Do("PATCH", "/api/v1/internal/holiday/periods/"+f.period, map[string]any{"bestaetigung_per_link": true}, &f.lead).Expect(t, 200)
	for i := range 5 {
		f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(i), fmt.Sprintf("K%d", i), f.days, "12:00"), nil).Expect(t, 201)
	}
	r := f.env.Do("POST", "/api/v1/ferien/ostern-2027/buchungen", booking(key(9), "K9", f.days, "12:00"), nil).Expect(t, 429).JSON(t)
	if r["fehler"] != "zu_viele_anfragen" {
		t.Fatal(r)
	}
	if got := f.free(t); got[0] != 15 {
		t.Fatal(got)
	}
}

// The test-period command opens a period that takes a booking from the public form (WEB-01 test period).
func TestTestPeriod(t *testing.T) {
	env := testutil.New(t, care.Definition(), now)
	p, err := care.CreateTestPeriod(env.App, now, 3, 2)
	if err != nil {
		t.Fatal(err)
	}
	days := env.Do("GET", "/api/v1/ferien/"+p.GetString("slug")+"/tage", nil, nil).Expect(t, 200).List(t)
	if len(days) != 3 {
		t.Fatal(days)
	}
	env.Do("POST", "/api/v1/ferien/"+p.GetString("slug")+"/buchungen", booking(key(1), "Anna", []string{days[0]["id"].(string)}, "12:00"), nil).Expect(t, 201)
}

// Receipt mails repeat no child or bank data (C10): templates may only use these fields.
func TestTemplatesHoldNoChildOrBankData(t *testing.T) {
	allowed := map[string]bool{"contact": true, "count": true, "days": true, "number": true, "period": true, "secret_link": true, "until": true, "waitlist": true, "subject": true, "body": true, "from": true, "to": true, "year": true, "start": true}
	for name, tpl := range care.Definition().Templates {
		for _, part := range strings.Split(tpl.Subject+tpl.Body, "{{")[1:] {
			field, _, _ := strings.Cut(part, "}}")
			field = strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(field), "if "), ".")
			if field != "end" && !allowed[field] {
				t.Errorf("template %s uses %q", name, field)
			}
		}
	}
}
