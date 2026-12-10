package surveys_test

import (
	"strings"
	"testing"
	"time"

	"github.com/thatscalaguy/foerderverein/internal/platform/testutil"
	"github.com/thatscalaguy/foerderverein/internal/surveys"
)

var now = time.Date(2027, 3, 3, 9, 0, 0, 0, time.UTC)

const key1 = "vorgang-0001-abcdefghijk"

func fields() []map[string]any {
	return []map[string]any{
		{"art": "auswahl", "beschriftung": "Welcher Termin?", "pflicht": true, "werte": []string{"Samstag", "Sonntag"}},
		{"art": "mehrfach", "beschriftung": "Wobei helfen Sie?", "werte": []string{"Kuchen", "Aufbau", "Kasse"}},
		{"art": "janein", "beschriftung": "Kommen Sie?", "pflicht": true},
		{"art": "zahl", "beschriftung": "Wie viele Personen?"},
		{"art": "text", "beschriftung": "Anmerkung"},
	}
}

func setup(t *testing.T) (*testutil.Env, testutil.Session, string) {
	env := testutil.New(t, surveys.Definition(), now)
	ed := env.Login("pflege", surveys.RoleEditor)
	r := env.Do("POST", "/api/v1/internal/surveys", map[string]any{"kennung": "sommerfest", "titel": "Sommerfest", "felder": fields(),
		"frist": now.Add(48 * time.Hour).Format(time.RFC3339)}, &ed).Expect(t, 201).JSON(t)
	return env, ed, r["id"].(string)
}

func answer(k string, version int, values ...any) map[string]any {
	return map[string]any{"vorgang": k, "fassung": version, "werte": values, "datenschutz_fassung": 0}
}

