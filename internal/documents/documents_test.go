package documents_test

import (
	"archive/zip"
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/thatscalaguy/foerderverein/internal/documents"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/testutil"
)

var now = time.Date(2027, 3, 3, 9, 0, 0, 0, time.UTC)

func upload(t *testing.T, env *testutil.Env, path string, sess testutil.Session, filename, content string, fields map[string]string) testutil.Response {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	for k, v := range fields {
		_ = w.WriteField(k, v)
	}
	fw, _ := w.CreateFormFile("datei", filename)
	_, _ = fw.Write([]byte(content))
	_ = w.Close()
	req := httptest.NewRequest("POST", path, &buf)
	req.RemoteAddr = "192.0.2.1:1234"
	req.Header.Set("Content-Type", w.FormDataContentType())
	req.Header.Set("Origin", testutil.Origin)
	req.AddCookie(&http.Cookie{Name: auth.CookieSession, Value: sess.Token})
	req.Header.Set(auth.HeaderCSRF, sess.CSRF)
	return env.Raw(req)
}

type fixture struct {
	env              *testutil.Env
	admin, board, ag testutil.Session
	area, protocols  string
}

// setup: area "Verein" with folder "Vorstand" (group gruppe-vorstand writes) and "Aktion" (gruppe-aktion writes).
func setup(t *testing.T) *fixture {
	env := testutil.New(t, documents.Definition(), now)
	f := &fixture{env: env, admin: env.Login("admin", documents.RoleAdmin), board: env.Login("vorstand", "gruppe-vorstand"), ag: env.Login("aktion", "gruppe-aktion")}
	f.area = env.Do("POST", "/api/v1/internal/folders", map[string]string{"name": "Verein"}, &f.admin).Expect(t, 201).JSON(t)["id"].(string)
	f.protocols = env.Do("POST", "/api/v1/internal/folders", map[string]string{"name": "Vorstand", "eltern": f.area}, &f.admin).Expect(t, 201).JSON(t)["id"].(string)
	env.Do("POST", "/api/v1/internal/shares", map[string]string{"ordner": f.protocols, "art": "gruppe", "empfaenger": "gruppe-vorstand", "recht": "schreiben"}, &f.admin).Expect(t, 201)
	return f
}

func TestRightsSearchAndDirectLink(t *testing.T) {
	f := setup(t)
	// Areas only by the admin role.
	f.env.Do("POST", "/api/v1/internal/folders", map[string]string{"name": "Neu"}, &f.board).Expect(t, 403)

	prot := upload(t, f.env, "/api/v1/internal/folders/"+f.protocols+"/documents", f.board, "Protokoll 2027-03.pdf", "geheim", map[string]string{"titel": "Vorstandsprotokoll März"}).Expect(t, 201).JSON(t)
	flyer := upload(t, f.env, "/api/v1/internal/folders/"+f.protocols+"/documents", f.board, "flyer.pdf", "flyer", map[string]string{"titel": "Flyer Sommerfest"}).Expect(t, 201).JSON(t)
	protID, flyerID := prot["id"].(string), flyer["id"].(string)

	// The action group gets only the flyer.
	f.env.Do("POST", "/api/v1/internal/shares", map[string]string{"dokument": flyerID, "art": "gruppe", "empfaenger": "gruppe-aktion", "recht": "lesen"}, &f.board).Expect(t, 201)
	f.env.Do("GET", "/api/v1/internal/documents/"+flyerID+"/versions/1/content", nil, &f.ag).Expect(t, 200)
	for _, path := range []string{
		"/api/v1/internal/documents/" + protID,
		"/api/v1/internal/documents/" + protID + "/versions/1/content",
		"/api/v1/internal/folders/" + f.protocols,
	} {
		r := f.env.Do("GET", path, nil, &f.ag).Expect(t, 404)
		if strings.Contains(string(r.Body), "Protokoll") {
			t.Fatal("name leaked", path)
		}
	}
	hits := f.env.Do("GET", "/api/v1/internal/search?q=protokoll", nil, &f.ag).Expect(t, 200).List(t)
	if len(hits) != 0 {
		t.Fatal("search leaks", hits)
	}
	hits = f.env.Do("GET", "/api/v1/internal/search?q=sommerfest", nil, &f.ag).Expect(t, 200).List(t)
	if len(hits) != 1 {
		t.Fatal(hits)
	}
	areas := f.env.Do("GET", "/api/v1/internal/areas", nil, &f.ag).Expect(t, 200).JSON(t)
	if len(areas["bereiche"].([]any)) != 0 || len(areas["freigegebene_dokumente"].([]any)) != 1 {
		t.Fatal(areas)
	}
	// Read right does not allow a new version.
	upload(t, f.env, "/api/v1/internal/documents/"+flyerID+"/versions", f.ag, "flyer.pdf", "x", map[string]string{"basis": "1"}).Expect(t, 403)

	// Download headers.
	r := f.env.Do("GET", "/api/v1/internal/documents/"+protID+"/versions/1/content", nil, &f.board).Expect(t, 200)
	if string(r.Body) != "geheim" || !strings.HasPrefix(r.Header.Get("Content-Disposition"), "attachment") || r.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal(r.Header)
	}
	// Removing the group from the session ends the earlier allowed download.
	ag2 := f.env.Login("aktion", "gruppe-andere")
	f.env.Do("GET", "/api/v1/internal/documents/"+flyerID+"/versions/1/content", nil, &ag2).Expect(t, 404)
}

