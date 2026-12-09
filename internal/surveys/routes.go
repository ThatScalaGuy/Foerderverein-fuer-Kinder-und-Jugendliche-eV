package surveys

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/guard"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/texts"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
	"github.com/thatscalaguy/foerderverein/internal/platform/xlsx"
)

var editor = []string{RoleEditor}

var statusAPI = map[string]string{"draft": "entwurf", "open": "offen", "closed": "geschlossen"}

func surveyJSON(s *core.Record) map[string]any {
	m := map[string]any{"id": s.Id, "kennung": s.GetString("slug"), "titel": s.GetString("title"), "einleitung": s.GetString("intro"),
		"status": statusAPI[s.GetString("status")], "fassung": s.GetInt("version"), "felder": fieldsOf(s, s.GetInt("version"))}
	if d := s.GetDateTime("deadline"); !d.IsZero() {
		m["frist"] = d.Time()
	}
	return m
}

// answerInput is the public submission.
type answerInput struct {
	RequestKey string            `json:"vorgang"`
	Version    int               `json:"fassung"`
	Values     []json.RawMessage `json:"werte"`
	Privacy    int               `json:"datenschutz_fassung"`
	Honeypot   string            `json:"webseite,omitempty"`
}

// submit stores one answer. A repeated request with the same key and content returns the first result.
func submit(a core.App, slug string, in answerInput, now time.Time) error {
	if err := guard.Honeypot(in.Honeypot); err != nil {
		return err
	}
	f := web.Fields{}
	f.If(!guard.RequestKeyValid(in.RequestKey), "vorgang", "ungueltig")
	f.If(!texts.Exists(a, TextPrivacy, in.Privacy), "datenschutz_fassung", "ungueltig")
	if err := f.Err(); err != nil {
		return err
	}
	hash := guard.Hash(in)
	return a.RunInTransaction(func(tx core.App) error {
		if prev, err := tx.FindFirstRecordByData("answers", "request_key", in.RequestKey); err == nil {
			if prev.GetString("content_hash") != hash {
				return web.Conflict("Dieser Vorgang wurde bereits mit anderen Angaben gesendet. Bitte laden Sie die Seite neu.")
			}
			return nil
		}
		s, err := tx.FindFirstRecordByData("surveys", "slug", slug)
		if err != nil || s.GetString("status") == "draft" {
			return web.NotFound()
		}
		if !accepts(s, now) {
			return web.Closed("Diese Umfrage ist beendet.")
		}
		if in.Version != s.GetInt("version") {
			return web.Conflict("Die Fragen wurden inzwischen geändert. Bitte laden Sie die Seite neu.")
		}
		f := web.Fields{}
		values := validateAnswer(fieldsOf(s, in.Version), in.Values, f)
		if err := f.Err(); err != nil {
			return err
		}
		col, err := tx.FindCachedCollectionByNameOrId("answers")
		if err != nil {
			return err
		}
		r := core.NewRecord(col)
		r.Set("survey", s.Id)
		r.Set("version", in.Version)
		r.Set("values", values)
		r.Set("privacy_version", in.Privacy)
		r.Set("request_key", in.RequestKey)
		r.Set("content_hash", hash)
		return tx.Save(r)
	})
}

// closeExpired ends open surveys after their deadline. The deletion period starts at the deadline.
func closeExpired(a core.App, now time.Time) error {
	recs, err := a.FindRecordsByFilter("surveys", "status = 'open' && deadline != '' && deadline <= {:n}", "", 0, 0, dbx.Params{"n": clock.DB(now)})
	if err != nil {
		return err
	}
	for _, s := range recs {
		s.Set("status", "closed")
		s.Set("closed_at", s.GetDateTime("deadline"))
		if err := a.Save(s); err != nil {
			return err
		}
	}
	return nil
}

// surveyBody creates or changes a survey. Pointers mark given fields.
type surveyBody struct {
	Slug     *string  `json:"kennung"`
	Title    *string  `json:"titel"`
	Intro    *string  `json:"einleitung"`
	Deadline *string  `json:"frist"` // empty string clears it
	Fields   *[]Field `json:"felder"`
}

