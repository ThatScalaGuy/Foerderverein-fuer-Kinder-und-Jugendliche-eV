package documents

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"mime/multipart"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Extensions are the accepted file types.
var Extensions = []string{".pdf", ".docx", ".doc", ".xlsx", ".xls", ".pptx", ".odt", ".ods", ".odp", ".txt", ".csv", ".md", ".jpg", ".jpeg", ".png"}

// cleanName keeps the base name of an upload and refuses control characters and path parts.
func cleanName(name string) (string, error) {
	name = strings.TrimSpace(path.Base(strings.ReplaceAll(name, "\\", "/")))
	if name == "" || name == "." || name == "/" || len(name) > 200 {
		return "", web.Invalid(map[string]string{"datei": "name_ungueltig"})
	}
	for _, c := range name {
		if c < 0x20 || c == 0x7f {
			return "", web.Invalid(map[string]string{"datei": "name_ungueltig"})
		}
	}
	if !slices.Contains(Extensions, strings.ToLower(path.Ext(name))) {
		return "", web.Invalid(map[string]string{"datei": "typ_nicht_erlaubt"})
	}
	return name, nil
}

// upload holds a checked file.
type upload struct {
	name     string
	size     int64
	checksum string
	file     *filesystem.File
}

func readUpload(fh *multipart.FileHeader) (*upload, error) {
	if fh == nil {
		return nil, web.Invalid(map[string]string{"datei": "pflicht"})
	}
	name, err := cleanName(fh.Filename)
	if err != nil {
		return nil, err
	}
	if fh.Size > MaxUpload {
		return nil, web.TooLarge()
	}
	if fh.Size == 0 {
		return nil, web.Invalid(map[string]string{"datei": "leer"})
	}
	f, err := fh.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return nil, err
	}
	file, err := filesystem.NewFileFromMultipart(fh)
	if err != nil {
		return nil, err
	}
	return &upload{name: name, size: fh.Size, checksum: hex.EncodeToString(h.Sum(nil)), file: file}, nil
}

func addVersion(tx core.App, doc *core.Record, number int, u *upload, who *access.Person, comment string) error {
	col, err := tx.FindCachedCollectionByNameOrId("versions")
	if err != nil {
		return err
	}
	v := core.NewRecord(col)
	v.Set("document", doc.Id)
	v.Set("number", number)
	v.Set("file", u.file)
	v.Set("filename", u.name)
	v.Set("size", u.size)
	v.Set("checksum", u.checksum)
	v.Set("uploaded_by", who.Name)
	v.Set("comment", strings.TrimSpace(comment))
	if err := tx.Save(v); err != nil {
		return err
	}
	doc.Set("current_version", number)
	return tx.Save(doc)
}

// Create stores a document with version 1 in one transaction.
func Create(app core.App, folderID, title, tags string, fh *multipart.FileHeader, who *access.Person) (*core.Record, error) {
	u, err := readUpload(fh)
	if err != nil {
		return nil, err
	}
	title = strings.TrimSpace(title)
	if title == "" {
		title = strings.TrimSuffix(u.name, path.Ext(u.name))
	}
	if len(title) > 200 {
		return nil, web.Invalid(map[string]string{"titel": "zu_lang"})
	}
	var doc *core.Record
	err = app.RunInTransaction(func(tx core.App) error {
		col, err := tx.FindCachedCollectionByNameOrId("documents")
		if err != nil {
			return err
		}
		doc = core.NewRecord(col)
		doc.Set("folder", folderID)
		doc.Set("title", title)
		doc.Set("tags", strings.TrimSpace(tags))
		doc.Set("created_by", who.Name)
		if err := tx.Save(doc); err != nil {
			return err
		}
		if err := addVersion(tx, doc, 1, u, who, ""); err != nil {
			return err
		}
		return audit.Log(tx, who, "dokument_angelegt", "documents", doc.Id)
	})
	return doc, err
}

// ErrStale is returned when the base version is no longer current.
var ErrStale = errors.New("stale base version")

// AddVersion stores a new version on top of base. A newer version in between gives 409.
func AddVersion(app core.App, docID string, base int, fh *multipart.FileHeader, comment string, who *access.Person) (int, error) {
	u, err := readUpload(fh)
	if err != nil {
		return 0, err
	}
	var number int
	err = app.RunInTransaction(func(tx core.App) error {
		doc, err := tx.FindRecordById("documents", docID)
		if err != nil {
			return web.NotFound()
		}
		if cur := doc.GetInt("current_version"); cur != base {
			e := web.Conflict("Inzwischen gibt es eine neuere Version. Bitte laden Sie die aktuelle Version herunter und übertragen Sie Ihre Änderungen.")
			e.Extra = map[string]any{"aktuelle_version": cur}
			return e
		}
		number = base + 1
		if err := addVersion(tx, doc, number, u, who, comment); err != nil {
			return err
		}
		return audit.Log(tx, who, "version_hochgeladen", "documents", doc.Id)
	})
	return number, err
}

