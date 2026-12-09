package schema

import "github.com/pocketbase/pocketbase/core"

// PlatformCollections creates the shared collections in the database of one service.
func PlatformCollections(app core.App) error {
	people := New("people", Required("sub"), Text("name"), Text("email"), Instant("last_login"))
	Index(people, true, "sub", "")
	if err := Save(app, people); err != nil {
		return err
	}

	sessions := New("sessions",
		Required("token_hash"),
		&core.RelationField{Name: "person", CollectionId: people.Id, MaxSelect: 1, CascadeDelete: true, Required: true},
		JSON("roles"), Required("csrf"), Instant("last_used"), Instant("expires"),
	)
	Index(sessions, true, "token_hash", "")

	mailings := New("mailings",
		Required("subject"), Long("body", 20000), Required("audience"),
		Select("status", "draft", "sending", "done", "cancelled"),
		Int("recipient_count"), Text("created_by"), Instant("sent_at"),
	)
	if err := Save(app, sessions, mailings); err != nil {
		return err
	}

	outbox := New("outbox",
		Required("key"), &core.EmailField{Name: "recipient", Required: true}, Required("template"), JSON("data"),
		Relation("mailing", mailings.Id, false),
		Select("status", "open", "sent", "failed", "abandoned"),
		Int("attempts"), Instant("next_attempt"), Instant("sent_at"), Text("error_code"),
		Bool("confirmation"),
	)
	Index(outbox, true, "key", "")
	Index(outbox, false, "status, next_attempt", "")
	Index(outbox, false, "recipient, confirmation", "")

	audit := New("audit_log",
		Text("actor_sub"), Text("actor_name"), Required("action"), Required("object_type"), Text("object_id"), JSON("fields"),
	)
	Index(audit, false, "object_type, object_id", "")

	texts := New("texts",
		Required("key"), &core.NumberField{Name: "version", OnlyInt: true, Required: true},
		Long("content", 50000), Instant("valid_from"), Text("created_by"),
	)
	Index(texts, true, "key, version", "")

	retention := New("retention",
		Required("data_type"), Int("days"), Day("decided_on"), Text("description"), Bool("approved"),
	)
	Index(retention, true, "data_type", "")

	runs := New("deletion_runs", Required("data_type"), Int("count"), Select("trigger", "run", "manual"))

	deleted := New("deleted", Required("object_type"), Required("object_id"))
	Index(deleted, true, "object_type, object_id", "")

	return Save(app, outbox, audit, texts, retention, runs, deleted)
}
