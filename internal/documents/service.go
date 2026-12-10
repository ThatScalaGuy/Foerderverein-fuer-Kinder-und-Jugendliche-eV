// Package documents is service S5 (fv-dokumente): folders, versions, shares, search, trash and export.
package documents

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"

	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	docui "github.com/thatscalaguy/foerderverein/web/documents"
)

// Definition of fv-dokumente.
func Definition() app.Definition {
	return app.Definition{
		Name:       "fv-dokumente",
		Roles:      []string{RoleAdmin, RoleOps, "gruppe-*"},
		OpsRoles:   []string{RoleOps},
		Migrations: []app.Migration{{Name: "0002_documents.go", Up: migrateCollections}},
		UI:         docui.Files(),
		DataTypes: []retention.DataType{{
			Name: "trash", Description: "Dokumente im Papierkorb, Frist ab Löschung (mit allen Versionen und Dateien)",
			Candidates: func(app core.App, cutoff string) ([]*core.Record, error) {
				t, err := clock.Parse(clock.Add(cutoff, 1))
				if err != nil {
					return nil, err
				}
				return app.FindRecordsByFilter("documents", "deleted_at != '' && deleted_at < {:c}", "", 0, 0, dbx.Params{"c": clock.DB(t)})
			},
		}},
		Routes: func(s *app.Service, _ *router.Router[*core.RequestEvent], in *auth.Internal) { registerRoutes(s, in) },
		Metrics: func(s *app.Service) (map[string]any, error) {
			var st struct {
				Docs  int `db:"docs"`
				Bytes int `db:"bytes"`
			}
			err := s.App.DB().NewQuery("SELECT (SELECT COUNT(*) FROM documents) AS docs, (SELECT COALESCE(SUM(size),0) FROM versions) AS bytes").One(&st)
			return map[string]any{"dokumente": st.Docs, "speicher_bytes": st.Bytes}, err
		},
	}
}
