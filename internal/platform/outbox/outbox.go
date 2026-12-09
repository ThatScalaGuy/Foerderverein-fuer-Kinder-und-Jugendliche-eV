// Package outbox holds the mail outbox, templates, the delivery job and mailings.
// A job is stored in the same transaction as the domain change.
package outbox

import (
	"bytes"
	"errors"
	"fmt"
	"math"
	"net/mail"
	"strings"
	"text/template"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/mailer"

	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
)

// Template is a mail template using text/template placeholders.
type Template struct {
	Subject string
	Body    string
}

// Outbox is the outbox of one service.
type Outbox struct {
	From          mail.Address
	Templates     map[string]Template
	Clock         clock.Clock
	PerMinute     int
	MaxAttempts   int
	PerAddressDay int
	// Mailer lets tests capture mails. Default: app.NewMailClient().
	Mailer func(app core.App) mailer.Mailer
}

// New creates an outbox with the proposed limits from the plan.
func New(from mail.Address, templates map[string]Template) *Outbox {
	if templates == nil {
		templates = map[string]Template{}
	}
	templates["mailing"] = Template{Subject: "{{.subject}}", Body: "{{.body}}"}
	return &Outbox{
		From: from, Templates: templates, Clock: clock.Real,
		PerMinute: 30, MaxAttempts: 8, PerAddressDay: 5,
		Mailer: func(app core.App) mailer.Mailer { return app.NewMailClient() },
	}
}

// Job is one mail to exactly one recipient.
type Job struct {
	Key       string // names the occasion, e.g. "holiday:<booking>:confirmed"
	Recipient string
	Template  string
	Data      map[string]any
	Mailing   string
	// Confirmation limits mails per address and day, so forms cannot flood foreign mailboxes.
	Confirmation bool
}

// ErrDuplicate reports a job whose key already exists.
var ErrDuplicate = errors.New("outbox job with this key exists")

// Add stores a job. Call it with txApp inside the domain transaction.
// A confirmation above the daily limit is skipped without error.
func (o *Outbox) Add(app core.App, j Job) error {
	if _, ok := o.Templates[j.Template]; !ok {
		return fmt.Errorf("unknown template %q", j.Template)
	}
	j.Recipient = strings.TrimSpace(strings.ToLower(j.Recipient))
	if j.Recipient == "" {
		return nil
	}
	n, err := app.CountRecords("outbox", dbx.HashExp{"key": j.Key})
	if err != nil {
		return err
	}
	if n > 0 {
		return ErrDuplicate
	}
	if j.Confirmation {
		over, err := o.OverLimit(app, j.Recipient)
		if err != nil {
			return err
		}
		if over {
			app.Logger().Warn("confirmation skipped, daily limit per address reached", "template", j.Template)
			return nil
		}
	}
	col, err := app.FindCachedCollectionByNameOrId("outbox")
	if err != nil {
		return err
	}
	r := core.NewRecord(col)
	if j.Data == nil {
		j.Data = map[string]any{}
	}
	r.Set("key", j.Key)
	r.Set("recipient", j.Recipient)
	r.Set("template", j.Template)
	r.Set("data", j.Data)
	r.Set("mailing", j.Mailing)
	r.Set("status", "open")
	r.Set("attempts", 0)
	r.Set("next_attempt", o.Clock().UTC())
	r.Set("confirmation", j.Confirmation)
	return app.Save(r)
}

// OverLimit tells whether an address got the daily maximum of confirmation mails.
func (o *Outbox) OverLimit(app core.App, recipient string) (bool, error) {
	if o.PerAddressDay <= 0 {
		return false, nil
	}
	var count int
	err := app.DB().NewQuery("SELECT COUNT(*) FROM outbox WHERE recipient = {:r} AND confirmation = TRUE AND created >= {:s}").
		Bind(dbx.Params{"r": strings.TrimSpace(strings.ToLower(recipient)), "s": clock.DB(o.Clock().Add(-24 * time.Hour))}).Row(&count)
	return count >= o.PerAddressDay, err
}

