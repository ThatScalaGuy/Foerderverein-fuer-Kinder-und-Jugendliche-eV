package documents

import (
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/schema"
)

// MaxUpload is the largest accepted file.
const MaxUpload = 25 << 20

func migrateCollections(app core.App) error {
	folders := schema.New("folders",
		schema.Required("name"), schema.Long("path", 2000),
	)
	if err := schema.Save(app, folders); err != nil {
		return err
	}
	folders.Fields.Add(&core.RelationField{Name: "parent", CollectionId: folders.Id, MaxSelect: 1})
	schema.Index(folders, true, "parent, name", "")
	if err := schema.Save(app, folders); err != nil {
		return err
	}
	docs := schema.New("documents",
		&core.RelationField{Name: "folder", CollectionId: folders.Id, MaxSelect: 1, Required: true},
		schema.Required("title"), schema.Long("tags", 500),
		schema.Int("current_version"), schema.Long("created_by", 200), schema.Instant("deleted_at"),
	)
	schema.Index(docs, false, "folder", "")
	if err := schema.Save(app, docs); err != nil {
		return err
	}
	versions := schema.New("versions",
		schema.Relation("document", docs.Id, true),
		schema.Int("number"),
		&core.FileField{Name: "file", MaxSelect: 1, MaxSize: MaxUpload, Protected: true, Required: true},
		schema.Required("filename"), schema.Int("size"), schema.Long("checksum", 64),
		schema.Long("uploaded_by", 200), schema.Long("comment", 500),
	)
	schema.Index(versions, true, "document, number", "")
	shares := schema.New("shares",
		schema.Relation("folder", folders.Id, true),
		schema.Relation("document", docs.Id, true),
		schema.Select("kind", "group", "person"),
		schema.Required("recipient"), // group name or person sub
		schema.Select("right", "read", "write"),
		schema.Long("granted_by", 200),
	)
	schema.Index(shares, true, "folder, document, kind, recipient", "")
	return schema.Save(app, versions, shares)
}