// Restore makes an old version current by copying it as a new version (G9).
func Restore(app core.App, docID string, number int, who *access.Person) (int, error) {
	old, err := app.FindFirstRecordByFilter("versions", "document = {:d} && number = {:n}", dbx.Params{"d": docID, "n": number})
	if err != nil {
		return 0, web.NotFound()
	}
	fsys, err := app.NewFilesystem()
	if err != nil {
		return 0, err
	}
	defer fsys.Close()
	file, err := fsys.GetReuploadableFile(old.BaseFilesPath()+"/"+old.GetString("file"), false)
	if err != nil {
		return 0, err
	}
	u := &upload{name: old.GetString("filename"), size: int64(old.GetInt("size")), checksum: old.GetString("checksum"), file: file}
	var next int
	err = app.RunInTransaction(func(tx core.App) error {
		doc, err := tx.FindRecordById("documents", docID)
		if err != nil {
			return web.NotFound()
		}
		next = doc.GetInt("current_version") + 1
		if err := addVersion(tx, doc, next, u, who, "Wiederhergestellt aus Version "+strconv.Itoa(number)); err != nil {
			return err
		}
		return audit.Log(tx, who, "version_wiederhergestellt", "documents", doc.Id)
	})
	return next, err
}

// Trash moves a document to the trash or back.
func Trash(app core.App, docID string, deleted bool, now time.Time, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		doc, err := tx.FindRecordById("documents", docID)
		if err != nil {
			return web.NotFound()
		}
		action := "dokument_geloescht"
		if deleted {
			doc.Set("deleted_at", now.UTC())
		} else {
			doc.Set("deleted_at", "")
			action = "dokument_wiederhergestellt"
		}
		if err := tx.Save(doc); err != nil {
			return err
		}
		return audit.Log(tx, who, action, "documents", doc.Id, "deleted_at")
	})
}

// FolderPath builds the full path below the parent.
func FolderPath(app core.App, parentID, name string) (string, error) {
	if parentID == "" {
		return name, nil
	}
	p, err := app.FindRecordById("folders", parentID)
	if err != nil {
		return "", err
	}
	return p.GetString("path") + "/" + name, nil
}

// SaveFolder creates or renames/moves a folder and updates the paths below it.
func SaveFolder(app core.App, f *core.Record, name, parentID string, who *access.Person) error {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 100 || strings.ContainsAny(name, "/\\") {
		return web.Invalid(map[string]string{"name": "ungueltig"})
	}
	return app.RunInTransaction(func(tx core.App) error {
		// A folder must not move below itself.
		for cur := parentID; cur != "" && !f.IsNew(); {
			if cur == f.Id {
				return web.Invalid(map[string]string{"eltern": "zyklus"})
			}
			p, err := tx.FindRecordById("folders", cur)
			if err != nil {
				return web.Invalid(map[string]string{"eltern": "unbekannt"})
			}
			cur = p.GetString("parent")
		}
		if n, _ := tx.CountRecords("folders", dbx.HashExp{"parent": parentID, "name": name}, dbx.Not(dbx.HashExp{"id": f.Id})); n > 0 {
			return web.Invalid(map[string]string{"name": "vergeben"})
		}
		oldPath := f.GetString("path")
		newPath, err := FolderPath(tx, parentID, name)
		if err != nil {
			return web.Invalid(map[string]string{"eltern": "unbekannt"})
		}
		f.Set("name", name)
		f.Set("parent", parentID)
		f.Set("path", newPath)
		if err := tx.Save(f); err != nil {
			return err
		}
		if oldPath != "" && oldPath != newPath {
			if _, err := tx.DB().NewQuery("UPDATE folders SET path = {:new} || substr(path, {:n}) WHERE path LIKE {:like} ESCAPE '\\'").
				Bind(dbx.Params{"new": newPath, "n": len(oldPath) + 1, "like": escapeLike(oldPath) + "/%"}).Execute(); err != nil {
				return err
			}
		}
		return audit.Log(tx, who, "ordner_gespeichert", "folders", f.Id, "name", "parent")
	})
}

func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

// DeleteFolder removes an empty folder. Documents in the trash count as content.
func DeleteFolder(app core.App, id string, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		f, err := tx.FindRecordById("folders", id)
		if err != nil {
			return web.NotFound()
		}
		subs, _ := tx.CountRecords("folders", dbx.HashExp{"parent": id})
		docs, _ := tx.CountRecords("documents", dbx.HashExp{"folder": id})
		if subs+docs > 0 {
			return web.Conflict("Der Ordner ist nicht leer. Auch Dokumente im Papierkorb zählen.")
		}
		if err := tx.Delete(f); err != nil {
			return err
		}
		if err := retention.RecordManual(tx, "folders", id); err != nil {
			return err
		}
		return audit.Log(tx, who, "ordner_geloescht", "folders", id)
	})
}
