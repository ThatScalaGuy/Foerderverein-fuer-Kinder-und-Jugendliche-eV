// Package audit appends to the change log (T16). Entries name fields, never values.
package audit

import (
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
)

// Log appends an entry. who is nil for jobs and public forms.
func Log(app core.App, who *access.Person, action, objectType, objectID string, fields ...string) error {
	col, err := app.FindCachedCollectionByNameOrId("audit_log")
	if err != nil {
		return err
	}
	r := core.NewRecord(col)
	if who != nil {
		r.Set("actor_sub", who.Sub)
		r.Set("actor_name", who.Name)
	} else {
		r.Set("actor_name", "System")
	}
	if fields == nil {
		fields = []string{}
	}
	r.Set("action", action)
	r.Set("object_type", objectType)
	r.Set("object_id", objectID)
	r.Set("fields", fields)
	return app.Save(r)
}
