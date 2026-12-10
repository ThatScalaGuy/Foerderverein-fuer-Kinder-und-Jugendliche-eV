package app

import (
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/texts"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// registerOps adds the shared internal routes: operations page, retention, sessions, outbox, mailings and texts.
func registerOps(s *Service, in *auth.Internal) {
	if content := s.Def.ContentRoles; len(content) > 0 {
		registerTexts(s, in, content)
		if s.Audiences != nil {
			registerMailings(s, in, content)
		}
	}
	roles := s.Def.OpsRoles
	if len(roles) == 0 {
		return
	}

	in.GET("/ops", roles, func(e *core.RequestEvent, p *access.Person) error {
		out := map[string]any{}
		var counts []struct {
			Status string `db:"status" json:"status"`
			N      int    `db:"n" json:"anzahl"`
		}
		if err := s.App.DB().NewQuery("SELECT status, COUNT(*) AS n FROM outbox GROUP BY status").All(&counts); err != nil {
			return err
		}
		out["postausgang"] = counts
		var oldest string
		_ = s.App.DB().NewQuery("SELECT COALESCE(MIN(created),'') FROM outbox WHERE status IN ('open','failed')").Row(&oldest)
		if t, err := time.Parse(clock.DBLayout, oldest); err == nil {
			out["aeltester_offener_auftrag_minuten"] = int(s.Clock().Sub(t).Minutes())
		}
		if fsys, err := s.App.NewBackupsFilesystem(); err == nil {
			if files, err := fsys.List(""); err == nil {
				var last time.Time
				for _, f := range files {
					if f.ModTime.After(last) {
						last = f.ModTime
					}
				}
				if !last.IsZero() {
					out["letzte_sicherung"] = last.UTC()
				}
			}
			fsys.Close()
		}
		prev, err := s.Retention.Preview(s.App)
		if err != nil {
			return err
		}
		out["fristen"] = prev
		var sess []struct {
			Person   string `db:"person" json:"person"`
			Name     string `db:"name" json:"name"`
			N        int    `db:"n" json:"anzahl"`
			LastUsed string `db:"last_used" json:"zuletzt_genutzt"`
		}
		if err := s.App.DB().NewQuery("SELECT s.person, p.name, COUNT(*) AS n, MAX(s.last_used) AS last_used FROM sessions s JOIN people p ON p.id = s.person GROUP BY s.person, p.name ORDER BY p.name").All(&sess); err != nil {
			return err
		}
		out["sitzungen"] = sess
		if s.Def.Metrics != nil {
			m, err := s.Def.Metrics(s)
			if err != nil {
				return err
			}
			out["dienst"] = m
		}
		return e.JSON(200, out)
	})

	in.PUT("/ops/retention/{art}", roles, func(e *core.RequestEvent, p *access.Person) error {
		art := e.Request.PathValue("art")
		known := false
		for _, t := range s.Retention.Types {
			known = known || t.Name == art
		}
		if !known {
			return web.NotFound()
		}
		var body struct {
			Tage          int    `json:"tage"`
			BeschlossenAm string `json:"beschlossen_am"`
			Beschreibung  string `json:"beschreibung"`
		}
		if err := web.Read(e, &body); err != nil {
			return err
		}
		f := web.Fields{}
		f.If(body.Tage < 0 || body.Tage > 3650, "tage", "ungueltig")
		f.If(!clock.Valid(body.BeschlossenAm), "beschlossen_am", "ungueltig")
		if err := f.Err(); err != nil {
			return err
		}
		err := s.App.RunInTransaction(func(tx core.App) error {
			if err := retention.Set(tx, art, body.Tage, body.BeschlossenAm, body.Beschreibung); err != nil {
				return err
			}
			return audit.Log(tx, p, "frist_gesetzt", "retention", art, "days", "decided_on")
		})
		if err != nil {
			return err
		}
		return e.NoContent(204)
	})

	in.POST("/ops/retention/{art}/release", roles, func(e *core.RequestEvent, p *access.Person) error {
		art := e.Request.PathValue("art")
		err := s.App.RunInTransaction(func(tx core.App) error {
			if err := retention.Approve(tx, art); err != nil {
				return web.Conflict("Für diese Datenart ist noch keine Frist gesetzt.")
			}
			return audit.Log(tx, p, "loeschlauf_freigegeben", "retention", art, "approved")
		})
		if err != nil {
			return err
		}
		return e.NoContent(204)
	})

	in.POST("/ops/end-sessions", roles, func(e *core.RequestEvent, p *access.Person) error {
		var body struct {
			Person string `json:"person"`
		}
		if err := web.Read(e, &body); err != nil {
			return err
		}
		n, err := auth.EndSessions(s.App, body.Person)
		if err != nil {
			return err
		}
		if err := audit.Log(s.App, p, "sitzungen_beendet", "people", body.Person); err != nil {
			return err
		}
		return e.JSON(200, map[string]int{"beendet": n})
	})

	// The history of one object (the member record reads its own) is open to every role of the service.
	in.GET("/ops/log", []string{access.SignedIn}, func(e *core.RequestEvent, p *access.Person) error {
		q := e.Request.URL.Query()
		if !p.Has(roles...) && (q.Get("objekt_art") == "" || q.Get("objekt_id") == "") {
			return web.Forbidden()
		}
		page, _ := strconv.Atoi(q.Get("seite"))
		filter, params := "id != ''", dbx.Params{}
		if v := q.Get("objekt_art"); v != "" {
			filter += " && object_type = {:t}"
			params["t"] = v
		}
		if v := q.Get("objekt_id"); v != "" {
			filter += " && object_id = {:i}"
			params["i"] = v
		}
		recs, err := s.App.FindRecordsByFilter("audit_log", filter, "-created", 100, max(page, 0)*100, params)
		if err != nil {
			return err
		}
		out := make([]map[string]any, 0, len(recs))
		for _, r := range recs {
			var fields []string
			_ = r.UnmarshalJSONField("fields", &fields)
			out = append(out, map[string]any{
				"zeit": r.GetDateTime("created").Time(), "person": r.GetString("actor_name"), "aktion": r.GetString("action"),
				"objekt_art": r.GetString("object_type"), "objekt_id": r.GetString("object_id"), "felder": fields,
			})
		}
		return e.JSON(200, out)
	})

	in.GET("/outbox/failed", roles, func(e *core.RequestEvent, p *access.Person) error {
		recs, err := s.App.FindRecordsByFilter("outbox", "status = 'abandoned' || status = 'failed'", "-updated", 200, 0)
		if err != nil {
			return err
		}
		out := make([]map[string]any, 0, len(recs))
		for _, r := range recs {
			out = append(out, map[string]any{
				"id": r.Id, "empfaenger": r.GetString("recipient"), "vorlage": r.GetString("template"), "status": r.GetString("status"),
				"versuche": r.GetInt("attempts"), "fehlercode": r.GetString("error_code"), "erstellt": r.GetDateTime("created").Time(),
			})
		}
		return e.JSON(200, out)
	})

	in.POST("/outbox/{id}/retry", roles, func(e *core.RequestEvent, p *access.Person) error {
		if err := s.Outbox.Retry(s.App, e.Request.PathValue("id")); err != nil {
			return web.NotFound()
		}
		return e.NoContent(204)
	})
}

func registerTexts(s *Service, in *auth.Internal, roles []string) {
	if len(s.Def.TextKeys) == 0 {
		return
	}
	allowed := map[string]bool{}
	for _, k := range s.Def.TextKeys {
		allowed[k] = true
	}
	in.GET("/texts", roles, func(e *core.RequestEvent, p *access.Person) error {
		out := map[string]any{}
		for _, k := range s.Def.TextKeys {
			all, err := texts.All(s.App, k)
			if err != nil {
				return err
			}
			out[k] = all
		}
		return e.JSON(200, out)
	})
	in.POST("/texts", roles, func(e *core.RequestEvent, p *access.Person) error {
		var body struct {
			Schluessel string     `json:"schluessel"`
			Inhalt     string     `json:"inhalt"`
			GueltigAb  *time.Time `json:"gueltig_ab"`
		}
		if err := web.Read(e, &body); err != nil {
			return err
		}
		f := web.Fields{}
		f.If(!allowed[body.Schluessel], "schluessel", "ungueltig")
		f.Required("inhalt", strings.TrimSpace(body.Inhalt))
		if err := f.Err(); err != nil {
			return err
		}
		from := s.Clock()
		if body.GueltigAb != nil && body.GueltigAb.After(from) {
			from = *body.GueltigAb
		}
		var v texts.Version
		err := s.App.RunInTransaction(func(tx core.App) error {
			var err error
			if v, err = texts.Publish(tx, body.Schluessel, body.Inhalt, p.Name, from); err != nil {
				return err
			}
			return audit.Log(tx, p, "text_veroeffentlicht", "texts", body.Schluessel, "content")
		})
		if err != nil {
			return err
		}
		return e.JSON(201, v)
	})
}

func mailingJSON(app core.App, aud outbox.Audiences, r *core.Record) map[string]any {
	m := map[string]any{
		"id": r.Id, "betreff": r.GetString("subject"), "text": r.GetString("body"), "zielgruppe": r.GetString("audience"),
		"zielgruppe_name": aud.Describe(app, r.GetString("audience")), "status": r.GetString("status"),
		"empfaenger_anzahl": r.GetInt("recipient_count"), "erstellt_von": r.GetString("created_by"),
		"erstellt": r.GetDateTime("created").Time(),
	}
	if !r.GetDateTime("sent_at").IsZero() {
		m["gesendet_am"] = r.GetDateTime("sent_at").Time()
	}
	return m
}

func registerMailings(s *Service, in *auth.Internal, roles []string) {
	in.GET("/mailings", roles, func(e *core.RequestEvent, p *access.Person) error {
		recs, err := s.App.FindRecordsByFilter("mailings", "id != ''", "-created", 200, 0)
		if err != nil {
			return err
		}
		out := make([]map[string]any, 0, len(recs))
		for _, r := range recs {
			out = append(out, mailingJSON(s.App, s.Audiences, r))
		}
		return e.JSON(200, out)
	})
	in.GET("/mailings/audiences", roles, func(e *core.RequestEvent, p *access.Person) error {
		list, err := s.Audiences.List(s.App)
		if err != nil {
			return err
		}
		out := make([]map[string]string, 0, len(list))
		for _, a := range list {
			out = append(out, map[string]string{"id": a[0], "name": a[1]})
		}
		return e.JSON(200, out)
	})
	in.GET("/mailings/recipients", roles, func(e *core.RequestEvent, p *access.Person) error {
		aud := e.Request.URL.Query().Get("zielgruppe")
		if s.Audiences.Check(s.App, aud) != nil {
			return web.Invalid(map[string]string{"zielgruppe": "ungueltig"})
		}
		addrs, err := outbox.Addresses(s.App, s.Audiences, aud)
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]int{"anzahl": len(addrs)})
	})
	in.POST("/mailings", roles, func(e *core.RequestEvent, p *access.Person) error {
		var body struct {
			Betreff    string `json:"betreff"`
			Text       string `json:"text"`
			Zielgruppe string `json:"zielgruppe"`
		}
		if err := web.Read(e, &body); err != nil {
			return err
		}
		r, err := s.Outbox.Draft(s.App, s.Audiences, body.Betreff, body.Text, body.Zielgruppe, p.Name)
		if err != nil {
			return err
		}
		return e.JSON(201, mailingJSON(s.App, s.Audiences, r))
	})
	in.GET("/mailings/{id}", roles, func(e *core.RequestEvent, p *access.Person) error {
		r, err := s.App.FindRecordById("mailings", e.Request.PathValue("id"))
		if err != nil {
			return web.NotFound()
		}
		out := mailingJSON(s.App, s.Audiences, r)
		var counts []struct {
			Status string `db:"status" json:"status"`
			N      int    `db:"n" json:"anzahl"`
		}
		if err := s.App.DB().NewQuery("SELECT status, COUNT(*) AS n FROM outbox WHERE mailing = {:m} GROUP BY status").
			Bind(dbx.Params{"m": r.Id}).All(&counts); err != nil {
			return err
		}
		out["zustellung"] = counts
		failed, _ := s.App.FindRecordsByFilter("outbox", "mailing = {:m} && (status = 'failed' || status = 'abandoned')", "", 500, 0, dbx.Params{"m": r.Id})
		var fehler []map[string]string
		for _, f := range failed {
			fehler = append(fehler, map[string]string{"id": f.Id, "empfaenger": f.GetString("recipient"), "status": f.GetString("status"), "fehlercode": f.GetString("error_code")})
		}
		out["fehler"] = fehler
		return e.JSON(200, out)
	})
	in.POST("/mailings/{id}/test", roles, func(e *core.RequestEvent, p *access.Person) error {
		r, err := s.App.FindRecordById("mailings", e.Request.PathValue("id"))
		if err != nil {
			return web.NotFound()
		}
		if p.Email == "" {
			return web.InvalidMsg("Für Ihr Konto ist keine E-Mail-Adresse hinterlegt.")
		}
		if err := s.Outbox.SendNow(s.App, p.Email, "mailing", map[string]any{"subject": "[Test] " + r.GetString("subject"), "body": r.GetString("body")}); err != nil {
			s.App.Logger().Warn("test mail failed", "error", err.Error())
			return web.Unavailable()
		}
		return e.NoContent(204)
	})
	in.POST("/mailings/{id}/send", roles, func(e *core.RequestEvent, p *access.Person) error {
		id := e.Request.PathValue("id")
		n, err := s.Outbox.Dispatch(s.App, s.Audiences, id)
		if err != nil {
			return err
		}
		if err := audit.Log(s.App, p, "rundmail_gesendet", "mailings", id); err != nil {
			return err
		}
		return e.JSON(200, map[string]int{"empfaenger_anzahl": n})
	})
}
