// Package web contains the response format, errors, security headers and serving of the embedded UI.
package web

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// Error is the common error format of all services. Codes and messages are German because they are part of the public API.
type Error struct {
	Status  int
	Code    string
	Message string
	Fields  map[string]string
	Extra   map[string]any // flattened into the response, e.g. "tage" and "verfuegbarkeit"
}

func (f *Error) Error() string { return f.Code + ": " + f.Message }

func (f *Error) MarshalJSON() ([]byte, error) {
	m := map[string]any{"fehler": f.Code, "meldung": f.Message}
	if len(f.Fields) > 0 {
		m["felder"] = f.Fields
	}
	for k, v := range f.Extra {
		m[k] = v
	}
	return json.Marshal(m)
}

// With adds an extra top level field.
func (f *Error) With(k string, v any) *Error {
	if f.Extra == nil {
		f.Extra = map[string]any{}
	}
	f.Extra[k] = v
	return f
}

func Invalid(fields map[string]string) *Error {
	return &Error{Status: 422, Code: "validierung", Message: "Bitte prüfen Sie die markierten Felder.", Fields: fields}
}

func InvalidMsg(msg string) *Error {
	return &Error{Status: 422, Code: "validierung", Message: msg}
}

func Closed(msg string) *Error {
	if msg == "" {
		msg = "Die Anmeldung ist nicht geöffnet."
	}
	return &Error{Status: 409, Code: "geschlossen", Message: msg}
}

func FullyBooked() *Error {
	return &Error{Status: 409, Code: "ausgebucht", Message: "Mindestens ein gewählter Tag ist inzwischen ausgebucht. Es wurde nichts gebucht."}
}

func Conflict(msg string) *Error {
	if msg == "" {
		msg = "Der Stand hat sich geändert. Bitte neu laden und die Änderung wiederholen."
	}
	return &Error{Status: 409, Code: "konflikt", Message: msg}
}

func Unauthenticated() *Error {
	return &Error{Status: 401, Code: "nicht_angemeldet", Message: "Bitte melden Sie sich an."}
}

func Forbidden() *Error {
	return &Error{Status: 403, Code: "verboten", Message: "Dafür fehlt Ihnen die Berechtigung."}
}

// NotFound is also used when a right is missing, so the existence of an object stays hidden.
func NotFound() *Error {
	return &Error{Status: 404, Code: "nicht_gefunden", Message: "Nicht gefunden."}
}

func TooMany() *Error {
	return &Error{Status: 429, Code: "zu_viele_anfragen", Message: "Zu viele Anfragen. Bitte versuchen Sie es später erneut."}
}

func Unavailable() *Error {
	return &Error{Status: 503, Code: "stoerung", Message: "Vorübergehende Störung. Bitte versuchen Sie es gleich noch einmal."}
}

func TooLarge() *Error {
	return &Error{Status: 413, Code: "validierung", Message: "Die Anfrage ist zu groß."}
}

// Respond writes err in the common format. Unknown errors become 503 so the client may retry.
func Respond(e *core.RequestEvent, err error) error {
	var f *Error
	if errors.As(err, &f) {
		return e.JSON(f.Status, f)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return e.JSON(404, NotFound())
	}
	var api *router.ApiError
	if errors.As(err, &api) {
		switch api.Status {
		case 400:
			return e.JSON(422, Invalid(nil))
		case 401:
			return e.JSON(401, Unauthenticated())
		case 403:
			return e.JSON(403, Forbidden())
		case 404:
			return e.JSON(404, NotFound())
		case 413:
			return e.JSON(413, TooLarge())
		case 429:
			return e.JSON(429, TooMany())
		}
	}
	e.App.Logger().Error("request failed", "path", e.Request.URL.Path, "error", err.Error())
	return e.JSON(http.StatusServiceUnavailable, Unavailable())
}

// H converts errors of a handler into the common format.
func H(fn func(e *core.RequestEvent) error) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		if err := fn(e); err != nil {
			return Respond(e, err)
		}
		return nil
	}
}

// Read decodes a JSON body strictly: unknown fields are an error.
func Read(e *core.RequestEvent, dst any) error {
	dec := json.NewDecoder(e.Request.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			return TooLarge()
		}
		return InvalidMsg("Die Anfrage ist nicht lesbar.")
	}
	return nil
}

// Fields collects field errors. Keys are the JSON paths of the request.
type Fields map[string]string

func (f Fields) Required(name, value string) {
	if value == "" {
		f.Set(name, "pflicht")
	}
}

// If sets code for name when cond holds and name has no error yet.
func (f Fields) If(cond bool, name, code string) {
	if cond {
		f.Set(name, code)
	}
}

func (f Fields) Set(name, code string) {
	if _, ok := f[name]; !ok {
		f[name] = code
	}
}

func (f Fields) Err() error {
	if len(f) == 0 {
		return nil
	}
	return Invalid(f)
}