func TestSurveyFlow(t *testing.T) {
	env, ed, id := setup(t)
	other := env.Login("x", "betreuung-leitung")
	env.Do("GET", "/api/v1/internal/surveys", nil, &other).Expect(t, 403)

	// Drafts are not public. Opening needs a deletion period.
	env.Do("GET", "/api/v1/abfragen/sommerfest", nil, nil).Expect(t, 404)
	env.Do("POST", "/api/v1/internal/surveys/"+id+"/status", map[string]string{"status": "offen"}, &ed).Expect(t, 409)
	ops := env.Login("betrieb", surveys.RoleOps)
	env.Do("PUT", "/api/v1/internal/ops/retention/surveys", map[string]any{"tage": 90, "beschlossen_am": "2027-01-10"}, &ops).Expect(t, 204)
	env.Do("POST", "/api/v1/internal/surveys/"+id+"/status", map[string]string{"status": "offen"}, &ed).Expect(t, 200)

	pub := env.Do("GET", "/api/v1/abfragen/sommerfest", nil, nil).Expect(t, 200).JSON(t)
	if pub["offen"] != true || pub["id"] != nil || len(pub["felder"].([]any)) != 5 {
		t.Fatal(pub)
	}

	// Field checks.
	r := env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", answer(key1, 1, "Montag", []string{"Kuchen", "Tanz"}, nil, "drei", nil), nil).Expect(t, 422).JSON(t)
	errs := r["felder"].(map[string]any)
	for _, k := range []string{"werte.0", "werte.1", "werte.2", "werte.3"} {
		if errs[k] == nil {
			t.Fatal(k, errs)
		}
	}
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", map[string]any{"vorgang": key1, "fassung": 1, "werte": []any{"Samstag", nil, true, nil, nil}, "datenschutz_fassung": 0, "webseite": "x"}, nil).Expect(t, 422)

	ok := answer(key1, 1, "Samstag", []string{"Kasse", "Kuchen"}, true, 3, "Gern")
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", ok, nil).Expect(t, 201)
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", ok, nil).Expect(t, 201) // replay
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", answer(key1, 1, "Sonntag", nil, true, nil, nil), nil).Expect(t, 409)
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", answer("vorgang-0002-abcdefghijk", 1, "Sonntag", nil, false, 1, nil), nil).Expect(t, 201)

	// A changed question after answers gives a new version; old answers keep their fields.
	changed := fields()
	changed[0]["werte"] = []string{"Samstag", "Sonntag", "Montag"}
	d := env.Do("PATCH", "/api/v1/internal/surveys/"+id, map[string]any{"felder": changed}, &ed).Expect(t, 200).JSON(t)
	if d["fassung"].(float64) != 2 {
		t.Fatal(d)
	}
	env.Do("PATCH", "/api/v1/internal/surveys/"+id, map[string]any{"kennung": "neu"}, &ed).Expect(t, 409)
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", answer("vorgang-0003-abcdefghijk", 1, "Samstag", nil, true, nil, nil), nil).Expect(t, 409)
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", answer("vorgang-0003-abcdefghijk", 2, "Montag", nil, true, nil, nil), nil).Expect(t, 201)

	res := env.Do("GET", "/api/v1/internal/surveys/"+id+"/evaluation", nil, &ed).Expect(t, 200).JSON(t)
	vs := res["fassungen"].([]any)
	if len(vs) != 2 {
		t.Fatal(vs)
	}
	v1 := vs[1].(map[string]any)
	first := v1["ergebnisse"].([]any)[0].(map[string]any)
	if v1["antworten"].(float64) != 2 || first["zaehlung"].(map[string]any)["Samstag"].(float64) != 1 {
		t.Fatal(v1)
	}
	if avg := v1["ergebnisse"].([]any)[3].(map[string]any)["durchschnitt"].(float64); avg != 2 {
		t.Fatal(avg)
	}
	x := env.Do("GET", "/api/v1/internal/surveys/"+id+"/export.xlsx", nil, &ed).Expect(t, 200)
	if !strings.Contains(x.Header.Get("Content-Type"), "spreadsheet") {
		t.Fatal(x.Header)
	}

	// After the deadline the form is closed; the nightly run ends the survey and the period starts.
	env.Now = now.Add(49 * time.Hour)
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", answer("vorgang-0004-abcdefghijk", 2, "Montag", nil, true, nil, nil), nil).Expect(t, 409)
	ed = env.Login("pflege", surveys.RoleEditor)
	if err := surveys.CloseExpired(env.App, env.Now); err != nil {
		t.Fatal(err)
	}
	if st := env.Do("GET", "/api/v1/internal/surveys/"+id, nil, &ed).Expect(t, 200).JSON(t)["status"]; st != "geschlossen" {
		t.Fatal(st)
	}
	// Closed by the deadline: only a new deadline is allowed, then it opens again.
	env.Do("PATCH", "/api/v1/internal/surveys/"+id, map[string]any{"titel": "Neu"}, &ed).Expect(t, 409)
	env.Do("POST", "/api/v1/internal/surveys/"+id+"/status", map[string]string{"status": "offen"}, &ed).Expect(t, 409)
	env.Do("PATCH", "/api/v1/internal/surveys/"+id, map[string]any{"frist": env.Now.Add(time.Hour).Format(time.RFC3339)}, &ed).Expect(t, 200)
	env.Do("POST", "/api/v1/internal/surveys/"+id+"/status", map[string]string{"status": "offen"}, &ed).Expect(t, 200)
	env.Do("POST", "/api/v1/internal/surveys/"+id+"/status", map[string]string{"status": "geschlossen"}, &ed).Expect(t, 200)
	ops = env.Login("betrieb", surveys.RoleOps)
	env.Do("POST", "/api/v1/internal/ops/retention/surveys/release", nil, &ops).Expect(t, 204)
	env.Now = now.Add(80 * 24 * time.Hour)
	ed = env.Login("pflege", surveys.RoleEditor)
	if err := env.S.Retention.Run(env.App); err != nil {
		t.Fatal(err)
	}
	env.Do("GET", "/api/v1/internal/surveys/"+id, nil, &ed).Expect(t, 200)
	env.Now = now.Add(95 * 24 * time.Hour)
	ed = env.Login("pflege", surveys.RoleEditor)
	if err := env.S.Retention.Run(env.App); err != nil {
		t.Fatal(err)
	}
	env.Do("GET", "/api/v1/internal/surveys/"+id, nil, &ed).Expect(t, 404)
	if n, _ := env.App.CountRecords("answers"); n != 0 {
		t.Fatal("answers left", n)
	}
}

// Changing the questions of an open survey raises the version even before the first answer,
// so a form loaded before the change cannot be stored against the new questions.
func TestOpenSurveyChangeRaisesVersion(t *testing.T) {
	env, ed, id := setup(t)
	env.Do("PATCH", "/api/v1/internal/surveys/"+id, map[string]any{"felder": fields()[:4]}, &ed).Expect(t, 200) // draft: same version
	ops := env.Login("betrieb", surveys.RoleOps)
	env.Do("PUT", "/api/v1/internal/ops/retention/surveys", map[string]any{"tage": 90, "beschlossen_am": "2027-01-10"}, &ops).Expect(t, 204)
	env.Do("POST", "/api/v1/internal/surveys/"+id+"/status", map[string]string{"status": "offen"}, &ed).Expect(t, 200)
	changed := fields()[:4]
	changed[2]["beschriftung"] = "Kommen Sie am Sonntag?"
	d := env.Do("PATCH", "/api/v1/internal/surveys/"+id, map[string]any{"felder": changed}, &ed).Expect(t, 200).JSON(t)
	if d["fassung"].(float64) != 2 {
		t.Fatal(d["fassung"])
	}
	env.Do("POST", "/api/v1/abfragen/sommerfest/antworten", answer(key1, 1, "Samstag", nil, true, nil), nil).Expect(t, 409)
}
