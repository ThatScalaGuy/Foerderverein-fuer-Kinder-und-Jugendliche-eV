// Package retention runs the deletion jobs. Each service registers its data types.
// The board sets the number of days per data type and approves each type once before the first run.
package retention

import (
	"fmt"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
)

// DataType describes one kind of data with a fixed trigger.
type DataType struct {
	Name        string
	Description string // e.g. "Abgelehnte Anträge, Frist ab Entscheidung"
	// Candidates returns records whose trigger day is on or before cutoff (YYYY-MM-DD).
	// The deletion date is derived from trigger + current days, so a change of the period applies to all records at once.
	Candidates func(app core.App, cutoff string) ([]*core.Record, error)
	// Delete removes one record. Default: app.Delete (cascades and files included).
	Delete func(app core.App, r *core.Record) error
}

// Registry holds the data types of a service.
type Registry struct {
	Types []DataType
	Clock clock.Clock
}

func (r *Registry) find(name string) (DataType, bool) {
	for _, t := range r.Types {
		if t.Name == name {
			return t, true
		}
	}
	return DataType{}, false
}

// Period returns the configured days, whether a row exists and whether it is approved.
func Period(app core.App, dataType string) (days int, exists, approved bool) {
	rec, err := app.FindFirstRecordByData("retention", "data_type", dataType)
	if err != nil {
		return 0, false, false
	}
	return rec.GetInt("days"), true, rec.GetBool("approved")
}

// Set stores the period of a data type. A change resets nothing; approval stays.
func Set(app core.App, dataType string, days int, decidedOn, description string) error {
	rec, err := app.FindFirstRecordByData("retention", "data_type", dataType)
	if err != nil {
		col, err := app.FindCachedCollectionByNameOrId("retention")
		if err != nil {
			return err
		}
		rec = core.NewRecord(col)
		rec.Set("data_type", dataType)
	}
	if days < 0 {
		return fmt.Errorf("negative period")
	}
	rec.Set("days", days)
	rec.Set("decided_on", decidedOn)
	rec.Set("description", description)
	return app.Save(rec)
}

// Approve enables the deletion job for a data type that has a period.
func Approve(app core.App, dataType string) error {
	rec, err := app.FindFirstRecordByData("retention", "data_type", dataType)
	if err != nil {
		return fmt.Errorf("no period for %s", dataType)
	}
	rec.Set("approved", true)
	return app.Save(rec)
}

func (r *Registry) cutoff(app core.App, t DataType) (string, bool) {
	days, exists, _ := Period(app, t.Name)
	if !exists {
		return "", false
	}
	return clock.Add(clock.Today(r.Clock), -days), true
}

// Status is one line of the operations page.
type Status struct {
	DataType    string `json:"datenart"`
	Description string `json:"beschreibung"`
	Days        *int   `json:"tage"`
	Approved    bool   `json:"freigegeben"`
	Due         int    `json:"faellig"`
	LastRun     string `json:"letzter_lauf,omitempty"`
	LastCount   int    `json:"letzte_anzahl"`
}

// Preview shows per data type how many records would be deleted now.
func (r *Registry) Preview(app core.App) ([]Status, error) {
	var out []Status
	for _, t := range r.Types {
		s := Status{DataType: t.Name, Description: t.Description}
		if days, exists, approved := Period(app, t.Name); exists {
			d := days
			s.Days, s.Approved = &d, approved
			cut, _ := r.cutoff(app, t)
			recs, err := t.Candidates(app, cut)
			if err != nil {
				return nil, err
			}
			s.Due = len(recs)
		}
		var last []*core.Record
		_ = app.RecordQuery("deletion_runs").AndWhere(dbx.HashExp{"data_type": t.Name}).OrderBy("created DESC").Limit(1).All(&last)
		if len(last) == 1 {
			s.LastRun = last[0].GetDateTime("created").Time().Format("2006-01-02T15:04:05Z")
			s.LastCount = last[0].GetInt("count")
		}
		out = append(out, s)
	}
	return out, nil
}

// Run deletes everything due for approved data types. It writes time, type and count, never content.
func (r *Registry) Run(app core.App) error {
	for _, t := range r.Types {
		if _, _, approved := Period(app, t.Name); !approved {
			continue
		}
		cut, _ := r.cutoff(app, t)
		err := app.RunInTransaction(func(tx core.App) error {
			recs, err := t.Candidates(tx, cut)
			if err != nil {
				return err
			}
			del := t.Delete
			if del == nil {
				del = func(a core.App, rec *core.Record) error { return a.Delete(rec) }
			}
			for _, rec := range recs {
				if err := del(tx, rec); err != nil {
					return err
				}
			}
			return logRun(tx, t.Name, len(recs), "run")
		})
		if err != nil {
			return fmt.Errorf("retention %s: %w", t.Name, err)
		}
	}
	return nil
}

