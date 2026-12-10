// Package surveys is service S4 (fv-abfragen): general surveys without accounts.
// It knows no members, no care registrations and keeps no recipient lists. S2 and S3 send the link.
package surveys

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"

	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	surveyui "github.com/thatscalaguy/foerderverein/web/surveys"
)

// RoleEditor creates surveys and reads the answers.
const RoleEditor = "abfragen-pflege"

// RoleOps sees the operations pages: retention, sessions and the outbox.
const RoleOps = "abfragen-betrieb"

// TextPrivacy is the key of the privacy notice shown on every survey.
const TextPrivacy = "privacy"

// Definition of fv-abfragen.
func Definition() app.Definition {
	return app.Definition{
		Name:         "fv-abfragen",
		Roles:        []string{RoleEditor, RoleOps},
		ContentRoles: []string{RoleEditor},
		OpsRoles:     []string{RoleOps},
		Migrations:   []app.Migration{{Name: "0002_surveys.go", Up: migrateCollections}},
		UI:           surveyui.Files(),
		TextKeys:     []string{TextPrivacy},
		DataTypes: []retention.DataType{{
			Name: "surveys", Description: "Beendete Umfragen mit allen Antworten, Frist ab Ende der Umfrage",
			Candidates: func(app core.App, cutoff string) ([]*core.Record, error) {
				t, err := clock.Parse(clock.Add(cutoff, 1))
				if err != nil {
					return nil, err
				}
				return app.FindRecordsByFilter("surveys", "status = 'closed' && closed_at != '' && closed_at < {:c}", "", 0, 0, dbx.Params{"c": clock.DB(t)})
			},
		}},
		Routes: func(s *app.Service, r *router.Router[*core.RequestEvent], in *auth.Internal) { routes(s, r, in) },
		Jobs: func(s *app.Service) error {
			nightly := func() {
				if err := closeExpired(s.App, s.Clock()); err != nil {
					s.App.Logger().Error("closing surveys failed", "error", err.Error())
				}
			}
			s.App.Cron().MustAdd("fvSurveysNightly", "10 0 * * *", nightly)
			nightly()
			return nil
		},
		Metrics: func(s *app.Service) (map[string]any, error) {
			var st struct {
				Open    int `db:"open"`
				Answers int `db:"answers"`
			}
			err := s.App.DB().NewQuery("SELECT (SELECT COUNT(*) FROM surveys WHERE status = 'open') AS open, (SELECT COUNT(*) FROM answers) AS answers").One(&st)
			return map[string]any{"offene_umfragen": st.Open, "antworten": st.Answers}, err
		},
	}
}
