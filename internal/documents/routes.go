package documents

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"path"
	"strconv"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

var anyone = []string{access.SignedIn}

var rightAPI = map[int]string{None: "", Read: "lesen", Write: "schreiben"}

func folderJSON(f *core.Record, right int) map[string]any {
	return map[string]any{"id": f.Id, "name": f.GetString("name"), "pfad": f.GetString("path"), "eltern": f.GetString("parent"), "recht": rightAPI[right]}
}

type docRow struct {
	ID       string `db:"id"`
	Folder   string `db:"folder"`
	Title    string `db:"title"`
	Tags     string `db:"tags"`
	Current  int    `db:"current_version"`
	By       string `db:"created_by"`
	Updated  string `db:"updated"`
	Deleted  string `db:"deleted_at"`
	Path     string `db:"path"`
	Filename string `db:"filename"`
	Size     int    `db:"size"`
}

const docSelect = `SELECT d.id, d.folder, d.title, d.tags, d.current_version, d.created_by, d.updated, d.deleted_at, f.path,
	COALESCE(v.filename, '') AS filename, COALESCE(v.size, 0) AS size
	FROM documents d JOIN folders f ON f.id = d.folder
	LEFT JOIN versions v ON v.document = d.id AND v.number = d.current_version `

func (d docRow) json(right int) map[string]any {
	m := map[string]any{"id": d.ID, "ordner": d.Folder, "titel": d.Title, "schlagworte": d.Tags, "aktuelle_version": d.Current,
		"erstellt_von": d.By, "geaendert": d.Updated, "pfad": d.Path, "dateiname": d.Filename, "groesse": d.Size, "recht": rightAPI[right]}
	if d.Deleted != "" {
		m["geloescht_am"] = d.Deleted
	}
	return m
}

// jsonFor hides the folder of a document that is only shared on its own: the folder stays secret, like any 404.
func (d docRow) jsonFor(r *rights, right int) map[string]any {
	m := d.json(right)
	if !r.admin && r.Folder(d.Folder) < Read {
		delete(m, "ordner")
		delete(m, "pfad")
	}
	return m
}

// docRight treats documents in the trash as invisible for readers.
func docRight(r *rights, doc *core.Record) int {
	lvl := r.Document(doc)
	if !doc.GetDateTime("deleted_at").IsZero() && lvl < Write {
		return None
	}
	return lvl
}

// multipartFile parses the upload with a size limit and returns the field values.
func multipartFile(e *core.RequestEvent) (*multipart.FileHeader, map[string]string, error) {
	e.Request.Body = http.MaxBytesReader(e.Response, e.Request.Body, MaxUpload+(1<<20))
	if err := e.Request.ParseMultipartForm(8 << 20); err != nil {
		if strings.Contains(err.Error(), "too large") {
			return nil, nil, web.TooLarge()
		}
		return nil, nil, web.InvalidMsg("Die Anfrage ist nicht lesbar.")
	}
	vals := map[string]string{}
	for k, v := range e.Request.MultipartForm.Value {
		if len(v) > 0 {
			vals[k] = v[0]
		}
	}
	var fh *multipart.FileHeader
	if fs := e.Request.MultipartForm.File["datei"]; len(fs) == 1 {
		fh = fs[0]
	}
	return fh, vals, nil
}