func (b surveyBody) apply(a core.App, s *core.Record) error {
	f := web.Fields{}
	if b.Slug != nil {
		v := strings.TrimSpace(*b.Slug)
		ok := v != "" && len(v) <= 40
		for _, c := range v {
			ok = ok && (c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-')
		}
		f.If(!ok, "kennung", "ungueltig")
		if ok {
			if n, _ := a.CountRecords("surveys", dbx.And(dbx.HashExp{"slug": v}, dbx.Not(dbx.HashExp{"id": s.Id}))); n > 0 {
				f.Set("kennung", "vergeben")
			}
		}
		s.Set("slug", v)
	}
	if b.Title != nil {
		v := strings.TrimSpace(*b.Title)
		f.Required("titel", v)
		f.If(len(v) > 200, "titel", "zu_lang")
		s.Set("title", v)
	}
	if b.Intro != nil {
		f.If(len(*b.Intro) > 5000, "einleitung", "zu_lang")
		s.Set("intro", *b.Intro)
	}
	if b.Deadline != nil {
		if *b.Deadline == "" {
			s.Set("deadline", "")
		} else if t, err := time.Parse(time.RFC3339, *b.Deadline); err != nil {
			f.Set("frist", "ungueltig")
		} else {
			s.Set("deadline", t.UTC())
		}
	}
	if b.Fields != nil {
		validateFields(*b.Fields, f)
	}
	if err := f.Err(); err != nil {
		return err
	}
	if b.Fields != nil {
		return setFields(a, s, *b.Fields)
	}
	return nil
}

func routes(s *app.Service, r *router.Router[*core.RequestEvent], in *auth.Internal) {
	pub := r.Group("/api/v1")
	pub.Bind(s.Guard.Public())

	pub.GET("/datenschutz", web.H(func(e *core.RequestEvent) error {
		v, err := texts.Current(s.App, TextPrivacy, s.Clock())
		if err != nil {
			return err
		}
		return e.JSON(200, v)
	}))
	pub.GET("/abfragen/{kennung}", web.H(func(e *core.RequestEvent) error {
		x, err := s.App.FindFirstRecordByData("surveys", "slug", e.Request.PathValue("kennung"))
		if err != nil || x.GetString("status") == "draft" {
			return web.NotFound()
		}
		m := surveyJSON(x)
		delete(m, "id")
		m["offen"] = accepts(x, s.Clock())
		m["datenschutz"], _ = texts.Current(s.App, TextPrivacy, s.Clock())
		return e.JSON(200, m)
	}))
	pub.POST("/abfragen/{kennung}/antworten", web.H(func(e *core.RequestEvent) error {
		var body answerInput
		if err := web.Read(e, &body); err != nil {
			return err
		}
		if err := submit(s.App, e.Request.PathValue("kennung"), body, s.Clock()); err != nil {
			return err
		}
		return e.JSON(201, map[string]string{"status": "eingegangen"})
	}))

	find := func(e *core.RequestEvent) (*core.Record, error) {
		x, err := s.App.FindRecordById("surveys", e.Request.PathValue("id"))
		if err != nil {
			return nil, web.NotFound()
		}
		return x, nil
	}

	in.GET("/abfragen", editor, func(e *core.RequestEvent, p *access.Person) error {
		recs, err := s.App.FindRecordsByFilter("surveys", "", "-created", 0, 0)
		if err != nil {
			return err
		}
		out := []map[string]any{}
		for _, x := range recs {
			m := surveyJSON(x)
			delete(m, "felder")
			m["antworten"], _ = s.App.CountRecords("answers", dbx.HashExp{"survey": x.Id})
			out = append(out, m)
		}
		return e.JSON(200, out)
	})
	in.POST("/abfragen", editor, func(e *core.RequestEvent, p *access.Person) error {
		var b surveyBody
		if err := web.Read(e, &b); err != nil {
			return err
		}
		f := web.Fields{}
		f.If(b.Slug == nil, "kennung", "pflicht")
		f.If(b.Title == nil, "titel", "pflicht")
		f.If(b.Fields == nil, "felder", "pflicht")
		if err := f.Err(); err != nil {
			return err
		}
		col, err := s.App.FindCachedCollectionByNameOrId("surveys")
		if err != nil {
			return err
		}
		x := core.NewRecord(col)
		x.Set("status", "draft")
		x.Set("version", 1)
		if err := b.apply(s.App, x); err != nil {
			return err
		}
		if err := s.App.Save(x); err != nil {
			return err
		}
		_ = audit.Log(s.App, p, "create", "surveys", x.Id)
		return e.JSON(201, surveyJSON(x))
	})
	in.GET("/abfragen/{id}", editor, func(e *core.RequestEvent, p *access.Person) error {
		x, err := find(e)
		if err != nil {
			return err
		}
		m := surveyJSON(x)
		m["antworten"], _ = s.App.CountRecords("answers", dbx.HashExp{"survey": x.Id})
		m["link"] = s.Config.BaseURL + "/umfrage/" + x.GetString("slug")
		return e.JSON(200, m)
	})
	in.PATCH("/abfragen/{id}", editor, func(e *core.RequestEvent, p *access.Person) error {
		x, err := find(e)
		if err != nil {
			return err
		}
		var b surveyBody
		if err := web.Read(e, &b); err != nil {
			return err
		}
		// A closed survey takes only a new deadline, so it can be opened again.
		if x.GetString("status") == "closed" && (b.Slug != nil || b.Title != nil || b.Intro != nil || b.Fields != nil) {
			return web.Closed("Bei einer beendeten Umfrage lässt sich nur die Frist ändern.")
		}
		if b.Slug != nil && x.GetString("status") != "draft" && *b.Slug != x.GetString("slug") {
			return web.Conflict("Die Kennung ist Teil des verschickten Links und lässt sich nach dem Öffnen nicht mehr ändern.")
		}
		err = s.App.RunInTransaction(func(tx core.App) error {
			if err := b.apply(tx, x); err != nil {
				return err
			}
			return tx.Save(x)
		})
		if err != nil {
			return err
		}
		_ = audit.Log(s.App, p, "update", "surveys", x.Id)
		return e.JSON(200, surveyJSON(x))
	})
	in.POST("/abfragen/{id}/status", editor, func(e *core.RequestEvent, p *access.Person) error {
		x, err := find(e)
		if err != nil {
			return err
		}
		var b struct {
			Status string `json:"status"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		from := x.GetString("status")
		switch {
		case b.Status == "offen" && from != "open":
			if _, exists, _ := retention.Period(s.App, "surveys"); !exists {
				return web.Conflict("Vor dem Öffnen muss die Löschfrist für Umfragen gesetzt sein.")
			}
			if d := x.GetDateTime("deadline"); !d.IsZero() && !s.Clock().Before(d.Time()) {
				return web.Conflict("Die Frist ist schon vorbei. Bitte zuerst eine neue Frist setzen.")
			}
			x.Set("status", "open")
			x.Set("closed_at", "")
		case b.Status == "geschlossen" && from == "open":
			x.Set("status", "closed")
			x.Set("closed_at", s.Clock().UTC())
		default:
			return web.Conflict("Dieser Statuswechsel ist nicht möglich.")
		}
		if err := s.App.Save(x); err != nil {
			return err
		}
		_ = audit.Log(s.App, p, "status_"+x.GetString("status"), "surveys", x.Id)
		return e.JSON(200, surveyJSON(x))
	})
	in.DELETE("/abfragen/{id}", editor, func(e *core.RequestEvent, p *access.Person) error {
		x, err := find(e)
		if err != nil {
			return err
		}
		if x.GetString("status") == "open" {
			return web.Conflict("Bitte die Umfrage zuerst beenden.")
		}
		err = s.App.RunInTransaction(func(tx core.App) error {
			if err := tx.Delete(x); err != nil {
				return err
			}
			return retention.RecordManual(tx, "surveys", x.Id)
		})
		if err != nil {
			return err
		}
		_ = audit.Log(s.App, p, "delete", "surveys", x.Id)
		return e.NoContent(204)
	})

	// answersOf returns the values per version, oldest first.
	answersOf := func(x *core.Record) (map[int][][]any, error) {
		recs, err := s.App.FindRecordsByFilter("answers", "survey = {:s}", "created", 0, 0, dbx.Params{"s": x.Id})
		if err != nil {
			return nil, err
		}
		out := map[int][][]any{}
		for _, r := range recs {
			var v []any
			_ = r.UnmarshalJSONField("values", &v)
			out[r.GetInt("version")] = append(out[r.GetInt("version")], v)
		}
		return out, nil
	}
	in.GET("/abfragen/{id}/auswertung", editor, func(e *core.RequestEvent, p *access.Person) error {
		x, err := find(e)
		if err != nil {
			return err
		}
		byVersion, err := answersOf(x)
		if err != nil {
			return err
		}
		versions := []map[string]any{}
		for v := x.GetInt("version"); v >= 1; v-- {
			if len(byVersion[v]) == 0 && v != x.GetInt("version") {
				continue
			}
			versions = append(versions, map[string]any{"fassung": v, "antworten": len(byVersion[v]), "ergebnisse": results(fieldsOf(x, v), byVersion[v])})
		}
		return e.JSON(200, map[string]any{"erstellt": s.Clock().UTC(), "titel": x.GetString("title"), "fassungen": versions})
	})
	in.GET("/abfragen/{id}/export.xlsx", editor, func(e *core.RequestEvent, p *access.Person) error {
		x, err := find(e)
		if err != nil {
			return err
		}
		recs, err := s.App.FindRecordsByFilter("answers", "survey = {:s}", "created", 0, 0, dbx.Params{"s": x.Id})
		if err != nil {
			return err
		}
		// One row per answer and question, so versions with different questions fit one sheet.
		rows := [][]any{}
		for i, r := range recs {
			var values []any
			_ = r.UnmarshalJSONField("values", &values)
			for j, fl := range fieldsOf(x, r.GetInt("version")) {
				var v any
				if j < len(values) {
					v = values[j]
				}
				rows = append(rows, []any{i + 1, r.GetInt("version"), fl.Label, cell(v)})
			}
		}
		rows = append(rows, []any{}, []any{"Stand: " + s.Clock().In(clock.Berlin).Format("02.01.2006 15:04")})
		_ = audit.Log(s.App, p, "export", "surveys", x.Id)
		return xlsx.Send(e, "umfrage-"+x.GetString("slug")+".xlsx", "Antworten", []string{"Antwort", "Fassung", "Frage", "Wert"}, rows)
	})
}

func cell(v any) any {
	switch x := v.(type) {
	case nil:
		return ""
	case bool:
		return map[bool]string{true: "ja", false: "nein"}[x]
	case []any:
		parts := make([]string, len(x))
		for i, p := range x {
			parts[i] = fmt.Sprint(p)
		}
		return strings.Join(parts, ", ")
	default:
		return x
	}
}
