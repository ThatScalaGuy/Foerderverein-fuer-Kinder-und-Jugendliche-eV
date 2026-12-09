package membership

import (
	"strconv"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/texts"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
	"github.com/thatscalaguy/foerderverein/internal/platform/xlsx"
)

func routes(s *app.Service, r *router.Router[*core.RequestEvent], in *auth.Internal) {
	pub := r.Group("/api/v1")
	pub.Bind(s.Guard.Public())
	text := func(key string) texts.Version {
		v, _ := texts.Current(s.App, key, s.Clock())
		return v
	}
	pub.GET("/datenschutz", web.H(func(e *core.RequestEvent) error { return e.JSON(200, text(TextPrivacy)) }))
	pub.GET("/formulare/beitritt", web.H(func(e *core.RequestEvent) error {
		return e.JSON(200, map[string]any{"datenschutz": text(TextPrivacy), "mandat": text(TextMandate), "hinweis": text(TextApplicationNotice)})
	}))
	pub.GET("/formulare/kuendigung", web.H(func(e *core.RequestEvent) error {
		return e.JSON(200, map[string]any{"datenschutz": text(TextPrivacy), "hinweis": text(TextCancellationNotice)})
	}))
	pub.POST("/antraege", web.H(func(e *core.RequestEvent) error {
		var body ApplicationInput
		if err := web.Read(e, &body); err != nil {
			return err
		}
		if err := domainOf(s).Submit(s.App, body); err != nil {
			return err
		}
		return e.JSON(202, map[string]string{"status": "eingegangen"})
	}))
	pub.POST("/kuendigungen", web.H(func(e *core.RequestEvent) error {
		var body CancellationInput
		if err := web.Read(e, &body); err != nil {
			return err
		}
		if err := domainOf(s).SubmitCancellation(s.App, body); err != nil {
			return err
		}
		return e.JSON(202, map[string]string{"status": "eingegangen"})
	}))
	registerInternal(s, in)
}

func listQuery(e *core.RequestEvent) ListQuery {
	q := e.Request.URL.Query()
	page, _ := strconv.Atoi(q.Get("seite"))
	size, _ := strconv.Atoi(q.Get("groesse"))
	return ListQuery{Search: q.Get("suche"), Status: q.Get("status"), Sort: q.Get("sortierung"), Page: page, Size: size}
}

func applicationJSON(r *core.Record, withBank bool) map[string]any {
	var rs []Relative
	_ = r.UnmarshalJSONField("relatives", &rs)
	m := map[string]any{
		"id": r.Id, "status": StatusAPI[r.GetString("status")], "eingang": r.GetDateTime("created").Time().UTC(),
		"vorname": r.GetString("first_name"), "nachname": r.GetString("last_name"), "strasse": r.GetString("street"),
		"plz": r.GetString("zip"), "ort": r.GetString("city"), "email": r.GetString("email"), "telefon": r.GetString("phone"),
		"angehoerige": rs, "mandat_fassung": r.GetInt("mandate_version"), "datenschutz_fassung": r.GetInt("privacy_version"),
		"eintritt_wunsch": r.GetString("wished_start"), "notiz": r.GetString("note"), "entschieden_von": r.GetString("decided_by"),
		"bankdaten_vorhanden": r.GetString("iban_cipher") != "", "mitglied": r.GetString("member_id"),
	}
	if !r.GetDateTime("decided_at").IsZero() {
		m["entschieden_am"] = r.GetDateTime("decided_at").Time().UTC()
	}
	if withBank {
		m["kontoinhaber"], m["iban_ende"] = r.GetString("account_holder"), r.GetString("iban_last4")
	}
	return m
}

func cancellationJSON(r *core.Record) map[string]any {
	m := map[string]any{
		"id": r.Id, "status": StatusAPI[r.GetString("status")], "eingang": r.GetDateTime("created").Time().UTC(),
		"vorname": r.GetString("first_name"), "nachname": r.GetString("last_name"), "anschrift": r.GetString("address"),
		"email": r.GetString("email"), "mitgliedsnummer_angabe": r.GetString("given_number"), "ende_wunsch": r.GetString("wished_end"),
		"mitglied": r.GetString("member_id"), "wirksam_zum": r.GetString("effective_on"), "notiz": r.GetString("note"),
		"entschieden_von": r.GetString("decided_by"), "quelle": map[string]string{"form": "formular", "manual": "manuell"}[r.GetString("source")],
		"ende_vorschlag": SuggestEnd(clock.Day(r.GetDateTime("created").Time())),
	}
	return m
}

