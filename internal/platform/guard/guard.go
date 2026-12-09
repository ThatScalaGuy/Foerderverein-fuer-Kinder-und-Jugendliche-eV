// Package guard protects public forms: origin, size, rate per sender, honeypot and request keys.
package guard

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"mime"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"

	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Limiter counts events per key in a sliding window.
type Limiter struct {
	mu     sync.Mutex
	Max    int
	Window time.Duration
	Clock  clock.Clock
	hits   map[string][]time.Time
}

func NewLimiter(max int, window time.Duration) *Limiter {
	return &Limiter{Max: max, Window: window, Clock: clock.Real, hits: map[string][]time.Time{}}
}

// Allow records one attempt and reports whether it is below the limit.
func (l *Limiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.Clock()
	cut := now.Add(-l.Window)
	keep := l.hits[key][:0]
	for _, t := range l.hits[key] {
		if t.After(cut) {
			keep = append(keep, t)
		}
	}
	if len(keep) >= l.Max {
		l.hits[key] = keep
		return false
	}
	l.hits[key] = append(keep, now)
	if len(l.hits) > 10000 {
		for k, v := range l.hits {
			if len(v) == 0 || !v[len(v)-1].After(cut) {
				delete(l.hits, k)
			}
		}
	}
	return true
}

// Count returns the hits in the window without recording one.
func (l *Limiter) Count(key string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	cut := l.Clock().Add(-l.Window)
	n := 0
	for _, t := range l.hits[key] {
		if t.After(cut) {
			n++
		}
	}
	return n
}

// Guard bundles the settings of one service.
type Guard struct {
	Origin    string // e.g. https://betreuung.verein.example
	MaxBytes  int64
	PerSender *Limiter
}

func New(origin string) *Guard {
	return &Guard{Origin: strings.TrimRight(origin, "/"), MaxBytes: 64 << 10, PerSender: NewLimiter(10, time.Hour)}
}

// CheckOrigin requires the own origin and JSON (or multipart for uploads) on writing requests.
func (g *Guard) CheckOrigin(e *core.RequestEvent) error {
	if e.Request.Method == http.MethodGet || e.Request.Method == http.MethodHead {
		return nil
	}
	if e.Request.Header.Get("Origin") != g.Origin {
		return web.Forbidden()
	}
	if ct := e.Request.Header.Get("Content-Type"); ct != "" {
		mt, _, _ := mime.ParseMediaType(ct)
		if mt != "application/json" && mt != "multipart/form-data" {
			return &web.Error{Status: 415, Code: "validierung", Message: "Nur JSON wird angenommen."}
		}
	}
	return nil
}

// Public is the middleware for public form submissions.
func (g *Guard) Public() *hook.Handler[*core.RequestEvent] {
	return &hook.Handler[*core.RequestEvent]{
		Id: "fvGuardPublic",
		Func: func(e *core.RequestEvent) error {
			if e.Request.Method != http.MethodPost {
				return e.Next()
			}
			if err := g.CheckOrigin(e); err != nil {
				return web.Respond(e, err)
			}
			if mt, _, _ := mime.ParseMediaType(e.Request.Header.Get("Content-Type")); mt != "application/json" {
				return web.Respond(e, &web.Error{Status: 415, Code: "validierung", Message: "Nur JSON wird angenommen."})
			}
			if !g.PerSender.Allow(e.RealIP()) {
				return web.Respond(e, web.TooMany())
			}
			e.Request.Body = http.MaxBytesReader(e.Response, e.Request.Body, g.MaxBytes)
			return e.Next()
		},
	}
}

// Honeypot rejects visibly when the field hidden from humans is filled.
func Honeypot(value string) error {
	if value != "" {
		return web.InvalidMsg("Die Anfrage wurde als automatisiert erkannt und nicht gespeichert. Bitte füllen Sie das Formular von Hand aus.")
	}
	return nil
}

var requestKeyPattern = regexp.MustCompile(`^[A-Za-z0-9-]{16,64}$`)

// RequestKeyValid checks the request key created by the browser.
func RequestKeyValid(v string) bool { return requestKeyPattern.MatchString(v) }

// Hash builds the checksum of an input without request key and honeypot.
func Hash(input any) string {
	b, _ := json.Marshal(input)
	var m map[string]any
	if json.Unmarshal(b, &m) == nil {
		delete(m, "vorgang")
		delete(m, "webseite")
		b, _ = json.Marshal(m) // map keys are sorted
	}
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

var emailPattern = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)

// EmailValid is a simple shape check.
func EmailValid(s string) bool { return len(s) <= 254 && emailPattern.MatchString(s) }
