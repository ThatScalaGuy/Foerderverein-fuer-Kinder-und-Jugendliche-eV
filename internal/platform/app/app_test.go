package app_test

import (
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/testutil"
)

type fixedAudience struct{}

func (fixedAudience) Check(core.App, string) error { return nil }
func (fixedAudience) Recipients(core.App, string) ([]string, error) {
	return []string{"a@x.test", "A@x.test ", "b@x.test"}, nil
}
func (fixedAudience) Describe(core.App, string) string   { return "alle" }
func (fixedAudience) List(core.App) ([][2]string, error) { return [][2]string{{"alle", "Alle"}}, nil }

func def() app.Definition {
	return app.Definition{
		Name: "fv-test", Roles: []string{"test-team", "test-leitung", "test-betrieb"},
		ContentRoles: []string{"test-leitung"}, OpsRoles: []string{"test-betrieb"},
		Templates: map[string]outbox.Template{"hallo": {Subject: "Hallo {{.name}}", Body: "Text"}},
		TextKeys:  []string{"datenschutz"},
		Audiences: func(*app.Service) outbox.Audiences { return fixedAudience{} },
		Routes: func(s *app.Service, r *router.Router[*core.RequestEvent], in *auth.Internal) {
			in.GET("/team", []string{"test-team"}, func(e *core.RequestEvent, p *access.Person) error {
				return e.JSON(200, map[string]string{"ok": p.Name})
			})
			in.POST("/team", []string{"test-team"}, func(e *core.RequestEvent, p *access.Person) error { return e.NoContent(204) })
		},
	}
}

var now = time.Date(2027, 3, 1, 10, 0, 0, 0, time.UTC)

func TestRolesAndCSRF(t *testing.T) {
	env := testutil.New(t, def(), now)
	env.Do("GET", "/api/v1/internal/team", nil, nil).Expect(t, 401)
	lead := env.Login("lead", "test-leitung")
	env.Do("GET", "/api/v1/internal/team", nil, &lead).Expect(t, 403)
	team := env.Login("team", "test-team")
	env.Do("GET", "/api/v1/internal/team", nil, &team).Expect(t, 200)
	env.Do("POST", "/api/v1/internal/team", map[string]any{}, &team).Expect(t, 204)

	bad := team
	bad.CSRF = "falsch"
	env.Do("POST", "/api/v1/internal/team", map[string]any{}, &bad).Expect(t, 403)

	// Ending sessions takes effect on the next request.
	ops := env.Login("ops", "test-betrieb")
	env.Do("POST", "/api/v1/internal/ops/end-sessions", map[string]string{"person": team.PersonID}, &ops).Expect(t, 200)
	env.Do("GET", "/api/v1/internal/team", nil, &team).Expect(t, 401)
}

// The page signs out with fetch and JSON; the answer names the next page.
func TestSignOutEndsSession(t *testing.T) {
	env := testutil.New(t, def(), now)
	team := env.Login("team", "test-team")
	r := env.Do("POST", "/auth/logout", map[string]string{}, &team).Expect(t, 200).JSON(t)
	if r["ziel"] != "/" {
		t.Fatalf("ziel = %v", r["ziel"])
	}
	env.Do("GET", "/api/v1/internal/team", nil, &team).Expect(t, 401)
}

func TestSessionExpires(t *testing.T) {
	env := testutil.New(t, def(), now)
	team := env.Login("team", "test-team")
	env.Now = now.Add(61 * time.Minute)
	env.Do("GET", "/api/v1/internal/team", nil, &team).Expect(t, 401)
}

func TestBuiltinAPIHiddenBehindProxy(t *testing.T) {
	env := testutil.New(t, def(), now)
	req := testutil.Request("GET", "/api/collections/people/records")
	req.Header.Set("X-Forwarded-For", "203.0.113.9")
	if r := env.Raw(req); r.Status != 404 {
		t.Fatalf("status %d", r.Status)
	}
}

func TestMailingDedupesAndSendsOncePerAddress(t *testing.T) {
	env := testutil.New(t, def(), now)
	lead := env.Login("lead", "test-leitung")
	m := env.Do("POST", "/api/v1/internal/mailings", map[string]string{"betreff": "Info", "text": "Hallo", "zielgruppe": "alle"}, &lead).Expect(t, 201).JSON(t)
	id := m["id"].(string)
	r := env.Do("POST", "/api/v1/internal/mailings/"+id+"/send", nil, &lead).Expect(t, 200).JSON(t)
	if r["empfaenger_anzahl"].(float64) != 2 {
		t.Fatalf("recipients %v", r)
	}
	env.Do("POST", "/api/v1/internal/mailings/"+id+"/send", nil, &lead).Expect(t, 409)

	// Mail server down: nothing lost, retried later.
	env.Mail.Fail = true
	if _, err := env.S.Outbox.Run(env.App); err != nil {
		t.Fatal(err)
	}
	env.Mail.Fail = false
	if _, err := env.S.Outbox.Run(env.App); err != nil {
		t.Fatal(err)
	}
	if env.Mail.Count() != 0 {
		t.Fatal("retry before backoff")
	}
	env.Now = now.Add(5 * time.Minute)
	if _, err := env.S.Outbox.Run(env.App); err != nil {
		t.Fatal(err)
	}
	if env.Mail.Count() != 2 {
		t.Fatalf("sent %d", env.Mail.Count())
	}
	if _, err := env.S.Outbox.Run(env.App); err != nil {
		t.Fatal(err)
	}
	if env.Mail.Count() != 2 {
		t.Fatal("sent twice")
	}
	got := env.Do("GET", "/api/v1/internal/mailings/"+id, nil, &lead).Expect(t, 200).JSON(t)
	if got["status"] != "done" {
		t.Fatalf("status %v", got["status"])
	}
}

