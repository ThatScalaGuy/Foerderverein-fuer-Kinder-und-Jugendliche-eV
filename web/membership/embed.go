// Package membershipui embeds the built web UI of the service. Build it with "npm run build" in web/.
package membershipui

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

// Files returns the built files (index.html, intern/index.html, assets/).
func Files() fs.FS {
	f, _ := fs.Sub(dist, "dist")
	return f
}
