//go:build dev

package auth

import (
	"net/http"
	"strings"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
)

// DevLogin reports a build with the test sign-in.
const DevLogin = true

// registerDevLogin adds GET /anmelden/entwicklung?sub=…&name=…&rollen=a,b without Pocket ID.
func registerDevLogin(a *Auth, r *router.Router[*core.RequestEvent]) {
	r.GET("/anmelden/entwicklung", func(e *core.RequestEvent) error {
		q := e.Request.URL.Query()
		sub := q.Get("sub")
		if sub == "" {
			sub = "dev"
		}
		name := q.Get("name")
		if name == "" {
			name = "Entwicklung"
		}
		roles := access.Filter(strings.Split(q.Get("rollen"), ","), a.C.Roles)
		if len(roles) == 0 {
			return e.String(http.StatusForbidden, "no role of this service")
		}
		if err := a.CreateSession(e, sub, name, sub+"@example.org", roles); err != nil {
			return err
		}
		return e.Redirect(http.StatusFound, safeTarget(q.Get("ziel")))
	})
}