func registerInternal(s *app.Service, in *auth.Internal) {
	d := func() *Membership { return domainOf(s) }

	in.GET("/uebersicht", board, func(e *core.RequestEvent, p *access.Person) error {
		today := clock.Today(s.Clock)
		out := map[string]any{}
		for k, q := range map[string]string{
			"offene_antraege":     "SELECT COUNT(*) FROM applications WHERE status IN ('received','in_review')",
			"offene_kuendigungen": "SELECT COUNT(*) FROM cancellations WHERE status IN ('received','assigned')",
			"mitglieder":          "SELECT COUNT(*) FROM members",
			"zustellfehler":       "SELECT COUNT(*) FROM outbox WHERE status IN ('failed','abandoned')",
		} {
			var n int
			if err := s.App.DB().NewQuery(q).Row(&n); err != nil {
				return err
			}
			out[k] = n
		}
		var exits []*core.Record
		if err := s.App.RecordQuery("members").AndWhere(dbx.NewExp("exit_on != '' AND exit_on >= {:t} AND exit_on <= {:u}",
			dbx.Params{"t": today, "u": clock.Add(today, 60)})).OrderBy("exit_on").All(&exits); err != nil {
			return err
		}
		rows := []MemberRow{}
		for _, m := range exits {
			rows = append(rows, memberRow(m))
		}
		out["anstehende_austritte"] = rows
		return e.JSON(200, out)
	})

	// --- applications
	in.GET("/antraege", board, func(e *core.RequestEvent, p *access.Person) error {
		filter, params := "id != ''", dbx.Params{}
		if st := e.Request.URL.Query().Get("status"); st != "" {
			filter, params["s"] = "status = {:s}", statusFromAPI(st)
		}
		recs, err := s.App.FindRecordsByFilter("applications", filter, "-created", 0, 0, params)
		if err != nil {
			return err
		}
		out := []map[string]any{}
		for _, r := range recs {
			out = append(out, applicationJSON(r, false))
		}
		return e.JSON(200, out)
	})
	in.GET("/antraege/{id}", board, func(e *core.RequestEvent, p *access.Person) error {
		r, err := s.App.FindRecordById("applications", e.Request.PathValue("id"))
		if err != nil {
			return web.NotFound()
		}
		m := applicationJSON(r, p.Has(RoleMandate))
		dups, err := Duplicates(s.App, personOf(r), r.Id)
		if err != nil {
			return err
		}
		m["moegliche_dubletten"] = dups
		return e.JSON(200, m)
	})
	type noteBody struct {
		Note string `json:"notiz"`
	}
	in.POST("/antraege/{id}/pruefen", board, func(e *core.RequestEvent, p *access.Person) error {
		var b noteBody
		if err := web.Read(e, &b); err != nil {
			return err
		}
		if err := d().Review(s.App, e.Request.PathValue("id"), b.Note, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.POST("/antraege/{id}/aufnehmen", board, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Joined string `json:"eintritt_am"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		no, err := d().Admit(s.App, e.Request.PathValue("id"), b.Joined, p)
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]int{"mitgliedsnummer": no})
	})
	for path, to := range map[string]string{"ablehnen": "rejected", "zurueckziehen": "withdrawn"} {
		in.POST("/antraege/{id}/"+path, board, func(e *core.RequestEvent, p *access.Person) error {
			var b noteBody
			if err := web.Read(e, &b); err != nil {
				return err
			}
			if err := d().Close(s.App, e.Request.PathValue("id"), to, b.Note, p); err != nil {
				return err
			}
			return e.NoContent(204)
		})
	}

	// --- members
	in.GET("/mitglieder", board, func(e *core.RequestEvent, p *access.Person) error {
		rows, total, err := Members(s.App, listQuery(e))
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]any{"eintraege": rows, "gesamt": total})
	})
	in.POST("/mitglieder", board, func(e *core.RequestEvent, p *access.Person) error {
		var b ManualInput
		if err := web.Read(e, &b); err != nil {
			return err
		}
		mem, err := d().CreateManual(s.App, b, p, p.Has(RoleMandate))
		if err != nil {
			return err
		}
		return e.JSON(201, memberRow(mem))
	})
	memberFor := func(e *core.RequestEvent) (*core.Record, error) {
		r, err := s.App.FindRecordById("members", e.Request.PathValue("id"))
		if err != nil {
			return nil, web.NotFound()
		}
		return r, nil
	}
	in.GET("/mitglieder/{id}", board, func(e *core.RequestEvent, p *access.Person) error {
		r, err := memberFor(e)
		if err != nil {
			return err
		}
		rel, err := Relatives(s.App, r.Id)
		if err != nil {
			return err
		}
		out := map[string]any{"mitglied": memberRow(r), "notiz": r.GetString("note"), "angehoerige": rel}
		// Without the mandate role the file shows only that a mandate exists.
		if md := ActiveMandate(s.App, r.Id); md != nil {
			mi := map[string]any{"mandatsreferenz": md.GetString("reference"), "erteilt_am": md.GetDateTime("granted_at").Time().UTC()}
			if p.Has(RoleMandate) {
				mi["kontoinhaber"], mi["iban_ende"] = md.GetString("account_holder"), md.GetString("iban_last4")
			}
			out["mandat"] = mi
		}
		cs, _ := s.App.FindRecordsByFilter("cancellations", "member_id = {:m}", "-created", 0, 0, dbx.Params{"m": r.Id})
		var cl []map[string]any
		for _, c := range cs {
			cl = append(cl, cancellationJSON(c))
		}
		out["kuendigungen"] = cl
		return e.JSON(200, out)
	})
	in.PATCH("/mitglieder/{id}", board, func(e *core.RequestEvent, p *access.Person) error {
		r, err := memberFor(e)
		if err != nil {
			return err
		}
		var u Update
		if err := web.Read(e, &u); err != nil {
			return err
		}
		changed, err := u.Apply(r)
		if err != nil {
			return err
		}
		err = s.App.RunInTransaction(func(tx core.App) error {
			if err := tx.Save(r); err != nil {
				return err
			}
			return audit.Log(tx, p, "stammdaten_geaendert", "members", r.Id, changed...)
		})
		if err != nil {
			return err
		}
		return e.JSON(200, memberRow(r))
	})
	in.PUT("/mitglieder/{id}/angehoerige", board, func(e *core.RequestEvent, p *access.Person) error {
		var rs []Relative
		if err := web.Read(e, &rs); err != nil {
			return err
		}
		if err := ReplaceRelatives(s.App, e.Request.PathValue("id"), rs, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.GET("/mitglieder/{id}/mandat", mandate, func(e *core.RequestEvent, p *access.Person) error {
		m, err := d().MandateFull(s.App, e.Request.PathValue("id"), p)
		if err != nil {
			return err
		}
		e.Response.Header().Set("Cache-Control", "no-store")
		return e.JSON(200, m)
	})
	in.PUT("/mitglieder/{id}/mandat", mandate, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Holder  string `json:"kontoinhaber"`
			IBAN    string `json:"iban"`
			Version int    `json:"mandat_fassung"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		ref, err := d().ReplaceMandate(s.App, e.Request.PathValue("id"), Bank{Holder: b.Holder, IBAN: b.IBAN}, b.Version, p)
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]string{"mandatsreferenz": ref})
	})
	in.POST("/mitglieder/{id}/kuendigung-zuruecknehmen", board, func(e *core.RequestEvent, p *access.Person) error {
		if err := d().Revoke(s.App, e.Request.PathValue("id"), p); err != nil {
			return err
		}
		return e.NoContent(204)
	})

	// --- cancellations
	in.GET("/kuendigungen", board, func(e *core.RequestEvent, p *access.Person) error {
		filter, params := "id != ''", dbx.Params{}
		if st := e.Request.URL.Query().Get("status"); st != "" {
			filter, params["s"] = "status = {:s}", statusFromAPI(st)
		}
		recs, err := s.App.FindRecordsByFilter("cancellations", filter, "-created", 0, 0, params)
		if err != nil {
			return err
		}
		out := []map[string]any{}
		for _, r := range recs {
			out = append(out, cancellationJSON(r))
		}
		return e.JSON(200, out)
	})
	in.POST("/kuendigungen", board, func(e *core.RequestEvent, p *access.Person) error {
		var b CancellationInput
		if err := web.Read(e, &b); err != nil {
			return err
		}
		id, err := d().RecordCancellation(s.App, b, p)
		if err != nil {
			return err
		}
		return e.JSON(201, map[string]string{"id": id})
	})
	in.GET("/kuendigungen/{id}", board, func(e *core.RequestEvent, p *access.Person) error {
		r, err := s.App.FindRecordById("cancellations", e.Request.PathValue("id"))
		if err != nil {
			return web.NotFound()
		}
		m := cancellationJSON(r)
		sug, err := Suggest(s.App, r)
		if err != nil {
			return err
		}
		m["vorschlaege"] = sug
		return e.JSON(200, m)
	})
	in.POST("/kuendigungen/{id}/zuordnen", board, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Member string `json:"mitglied"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		if err := d().Assign(s.App, e.Request.PathValue("id"), b.Member, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.POST("/kuendigungen/{id}/bestaetigen", board, func(e *core.RequestEvent, p *access.Person) error {
		var b struct {
			Effective string `json:"wirksam_zum"`
		}
		if err := web.Read(e, &b); err != nil {
			return err
		}
		if err := d().Confirm(s.App, e.Request.PathValue("id"), b.Effective, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})
	in.POST("/kuendigungen/{id}/zurueckweisen", board, func(e *core.RequestEvent, p *access.Person) error {
		var b noteBody
		if err := web.Read(e, &b); err != nil {
			return err
		}
		if err := d().Refuse(s.App, e.Request.PathValue("id"), b.Note, p); err != nil {
			return err
		}
		return e.NoContent(204)
	})

	// --- former members and exports
	in.GET("/ehemalige", board, func(e *core.RequestEvent, p *access.Person) error {
		rows, total, err := Former(s.App, listQuery(e))
		if err != nil {
			return err
		}
		return e.JSON(200, map[string]any{"eintraege": rows, "gesamt": total})
	})
	stamp := func() string { return "Stand " + s.Clock().In(clock.Berlin).Format("02.01.2006 15:04") }
	in.GET("/export/mitglieder.xlsx", board, func(e *core.RequestEvent, p *access.Person) error {
		withBank := e.Request.URL.Query().Get("bank") == "1"
		if withBank && !p.Has(RoleMandate) {
			return web.Forbidden()
		}
		q := listQuery(e)
		q.Page = 0
		list, _, err := Members(s.App, q)
		if err != nil {
			return err
		}
		head := []string{"Mitgliedsnummer", "Status", "Nachname", "Vorname", "Straße", "PLZ", "Ort", "E-Mail", "Telefon", "Eintritt", "Austritt"}
		if withBank {
			head = append(head, "Mandatsreferenz", "Kontoinhaber", "IBAN", "Mandat erteilt")
		}
		rows := [][]any{}
		for _, m := range list {
			row := []any{m.Number, m.Status, m.LastName, m.FirstName, m.Street, m.Zip, m.City, m.Email, m.Phone, m.Joined, m.Exit}
			if withBank {
				if md := ActiveMandate(s.App, m.ID); md != nil {
					iban, err := d().Keys.Decrypt(md.GetString("iban_cipher"))
					if err != nil {
						return err
					}
					row = append(row, md.GetString("reference"), md.GetString("account_holder"), iban, md.GetDateTime("granted_at").Time().In(clock.Berlin).Format("02.01.2006"))
				}
			}
			rows = append(rows, row)
		}
		rows = append(rows, []any{}, []any{stamp()})
		action := "export_mitglieder"
		if withBank {
			action = "export_mitglieder_bank"
		}
		if err := audit.Log(s.App, p, action, "members", strconv.Itoa(len(list))); err != nil {
			return err
		}
		return xlsx.Send(e, "mitglieder-"+clock.Today(s.Clock)+".xlsx", "Mitglieder", head, rows)
	})
	in.GET("/export/ehemalige.xlsx", board, func(e *core.RequestEvent, p *access.Person) error {
		q := listQuery(e)
		q.Page = 0
		list, _, err := Former(s.App, q)
		if err != nil {
			return err
		}
		rows := [][]any{}
		for _, f := range list {
			rows = append(rows, []any{f.Number, f.LastName, f.FirstName, f.Joined, f.Exit})
		}
		rows = append(rows, []any{}, []any{stamp()})
		if err := audit.Log(s.App, p, "export_ehemalige", "former_members", strconv.Itoa(len(list))); err != nil {
			return err
		}
		return xlsx.Send(e, "ehemalige-"+clock.Today(s.Clock)+".xlsx", "Ehemalige", []string{"Mitgliedsnummer", "Nachname", "Vorname", "Eintritt", "Austritt"}, rows)
	})
}
