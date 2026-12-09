package membership

import (
	"errors"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/guard"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// CancellationInput is the body of POST /api/v1/kuendigungen. No IBAN.
type CancellationInput struct {
	RequestKey  string `json:"vorgang"`
	FirstName   string `json:"vorname"`
	LastName    string `json:"nachname"`
	Address     string `json:"anschrift"`
	Email       string `json:"email"`
	GivenNumber string `json:"mitgliedsnummer"`
	WishedEnd   string `json:"ende_wunsch"`
	Honeypot    string `json:"webseite,omitempty"`
}

func (in *CancellationInput) validate(public bool) error {
	if err := guard.Honeypot(in.Honeypot); err != nil {
		return err
	}
	for _, s := range []*string{&in.FirstName, &in.LastName, &in.Address, &in.Email, &in.GivenNumber} {
		*s = strings.TrimSpace(*s)
	}
	in.Email = strings.ToLower(in.Email)
	f := web.Fields{}
	f.If(public && !guard.RequestKeyValid(in.RequestKey), "vorgang", "ungueltig")
	f.Required("vorname", in.FirstName)
	f.Required("nachname", in.LastName)
	f.If(public && in.Email == "", "email", "pflicht")
	f.If(in.Email != "" && !guard.EmailValid(in.Email), "email", "ungueltig")
	f.If(len(in.Address) > 500, "anschrift", "zu_lang")
	f.If(len(in.GivenNumber) > 20, "mitgliedsnummer", "zu_lang")
	f.If(in.WishedEnd != "" && !clock.Valid(in.WishedEnd), "ende_wunsch", "ungueltig")
	return f.Err()
}

func (in CancellationInput) store(r *core.Record) {
	r.Set("first_name", in.FirstName)
	r.Set("last_name", in.LastName)
	r.Set("address", in.Address)
	r.Set("email", in.Email)
	r.Set("given_number", in.GivenNumber)
	r.Set("wished_end", in.WishedEnd)
}

// SubmitCancellation stores a cancellation. It informs the board but never ends a membership by itself (MIT-03).
func (m *Membership) SubmitCancellation(app core.App, in CancellationInput) error {
	if err := in.validate(true); err != nil {
		return err
	}
	hash := guard.Hash(in)
	return app.RunInTransaction(func(tx core.App) error {
		if prev, err := tx.FindFirstRecordByData("cancellations", "request_key", in.RequestKey); err == nil {
			if prev.GetString("content_hash") != hash {
				return web.Conflict("Dieser Vorgang wurde bereits mit anderen Angaben gesendet. Bitte laden Sie das Formular neu.")
			}
			return nil
		}
		col, err := tx.FindCachedCollectionByNameOrId("cancellations")
		if err != nil {
			return err
		}
		r := core.NewRecord(col)
		in.store(r)
		r.Set("status", "received")
		r.Set("request_key", in.RequestKey)
		r.Set("content_hash", hash)
		r.Set("source", "form")
		if err := tx.Save(r); err != nil {
			return err
		}
		// The confirmation names the receipt, not an end date (B20).
		if err := m.Outbox.Add(tx, outbox.Job{Key: "cancellation:" + r.Id + ":received", Recipient: in.Email,
			Template: "cancellation_received", Data: map[string]any{"received": m.Clock().In(clock.Berlin).Format("02.01.2006 15:04")}, Confirmation: true}); err != nil {
			return err
		}
		if m.Notify != "" {
			return m.Outbox.Add(tx, outbox.Job{Key: "cancellation:" + r.Id + ":notice", Recipient: m.Notify, Template: "cancellation_new"})
		}
		return nil
	})
}

// RecordCancellation stores a cancellation received on paper. No mail.
func (m *Membership) RecordCancellation(app core.App, in CancellationInput, who *access.Person) (string, error) {
	if err := in.validate(false); err != nil {
		return "", err
	}
	var id string
	err := app.RunInTransaction(func(tx core.App) error {
		col, err := tx.FindCachedCollectionByNameOrId("cancellations")
		if err != nil {
			return err
		}
		r := core.NewRecord(col)
		in.store(r)
		r.Set("status", "received")
		r.Set("request_key", "papier-"+core.GenerateDefaultRandomId())
		r.Set("source", "manual")
		if err := tx.Save(r); err != nil {
			return err
		}
		id = r.Id
		return audit.Log(tx, who, "kuendigung_erfasst", "cancellations", r.Id)
	})
	return id, err
}

func findCancellation(tx core.App, id string, states ...string) (*core.Record, error) {
	r, err := tx.FindRecordById("cancellations", id)
	if err != nil {
		return nil, web.NotFound()
	}
	for _, s := range states {
		if r.GetString("status") == s {
			return r, nil
		}
	}
	return nil, web.Conflict("Die Kündigung ist in einem anderen Zustand.")
}

// Assign links a cancellation to a member.
func (m *Membership) Assign(app core.App, id, memberID string, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		c, err := findCancellation(tx, id, "received", "assigned")
		if err != nil {
			return err
		}
		if _, err := tx.FindRecordById("members", memberID); err != nil {
			return web.Invalid(map[string]string{"mitglied": "unbekannt"})
		}
		c.Set("status", "assigned")
		c.Set("member_id", memberID)
		if err := tx.Save(c); err != nil {
			return err
		}
		return audit.Log(tx, who, "kuendigung_zugeordnet", "cancellations", c.Id, "member_id")
	})
}

