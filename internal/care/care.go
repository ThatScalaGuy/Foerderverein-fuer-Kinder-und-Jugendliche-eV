// Package care is service S3 (fv-betreuung): lunch care and holiday care.
// Both share the staff and day lists but keep separate data, rights and retention.
package care

import (
	"fmt"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/care/holiday"
	"github.com/thatscalaguy/foerderverein/internal/care/lunch"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	careui "github.com/thatscalaguy/foerderverein/web/care"
)

// Roles are Pocket ID groups.
const (
	RoleTeam = "betreuung-team"
	RoleLead = "betreuung-leitung"
	RoleOps  = "betreuung-betrieb"
)

var (
	team = []string{RoleTeam, RoleLead}
	lead = []string{RoleLead}
	// teamOrOps may read school years: the operations group sets their tariffs.
	teamOrOps = []string{RoleTeam, RoleLead, RoleOps}
)

// Data types for retention. Opening a school year or holiday period requires their period.
const (
	DataLunch   = "lunch_registrations"
	DataHoliday = "holiday_bookings"
)

// Text keys maintained by the lead.
const (
	TextPrivacy       = "privacy"
	TextLunchNotice   = "lunch_notice"
	TextHolidayNotice = "holiday_notice"
)

// Domain bundles the logic of both procedures for one running service.
type Domain struct {
	S       *app.Service
	Lunch   *lunch.Lunch
	Holiday *holiday.Holiday
}

func domainOf(s *app.Service) *Domain {
	if d, ok := s.App.Store().Get("fvCareDomain").(*Domain); ok {
		d.Lunch.Clock, d.Holiday.Clock = s.Clock, s.Clock
		return d
	}
	d := &Domain{
		S:       s,
		Lunch:   &lunch.Lunch{Outbox: s.Outbox, Clock: s.Clock, Notify: s.Config.Notify},
		Holiday: holiday.New(s.Outbox, s.Clock, s.Config.Notify),
	}
	d.Holiday.BaseURL = s.Config.BaseURL
	s.App.Store().Set("fvCareDomain", d)
	return d
}

// Domain returns the domain logic of a service built from Definition (tests).
func DomainOf(s *app.Service) *Domain { return domainOf(s) }

// Definition of fv-betreuung.
func Definition() app.Definition {
	return app.Definition{
		Name:         "fv-betreuung",
		Roles:        []string{RoleTeam, RoleLead, RoleOps},
		ContentRoles: lead,
		OpsRoles:     []string{RoleOps},
		Migrations:   []app.Migration{{Name: "0002_care.go", Up: migrateCollections}, {Name: "0003_care_reminders.go", Up: migrateReminders}, {Name: "0004_care_closed_days.go", Up: migrateClosedDays}, {Name: "0005_care_confirm.go", Up: migrateConfirm}, {Name: "0006_care_tariffs.go", Up: migrateTariffs}},
		UI:           careui.Files(),
		Templates:    templates,
		TextKeys:     []string{TextPrivacy, TextLunchNotice, TextHolidayNotice},
		DataTypes:    dataTypes(),
		Audiences:    func(s *app.Service) outbox.Audiences { return audiences{} },
		Routes:       routes,
		Jobs:         jobs,
		Metrics: func(s *app.Service) (map[string]any, error) {
			return map[string]any{"abgewiesene_buchungen": domainOf(s).Holiday.Rejected()}, nil
		},
		Commands: commands,
	}
}

func jobs(s *app.Service) error {
	nightly := func() {
		now := s.Clock()
		for _, err := range []error{
			holiday.CloseExpired(s.App, clock.DB(now)),
			lunch.CloseExpired(s.App, clock.DB(now)),
			lunch.EndPast(s.App, clock.Today(s.Clock)),
			sendReminders(s, clock.Today(s.Clock)),
		} {
			if err != nil {
				s.App.Logger().Error("nightly care job failed", "error", err.Error())
			}
		}
	}
	s.App.Cron().MustAdd("fvCareNightly", "5 0 * * *", nightly)
	s.App.Cron().MustAdd("fvCareExpireHolds", "*/5 * * * *", func() {
		if _, err := domainOf(s).Holiday.ExpireUnconfirmed(s.App); err != nil {
			s.App.Logger().Error("expiring unconfirmed bookings failed", "error", err.Error())
		}
	})
	nightly()
	return nil
}