func TestVersionConflictAndRestore(t *testing.T) {
	f := setup(t)
	doc := upload(t, f.env, "/api/v1/internal/folders/"+f.protocols+"/documents", f.board, "plan.docx", "v1", nil).Expect(t, 201).JSON(t)
	id := doc["id"].(string)
	other := f.env.Login("vorstand2", "gruppe-vorstand")
	upload(t, f.env, "/api/v1/internal/documents/"+id+"/versions", f.board, "plan.docx", "v2 von A", map[string]string{"basis": "1"}).Expect(t, 201)
	r := upload(t, f.env, "/api/v1/internal/documents/"+id+"/versions", other, "plan.docx", "v2 von B", map[string]string{"basis": "1"}).Expect(t, 409).JSON(t)
	if r["aktuelle_version"].(float64) != 2 {
		t.Fatal(r)
	}
	f.env.Do("POST", "/api/v1/internal/documents/"+id+"/versions/1/current", nil, &other).Expect(t, 201)
	d := f.env.Do("GET", "/api/v1/internal/documents/"+id, nil, &f.board).Expect(t, 200).JSON(t)
	if d["aktuelle_version"].(float64) != 3 || len(d["versionen"].([]any)) != 3 {
		t.Fatal(d)
	}
	body := f.env.Do("GET", "/api/v1/internal/documents/"+id+"/versions/3/content", nil, &f.board).Expect(t, 200).Body
	if string(body) != "v1" {
		t.Fatalf("restored %q", body)
	}
}

func TestUploadLimits(t *testing.T) {
	f := setup(t)
	path := "/api/v1/internal/folders/" + f.protocols + "/documents"
	upload(t, f.env, path, f.board, "evil.html", "<script>", nil).Expect(t, 422)
	upload(t, f.env, path, f.board, "bild.svg", "<svg/>", nil).Expect(t, 422)
	upload(t, f.env, path, f.board, "leer.pdf", "", nil).Expect(t, 422)
	upload(t, f.env, path, f.ag, "a.pdf", "x", nil).Expect(t, 404)
}