func registerRoutes(s *app.Service, in *auth.Internal) {
	load := func(p *access.Person) (*rights, error) { return Rights(s.App, p) }
	// folder returns the folder when the person has at least the given right; otherwise 404 hides it.
	folder := func(r *rights, id string, need int) (*core.Record, error) {
		f, err := s.App.FindRecordById("folders", id)
		if err != nil || r.Folder(f.Id) < Read {
			return nil, web.NotFound()
		}
		if r.Folder(f.Id) < need {
			return nil, web.Forbidden()
		}
		return f, nil
	}
	document := func(r *rights, id string, need int) (*core.Record, error) {
		d, err := s.App.FindRecordById("documents", id)
		if err != nil || docRight(r, d) < Read {
			return nil, web.NotFound()
		}
		if docRight(r, d) < need {
			return nil, web.Forbidden()
		}
		return d, nil
	}
	// parentWrite checks the right to create, rename or delete below parent. Areas belong to the admin role.
	parentWrite := func(r *rights, parent string) error {
		if parent == "" {
			if !r.Admin() {
				return web.Forbidden()
			}
			return nil
		}
		_, err := folder(r, parent, Write)
		return err
	}
	docs := func(where string, params dbx.Params) ([]docRow, error) {
		var rows []docRow
		err := s.App.DB().NewQuery(docSelect + where).Bind(params).All(&rows)
		return rows, err
	}
	visibleDocs := func(r *rights, rows []docRow) []map[string]any {
		out := []map[string]any{}
		for _, d := range rows {
			lvl := max(r.docs[d.ID], r.Folder(d.Folder))
			if r.admin {
				lvl = Write
			}
			if lvl >= Read {
				out = append(out, d.jsonFor(r, lvl))
			}
		}
		return out
	}

	in.GET("/bereiche", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		tops, err := s.App.FindRecordsByFilter("folders", "parent = ''", "name", 0, 0)
		if err != nil {
			return err
		}
		areas := []map[string]any{}
		for _, f := range tops {
			if lvl := r.Folder(f.Id); lvl >= Read {
				areas = append(areas, folderJSON(f, lvl))
			}
		}
		sharedFolders, sharedDocs := r.SharedRoots()
		sf := []map[string]any{}
		if len(sharedFolders) > 0 {
			recs, _ := s.App.FindRecordsByIds("folders", sharedFolders)
			for _, f := range recs {
				sf = append(sf, folderJSON(f, r.Folder(f.Id)))
			}
		}
		sd := []map[string]any{}
		for _, id := range sharedDocs {
			rows, err := docs("WHERE d.id = {:id} AND d.deleted_at = ''", dbx.Params{"id": id})
			if err != nil {
				return err
			}
			if len(rows) == 1 && r.Folder(rows[0].Folder) < Read {
				sd = append(sd, rows[0].jsonFor(r, r.docs[id]))
			}
		}
		// Filter by rights before cutting, or someone with few rights would miss their own documents.
		recent, err := docs("WHERE d.deleted_at = '' ORDER BY d.updated DESC", nil)
		if err != nil {
			return err
		}
		latest := visibleDocs(r, recent)
		if len(latest) > 10 {
			latest = latest[:10]
		}
		return e.JSON(200, map[string]any{"bereiche": areas, "freigegebene_ordner": sf, "freigegebene_dokumente": sd, "zuletzt": latest, "verwaltung": r.Admin()})
	})

	in.GET("/ordner/{id}", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		f, err := folder(r, e.Request.PathValue("id"), Read)
		if err != nil {
			return err
		}
		subs, err := s.App.FindRecordsByFilter("folders", "parent = {:p}", "name", 0, 0, dbx.Params{"p": f.Id})
		if err != nil {
			return err
		}
		sl := []map[string]any{}
		for _, x := range subs {
			sl = append(sl, folderJSON(x, r.Folder(x.Id)))
		}
		rows, err := docs("WHERE d.folder = {:f} AND d.deleted_at = '' ORDER BY d.title", dbx.Params{"f": f.Id})
		if err != nil {
			return err
		}
		// Breadcrumb: only ancestors the person can read.
		crumbs := []map[string]any{}
		for cur := f.GetString("parent"); cur != ""; {
			a, err := s.App.FindRecordById("folders", cur)
			if err != nil || r.Folder(a.Id) < Read {
				break
			}
			crumbs = append([]map[string]any{folderJSON(a, r.Folder(a.Id))}, crumbs...)
			cur = a.GetString("parent")
		}
		return e.JSON(200, map[string]any{"ordner": folderJSON(f, r.Folder(f.Id)), "pfad_teile": crumbs, "unterordner": sl, "dokumente": visibleDocs(r, rows)})
	})
	in.POST("/ordner", anyone, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Name   string `json:"name"`
			Parent string `json:"eltern"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		r, err := load(p)
		if err != nil {
			return err
		}
		if err := parentWrite(r, b.Parent); err != nil {
			return err
		}
		col, _ := s.App.FindCachedCollectionByNameOrId("folders")
		f := core.NewRecord(col)
		if err := SaveFolder(s.App, f, b.Name, b.Parent, p); err != nil {
			return err
		}
		return e.JSON(201, folderJSON(f, Write))
	})
	in.PATCH("/ordner/{id}", anyone, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Name   *string `json:"name"`
			Parent *string `json:"eltern"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		r, err := load(p)
		if err != nil {
			return err
		}
		f, err := folder(r, e.Request.PathValue("id"), Read)
		if err != nil {
			return err
		}
		if err := parentWrite(r, f.GetString("parent")); err != nil {
			return err
		}
		name, parent := f.GetString("name"), f.GetString("parent")
		if b.Name != nil {
			name = *b.Name
		}
		if b.Parent != nil && *b.Parent != parent {
			if err := parentWrite(r, *b.Parent); err != nil {
				return err
			}
			parent = *b.Parent
		}
		if err := SaveFolder(s.App, f, name, parent, p); err != nil {
			return err
		}
		return e.JSON(200, folderJSON(f, r.Folder(f.Id)))
	})
	in.DELETE("/ordner/{id}", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		f, err := folder(r, e.Request.PathValue("id"), Read)
		if err != nil {
			return err
		}
		if err := parentWrite(r, f.GetString("parent")); err != nil {
			return err
		}
		if err := DeleteFolder(s.App, f.Id, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})

	in.POST("/ordner/{id}/dokumente", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		f, err := folder(r, e.Request.PathValue("id"), Write)
		if err != nil {
			return err
		}
		fh, vals, err := multipartFile(e)
		if err != nil {
			return err
		}
		d, err := Create(s.App, f.Id, vals["titel"], vals["schlagworte"], fh, p)
		if err != nil {
			return err
		}
		rows, err := docs("WHERE d.id = {:id}", dbx.Params{"id": d.Id})
		if err != nil || len(rows) != 1 {
			return err
		}
		return e.JSON(201, rows[0].json(Write))
	})
	in.GET("/dokumente/{id}", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		d, err := document(r, e.Request.PathValue("id"), Read)
		if err != nil {
			return err
		}
		rows, err := docs("WHERE d.id = {:id}", dbx.Params{"id": d.Id})
		if err != nil || len(rows) != 1 {
			return err
		}
		out := rows[0].jsonFor(r, docRight(r, d))
		vs, err := s.App.FindRecordsByFilter("versions", "document = {:d}", "-number", 0, 0, dbx.Params{"d": d.Id})
		if err != nil {
			return err
		}
		vl := []map[string]any{}
		for _, v := range vs {
			vl = append(vl, map[string]any{"nummer": v.GetInt("number"), "dateiname": v.GetString("filename"), "groesse": v.GetInt("size"),
				"pruefsumme": v.GetString("checksum"), "hochgeladen_von": v.GetString("uploaded_by"), "kommentar": v.GetString("comment"),
				"hochgeladen_am": v.GetDateTime("created").Time().UTC()})
		}
		out["versionen"] = vl
		return e.JSON(200, out)
	})
	in.PATCH("/dokumente/{id}", anyone, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Title  *string `json:"titel"`
			Tags   *string `json:"schlagworte"`
			Folder *string `json:"ordner"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		r, err := load(p)
		if err != nil {
			return err
		}
		d, err := document(r, e.Request.PathValue("id"), Write)
		if err != nil {
			return err
		}
		var changed []string
		if b.Title != nil {
			t := strings.TrimSpace(*b.Title)
			if t == "" || len(t) > 200 {
				return web.Invalid(map[string]string{"titel": "ungueltig"})
			}
			d.Set("title", t)
			changed = append(changed, "title")
		}
		if b.Tags != nil {
			if len(*b.Tags) > 500 {
				return web.Invalid(map[string]string{"schlagworte": "zu_lang"})
			}
			d.Set("tags", strings.TrimSpace(*b.Tags))
			changed = append(changed, "tags")
		}
		if b.Folder != nil && *b.Folder != d.GetString("folder") {
			if _, err := folder(r, *b.Folder, Write); err != nil {
				return err
			}
			d.Set("folder", *b.Folder)
			changed = append(changed, "folder")
		}
		err = s.App.RunInTransaction(func(tx core.App) error {
			if err := tx.Save(d); err != nil {
				return err
			}
			return audit.Log(tx, p, "dokument_geaendert", "documents", d.Id, changed...)
		})
		if err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.DELETE("/dokumente/{id}", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		d, err := document(r, e.Request.PathValue("id"), Write)
		if err != nil {
			return err
		}
		if err := Trash(s.App, d.Id, true, s.Clock(), p); err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.POST("/dokumente/{id}/wiederherstellen", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		d, err := document(r, e.Request.PathValue("id"), Write)
		if err != nil {
			return err
		}
		if err := Trash(s.App, d.Id, false, s.Clock(), p); err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.POST("/dokumente/{id}/versionen", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		d, err := document(r, e.Request.PathValue("id"), Write)
		if err != nil {
			return err
		}
		fh, vals, err := multipartFile(e)
		if err != nil {
			return err
		}
		base, err := strconv.Atoi(vals["basis"])
		if err != nil {
			return web.Invalid(map[string]string{"basis": "pflicht"})
		}
		n, err := AddVersion(s.App, d.Id, base, fh, vals["kommentar"], p)
		if err != nil {
			return err
		}
		return e.JSON(201, map[string]int{"nummer": n})
	})
	versionOf := func(e *core.RequestEvent, d *core.Record) (*core.Record, error) {
		n, err := strconv.Atoi(e.Request.PathValue("nummer"))
		if err != nil {
			return nil, web.NotFound()
		}
		v, err := s.App.FindFirstRecordByFilter("versions", "document = {:d} && number = {:n}", dbx.Params{"d": d.Id, "n": n})
		if err != nil {
			return nil, web.NotFound()
		}
		return v, nil
	}
	in.GET("/dokumente/{id}/versionen/{nummer}/inhalt", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		d, err := document(r, e.Request.PathValue("id"), Read)
		if err != nil {
			return err
		}
		v, err := versionOf(e, d)
		if err != nil {
			return err
		}
		fsys, err := s.App.NewFilesystem()
		if err != nil {
			return err
		}
		defer fsys.Close()
		rd, err := fsys.GetReader(v.BaseFilesPath() + "/" + v.GetString("file"))
		if err != nil {
			return err
		}
		defer rd.Close()
		h := e.Response.Header()
		// Always a download: an uploaded HTML or SVG file must never run under the service address.
		h.Set("Content-Type", "application/octet-stream")
		h.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": v.GetString("filename")}))
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "private, no-store")
		h.Set("Content-Length", strconv.Itoa(v.GetInt("size")))
		e.Response.WriteHeader(200)
		_, err = io.Copy(e.Response, rd)
		return err
	})
	// Same right as the download. The preview is made from the stored file each time and is not kept.
	in.GET("/dokumente/{id}/versionen/{nummer}/vorschau", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		d, err := document(r, e.Request.PathValue("id"), Read)
		if err != nil {
			return err
		}
		v, err := versionOf(e, d)
		if err != nil {
			return err
		}
		fsys, err := s.App.NewFilesystem()
		if err != nil {
			return err
		}
		defer fsys.Close()
		rd, err := fsys.GetReader(v.BaseFilesPath() + "/" + v.GetString("file"))
		if err != nil {
			return err
		}
		defer rd.Close()
		img, err := preview(rd)
		if errors.Is(err, errNoPreview) {
			return web.NotFound()
		}
		if err != nil {
			return err
		}
		h := e.Response.Header()
		h.Set("Content-Type", "image/jpeg")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "private, no-store")
		return e.Blob(200, "image/jpeg", img)
	})
	in.POST("/dokumente/{id}/versionen/{nummer}/aktuell", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		d, err := document(r, e.Request.PathValue("id"), Write)
		if err != nil {
			return err
		}
		v, err := versionOf(e, d)
		if err != nil {
			return err
		}
		n, err := Restore(s.App, d.Id, v.GetInt("number"), p)
		if err != nil {
			return err
		}
		return e.JSON(201, map[string]int{"nummer": n})
	})

	in.GET("/suche", anyone, func(e *core.RequestEvent, p *access.Person) error {
		q := strings.ToLower(strings.TrimSpace(e.Request.URL.Query().Get("q")))
		if len(q) < 2 {
			return web.Invalid(map[string]string{"q": "zu_kurz"})
		}
		r, err := load(p)
		if err != nil {
			return err
		}
		like := "%" + escapeLike(q) + "%"
		rows, err := docs(`WHERE d.deleted_at = '' AND (LOWER(d.title) LIKE {:q} ESCAPE '\' OR LOWER(d.tags) LIKE {:q} ESCAPE '\'
			OR LOWER(f.path) LIKE {:q} ESCAPE '\' OR EXISTS (SELECT 1 FROM versions x WHERE x.document = d.id AND LOWER(x.filename) LIKE {:q} ESCAPE '\'))
			ORDER BY d.updated DESC`, dbx.Params{"q": like})
		if err != nil {
			return err
		}
		// A document shared on its own must not match by its hidden folder path.
		ql := strings.ToLower(q)
		own := rows[:0]
		for _, d := range rows {
			if r.admin || r.Folder(d.Folder) >= Read || strings.Contains(strings.ToLower(d.Title+" "+d.Tags), ql) {
				own = append(own, d)
				continue
			}
			// Any version's file name counts, as in the query above.
			var n int
			if err := s.App.DB().NewQuery(`SELECT COUNT(*) FROM versions WHERE document = {:d} AND LOWER(filename) LIKE {:q} ESCAPE '\'`).
				Bind(dbx.Params{"d": d.ID, "q": like}).Row(&n); err != nil {
				return err
			}
			if n > 0 {
				own = append(own, d)
			}
		}
		hits := visibleDocs(r, own)
		if len(hits) > 500 {
			hits = hits[:500]
		}
		return e.JSON(200, hits)
	})
	in.GET("/papierkorb", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		rows, err := docs("WHERE d.deleted_at != '' ORDER BY d.deleted_at DESC", nil)
		if err != nil {
			return err
		}
		out := []map[string]any{}
		for _, d := range rows {
			lvl := max(r.docs[d.ID], r.Folder(d.Folder))
			if r.admin || lvl == Write {
				out = append(out, d.jsonFor(r, Write))
			}
		}
		return e.JSON(200, out)
	})

	// --- shares
	shareTarget := func(r *rights, folderID, docID string) error {
		switch {
		case folderID != "" && docID == "":
			_, err := folder(r, folderID, Write)
			return err
		case docID != "" && folderID == "":
			_, err := document(r, docID, Write)
			return err
		}
		return web.Invalid(map[string]string{"ziel": "ordner_oder_dokument"})
	}
	in.GET("/freigaben", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		fid, did := e.Request.URL.Query().Get("ordner"), e.Request.URL.Query().Get("dokument")
		if err := shareTarget(r, fid, did); err != nil {
			return err
		}
		recs, err := s.App.FindRecordsByFilter("shares", "folder = {:f} && document = {:d}", "kind,recipient", 0, 0, dbx.Params{"f": fid, "d": did})
		if err != nil {
			return err
		}
		out := []map[string]any{}
		for _, x := range recs {
			out = append(out, shareJSON(s.App, x))
		}
		return e.JSON(200, out)
	})
	// All shares with their target, so a staff change can remove a person's single shares in one place.
	in.GET("/verwaltung/freigaben", []string{RoleAdmin}, func(e *core.RequestEvent, p *access.Person) error {
		recs, err := s.App.FindRecordsByFilter("shares", "id != ''", "kind,recipient", 0, 0)
		if err != nil {
			return err
		}
		out := []map[string]any{}
		for _, x := range recs {
			m := shareJSON(s.App, x)
			if f, err := s.App.FindRecordById("folders", x.GetString("folder")); err == nil {
				m["ordner"], m["ziel"] = f.Id, f.GetString("path")
			} else if d, err := s.App.FindRecordById("documents", x.GetString("document")); err == nil {
				m["dokument"], m["ziel"] = d.Id, d.GetString("title")
			}
			out = append(out, m)
		}
		return e.JSON(200, out)
	})
	in.POST("/freigaben", anyone, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Folder    string `json:"ordner"`
			Document  string `json:"dokument"`
			Kind      string `json:"art"`
			Recipient string `json:"empfaenger"`
			Right     string `json:"recht"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		r, err := load(p)
		if err != nil {
			return err
		}
		if err := shareTarget(r, b.Folder, b.Document); err != nil {
			return err
		}
		kind := map[string]string{"gruppe": "group", "person": "person"}[b.Kind]
		right := map[string]string{"lesen": "read", "schreiben": "write"}[b.Right]
		f := web.Fields{}
		f.If(kind == "", "art", "ungueltig")
		f.If(right == "", "recht", "ungueltig")
		f.If(kind == "group" && !groupName(b.Recipient), "empfaenger", "ungueltig")
		if kind == "person" {
			// Single shares only for persons who have signed in to S5 before.
			if _, err := s.App.FindFirstRecordByData("people", "sub", b.Recipient); err != nil {
				f.Set("empfaenger", "unbekannt")
			}
		}
		if err := f.Err(); err != nil {
			return err
		}
		var id string
		err = s.App.RunInTransaction(func(tx core.App) error {
			x, err := tx.FindFirstRecordByFilter("shares", "folder = {:f} && document = {:d} && kind = {:k} && recipient = {:r}",
				dbx.Params{"f": b.Folder, "d": b.Document, "k": kind, "r": b.Recipient})
			if err != nil {
				col, err := tx.FindCachedCollectionByNameOrId("shares")
				if err != nil {
					return err
				}
				x = core.NewRecord(col)
				x.Set("folder", b.Folder)
				x.Set("document", b.Document)
				x.Set("kind", kind)
				x.Set("recipient", b.Recipient)
			}
			x.Set("right", right)
			x.Set("granted_by", p.Name)
			if err := tx.Save(x); err != nil {
				return err
			}
			id = x.Id
			return audit.Log(tx, p, "freigabe_erteilt", "shares", x.Id, "right")
		})
		if err != nil {
			return err
		}
		return e.JSON(201, map[string]string{"id": id})
	})
	in.DELETE("/freigaben/{id}", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		x, err := s.App.FindRecordById("shares", e.Request.PathValue("id"))
		if err != nil {
			return web.NotFound()
		}
		if err := shareTarget(r, x.GetString("folder"), x.GetString("document")); err != nil {
			return err
		}
		err = s.App.RunInTransaction(func(tx core.App) error {
			if err := tx.Delete(x); err != nil {
				return err
			}
			// A restore must not bring a revoked share back.
			if err := retention.RecordManual(tx, "shares", x.Id); err != nil {
				return err
			}
			return audit.Log(tx, p, "freigabe_entzogen", "shares", x.Id)
		})
		if err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.GET("/personen", anyone, func(e *core.RequestEvent, p *access.Person) error {
		r, err := load(p)
		if err != nil {
			return err
		}
		if !r.CanWriteSomewhere() {
			return web.Forbidden()
		}
		q := strings.TrimSpace(e.Request.URL.Query().Get("q"))
		recs, err := s.App.FindRecordsByFilter("people", "name ~ {:q} || email ~ {:q}", "name", 20, 0, dbx.Params{"q": q})
		if err != nil {
			return err
		}
		out := []map[string]string{}
		for _, x := range recs {
			out = append(out, map[string]string{"sub": x.GetString("sub"), "name": x.GetString("name")})
		}
		return e.JSON(200, out)
	})

	in.GET("/ordner/{id}/export.zip", []string{RoleAdmin}, func(e *core.RequestEvent, p *access.Person) error {
		root, err := s.App.FindRecordById("folders", e.Request.PathValue("id"))
		if err != nil {
			return web.NotFound()
		}
		rootPath := root.GetString("path")
		rows, err := docs(`WHERE d.deleted_at = '' AND (f.path = {:p} OR f.path LIKE {:like} ESCAPE '\') ORDER BY f.path, d.title`,
			dbx.Params{"p": rootPath, "like": escapeLike(rootPath) + "/%"})
		if err != nil {
			return err
		}
		fsys, err := s.App.NewFilesystem()
		if err != nil {
			return err
		}
		defer fsys.Close()
		if err := audit.Log(s.App, p, "ordner_export", "folders", root.Id); err != nil {
			return err
		}
		h := e.Response.Header()
		h.Set("Content-Type", "application/zip")
		h.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": root.GetString("name") + ".zip"}))
		e.Response.WriteHeader(200)
		zw := zip.NewWriter(e.Response)
		// Folder entries first, so empty folders survive a move to another system.
		var paths []string
		if err := s.App.DB().NewQuery(`SELECT path FROM folders WHERE path = {:p} OR path LIKE {:like} ESCAPE '\' ORDER BY path`).
			Bind(dbx.Params{"p": rootPath, "like": escapeLike(rootPath) + "/%"}).Column(&paths); err != nil {
			return err
		}
		for _, fp := range paths {
			rel := strings.TrimPrefix(strings.TrimPrefix(fp, rootPath), "/")
			if _, err := zw.Create(path.Join(root.GetString("name"), rel) + "/"); err != nil {
				return err
			}
		}
		used := map[string]int{}
		for _, d := range rows {
			v, err := s.App.FindFirstRecordByFilter("versions", "document = {:d} && number = {:n}", dbx.Params{"d": d.ID, "n": d.Current})
			if err != nil {
				return err
			}
			rel := strings.TrimPrefix(strings.TrimPrefix(d.Path, rootPath), "/")
			name := path.Join(root.GetString("name"), rel, v.GetString("filename"))
			if used[name]++; used[name] > 1 {
				ext := path.Ext(name)
				name = fmt.Sprintf("%s (%d)%s", strings.TrimSuffix(name, ext), used[name], ext)
			}
			w, err := zw.Create(name)
			if err != nil {
				return err
			}
			rd, err := fsys.GetReader(v.BaseFilesPath() + "/" + v.GetString("file"))
			if err != nil {
				return err
			}
			_, err = io.Copy(w, rd)
			rd.Close()
			if err != nil {
				return err
			}
		}
		return zw.Close()
	})
}

func shareJSON(app core.App, x *core.Record) map[string]any {
	m := map[string]any{"id": x.Id, "art": map[string]string{"group": "gruppe", "person": "person"}[x.GetString("kind")],
		"empfaenger": x.GetString("recipient"), "recht": rightAPI[rightLevel[x.GetString("right")]], "erteilt_von": x.GetString("granted_by")}
	if x.GetString("kind") == "person" {
		if pr, err := app.FindFirstRecordByData("people", "sub", x.GetString("recipient")); err == nil {
			m["name"] = pr.GetString("name")
		}
	}
	return m
}
