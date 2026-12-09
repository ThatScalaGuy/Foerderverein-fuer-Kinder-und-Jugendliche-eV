package membership

import (
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/schema"
)

func personFields() []core.Field {
	return []core.Field{
		schema.Required("first_name"), schema.Required("last_name"),
		schema.Required("street"), &core.TextField{Name: "zip", Required: true, Max: 10},
		schema.Required("city"), schema.Email("email"), schema.Long("phone", 50),
	}
}

// migrateCollections creates the tables of S2.
func migrateCollections(app core.App) error {
	apps := schema.New("applications", append(personFields(),
		schema.Select("status", "received", "in_review", "admitted", "rejected", "withdrawn"),
		schema.Required("request_key"), schema.Text("content_hash"),
		schema.JSON("relatives"), // [{role, first_name, last_name, email, in_distribution}]
		schema.Long("account_holder", 200), schema.Long("iban_cipher", 500), schema.Long("iban_last4", 4),
		schema.Int("mandate_version"), schema.Int("privacy_version"),
		schema.Day("wished_start"),
		schema.Long("note", 2000), schema.Long("decided_by", 200), schema.Instant("decided_at"),
		schema.Text("member_id"), // plain id: the member may be deleted after exit
	)...)
	schema.Index(apps, true, "request_key", "")
	schema.Index(apps, false, "status", "")
	if err := schema.Save(app, apps); err != nil {
		return err
	}

	members := schema.New("members", append(personFields(),
		&core.NumberField{Name: "member_number", OnlyInt: true, Required: true, Min: ptr(1)},
		schema.Select("status", "active", "cancelled"),
		schema.Day("joined_on"),
		&core.TextField{Name: "exit_on", Max: 10, Pattern: `^(\d{4}-\d{2}-\d{2})?$`},
		schema.Select("source", "form", "manual", "import"),
		schema.Text("application_id"), schema.Long("note", 2000),
	)...)
	schema.Index(members, true, "member_number", "")
	schema.Index(members, false, "last_name", "")
	if err := schema.Save(app, members); err != nil {
		return err
	}

	relatives := schema.New("relatives",
		schema.Relation("member", members.Id, true),
		schema.Select("role", "guardian", "child"),
		schema.Required("first_name"), schema.Required("last_name"),
		schema.Email("email"), schema.Bool("in_distribution"),
	)
	schema.Index(relatives, false, "member", "")

	mandates := schema.New("mandates",
		&core.RelationField{Name: "member", CollectionId: members.Id, MaxSelect: 1}, // emptied at exit, no cascade
		&core.NumberField{Name: "member_number", OnlyInt: true, Required: true},
		schema.Required("reference"),
		schema.Required("account_holder"), schema.Required("iban_cipher"), &core.TextField{Name: "iban_last4", Max: 4},
		schema.Instant("granted_at"), schema.Int("mandate_version"), schema.JSON("evidence"),
		schema.Select("status", "active", "replaced", "ended"),
		&core.TextField{Name: "ended_on", Max: 10, Pattern: `^(\d{4}-\d{2}-\d{2})?$`},
	)
	schema.Index(mandates, true, "reference", "")
	schema.Index(mandates, true, "member", "status = 'active'")

	cancellations := schema.New("cancellations",
		schema.Select("status", "received", "assigned", "confirmed", "refused", "withdrawn"),
		schema.Required("request_key"), schema.Text("content_hash"),
		schema.Required("first_name"), schema.Required("last_name"), schema.Long("address", 500),
		schema.Email("email"), schema.Long("given_number", 20),
		&core.TextField{Name: "wished_end", Max: 10, Pattern: `^(\d{4}-\d{2}-\d{2})?$`},
		schema.Text("member_id"), // plain id: kept after the member record is gone
		&core.TextField{Name: "effective_on", Max: 10, Pattern: `^(\d{4}-\d{2}-\d{2})?$`},
		schema.Long("decided_by", 200), schema.Instant("decided_at"), schema.Long("note", 2000),
		schema.Select("source", "form", "manual"),
	)
	schema.Index(cancellations, true, "request_key", "")

	former := schema.New("former_members",
		&core.NumberField{Name: "member_number", OnlyInt: true, Required: true},
		schema.Required("first_name"), schema.Required("last_name"),
		schema.Day("joined_on"), schema.Day("exit_on"),
	)
	schema.Index(former, true, "member_number", "")

	counters := schema.New("counters", schema.Required("name"), schema.Int("value"))
	schema.Index(counters, true, "name", "")
	return schema.Save(app, relatives, mandates, cancellations, former, counters)
}

func ptr(f float64) *float64 { return &f }
