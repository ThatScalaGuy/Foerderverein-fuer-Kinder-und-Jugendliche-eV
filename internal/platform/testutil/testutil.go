// Package testutil runs a service against a real PocketBase instance in a temporary directory.
package testutil

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/mailer"

	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/crypt"
)

var tokenSeq atomic.Int64

const Origin = "https://dienst.test"

// Mailbox records sent mails.
type Mailbox struct {
	mu   sync.Mutex
	Sent []mailer.Message
	Fail bool
}

func (m *Mailbox) Send(msg *mailer.Message) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.Fail {
		return io.ErrUnexpectedEOF
	}
	m.Sent = append(m.Sent, *msg)
	return nil
}

func (m *Mailbox) Count() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.Sent)
}

// Env is a running test service.
type Env struct {
	T    testing.TB
	S    *app.Service
	App  core.App
	H    http.Handler
	Mail *Mailbox
	Now  time.Time
	dir  string
}

// New starts def with all migrations in a temporary directory. now fixes the clock.
func New(t testing.TB, def app.Definition, now time.Time) *Env {
	t.Helper()
	return Open(t, def, now, t.TempDir())
}

// Open starts def on an existing data directory (restart tests).
func Open(t testing.TB, def app.Definition, now time.Time, dir string) *Env {
	t.Helper()
	pb := core.NewBaseApp(core.BaseAppConfig{DataDir: dir})
	if err := pb.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	list := core.MigrationsList{}
	for _, m := range def.AllMigrations() {
		list.Register(m.Up, nil, m.Name)
	}
	if _, err := core.NewMigrationsRunner(pb, list).Up(); err != nil {
		t.Fatal(err)
	}
	cfg := app.Config{BaseURL: Origin, MailFrom: "dienst@verein.test", Notify: "postfach@verein.test", FieldKey: crypt.NewKey("k1")}
	s, err := app.NewService(def, pb, cfg)
	if err != nil {
		t.Fatal(err)
	}
	env := &Env{T: t, S: s, App: pb, Mail: &Mailbox{}, Now: now, dir: dir}
	s.SetClock(func() time.Time { return env.Now })
	s.Outbox.Mailer = func(core.App) mailer.Mailer { return env.Mail }
	s.Guard.PerSender.Max = 1_000_000
	h, err := s.Handler()
	if err != nil {
		t.Fatal(err)
	}
	env.H = h
	t.Cleanup(func() { _ = pb.ResetBootstrapState() })
	return env
}

// Dir returns the data directory.
func (e *Env) Dir() string { return e.dir }

// Clock returns the fixed clock of the environment.
func (e *Env) Clock() clock.Clock { return func() time.Time { return e.Now } }

// Session is a signed-in test person.
type Session struct {
	Token, CSRF, PersonID string
}

// Login creates a session with the given roles directly in the database.
func (e *Env) Login(sub string, roles ...string) Session {
	e.T.Helper()
	token := fmt.Sprintf("%s-token-%d", sub, tokenSeq.Add(1))
	var s Session
	err := e.App.RunInTransaction(func(tx core.App) error {
		person, err := tx.FindFirstRecordByData("people", "sub", sub)
		if err != nil {
			col, _ := tx.FindCachedCollectionByNameOrId("people")
			person = core.NewRecord(col)
			person.Set("sub", sub)
			person.Set("name", "Test "+sub)
			person.Set("email", sub+"@verein.test")
			if err := tx.Save(person); err != nil {
				return err
			}
		}
		col, _ := tx.FindCachedCollectionByNameOrId("sessions")
		r := core.NewRecord(col)
		r.Set("token_hash", auth.HashToken(token))
		r.Set("person", person.Id)
		r.Set("roles", roles)
		r.Set("csrf", "csrf-"+sub)
		r.Set("last_used", e.Now.UTC())
		r.Set("expires", e.Now.Add(10*time.Hour).UTC())
		s = Session{Token: token, CSRF: "csrf-" + sub, PersonID: person.Id}
		return tx.Save(r)
	})
	if err != nil {
		e.T.Fatal(err)
	}
	return s
}

// Response of a test request.
type Response struct {
	Status int
	Body   []byte
	Header http.Header
}

// JSON decodes the body.
func (r Response) JSON(t testing.TB) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(r.Body, &m); err != nil {
		t.Fatalf("no JSON object (%d): %s", r.Status, r.Body)
	}
	return m
}

// List decodes a JSON array.
func (r Response) List(t testing.TB) []map[string]any {
	t.Helper()
	var m []map[string]any
	if err := json.Unmarshal(r.Body, &m); err != nil {
		t.Fatalf("no JSON array (%d): %s", r.Status, r.Body)
	}
	return m
}

// Do sends a request. sess may be nil. body is encoded as JSON unless it is []byte.
func (e *Env) Do(method, path string, body any, sess *Session) Response {
	e.T.Helper()
	var rd io.Reader
	ct := ""
	switch b := body.(type) {
	case nil:
	case []byte:
		rd = bytes.NewReader(b)
		ct = "application/json"
	default:
		raw, _ := json.Marshal(b)
		rd = bytes.NewReader(raw)
		ct = "application/json"
	}
	req := httptest.NewRequest(method, path, rd)
	req.RemoteAddr = "192.0.2.1:1234"
	if ct != "" {
		req.Header.Set("Content-Type", ct)
	}
	if method != http.MethodGet {
		req.Header.Set("Origin", Origin)
	}
	if sess != nil {
		req.AddCookie(&http.Cookie{Name: auth.CookieSession, Value: sess.Token})
		req.Header.Set(auth.HeaderCSRF, sess.CSRF)
	}
	return e.Raw(req)
}

// Raw sends a prepared request.
func (e *Env) Raw(req *http.Request) Response {
	rec := httptest.NewRecorder()
	e.H.ServeHTTP(rec, req)
	return Response{Status: rec.Code, Body: rec.Body.Bytes(), Header: rec.Header()}
}

// Expect fails unless the status matches.
func (r Response) Expect(t testing.TB, status int) Response {
	t.Helper()
	if r.Status != status {
		t.Fatalf("status %d, want %d: %s", r.Status, status, r.Body)
	}
	return r
}

// Request builds a bare request.
func Request(method, path string) *http.Request {
	req := httptest.NewRequest(method, path, nil)
	req.RemoteAddr = "192.0.2.1:1234"
	return req
}
