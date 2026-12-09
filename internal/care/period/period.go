// Package period holds the state rules shared by school years and holiday periods.
package period

import (
	"time"

	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// AcceptsPublic reports whether the public form may store a new entry: status open and inside the window.
// The route checks this on every request, so an old link from an email cannot create anything after the deadline.
func AcceptsPublic(r *core.Record, now time.Time) bool {
	if r.GetString("status") != "open" {
		return false
	}
	from, until := r.GetDateTime("open_from"), r.GetDateTime("open_until")
	if !from.IsZero() && now.Before(from.Time()) {
		return false
	}
	if !until.IsZero() && !now.Before(until.Time()) {
		return false
	}
	return true
}

// Writable reports whether staff may still change entries. Archived periods are read only.
func Writable(r *core.Record) bool { return r.GetString("status") != "archived" }

var allowed = map[string][]string{
	"draft":    {"open"},
	"open":     {"closed"},
	"closed":   {"open", "archived"},
	"archived": {},
}

// SetStatus changes the status. Opening requires a retention period for dataType.
// Archiving makes the period read only, so it waits until lastDay is over.
func SetStatus(app core.App, r *core.Record, to, dataType, lastDay, today string) error {
	from := r.GetString("status")
	ok := false
	for _, s := range allowed[from] {
		ok = ok || s == to
	}
	if !ok {
		return web.Conflict("Dieser Statuswechsel ist nicht möglich.")
	}
	if to == "archived" && (lastDay == "" || today <= lastDay) {
		return web.Conflict("Archivieren ist erst nach dem letzten Tag möglich.")
	}
	if to == "open" {
		if _, exists, _ := retention.Period(app, dataType); !exists {
			return web.Conflict("Vor dem Öffnen muss die Löschfrist für diese Datenart gesetzt sein.")
		}
	}
	r.Set("status", to)
	return app.Save(r)
}

// JSON returns the common public fields.
func JSON(r *core.Record) map[string]any {
	m := map[string]any{
		"id": r.Id, "kennung": r.GetString("slug"), "bezeichnung": r.GetString("title"),
		"status": StatusAPI[r.GetString("status")], "hinweis": r.GetString("notice"),
	}
	if t := r.GetDateTime("open_from"); !t.IsZero() {
		m["anmeldung_von"] = t.Time()
	}
	if t := r.GetDateTime("open_until"); !t.IsZero() {
		m["anmeldung_bis"] = t.Time()
	}
	return m
}

// StatusAPI holds the API values of the period states.
var StatusAPI = map[string]string{"draft": "entwurf", "open": "offen", "closed": "geschlossen", "archived": "archiviert"}

// StatusFromAPI maps API values back.
func StatusFromAPI(s string) string {
	for k, v := range StatusAPI {
		if v == s {
			return k
		}
	}
	return ""
}