var templates = map[string]outbox.Template{
	"holiday_confirmed": {Subject: "Ferienbetreuung: Zusage {{.number}}", Body: `Guten Tag,

Ihre Anmeldung zur Ferienbetreuung „{{.period}}“ ist eingegangen.
Buchungsnummer: {{.number}}
{{if .days}}Zugesagte Tage: {{.days}}
{{end}}{{if .waitlist}}Auf der Warteliste: {{.waitlist}} (noch keine Zusage)
{{end}}
Für Änderungen und Stornierungen schreiben Sie bitte unter Angabe der Buchungsnummer an {{.contact}}.

Förderverein für Kinder und Jugendliche`},
	"holiday_pending": {Subject: "Ferienbetreuung: Bitte bestätigen Sie die Buchung {{.number}}", Body: `Guten Tag,

Ihre Anmeldung zur Ferienbetreuung „{{.period}}“ ist eingegangen.
Buchungsnummer: {{.number}}
{{if .days}}Reservierte Tage: {{.days}}
{{end}}{{if .waitlist}}Auf der Warteliste: {{.waitlist}}
{{end}}
Die Plätze sind bis {{.until}} Uhr für Sie reserviert. Bitte bestätigen Sie die Buchung bis dahin über diesen Link:
{{.secret_link}}

Ohne Bestätigung verfallen die Plätze. Haben Sie nicht gebucht, können Sie diese Mail ignorieren.

Förderverein für Kinder und Jugendliche`},
	"holiday_expired": {Subject: "Ferienbetreuung: Buchung {{.number}} verfallen", Body: `Guten Tag,

die Buchung {{.number}} wurde nicht rechtzeitig bestätigt. Die reservierten Plätze sind wieder frei.

Rückfragen an {{.contact}}.

Förderverein für Kinder und Jugendliche`},
	"holiday_cancelled": {Subject: "Ferienbetreuung: Storno {{.number}}", Body: `Guten Tag,

für die Buchung {{.number}} („{{.period}}“) wurden folgende Tage storniert: {{.days}}.

Rückfragen an {{.contact}}.

Förderverein für Kinder und Jugendliche`},
	"holiday_moved": {Subject: "Ferienbetreuung: Umbuchung {{.number}}", Body: `Guten Tag,

für die Buchung {{.number}} („{{.period}}“) wurde der {{.from}} auf den {{.to}} umgebucht.

Rückfragen an {{.contact}}.

Förderverein für Kinder und Jugendliche`},
	"holiday_promoted": {Subject: "Ferienbetreuung: Platz frei geworden {{.number}}", Body: `Guten Tag,

für die Buchung {{.number}} („{{.period}}“) ist ein Platz frei geworden. Zugesagt: {{.days}}.

Rückfragen an {{.contact}}.

Förderverein für Kinder und Jugendliche`},
	"holiday_burst": {Subject: "Hinweis: viele Ferienbuchungen in kurzer Zeit", Body: `In den letzten Minuten sind {{.count}} Ferienbuchungen über das Formular eingegangen.
Bitte prüfen Sie die Buchungsliste auf auffällige Einträge.`},
	"lunch_received": {Subject: "Mittagsbetreuung: Anmeldung eingegangen", Body: `Guten Tag,

Ihre Anmeldung zur Mittagsbetreuung „{{.year}}“ ist eingegangen. Die Betreuungsleitung prüft sie und meldet sich.

Rückfragen an {{.contact}}.

Förderverein für Kinder und Jugendliche`},
	"lunch_accepted": {Subject: "Mittagsbetreuung: Anmeldung übernommen", Body: `Guten Tag,

Ihre Anmeldung zur Mittagsbetreuung „{{.year}}“ ist übernommen. Betreuung ab {{.start}}.

Rückfragen an {{.contact}}.

Förderverein für Kinder und Jugendliche`},
	"lunch_rejected": {Subject: "Mittagsbetreuung: Anmeldung nicht übernommen", Body: `Guten Tag,

Ihre Anmeldung zur Mittagsbetreuung „{{.year}}“ konnte leider nicht übernommen werden. Bitte wenden Sie sich bei Fragen an {{.contact}}.

Förderverein für Kinder und Jugendliche`},
}

// audiences: "mittag:<school year id>", "ferien:<period id>", "ferientag:<day id>".
type audiences struct{}

func (audiences) parse(a string) (kind, id string) {
	kind, id, _ = strings.Cut(a, ":")
	return
}

