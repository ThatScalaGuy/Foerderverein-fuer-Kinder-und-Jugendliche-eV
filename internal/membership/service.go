// Package membership is service S2 (fv-mitglied): applications, members, mandates, cancellations and exits.
package membership

import (
	"fmt"
	"os"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/spf13/cobra"

	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	memberui "github.com/thatscalaguy/foerderverein/web/membership"
)

// Roles are Pocket ID groups.
const (
	RoleBoard   = "mitglied-vorstand"
	RoleMandate = "mitglied-mandat"
	RoleOps     = "mitglied-betrieb"
)

var (
	board   = []string{RoleBoard}
	mandate = []string{RoleMandate}
)

// Text keys maintained by the board.
const (
	TextPrivacy            = "privacy"
	TextMandate            = "mandate"
	TextApplicationNotice  = "application_notice"
	TextCancellationNotice = "cancellation_notice"
)

func domainOf(s *app.Service) *Membership {
	if m, ok := s.App.Store().Get("fvMembership").(*Membership); ok {
		m.Clock = s.Clock
		return m
	}
	m := &Membership{Outbox: s.Outbox, Clock: s.Clock, Keys: s.Keys, Notify: s.Config.Notify}
	s.App.Store().Set("fvMembership", m)
	return m
}

// Definition of fv-mitglied.
func Definition() app.Definition {
	return app.Definition{
		Name:          "fv-mitglied",
		Roles:         []string{RoleBoard, RoleMandate, RoleOps},
		ContentRoles:  board,
		OpsRoles:      []string{RoleOps},
		Migrations:    []app.Migration{{Name: "0002_membership.go", Up: migrateCollections}},
		UI:            memberui.Files(),
		Templates:     templates,
		TextKeys:      []string{TextPrivacy, TextMandate, TextApplicationNotice, TextCancellationNotice},
		DataTypes:     dataTypes(),
		NeedsFieldKey: true,
		Audiences:     func(s *app.Service) outbox.Audiences { return audiences{s} },
		Routes:        routes,
		Jobs: func(s *app.Service) error {
			run := func() {
				if n, err := ExitRun(s.App, clock.Today(s.Clock)); err != nil {
					s.App.Logger().Error("exit run failed", "error", err.Error())
				} else if n > 0 {
					s.App.Logger().Info("exit run", "members", n)
				}
			}
			s.App.Cron().MustAdd("fvExitRun", "10 0 * * *", run)
			run() // also at every start
			return nil
		},
		Metrics: func(s *app.Service) (map[string]any, error) {
			out := map[string]any{}
			for k, q := range map[string]string{
				"mitglieder":        "SELECT COUNT(*) FROM members",
				"offene_antraege":   "SELECT COUNT(*) FROM applications WHERE status IN ('received','in_review')",
				"offene_kuendigung": "SELECT COUNT(*) FROM cancellations WHERE status IN ('received','assigned')",
			} {
				var n int
				if err := s.App.DB().NewQuery(q).Row(&n); err != nil {
					return nil, err
				}
				out[k] = n
			}
			return out, nil
		},
		Commands: commands,
	}
}

func commands(s *app.Service) []*cobra.Command {
	var apply bool
	cmd := &cobra.Command{
		Use:   "import-members FILE.csv",
		Short: "Import the initial active members. Dry run unless --apply is given.",
		Args:  cobra.ExactArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			if err := s.App.RunAllMigrations(); err != nil {
				return err
			}
			f, err := os.Open(args[0])
			if err != nil {
				return err
			}
			defer f.Close()
			rep, err := domainOf(s).Import(s.App, f, apply)
			fmt.Print(rep.String())
			if err == nil && len(rep.Errors) > 0 {
				err = fmt.Errorf("%d errors, nothing imported", len(rep.Errors))
			}
			return err
		},
	}
	cmd.Flags().BoolVar(&apply, "apply", false, "write the members (default: dry run)")
	return []*cobra.Command{cmd}
}

const sign = "\n\nFörderverein für Kinder und Jugendliche"