func TestTrashSharesAndExport(t *testing.T) {
	f := setup(t)
	doc := upload(t, f.env, "/api/v1/internal/folders/"+f.protocols+"/documents", f.board, "a.pdf", "A", nil).Expect(t, 201).JSON(t)
	id := doc["id"].(string)
	sub := f.env.Do("POST", "/api/v1/internal/folders", map[string]string{"name": "2027", "eltern": f.protocols}, &f.board).Expect(t, 201).JSON(t)["id"].(string)
	upload(t, f.env, "/api/v1/internal/folders/"+sub+"/documents", f.board, "b.pdf", "B", nil).Expect(t, 201)

	f.env.Do("DELETE", "/api/v1/internal/documents/"+id, nil, &f.board).Expect(t, 204)
	if hits := f.env.Do("GET", "/api/v1/internal/search?q=a.pdf", nil, &f.board).Expect(t, 200).List(t); len(hits) != 0 {
		t.Fatal("deleted in search")
	}
	if trash := f.env.Do("GET", "/api/v1/internal/trash", nil, &f.board).Expect(t, 200).List(t); len(trash) != 1 {
		t.Fatal(trash)
	}
	f.env.Do("DELETE", "/api/v1/internal/folders/"+f.protocols, nil, &f.admin).Expect(t, 409)
	f.env.Do("POST", "/api/v1/internal/documents/"+id+"/restore", nil, &f.board).Expect(t, 204)

	// Person share only for known persons.
	f.env.Do("POST", "/api/v1/internal/shares", map[string]string{"ordner": sub, "art": "person", "empfaenger": "unbekannt", "recht": "lesen"}, &f.board).Expect(t, 422)
	share := f.env.Do("POST", "/api/v1/internal/shares", map[string]string{"ordner": sub, "art": "person", "empfaenger": "aktion", "recht": "lesen"}, &f.board).Expect(t, 201).JSON(t)
	if r := f.env.Do("GET", "/api/v1/internal/folders/"+sub, nil, &f.ag).Expect(t, 200).JSON(t); len(r["dokumente"].([]any)) != 1 {
		t.Fatal(r)
	}
	f.env.Do("GET", "/api/v1/internal/people?q=akt", nil, &f.ag).Expect(t, 403)
	// A revoked share is noted, so a restore cannot bring it back.
	f.env.Do("DELETE", "/api/v1/internal/shares/"+share["id"].(string), nil, &f.board).Expect(t, 204)
	if n, _ := f.env.App.CountRecords("deleted"); n != 1 {
		t.Fatal("revoked share not recorded", n)
	}
	f.env.Do("GET", "/api/v1/internal/admin/shares", nil, &f.board).Expect(t, 403)
	if all := f.env.Do("GET", "/api/v1/internal/admin/shares", nil, &f.admin).Expect(t, 200).List(t); len(all) == 0 || all[0]["ziel"] == nil {
		t.Fatal(all)
	}
	f.env.Do("POST", "/api/v1/internal/shares", map[string]string{"ordner": sub, "art": "person", "empfaenger": "aktion", "recht": "lesen"}, &f.board).Expect(t, 201)

	// Rename moves the paths below.
	f.env.Do("PATCH", "/api/v1/internal/folders/"+f.protocols, map[string]string{"name": "Vorstand neu"}, &f.admin).Expect(t, 200)
	s, _ := f.env.App.FindRecordById("folders", sub)
	if s.GetString("path") != "Verein/Vorstand neu/2027" {
		t.Fatal(s.GetString("path"))
	}

	f.env.Do("GET", "/api/v1/internal/folders/"+f.area+"/export.zip", nil, &f.board).Expect(t, 403)
	r := f.env.Do("GET", "/api/v1/internal/folders/"+f.area+"/export.zip", nil, &f.admin).Expect(t, 200)
	zr, err := zip.NewReader(bytes.NewReader(r.Body), int64(len(r.Body)))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, zf := range zr.File {
		if !strings.HasSuffix(zf.Name, "/") {
			names = append(names, zf.Name)
		}
	}
	if zr.File[0].Name != "Verein/" {
		t.Fatal(zr.File[0].Name)
	}
	if strings.Join(names, ",") != "Verein/Vorstand neu/a.pdf,Verein/Vorstand neu/2027/b.pdf" {
		t.Fatal(names)
	}
}

// After a restore, a folder deleted by hand may have a subfolder again. It must be kept, not orphan the subfolder.
func TestReapplyKeepsFolderInUse(t *testing.T) {
	f := setup(t)
	a := f.env.Do("POST", "/api/v1/internal/folders", map[string]string{"name": "A", "eltern": f.protocols}, &f.board).Expect(t, 201).JSON(t)["id"].(string)
	empty := f.env.Do("POST", "/api/v1/internal/folders", map[string]string{"name": "Leer", "eltern": f.protocols}, &f.board).Expect(t, 201).JSON(t)["id"].(string)
	f.env.Do("POST", "/api/v1/internal/folders", map[string]string{"name": "B", "eltern": a}, &f.board).Expect(t, 201)
	for _, id := range []string{a, empty} {
		if err := retention.RecordManual(f.env.App, "folders", id); err != nil {
			t.Fatal(err)
		}
	}
	n, kept, err := retention.ReapplyManual(f.env.App)
	if err != nil || n != 1 || len(kept) != 1 || kept[0] != "folders/"+a {
		t.Fatal(n, kept, err)
	}
}

// Images get a small JPEG preview with the same right as the download; other files get none.
func TestPreview(t *testing.T) {
	f := setup(t)
	img := image.NewRGBA(image.Rect(0, 0, 1200, 600))
	var png1 bytes.Buffer
	_ = png.Encode(&png1, img)
	pic := upload(t, f.env, "/api/v1/internal/folders/"+f.protocols+"/documents", f.board, "foto.png", png1.String(), map[string]string{"titel": "Foto"}).Expect(t, 201).JSON(t)["id"].(string)
	txt := upload(t, f.env, "/api/v1/internal/folders/"+f.protocols+"/documents", f.board, "x.png", "<svg/>", map[string]string{"titel": "Kein Bild"}).Expect(t, 201).JSON(t)["id"].(string)

	r := f.env.Do("GET", "/api/v1/internal/documents/"+pic+"/versions/1/preview", nil, &f.board).Expect(t, 200)
	if r.Header.Get("Content-Type") != "image/jpeg" {
		t.Fatal(r.Header)
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(r.Body))
	if err != nil || cfg.Width != 480 || cfg.Height != 240 {
		t.Fatal(cfg, err)
	}
	f.env.Do("GET", "/api/v1/internal/documents/"+txt+"/versions/1/preview", nil, &f.board).Expect(t, 404)
	f.env.Do("GET", "/api/v1/internal/documents/"+pic+"/versions/1/preview", nil, &f.ag).Expect(t, 404)
}