func (x audiences) Check(app core.App, a string) error {
	kind, id := x.parse(a)
	coll := map[string]string{"mittag": "school_years", "ferien": "holiday_periods", "ferientag": "holiday_days"}[kind]
	if coll == "" {
		return fmt.Errorf("unknown audience")
	}
	_, err := app.FindRecordById(coll, id)
	return err
}

func (x audiences) Recipients(app core.App, a string) ([]string, error) {
	kind, id := x.parse(a)
	var out []string
	var q string
	switch kind {
	case "mittag":
		q = "SELECT contact1_email FROM lunch_registrations WHERE school_year = {:id} AND status = 'accepted'"
	case "ferien":
		q = "SELECT DISTINCT b.contact1_email FROM holiday_bookings b JOIN holiday_places pl ON pl.booking = b.id WHERE b.period = {:id} AND pl.status = 'booked'"
	case "ferientag":
		q = "SELECT DISTINCT b.contact1_email FROM holiday_bookings b JOIN holiday_places pl ON pl.booking = b.id WHERE pl.day = {:id} AND pl.status = 'booked'"
	default:
		return nil, fmt.Errorf("unknown audience")
	}
	err := app.DB().NewQuery(q).Bind(dbx.Params{"id": id}).Column(&out)
	return out, err
}

func (x audiences) Describe(app core.App, a string) string {
	kind, id := x.parse(a)
	switch kind {
	case "mittag":
		if r, err := app.FindRecordById("school_years", id); err == nil {
			return "Mittagsbetreuung " + r.GetString("title")
		}
	case "ferien":
		if r, err := app.FindRecordById("holiday_periods", id); err == nil {
			return "Ferienbetreuung " + r.GetString("title")
		}
	case "ferientag":
		if r, err := app.FindRecordById("holiday_days", id); err == nil {
			if p, err := app.FindRecordById("holiday_periods", r.GetString("period")); err == nil {
				t, _ := clock.Parse(r.GetString("date"))
				return "Ferienbetreuung " + p.GetString("title") + ", " + t.Format("02.01.2006")
			}
		}
	}
	return a
}

func (x audiences) List(app core.App) ([][2]string, error) {
	var out [][2]string
	years, err := app.FindRecordsByFilter("school_years", "status != 'archived' && status != 'draft'", "-starts_on", 0, 0)
	if err != nil {
		return nil, err
	}
	for _, y := range years {
		out = append(out, [2]string{"mittag:" + y.Id, "Mittagsbetreuung " + y.GetString("title")})
	}
	periods, err := app.FindRecordsByFilter("holiday_periods", "status != 'archived' && status != 'draft'", "-created", 0, 0)
	if err != nil {
		return nil, err
	}
	for _, p := range periods {
		out = append(out, [2]string{"ferien:" + p.Id, "Ferienbetreuung " + p.GetString("title")})
		days, _ := app.FindRecordsByFilter("holiday_days", "period = {:p}", "date", 0, 0, dbx.Params{"p": p.Id})
		for _, d := range days {
			t, _ := clock.Parse(d.GetString("date"))
			out = append(out, [2]string{"ferientag:" + d.Id, "Ferienbetreuung " + p.GetString("title") + ", " + t.Format("02.01.2006")})
		}
	}
	return out, nil
}

func dataTypes() []retention.DataType {
	return []retention.DataType{
		{
			Name: DataLunch, Description: "Mittagsanmeldungen, Frist ab Ende des Schuljahrs",
			Candidates: func(app core.App, cutoff string) ([]*core.Record, error) {
				return app.FindRecordsByFilter("school_years", "status != 'draft' && ends_on != '' && ends_on <= {:c}", "", 0, 0, dbx.Params{"c": cutoff})
			},
		},
		{
			Name: DataHoliday, Description: "Ferienbuchungen, Frist ab letztem Tag des Zeitraums",
			Candidates: func(app core.App, cutoff string) ([]*core.Record, error) {
				var ids []string
				err := app.DB().NewQuery(`SELECT p.id FROM holiday_periods p WHERE p.status != 'draft'
					AND (SELECT MAX(d.date) FROM holiday_days d WHERE d.period = p.id) <= {:c}`).Bind(dbx.Params{"c": cutoff}).Column(&ids)
				if err != nil || len(ids) == 0 {
					return nil, err
				}
				return app.FindRecordsByIds("holiday_periods", ids)
			},
		},
	}
}