var templates = map[string]outbox.Template{
	"application_received": {Subject: "Ihr Mitgliedsantrag ist eingegangen", Body: `Guten Tag,

Ihr Antrag auf Mitgliedschaft ist eingegangen. Der Vorstand prüft ihn und meldet sich bei Ihnen.` + sign},
	"application_new": {Subject: "Neuer Mitgliedsantrag", Body: `Ein neuer Mitgliedsantrag ist eingegangen. Bitte im internen Bereich prüfen.`},
	"welcome": {Subject: "Willkommen im Förderverein", Body: `Guten Tag,

Sie sind ab {{.joined}} Mitglied im Förderverein.
Mitgliedsnummer: {{.number}}
Mandatsreferenz für den Lastschrifteinzug: {{.reference}}` + sign},
	"cancellation_received": {Subject: "Ihre Kündigung ist eingegangen", Body: `Guten Tag,

Ihre Kündigung ist am {{.received}} bei uns eingegangen. Dies ist eine Eingangsbestätigung.
Das Ende Ihrer Mitgliedschaft teilen wir Ihnen nach der Prüfung gesondert mit.` + sign},
	"cancellation_new": {Subject: "Neue Kündigung", Body: `Eine Kündigung ist eingegangen. Bitte im internen Bereich zuordnen und bestätigen.`},
	"cancellation_confirmed": {Subject: "Bestätigung Ihrer Kündigung", Body: `Guten Tag,

Ihre Mitgliedschaft (Nr. {{.number}}) endet mit Ablauf des {{.end}}. Bis dahin bleiben Sie Mitglied.` + sign},
}

// audiences: only "mitglieder". Former members never receive member mail.
type audiences struct{ s *app.Service }

func (audiences) Check(_ core.App, a string) error {
	if a != "mitglieder" {
		return fmt.Errorf("unknown audience")
	}
	return nil
}

func (x audiences) Recipients(app core.App, _ string) ([]string, error) {
	return Recipients(app, clock.Today(x.s.Clock))
}

func (audiences) Describe(core.App, string) string { return "Aktive Mitglieder" }

func (audiences) List(core.App) ([][2]string, error) {
	return [][2]string{{"mitglieder", "Aktive Mitglieder"}}, nil
}

func decidedBefore(collection, statuses string) func(app core.App, cutoff string) ([]*core.Record, error) {
	return func(app core.App, cutoff string) ([]*core.Record, error) {
		t, err := clock.Parse(clock.Add(cutoff, 1))
		if err != nil {
			return nil, err
		}
		return app.FindRecordsByFilter(collection, "decided_at != '' && decided_at < {:c} && ("+statuses+")", "", 0, 0, dbx.Params{"c": clock.DB(t)})
	}
}

func dataTypes() []retention.DataType {
	return []retention.DataType{
		{Name: "applications", Description: "Entschiedene Anträge (Rohdaten), Frist ab Entscheidung",
			Candidates: decidedBefore("applications", "status = 'admitted' || status = 'rejected' || status = 'withdrawn'")},
		{Name: "cancellations", Description: "Abgeschlossene Kündigungen, Frist ab wirksamem Ende oder Zurückweisung",
			Candidates: func(app core.App, cutoff string) ([]*core.Record, error) {
				done, err := decidedBefore("cancellations", "status = 'refused' || status = 'withdrawn'")(app, cutoff)
				if err != nil {
					return nil, err
				}
				ended, err := app.FindRecordsByFilter("cancellations", "status = 'confirmed' && effective_on != '' && effective_on <= {:c}", "", 0, 0, dbx.Params{"c": cutoff})
				return append(done, ended...), err
			}},
		{Name: "mandates", Description: "Beendete oder ersetzte Mandate, Frist ab Ende",
			Candidates: func(app core.App, cutoff string) ([]*core.Record, error) {
				return app.FindRecordsByFilter("mandates", "status != 'active' && ended_on != '' && ended_on <= {:c}", "", 0, 0, dbx.Params{"c": cutoff})
			}},
		{Name: "former_members", Description: "Ehemalige, Frist ab Austrittstag",
			Candidates: func(app core.App, cutoff string) ([]*core.Record, error) {
				return app.FindRecordsByFilter("former_members", "exit_on <= {:c}", "", 0, 0, dbx.Params{"c": cutoff})
			}},
	}
}
