package internal_test

import (
	"testing"
	"time"

	"github.com/thatscalaguy/foerderverein/internal/care"
	"github.com/thatscalaguy/foerderverein/internal/documents"
	"github.com/thatscalaguy/foerderverein/internal/membership"
	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/testutil"
	"github.com/thatscalaguy/foerderverein/internal/surveys"
)

// Only the ops group of each service reaches the operations pages (D32). Texts and mailings stay
// with the staff roles, and the history of one object stays readable for every role of the service.
func TestOpsGroupPerService(t *testing.T) {
	now := time.Date(2027, 3, 3, 9, 0, 0, 0, time.UTC)
	cases := []struct {
		def   app.Definition
		ops   string
		staff []string // roles that must not see the operations pages
		texts string   // a role that edits texts, "" if the service has none
	}{
		{membership.Definition(), "mitglied-betrieb", []string{membership.RoleBoard, membership.RoleMandate}, membership.RoleBoard},
		{care.Definition(), "betreuung-betrieb", []string{care.RoleTeam, care.RoleLead}, care.RoleLead},
		{documents.Definition(), "dokumente-betrieb", []string{documents.RoleAdmin, "gruppe-vorstand"}, ""},
		{surveys.Definition(), "abfragen-betrieb", []string{surveys.RoleEditor}, surveys.RoleEditor},
	}
	for _, c := range cases {
		t.Run(c.def.Name, func(t *testing.T) {
			if got := access.Filter([]string{c.ops}, c.def.Roles); len(got) != 1 {
				t.Fatalf("%s is not a role of the service, sign-in would drop it", c.ops)
			}
			env := testutil.New(t, c.def, now)
			ops := env.Login("betrieb", c.ops)
			env.Do("GET", "/api/v1/internal/ops", nil, &ops).Expect(t, 200)
			env.Do("GET", "/api/v1/internal/ops/log", nil, &ops).Expect(t, 200)
			env.Do("GET", "/api/v1/internal/outbox/failed", nil, &ops).Expect(t, 200)
			for i, r := range c.staff {
				s := env.Login("staff"+string(rune('a'+i)), r)
				env.Do("GET", "/api/v1/internal/ops", nil, &s).Expect(t, 403)
				env.Do("GET", "/api/v1/internal/ops/log", nil, &s).Expect(t, 403)
				env.Do("GET", "/api/v1/internal/outbox/failed", nil, &s).Expect(t, 403)
				env.Do("PUT", "/api/v1/internal/ops/retention/audit_log", map[string]any{"tage": 30, "beschlossen_am": "2027-02-01"}, &s).Expect(t, 403)
				env.Do("GET", "/api/v1/internal/ops/log?objekt_art=members&objekt_id=m1", nil, &s).Expect(t, 200)
			}
			if c.texts != "" {
				ed := env.Login("texte", c.texts)
				env.Do("GET", "/api/v1/internal/texts", nil, &ed).Expect(t, 200)
				env.Do("GET", "/api/v1/internal/texts", nil, &ops).Expect(t, 403)
			}
		})
	}
}
