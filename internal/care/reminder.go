package care

import (
	"errors"
	"fmt"

	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/schema"
)

// migrateReminders adds the deadline reminder (C9) to school years and holiday periods.
func migrateReminders(a core.App) error {
	for _, name := range []string{"school_years", "holiday_periods"} {
		c, err := a.FindCollectionByNameOrId(name)
		if err != nil {
			return err
		}
		c.Fields.Add(
			&core.TextField{Name: "reminder_audience", Max: 100},
			&core.NumberField{Name: "reminder_days", OnlyInt: true, Min: ptr(0), Max: ptr(60)},
			&core.TextField{Name: "reminder_sent", Max: 10}, // deadline day the reminder went out for
		)
		if err := a.Save(c); err != nil {
			return err
		}
	}
	return nil
}

// reminderBody sets or clears the reminder of a period. An empty audience clears it.
type reminderBody struct {
	Audience string `json:"zielgruppe"`
	Days     int    `json:"tage_vorher"`
}

func reminderJSON(r *core.Record) map[string]any {
	return map[string]any{"zielgruppe": r.GetString("reminder_audience"), "tage_vorher": r.GetInt("reminder_days"),
		"gesendet_fuer": r.GetString("reminder_sent")}
}

// sendReminders mails the general form link to the chosen audience a few days before the
// registration deadline. Once per deadline: a moved deadline gets a new reminder.
// The mail holds no child or booking data; recipients are resolved now, as for any mailing.
// A failing period (e.g. its audience day was deleted) does not stop the others.
func sendReminders(s *app.Service, today string) error {
	var errs []error
	for _, k := range []struct{ coll, path string }{{"school_years", "mittag"}, {"holiday_periods", "ferien"}} {
		recs, err := s.App.FindRecordsByFilter(k.coll, "status = 'open' && reminder_audience != '' && open_until != ''", "", 0, 0)
		if err != nil {
			return err
		}
		for _, r := range recs {
			deadline := clock.Day(r.GetDateTime("open_until").Time())
			if today < clock.Add(deadline, -r.GetInt("reminder_days")) || today > deadline || r.GetString("reminder_sent") == deadline {
				continue
			}
			t, _ := clock.Parse(deadline)
			subject := "Erinnerung: Anmeldung " + r.GetString("title")
			body := fmt.Sprintf("die Anmeldung für „%s“ ist noch bis %s möglich:\n%s/%s/%s",
				r.GetString("title"), t.Format("02.01.2006"), s.Config.BaseURL, k.path, r.GetString("slug"))
			err := s.App.RunInTransaction(func(tx core.App) error {
				m, err := s.Outbox.Draft(tx, s.Audiences, subject, body, r.GetString("reminder_audience"), "Erinnerung (automatisch)")
				if err != nil {
					return err
				}
				if _, err := s.Outbox.Dispatch(tx, s.Audiences, m.Id); err != nil {
					return err
				}
				r.Set("reminder_sent", deadline)
				return tx.Save(r)
			})
			if err != nil {
				errs = append(errs, fmt.Errorf("reminder %s %s: %w", k.coll, r.Id, err))
			}
		}
	}
	return errors.Join(errs...)
}

// migrateClosedDays adds closing days to school years: no lunch care and no meals on these days.
func migrateClosedDays(a core.App) error {
	c, err := a.FindCollectionByNameOrId("school_years")
	if err != nil {
		return err
	}
	c.Fields.Add(schema.JSON("closed_days"))
	return a.Save(c)
}
