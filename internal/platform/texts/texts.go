// Package texts manages versioned form and legal texts. A published version is never changed.
package texts

import (
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
)

// Version is one published text version.
type Version struct {
	Key       string    `json:"schluessel"`
	Version   int       `json:"fassung"`
	Content   string    `json:"inhalt"`
	ValidFrom time.Time `json:"gueltig_ab"`
	CreatedBy string    `json:"erstellt_von"`
}

func from(r *core.Record) Version {
	return Version{r.GetString("key"), r.GetInt("version"), r.GetString("content"), r.GetDateTime("valid_from").Time(), r.GetString("created_by")}
}

// Current returns the newest version already valid at now. Without any version: version 0 and empty content.
func Current(app core.App, key string, now time.Time) (Version, error) {
	var recs []*core.Record
	err := app.RecordQuery("texts").
		AndWhere(dbx.HashExp{"key": key}).
		AndWhere(dbx.NewExp("valid_from <= {:n}", dbx.Params{"n": clock.DB(now)})).
		OrderBy("version DESC").Limit(1).All(&recs)
	if err != nil {
		return Version{}, err
	}
	if len(recs) == 0 {
		return Version{Key: key}, nil
	}
	return from(recs[0]), nil
}

// All returns all versions of a key, newest first.
func All(app core.App, key string) ([]Version, error) {
	recs, err := app.FindRecordsByFilter("texts", "key = {:k}", "-version", 0, 0, dbx.Params{"k": key})
	if err != nil {
		return nil, err
	}
	out := make([]Version, 0, len(recs))
	for _, r := range recs {
		out = append(out, from(r))
	}
	return out, nil
}

// Publish adds a new version. Existing versions stay unchanged.
func Publish(app core.App, key, content, by string, validFrom time.Time) (Version, error) {
	var last int
	if err := app.DB().NewQuery("SELECT COALESCE(MAX(version),0) FROM texts WHERE key = {:k}").
		Bind(dbx.Params{"k": key}).Row(&last); err != nil {
		return Version{}, err
	}
	col, err := app.FindCachedCollectionByNameOrId("texts")
	if err != nil {
		return Version{}, err
	}
	r := core.NewRecord(col)
	r.Set("key", key)
	r.Set("version", last+1)
	r.Set("content", content)
	r.Set("valid_from", validFrom.UTC())
	r.Set("created_by", by)
	if err := app.Save(r); err != nil {
		return Version{}, err
	}
	return from(r), nil
}

// Exists checks a version submitted by a form. Version 0 means "no text maintained" and is only valid then.
func Exists(app core.App, key string, version int) bool {
	if version == 0 {
		n, _ := app.CountRecords("texts", dbx.HashExp{"key": key})
		return n == 0
	}
	n, _ := app.CountRecords("texts", dbx.HashExp{"key": key, "version": version})
	return n == 1
}
