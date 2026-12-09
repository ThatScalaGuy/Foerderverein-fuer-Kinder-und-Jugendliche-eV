package outbox

import (
	"slices"
	"strings"

	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Audiences resolves the recipients of a mailing from the current data at send time.
// There is no stored address list that could go stale.
type Audiences interface {
	// Check returns an error for an unknown audience.
	Check(app core.App, audience string) error
	// Recipients returns addresses. The caller removes duplicates.
	Recipients(app core.App, audience string) ([]string, error)
	// Describe returns a label for display.
	Describe(app core.App, audience string) string
	// List returns the currently selectable audiences as id → label.
	List(app core.App) ([][2]string, error)
}

// Draft stores a new mailing.
func (o *Outbox) Draft(app core.App, aud Audiences, subject, body, audience, by string) (*core.Record, error) {
	f := web.Fields{}
	f.Required("betreff", strings.TrimSpace(subject))
	f.Required("text", strings.TrimSpace(body))
	f.Required("zielgruppe", audience)
	if audience != "" && aud.Check(app, audience) != nil {
		f.Set("zielgruppe", "ungueltig")
	}
	if err := f.Err(); err != nil {
		return nil, err
	}
	col, err := app.FindCachedCollectionByNameOrId("mailings")
	if err != nil {
		return nil, err
	}
	r := core.NewRecord(col)
	r.Set("subject", subject)
	r.Set("body", body)
	r.Set("audience", audience)
	r.Set("status", "draft")
	r.Set("created_by", by)
	return r, app.Save(r)
}

// Addresses returns the cleaned recipients of an audience.
func Addresses(app core.App, aud Audiences, audience string) ([]string, error) {
	raw, err := aud.Recipients(app, audience)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, a := range raw {
		if a = strings.TrimSpace(strings.ToLower(a)); a != "" {
			out = append(out, a)
		}
	}
	slices.Sort(out)
	return slices.Compact(out), nil
}

// Dispatch resolves recipients in one transaction and stores one job per address.
func (o *Outbox) Dispatch(app core.App, aud Audiences, id string) (int, error) {
	count := 0
	err := app.RunInTransaction(func(tx core.App) error {
		m, err := tx.FindRecordById("mailings", id)
		if err != nil {
			return web.NotFound()
		}
		if m.GetString("status") != "draft" {
			return web.Conflict("Die Rundmail wurde bereits gesendet.")
		}
		addrs, err := Addresses(tx, aud, m.GetString("audience"))
		if err != nil {
			return err
		}
		data := map[string]any{"subject": m.GetString("subject"), "body": m.GetString("body")}
		for _, a := range addrs {
			err := o.Add(tx, Job{Key: "mailing:" + id + ":" + a, Recipient: a, Template: "mailing", Data: data, Mailing: id})
			if err != nil && err != ErrDuplicate {
				return err
			}
		}
		count = len(addrs)
		m.Set("status", "sending")
		if count == 0 {
			m.Set("status", "done")
		}
		m.Set("recipient_count", count)
		m.Set("sent_at", o.Clock().UTC())
		return tx.Save(m)
	})
	return count, err
}
