// Package schema creates PocketBase collections with locked API rules.
package schema

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
)

// New creates a collection. All API rules stay nil, so only superusers may use the built-in API.
func New(name string, fields ...core.Field) *core.Collection {
	c := core.NewBaseCollection(name)
	c.ListRule, c.ViewRule, c.CreateRule, c.UpdateRule, c.DeleteRule = nil, nil, nil, nil, nil
	for _, f := range fields {
		c.Fields.Add(f)
	}
	c.Fields.Add(&core.AutodateField{Name: "created", OnCreate: true})
	c.Fields.Add(&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true})
	return c
}

// Index adds an index named after the collection.
func Index(c *core.Collection, unique bool, columns string, where string) {
	c.AddIndex(fmt.Sprintf("idx_%s_%d", c.Name, len(c.Indexes)+1), unique, columns, where)
}

// Save stores several collections.
func Save(app core.App, cs ...*core.Collection) error {
	for _, c := range cs {
		if err := app.Save(c); err != nil {
			return fmt.Errorf("collection %s: %w", c.Name, err)
		}
	}
	return nil
}

func Text(name string) *core.TextField           { return &core.TextField{Name: name, Max: 5000} }
func Required(name string) *core.TextField       { return &core.TextField{Name: name, Max: 500, Required: true} }
func Long(name string, max int) *core.TextField  { return &core.TextField{Name: name, Max: max} }
func Int(name string) *core.NumberField          { return &core.NumberField{Name: name, OnlyInt: true} }
func Bool(name string) *core.BoolField           { return &core.BoolField{Name: name} }
func JSON(name string) *core.JSONField           { return &core.JSONField{Name: name, MaxSize: 1 << 20} }
func Instant(name string) *core.DateField        { return &core.DateField{Name: name} }
func Email(name string) *core.EmailField         { return &core.EmailField{Name: name} }

// Day is a calendar day stored as text YYYY-MM-DD.
func Day(name string) *core.TextField {
	return &core.TextField{Name: name, Max: 10, Pattern: `^\d{4}-\d{2}-\d{2}$`}
}

// Select is a required single choice. The first value is the initial state.
func Select(name string, values ...string) *core.SelectField {
	return &core.SelectField{Name: name, Values: values, MaxSelect: 1, Required: true}
}

func Relation(name, collectionID string, cascade bool) *core.RelationField {
	return &core.RelationField{Name: name, CollectionId: collectionID, MaxSelect: 1, CascadeDelete: cascade}
}