// Confirm sets the effective end. The member stays active and in the distribution list until that day.
func (m *Membership) Confirm(app core.App, id, effective string, who *access.Person) error {
	if !clock.Valid(effective) {
		return web.Invalid(map[string]string{"wirksam_zum": "ungueltig"})
	}
	return app.RunInTransaction(func(tx core.App) error {
		c, err := findCancellation(tx, id, "assigned")
		if err != nil {
			return err
		}
		if effective < clock.Day(c.GetDateTime("created").Time()) {
			return web.Invalid(map[string]string{"wirksam_zum": "vor_eingang"})
		}
		mem, err := tx.FindRecordById("members", c.GetString("member_id"))
		if err != nil {
			return web.Conflict("Das Mitglied ist nicht mehr in der aktiven Liste.")
		}
		if mem.GetString("status") == "cancelled" {
			return web.Conflict("Für dieses Mitglied ist bereits ein Ende festgelegt.")
		}
		c.Set("status", "confirmed")
		c.Set("effective_on", effective)
		c.Set("decided_by", who.Name)
		c.Set("decided_at", m.Clock().UTC())
		mem.Set("status", "cancelled")
		mem.Set("exit_on", effective)
		if err := tx.Save(c); err != nil {
			return err
		}
		if err := tx.Save(mem); err != nil {
			return err
		}
		to := mem.GetString("email")
		if to == "" {
			to = c.GetString("email")
		}
		if to != "" {
			if err := m.Outbox.Add(tx, outbox.Job{Key: "cancellation:" + c.Id + ":confirmed", Recipient: to, Template: "cancellation_confirmed",
				Data: map[string]any{"end": formatDay(effective), "number": mem.GetInt("member_number")}}); err != nil && !errors.Is(err, outbox.ErrDuplicate) {
				return err
			}
		}
		return audit.Log(tx, who, "kuendigung_bestaetigt", "members", mem.Id, "status", "exit_on")
	})
}

// Refuse rejects a cancellation that cannot be matched or is not allowed.
func (m *Membership) Refuse(app core.App, id, note string, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		c, err := findCancellation(tx, id, "received", "assigned")
		if err != nil {
			return err
		}
		c.Set("status", "refused")
		c.Set("decided_by", who.Name)
		c.Set("decided_at", m.Clock().UTC())
		if note = strings.TrimSpace(note); note != "" {
			c.Set("note", note)
		}
		if err := tx.Save(c); err != nil {
			return err
		}
		return audit.Log(tx, who, "kuendigung_zurueckgewiesen", "cancellations", c.Id, "status")
	})
}

// Revoke takes back a confirmed cancellation before the exit day.
func (m *Membership) Revoke(app core.App, memberID string, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		mem, err := tx.FindRecordById("members", memberID)
		if err != nil {
			return web.NotFound()
		}
		if mem.GetString("status") != "cancelled" || mem.GetString("exit_on") < clock.Today(m.Clock) {
			return web.Conflict("Es gibt keine Kündigung, die noch zurückgenommen werden kann.")
		}
		if _, err := tx.DB().NewQuery("UPDATE cancellations SET status = 'withdrawn', decided_at = {:t} WHERE member_id = {:m} AND status = 'confirmed'").
			Bind(dbx.Params{"m": mem.Id, "t": clock.DB(m.Clock().UTC())}).Execute(); err != nil {
			return err
		}
		mem.Set("status", "active")
		mem.Set("exit_on", "")
		if err := tx.Save(mem); err != nil {
			return err
		}
		return audit.Log(tx, who, "kuendigung_zurueckgenommen", "members", mem.Id, "status", "exit_on")
	})
}

// Suggest proposes members for a cancellation from the given number and name.
func Suggest(app core.App, c *core.Record) ([]Duplicate, error) {
	out := []Duplicate{}
	var rows []struct {
		ID     string `db:"id"`
		First  string `db:"first_name"`
		Last   string `db:"last_name"`
		Number int    `db:"member_number"`
	}
	err := app.DB().NewQuery(`SELECT id, first_name, last_name, member_number FROM members
		WHERE CAST(member_number AS TEXT) = {:n} OR (LOWER(last_name) = {:l} AND LOWER(first_name) = {:f}) OR LOWER(last_name) = {:l}
		ORDER BY (CAST(member_number AS TEXT) = {:n}) DESC, (LOWER(first_name) = {:f}) DESC LIMIT 10`).
		Bind(dbx.Params{"n": strings.TrimLeft(c.GetString("given_number"), "0 "), "l": strings.ToLower(c.GetString("last_name")), "f": strings.ToLower(c.GetString("first_name"))}).
		All(&rows)
	for _, r := range rows {
		out = append(out, Duplicate{Kind: "mitglied", ID: r.ID, Name: r.First + " " + r.Last, Number: r.Number, Reason: "vorschlag"})
	}
	return out, err
}

// SuggestEnd proposes the effective end by the stored rule: end of the calendar year of receipt.
func SuggestEnd(received string) string { return received[:4] + "-12-31" }
