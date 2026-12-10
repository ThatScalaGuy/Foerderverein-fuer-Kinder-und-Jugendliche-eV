// Package auth runs the OIDC sign-in against Pocket ID and keeps revocable, service-local sessions.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"html"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/router"
	"golang.org/x/oauth2"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/guard"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

const (
	CookieSession = "__Host-sitzung"
	CookieLogin   = "__Host-anmeldung"
	HeaderCSRF    = "X-CSRF"
	personKey     = "fvPerson"
)

// Config of the sign-in of one service.
type Config struct {
	Issuer       string
	ClientID     string
	ClientSecret string
	BaseURL      string   // own address, e.g. https://betreuung.verein.example
	Roles        []string // groups of this service, "prefix-*" allowed
	MaxAge       time.Duration
	Idle         time.Duration
}

type pending struct {
	nonce, verifier, target string
	until                   time.Time
}

// Auth handles OIDC and sessions.
type Auth struct {
	C     Config
	Clock clock.Clock
	Guard *guard.Guard

	mu       sync.Mutex
	provider *oidc.Provider
	pending  map[string]pending
}

func New(c Config, g *guard.Guard) *Auth {
	if c.MaxAge == 0 {
		c.MaxAge = 10 * time.Hour
	}
	if c.Idle == 0 {
		c.Idle = 60 * time.Minute
	}
	c.BaseURL = strings.TrimRight(c.BaseURL, "/")
	return &Auth{C: c, Clock: clock.Real, Guard: g, pending: map[string]pending{}}
}

