package web

import (
	"io/fs"
	"net/http"
	"path"
	"strings"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
)

// CSP allows no inline scripts and no foreign sources.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"

// Headers sets security headers on every response.
func Headers() *hook.Handler[*core.RequestEvent] {
	return &hook.Handler[*core.RequestEvent]{
		Id:       "fvHeaders",
		Priority: -2000,
		Func: func(e *core.RequestEvent) error {
			h := e.Response.Header()
			h.Set("Content-Security-Policy", CSP)
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("Referrer-Policy", "no-referrer")
			h.Set("X-Frame-Options", "DENY")
			h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
			if strings.HasPrefix(e.Request.URL.Path, "/api/") {
				h.Set("Cache-Control", "no-store")
			}
			return e.Next()
		},
	}
}

// BlockBuiltin hides the PocketBase API and dashboard from proxied requests.
// Caddy blocks these paths too; this is the second line.
func BlockBuiltin() *hook.Handler[*core.RequestEvent] {
	return &hook.Handler[*core.RequestEvent]{
		Id:       "fvBlockBuiltin",
		Priority: -1900,
		Func: func(e *core.RequestEvent) error {
			p := e.Request.URL.Path
			builtin := strings.HasPrefix(p, "/_/") || p == "/_" || (strings.HasPrefix(p, "/api/") && !strings.HasPrefix(p, "/api/v1/"))
			if builtin && e.Request.Header.Get("X-Forwarded-For") != "" {
				return e.JSON(404, NotFound())
			}
			return e.Next()
		},
	}
}

// UI serves the embedded files. Paths below /internal/ without a file get intern/index.html, all others index.html.
func UI(files fs.FS) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		p := strings.TrimPrefix(path.Clean("/"+e.Request.PathValue("path")), "/")
		if strings.HasPrefix(p, "api/") || strings.HasPrefix(p, "_/") {
			return e.JSON(404, NotFound())
		}
		if p != "" {
			if st, err := fs.Stat(files, p); err == nil && !st.IsDir() {
				if strings.HasPrefix(p, "assets/") {
					e.Response.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				}
				return e.FileFS(files, p)
			}
		}
		page := "index.html"
		if p == "internal" || strings.HasPrefix(p, "internal/") {
			page = "intern/index.html"
		}
		e.Response.Header().Set("Cache-Control", "no-cache")
		b, err := fs.ReadFile(files, page)
		if err != nil {
			return e.String(http.StatusNotFound, "UI not built")
		}
		return e.HTML(http.StatusOK, string(b))
	}
}