// Render fills a template.
func (o *Outbox) Render(name string, data map[string]any) (subject, body string, err error) {
	t, ok := o.Templates[name]
	if !ok {
		return "", "", fmt.Errorf("unknown template %q", name)
	}
	render := func(s string) (string, error) {
		tp, err := template.New("").Option("missingkey=zero").Parse(s)
		if err != nil {
			return "", err
		}
		var b bytes.Buffer
		if err := tp.Execute(&b, data); err != nil {
			return "", err
		}
		return b.String(), nil
	}
	if subject, err = render(t.Subject); err != nil {
		return
	}
	body, err = render(t.Body)
	return
}

// SendNow hands one mail to the mail server (used for test mails).
func (o *Outbox) SendNow(app core.App, to, template string, data map[string]any) error {
	subject, body, err := o.Render(template, data)
	if err != nil {
		return err
	}
	return o.Mailer(app).Send(&mailer.Message{
		From:    o.From,
		To:      []mail.Address{{Address: to}},
		Subject: strings.ReplaceAll(subject, "\n", " "),
		Text:    body,
	})
}

// Run sends due jobs. Running it twice does not send anything twice.
func (o *Outbox) Run(app core.App) (sent int, err error) {
	now := o.Clock().UTC()
	recs, err := app.FindRecordsByFilter("outbox",
		"(status = 'open' || status = 'failed') && next_attempt <= {:n}",
		"next_attempt", o.PerMinute, 0, dbx.Params{"n": clock.DB(now)})
	if err != nil {
		return 0, err
	}
	mailings := map[string]bool{}
	for _, r := range recs {
		var data map[string]any
		_ = r.UnmarshalJSONField("data", &data)
		sendErr := o.SendNow(app, r.GetString("recipient"), r.GetString("template"), data)
		attempts := r.GetInt("attempts") + 1
		r.Set("attempts", attempts)
		if sendErr == nil {
			// Data keys starting with "secret_" (e.g. a confirmation link) stay only until the mail is out.
			// An abandoned job keeps them, so a retry from the operations page still works.
			for k := range data {
				if strings.HasPrefix(k, "secret_") {
					delete(data, k)
				}
			}
			r.Set("data", data)
		}
		if sendErr == nil {
			r.Set("status", "sent")
			r.Set("sent_at", now)
			r.Set("error_code", "")
			sent++
		} else {
			r.Set("error_code", short(sendErr.Error()))
			if attempts >= o.MaxAttempts {
				r.Set("status", "abandoned")
			} else {
				r.Set("status", "failed")
				r.Set("next_attempt", now.Add(time.Duration(math.Pow(2, float64(attempts)))*time.Minute))
			}
		}
		if err := app.Save(r); err != nil {
			return sent, err
		}
		if m := r.GetString("mailing"); m != "" {
			mailings[m] = true
		}
	}
	for id := range mailings {
		if err := o.finishMailing(app, id); err != nil {
			return sent, err
		}
	}
	return sent, nil
}

func short(s string) string {
	if len(s) > 200 {
		return s[:200]
	}
	return s
}

// Retry puts a failed or abandoned job back to open.
func (o *Outbox) Retry(app core.App, id string) error {
	r, err := app.FindRecordById("outbox", id)
	if err != nil {
		return err
	}
	if s := r.GetString("status"); s != "abandoned" && s != "failed" {
		return nil
	}
	r.Set("status", "open")
	r.Set("attempts", 0)
	r.Set("next_attempt", o.Clock().UTC())
	return app.Save(r)
}

func (o *Outbox) finishMailing(app core.App, id string) error {
	m, err := app.FindRecordById("mailings", id)
	if err != nil || m.GetString("status") != "sending" {
		return nil
	}
	var pending int
	if err := app.DB().NewQuery("SELECT COUNT(*) FROM outbox WHERE mailing = {:m} AND status IN ('open','failed')").
		Bind(dbx.Params{"m": id}).Row(&pending); err != nil {
		return err
	}
	if pending == 0 {
		m.Set("status", "done")
		return app.Save(m)
	}
	return nil
}