func logRun(app core.App, dataType string, count int, trigger string) error {
	col, err := app.FindCachedCollectionByNameOrId("deletion_runs")
	if err != nil {
		return err
	}
	rec := core.NewRecord(col)
	rec.Set("data_type", dataType)
	rec.Set("count", count)
	rec.Set("trigger", trigger)
	return app.Save(rec)
}

// RecordManual notes a manual deletion so it can be applied again after a restore.
func RecordManual(app core.App, objectType, objectID string) error {
	n, _ := app.CountRecords("deleted", dbx.HashExp{"object_type": objectType, "object_id": objectID})
	if n > 0 {
		return nil
	}
	col, err := app.FindCachedCollectionByNameOrId("deleted")
	if err != nil {
		return err
	}
	rec := core.NewRecord(col)
	rec.Set("object_type", objectType)
	rec.Set("object_id", objectID)
	if err := app.Save(rec); err != nil {
		return err
	}
	return logRun(app, objectType, 1, "manual")
}

// ReapplyManual deletes again everything listed in "deleted" (after a restore).
// objectType is the collection name. A record that still has dependents (a folder whose
// document came back with the backup) is kept and returned in kept, so the restore goes on.
func ReapplyManual(app core.App) (n int, kept []string, err error) {
	recs, err := app.FindAllRecords("deleted")
	if err != nil {
		return 0, nil, err
	}
	// Several passes: an earlier deletion can free a later one.
	pending := recs
	for len(pending) > 0 {
		var next []*core.Record
		for _, d := range pending {
			rec, err := app.FindRecordById(d.GetString("object_type"), d.GetString("object_id"))
			if err != nil {
				continue
			}
			if used, err := referenced(app, rec); err != nil || used {
				next = append(next, d)
				continue
			}
			if err := app.Delete(rec); err != nil {
				next = append(next, d)
				continue
			}
			n++
		}
		if len(next) == len(pending) {
			for _, d := range next {
				kept = append(kept, d.GetString("object_type")+"/"+d.GetString("object_id"))
			}
			break
		}
		pending = next
	}
	return n, kept, nil
}

// CreatedBefore is a candidate query for "trigger = creation of the entry".
func CreatedBefore(collection, extraFilter string) func(app core.App, cutoff string) ([]*core.Record, error) {
	return func(app core.App, cutoff string) ([]*core.Record, error) {
		t, err := clock.Parse(clock.Add(cutoff, 1))
		if err != nil {
			return nil, err
		}
		f := "created < {:c}"
		if extraFilter != "" {
			f += " && (" + extraFilter + ")"
		}
		return app.FindRecordsByFilter(collection, f, "", 0, 0, dbx.Params{"c": clock.DB(t)})
	}
}

// PlatformTypes are the data types every service has.
func PlatformTypes() []DataType {
	return []DataType{
		{Name: "outbox", Description: "Postausgang, Frist ab Erstellung (nur zugestellte oder aufgegebene Aufträge)",
			Candidates: CreatedBefore("outbox", "status = 'sent' || status = 'abandoned'")},
		{Name: "mailings", Description: "Rundmails, Frist ab Erstellung",
			Candidates: CreatedBefore("mailings", "status = 'done' || status = 'cancelled' || status = 'draft'")},
		{Name: "audit_log", Description: "Änderungsprotokoll, Frist ab Erstellung",
			Candidates: CreatedBefore("audit_log", "")},
		{Name: "deletion_runs", Description: "Nachweise der Löschläufe, Frist ab Erstellung",
			Candidates: CreatedBefore("deletion_runs", "")},
	}
}

// referenced reports whether another record still points to rec through a relation without cascade.
// PocketBase would clear an optional relation silently (a subfolder would lose its parent), so such
// a record is kept for a manual check instead.
func referenced(app core.App, rec *core.Record) (bool, error) {
	cols, err := app.FindAllCollections()
	if err != nil {
		return false, err
	}
	for _, c := range cols {
		for _, f := range c.Fields {
			rf, ok := f.(*core.RelationField)
			if !ok || rf.CollectionId != rec.Collection().Id || rf.CascadeDelete {
				continue
			}
			op := "="
			if rf.IsMultiple() {
				op = "?="
			}
			found, err := app.FindRecordsByFilter(c.Name, rf.Name+" "+op+" {:id}", "", 1, 0, dbx.Params{"id": rec.Id})
			if err != nil {
				return false, err
			}
			if len(found) > 0 {
				return true, nil
			}
		}
	}
	return false, nil
}
