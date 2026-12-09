package care

import (
	"fmt"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/spf13/cobra"

	"github.com/thatscalaguy/foerderverein/internal/care/holiday"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
)

func commands(s *app.Service) []*cobra.Command {
	var days, capacity int
	cmd := &cobra.Command{
		Use:   "test-period",
		Short: "Create an open holiday period with test days (test data only)",
		RunE: func(*cobra.Command, []string) error {
			if err := s.App.RunAllMigrations(); err != nil {
				return err
			}
			p, err := CreateTestPeriod(s.App, s.Clock(), days, capacity)
			if err != nil {
				return err
			}
			fmt.Printf("holiday period %q open: /ferien/%s\n", p.GetString("title"), p.GetString("slug"))
			return nil
		},
	}
	cmd.Flags().IntVar(&days, "days", 5, "number of weekdays")
	cmd.Flags().IntVar(&capacity, "capacity", 1, "places per day")
	return []*cobra.Command{cmd}
}

// CreateTestPeriod creates an open holiday period starting next Monday.
func CreateTestPeriod(a core.App, now time.Time, days, capacity int) (*core.Record, error) {
	var p *core.Record
	err := a.RunInTransaction(func(tx core.App) error {
		if _, exists, _ := retention.Period(tx, DataHoliday); !exists {
			if err := retention.Set(tx, DataHoliday, 90, clock.Day(now), "Testwert"); err != nil {
				return err
			}
		}
		col, _ := tx.FindCachedCollectionByNameOrId("holiday_periods")
		p = core.NewRecord(col)
		p.Set("slug", "test-"+now.Format("20060102-150405"))
		p.Set("title", "Testzeitraum "+now.In(clock.Berlin).Format("02.01.2006 15:04"))
		p.Set("open_from", now.Add(-time.Hour).UTC())
		p.Set("open_until", now.Add(30*24*time.Hour).UTC())
		p.Set("status", "open")
		p.Set("end_times", []string{"12:00", "14:00", "16:00"})
		if err := tx.Save(p); err != nil {
			return err
		}
		var specs []holiday.DaySpec
		day := clock.Add(clock.Monday(clock.Day(now)), 7)
		for len(specs) < days {
			if wd := clock.Weekday(day); wd != "sa" && wd != "su" {
				specs = append(specs, holiday.DaySpec{Date: day, Capacity: capacity})
			}
			day = clock.Add(day, 1)
		}
		return holiday.SetDays(tx, p, specs, nil)
	})
	return p, err
}