func random(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// HashToken returns the stored hash of a session token.
func HashToken(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

func (a *Auth) oidcProvider(ctx context.Context) (*oidc.Provider, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.provider != nil {
		return a.provider, nil
	}
	// Pocket ID is contacted lazily: services start and public forms work while it is down.
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	p, err := oidc.NewProvider(ctx, a.C.Issuer)
	if err != nil {
		return nil, err
	}
	a.provider = p
	return p, nil
}

func (a *Auth) oauth(p *oidc.Provider) *oauth2.Config {
	return &oauth2.Config{
		ClientID: a.C.ClientID, ClientSecret: a.C.ClientSecret, Endpoint: p.Endpoint(),
		RedirectURL: a.C.BaseURL + "/auth/callback",
		Scopes:      []string{oidc.ScopeOpenID, "profile", "email", "groups"},
	}
}

func notice(e *core.RequestEvent, status int, title, text string) error {
	return e.HTML(status, `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>`+
		html.EscapeString(title)+`</title><main><h1>`+html.EscapeString(title)+`</h1><p>`+html.EscapeString(text)+
		`</p><p><a href="/">Zur Startseite</a></p></main></html>`)
}

// safeTarget prevents open redirects: only paths below /internal are allowed.
func safeTarget(t string) string {
	if t == "/internal" || (strings.HasPrefix(t, "/internal/") && !strings.Contains(t, "//") && !strings.Contains(t, "\\")) {
		return t
	}
	return "/internal/"
}

// Register binds the session middleware and the sign-in routes.
func (a *Auth) Register(r *router.Router[*core.RequestEvent]) {
	r.Bind(a.middleware())
	r.GET("/auth/login", a.login)
	r.GET("/auth/callback", a.callback)
	r.POST("/auth/logout", a.logout)
	r.GET("/api/v1/internal/me", web.H(func(e *core.RequestEvent) error {
		p := PersonOf(e)
		if p == nil {
			return web.Unauthenticated()
		}
		return e.JSON(200, p)
	}))
	registerDevLogin(a, r)
}

func (a *Auth) login(e *core.RequestEvent) error {
	p, err := a.oidcProvider(e.Request.Context())
	if err != nil {
		e.App.Logger().Warn("Pocket ID unreachable", "error", err.Error())
		return notice(e, 503, "Anmeldung derzeit nicht möglich", "Der Anmeldedienst ist nicht erreichbar. Öffentliche Formulare funktionieren weiter. Bitte versuchen Sie es später erneut.")
	}
	state, nonce, verifier := random(24), random(24), oauth2.GenerateVerifier()
	a.mu.Lock()
	now := a.Clock()
	for k, v := range a.pending {
		if now.After(v.until) {
			delete(a.pending, k)
		}
	}
	a.pending[state] = pending{nonce: nonce, verifier: verifier, target: safeTarget(e.Request.URL.Query().Get("ziel")), until: now.Add(10 * time.Minute)}
	a.mu.Unlock()
	// The state cookie binds the callback to this browser (login CSRF).
	e.SetCookie(&http.Cookie{Name: CookieLogin, Value: state, Path: "/", MaxAge: 600, Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode})
	return e.Redirect(http.StatusFound, a.oauth(p).AuthCodeURL(state, oidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier)))
}

type claims struct {
	Sub    string   `json:"sub"`
	Name   string   `json:"name"`
	Email  string   `json:"email"`
	Nonce  string   `json:"nonce"`
	Groups []string `json:"groups"`
}

func (a *Auth) callback(e *core.RequestEvent) error {
	q := e.Request.URL.Query()
	state := q.Get("state")
	c, err := e.Request.Cookie(CookieLogin)
	if err != nil || state == "" || subtle.ConstantTimeCompare([]byte(c.Value), []byte(state)) != 1 {
		return notice(e, 400, "Anmeldung abgebrochen", "Die Anmeldung konnte nicht zugeordnet werden. Bitte starten Sie sie erneut.")
	}
	a.mu.Lock()
	pd, ok := a.pending[state]
	delete(a.pending, state)
	a.mu.Unlock()
	e.SetCookie(&http.Cookie{Name: CookieLogin, Value: "", Path: "/", MaxAge: -1, Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode})
	if !ok || a.Clock().After(pd.until) {
		return notice(e, 400, "Anmeldung abgelaufen", "Bitte starten Sie die Anmeldung erneut.")
	}
	if q.Get("error") != "" {
		return notice(e, 403, "Anmeldung abgelehnt", "Der Anmeldedienst hat die Anmeldung für diesen Dienst nicht zugelassen.")
	}
	p, err := a.oidcProvider(e.Request.Context())
	if err != nil {
		return notice(e, 503, "Anmeldung derzeit nicht möglich", "Der Anmeldedienst ist nicht erreichbar.")
	}
	tok, err := a.oauth(p).Exchange(e.Request.Context(), q.Get("code"), oauth2.VerifierOption(pd.verifier))
	if err != nil {
		return notice(e, 400, "Anmeldung fehlgeschlagen", "Der Anmeldecode wurde nicht angenommen.")
	}
	raw, _ := tok.Extra("id_token").(string)
	// Verify checks signature, issuer, audience and expiry.
	idt, err := p.Verifier(&oidc.Config{ClientID: a.C.ClientID, Now: a.Clock}).Verify(e.Request.Context(), raw)
	if err != nil {
		e.App.Logger().Warn("ID token rejected", "error", err.Error())
		return notice(e, 400, "Anmeldung fehlgeschlagen", "Das Anmeldetoken ist ungültig.")
	}
	var cl claims
	if err := idt.Claims(&cl); err != nil || cl.Sub == "" {
		return notice(e, 400, "Anmeldung fehlgeschlagen", "Das Anmeldetoken ist unvollständig.")
	}
	if subtle.ConstantTimeCompare([]byte(cl.Nonce), []byte(pd.nonce)) != 1 {
		return notice(e, 400, "Anmeldung fehlgeschlagen", "Das Anmeldetoken passt nicht zu dieser Anmeldung.")
	}
	roles := access.Filter(cl.Groups, a.C.Roles)
	if len(roles) == 0 {
		return notice(e, 403, "Kein Zugang zu diesem Dienst", "Ihr Konto gehört zu keiner Gruppe dieses Dienstes. Bitte wenden Sie sich an den Vorstand.")
	}
	if err := a.CreateSession(e, cl.Sub, cl.Name, cl.Email, roles); err != nil {
		return err
	}
	return e.Redirect(http.StatusFound, pd.target)
}

// CreateSession stores person and session and sets the cookie. Only the token hash is stored.
func (a *Auth) CreateSession(e *core.RequestEvent, sub, name, email string, roles []string) error {
	token := random(32)
	now := a.Clock().UTC()
	err := e.App.RunInTransaction(func(tx core.App) error {
		person, err := tx.FindFirstRecordByData("people", "sub", sub)
		if err != nil {
			col, err := tx.FindCachedCollectionByNameOrId("people")
			if err != nil {
				return err
			}
			person = core.NewRecord(col)
			person.Set("sub", sub)
		}
		person.Set("name", name)
		person.Set("email", email)
		person.Set("last_login", now)
		if err := tx.Save(person); err != nil {
			return err
		}
		col, err := tx.FindCachedCollectionByNameOrId("sessions")
		if err != nil {
			return err
		}
		s := core.NewRecord(col)
		s.Set("token_hash", HashToken(token))
		s.Set("person", person.Id)
		s.Set("roles", roles)
		s.Set("csrf", random(24))
		s.Set("last_used", now)
		s.Set("expires", now.Add(a.C.MaxAge))
		return tx.Save(s)
	})
	if err != nil {
		return err
	}
	e.SetCookie(&http.Cookie{Name: CookieSession, Value: token, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: int(a.C.MaxAge.Seconds())})
	return nil
}

func (a *Auth) logout(e *core.RequestEvent) error {
	if err := a.Guard.CheckOrigin(e); err != nil {
		return web.Respond(e, err)
	}
	if p := PersonOf(e); p != nil {
		if s, err := e.App.FindRecordById("sessions", p.Session); err == nil {
			_ = e.App.Delete(s)
		}
	}
	e.SetCookie(&http.Cookie{Name: CookieSession, Value: "", Path: "/", MaxAge: -1, Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode})
	target := "/"
	a.mu.Lock()
	prov := a.provider
	a.mu.Unlock()
	if prov != nil {
		var meta struct {
			EndSession string `json:"end_session_endpoint"`
		}
		if prov.Claims(&meta) == nil && meta.EndSession != "" {
			target = meta.EndSession
		}
	}
	// JSON instead of a redirect: the page is sent by fetch, and CSP form-action would block a cross-origin redirect.
	return e.JSON(http.StatusOK, map[string]string{"ziel": target})
}

func (a *Auth) middleware() *hook.Handler[*core.RequestEvent] {
	return &hook.Handler[*core.RequestEvent]{
		Id:       "fvSession",
		Priority: -1500,
		Func: func(e *core.RequestEvent) error {
			if c, err := e.Request.Cookie(CookieSession); err == nil && c.Value != "" {
				if p := a.load(e.App, c.Value); p != nil {
					e.Set(personKey, p)
				}
			}
			return e.Next()
		},
	}
}

func (a *Auth) load(app core.App, token string) *access.Person {
	s, err := app.FindFirstRecordByData("sessions", "token_hash", HashToken(token))
	if err != nil {
		return nil
	}
	now := a.Clock().UTC()
	lastUsed := s.GetDateTime("last_used").Time()
	if !now.Before(s.GetDateTime("expires").Time()) || now.Sub(lastUsed) > a.C.Idle {
		_ = app.Delete(s)
		return nil
	}
	person, err := app.FindRecordById("people", s.GetString("person"))
	if err != nil {
		return nil
	}
	if now.Sub(lastUsed) > time.Minute {
		s.Set("last_used", now)
		_ = app.Save(s)
	}
	var roles []string
	_ = s.UnmarshalJSONField("roles", &roles)
	return &access.Person{ID: person.Id, Sub: person.GetString("sub"), Name: person.GetString("name"), Email: person.GetString("email"), Roles: roles, Session: s.Id, CSRF: s.GetString("csrf")}
}

// PersonOf returns the signed-in person or nil.
func PersonOf(e *core.RequestEvent) *access.Person {
	p, _ := e.Get(personKey).(*access.Person)
	return p
}

// EndSessions deletes all sessions of a person. Takes effect on the next request.
func EndSessions(app core.App, personID string) (int, error) {
	res, err := app.DB().NewQuery("DELETE FROM sessions WHERE person = {:p}").Bind(dbx.Params{"p": personID}).Execute()
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return int(n), nil
}

// Cleanup deletes expired sessions (hourly job).
func (a *Auth) Cleanup(app core.App) error {
	now := a.Clock()
	_, err := app.DB().NewQuery("DELETE FROM sessions WHERE expires <= {:n} OR last_used <= {:i}").Bind(dbx.Params{
		"n": clock.DB(now), "i": clock.DB(now.Add(-a.C.Idle)),
	}).Execute()
	return err
}

// Handler of an internal route with the signed-in person.
type Handler func(e *core.RequestEvent, p *access.Person) error

// Internal registers routes below /api/v1/internal. Every route names its required roles.
type Internal struct {
	g *router.RouterGroup[*core.RequestEvent]
	a *Auth
}

func (a *Auth) Internal(r *router.Router[*core.RequestEvent]) *Internal {
	return &Internal{g: r.Group("/api/v1/internal"), a: a}
}

func (i *Internal) route(method, path string, roles []string, h Handler) {
	if len(roles) == 0 {
		// A route without roles would be open to every session. Fail at startup instead.
		panic("internal route without roles: " + method + " " + path)
	}
	i.g.Route(method, path, web.H(func(e *core.RequestEvent) error {
		p := PersonOf(e)
		if p == nil {
			return web.Unauthenticated()
		}
		if !p.Has(roles...) {
			return web.Forbidden()
		}
		if method != http.MethodGet {
			if err := i.a.Guard.CheckOrigin(e); err != nil {
				return err
			}
			if subtle.ConstantTimeCompare([]byte(e.Request.Header.Get(HeaderCSRF)), []byte(p.CSRF)) != 1 {
				return web.Forbidden()
			}
		}
		return h(e, p)
	}))
}

func (i *Internal) GET(path string, roles []string, h Handler) {
	i.route(http.MethodGet, path, roles, h)
}
func (i *Internal) POST(path string, roles []string, h Handler) {
	i.route(http.MethodPost, path, roles, h)
}
func (i *Internal) PUT(path string, roles []string, h Handler) {
	i.route(http.MethodPut, path, roles, h)
}
func (i *Internal) PATCH(path string, roles []string, h Handler) {
	i.route(http.MethodPatch, path, roles, h)
}
func (i *Internal) DELETE(path string, roles []string, h Handler) {
	i.route(http.MethodDelete, path, roles, h)
}
