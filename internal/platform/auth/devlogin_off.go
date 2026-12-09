//go:build !dev

package auth

import (
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// DevLogin reports a build with the test sign-in. Production builds never contain it.
const DevLogin = false

func registerDevLogin(*Auth, *router.Router[*core.RequestEvent]) {}