func TestConfirmationLimitPerAddress(t *testing.T) {
	env := testutil.New(t, def(), now)
	for i := 0; i < 7; i++ {
		err := env.S.Outbox.Add(env.App, outbox.Job{Key: "k" + string(rune('a'+i)), Recipient: "x@y.test", Template: "hallo", Confirmation: true})
		if err != nil {
			t.Fatal(err)
		}
	}
	n, _ := env.App.CountRecords("outbox")
	if n != 5 {
		t.Fatalf("jobs %d", n)
	}
	if err := env.S.Outbox.Add(env.App, outbox.Job{Key: "ka", Recipient: "z@y.test", Template: "hallo"}); err != outbox.ErrDuplicate {
		t.Fatalf("duplicate key: %v", err)
	}
}

func TestTextsAndRetention(t *testing.T) {
	env := testutil.New(t, def(), now)
	lead := env.Login("lead", "test-leitung")
	env.Do("POST", "/api/v1/internal/texts", map[string]string{"schluessel": "datenschutz", "inhalt": "v1"}, &lead).Expect(t, 201)
	v := env.Do("POST", "/api/v1/internal/texts", map[string]string{"schluessel": "datenschutz", "inhalt": "v2"}, &lead).Expect(t, 201).JSON(t)
	if v["fassung"].(float64) != 2 {
		t.Fatal(v)
	}
	env.Do("POST", "/api/v1/internal/texts", map[string]string{"schluessel": "frei", "inhalt": "x"}, &lead).Expect(t, 422)

	ops := env.Login("ops", "test-betrieb")
	env.Do("POST", "/api/v1/internal/ops/retention/audit_log/release", nil, &ops).Expect(t, 409)
	env.Do("PUT", "/api/v1/internal/ops/retention/audit_log", map[string]any{"tage": 30, "beschlossen_am": "2027-02-01"}, &ops).Expect(t, 204)
	env.Now = now.Add(40 * 24 * time.Hour)
	ops = env.Login("ops", "test-betrieb")
	b := env.Do("GET", "/api/v1/internal/ops", nil, &ops).Expect(t, 200)
	if !strings.Contains(string(b.Body), `"datenart":"audit_log"`) {
		t.Fatal(string(b.Body))
	}
	if err := env.S.Retention.Run(env.App); err != nil {
		t.Fatal(err)
	}
	if n, _ := env.App.CountRecords("audit_log"); n == 0 {
		t.Fatal("deleted before approval")
	}
	env.Do("POST", "/api/v1/internal/ops/retention/audit_log/release", nil, &ops).Expect(t, 204)
	if err := env.S.Retention.Run(env.App); err != nil {
		t.Fatal(err)
	}
	// Entries from day 0 are gone; the approval entry from today stays.
	if n, _ := env.App.CountRecords("audit_log"); n != 1 {
		t.Fatalf("audit entries left: %d", n)
	}
}

// Texts and mailings belong to the content roles, the operations pages only to the ops role (D32).
func TestContentAndOpsRolesAreSeparate(t *testing.T) {
	env := testutil.New(t, def(), now)
	lead := env.Login("lead", "test-leitung")
	ops := env.Login("ops", "test-betrieb")
	team := env.Login("team", "test-team")

	for _, path := range []string{"/api/v1/internal/texts", "/api/v1/internal/mailings", "/api/v1/internal/mailings/audiences"} {
		env.Do("GET", path, nil, &lead).Expect(t, 200)
		env.Do("GET", path, nil, &ops).Expect(t, 403)
		env.Do("GET", path, nil, &team).Expect(t, 403)
	}
	env.Do("POST", "/api/v1/internal/texts", map[string]string{"schluessel": "datenschutz", "inhalt": "v1"}, &ops).Expect(t, 403)

	for _, path := range []string{"/api/v1/internal/ops", "/api/v1/internal/outbox/failed", "/api/v1/internal/ops/log"} {
		env.Do("GET", path, nil, &ops).Expect(t, 200)
		env.Do("GET", path, nil, &lead).Expect(t, 403)
		env.Do("GET", path, nil, &team).Expect(t, 403)
	}
	env.Do("PUT", "/api/v1/internal/ops/retention/audit_log", map[string]any{"tage": 30, "beschlossen_am": "2027-02-01"}, &lead).Expect(t, 403)
	env.Do("POST", "/api/v1/internal/ops/retention/audit_log/release", nil, &lead).Expect(t, 403)
	env.Do("POST", "/api/v1/internal/ops/end-sessions", map[string]string{"person": team.PersonID}, &lead).Expect(t, 403)
	env.Do("POST", "/api/v1/internal/outbox/x/retry", nil, &lead).Expect(t, 403)
	env.Do("PUT", "/api/v1/internal/ops/retention/audit_log", map[string]any{"tage": 30, "beschlossen_am": "2027-02-01"}, &ops).Expect(t, 204)

	// The history of one object stays readable for every role, the full log does not.
	for _, s := range []*testutil.Session{&lead, &team} {
		env.Do("GET", "/api/v1/internal/ops/log?objekt_art=retention&objekt_id=audit_log", nil, s).Expect(t, 200)
		env.Do("GET", "/api/v1/internal/ops/log?objekt_art=retention", nil, s).Expect(t, 403)
		env.Do("GET", "/api/v1/internal/ops/log?objekt_id=audit_log", nil, s).Expect(t, 403)
	}
	got := env.Do("GET", "/api/v1/internal/ops/log?objekt_art=retention&objekt_id=audit_log", nil, &team).Expect(t, 200).List(t)
	if len(got) != 1 {
		t.Fatalf("history %v", got)
	}
}
