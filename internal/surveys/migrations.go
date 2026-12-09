package surveys

import (
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/schema"
)

// migrateCollections creates the tables of S4. Nothing here refers to members or care registrations.
func migrateCollections(app core.App) error {
	surveys := schema.New("surveys",
		&core.TextField{Name: "slug", Required: true, Max: 40, Pattern: `^[a-z0-9-]+$`},
		schema.Required("title"),
		schema.Long("intro", 5000),
		schema.Select("status", "draft", "open", "closed"),
		schema.Instant("deadline"),
		schema.Instant("closed_at"), // start of the deletion period
		&core.NumberField{Name: "version", OnlyInt: true},
		schema.JSON("fields"),  // fields of the current version
		schema.JSON("history"), // fields of the earlier versions, index = version - 1
	)
	schema.Index(surveys, true, "slug", "")
	if err := schema.Save(app, surveys); err != nil {
		return err
	}
	answers := schema.New("answers",
		schema.Relation("survey", surveys.Id, true),
		&core.NumberField{Name: "version", OnlyInt: true},
		schema.JSON("values"),
		&core.NumberField{Name: "privacy_version", OnlyInt: true},
		&core.TextField{Name: "request_key", Max: 64},
		&core.TextField{Name: "content_hash", Max: 64},
	)
	schema.Index(answers, true, "request_key", "")
	schema.Index(answers, false, "survey, version", "")
	return schema.Save(app, answers)
}
