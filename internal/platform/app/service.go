package app

import (
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"net/mail"
	"os"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
	"github.com/pocketbase/pocketbase/tools/types"
	"github.com/spf13/cobra"

	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/crypt"
	"github.com/thatscalaguy/foerderverein/internal/platform/guard"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/schema"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Migration is one Go migration of a service. Names sort the order.
type Migration struct {
	Name string
	Up   func(app core.App) error
}

// Definition describes a service.
type Definition struct {
	Name          string   // binary name, e.g. fv-betreuung
	Roles         []string // Pocket ID groups of this service ("prefix-*" allowed)
	ContentRoles  []string // roles for texts and mailings
	OpsRoles      []string // roles for the operations pages, retention, sessions and the outbox
	Migrations    []Migration
	UI            fs.FS
	Templates     map[string]outbox.Template
	TextKeys      []string // keys of maintainable texts
	DataTypes     []retention.DataType
	NeedsFieldKey bool
	// Audiences enables mailings. Nil: the service has none.
	Audiences func(s *Service) outbox.Audiences
	// Routes registers public and internal routes.
	Routes func(s *Service, r *router.Router[*core.RequestEvent], in *auth.Internal)
	// Jobs registers cron jobs and start-up work. Runs on serve.
	Jobs func(s *Service) error
	// Metrics adds service specific numbers to the operations page (no names, no content).
	Metrics func(s *Service) (map[string]any, error)
	// Commands adds CLI commands, e.g. imports.
	Commands func(s *Service) []*cobra.Command
}

// Service is a running service with its shared parts.
type Service struct {
	Def       Definition
	App       core.App
	Config    Config
	Clock     clock.Clock
	Guard     *guard.Guard
	Auth      *auth.Auth
	Outbox    *outbox.Outbox
	Retention *retention.Registry
	Keys      *crypt.Keys
	Audiences outbox.Audiences
}

// AllMigrations returns platform and service migrations in order.
func (d Definition) AllMigrations() []Migration {
	return append([]Migration{{Name: "0001_platform.go", Up: schema.PlatformCollections}}, d.Migrations...)
}

// NewService wires the shared parts. It does not touch the database.
func NewService(def Definition, a core.App, cfg Config) (*Service, error) {
	s := &Service{Def: def, App: a, Config: cfg, Clock: clock.Real}
	s.Guard = guard.New(cfg.BaseURL)
	s.Auth = auth.New(auth.Config{
		Issuer: cfg.OIDCIssuer, ClientID: cfg.OIDCClient, ClientSecret: cfg.OIDCSecret,
		BaseURL: cfg.BaseURL, Roles: def.Roles,
	}, s.Guard)
	s.Outbox = outbox.New(mail.Address{Name: cfg.MailFromName, Address: cfg.MailFrom}, def.Templates)
	s.Retention = &retention.Registry{Types: append(retention.PlatformTypes(), def.DataTypes...), Clock: clock.Real}
	if def.NeedsFieldKey {
		k, err := crypt.Load(cfg.FieldKey)
		if err != nil {
			return nil, err
		}
		s.Keys = k
	}
	if def.Audiences != nil {
		s.Audiences = def.Audiences(s)
	}
	// "created" follows the service clock, so receipt times and deadlines are testable with a fixed day.
	a.OnRecordCreate().BindFunc(func(e *core.RecordEvent) error {
		if e.Record.Collection().Fields.GetByName("created") != nil && e.Record.GetDateTime("created").IsZero() {
			if now, err := types.ParseDateTime(s.Clock().UTC()); err == nil {
				e.Record.SetRaw("created", now)
			}
		}
		return e.Next()
	})
	return s, nil
}

// SetClock replaces the clock everywhere (tests).
func (s *Service) SetClock(c clock.Clock) {
	s.Clock = c
	s.Auth.Clock = c
	s.Outbox.Clock = c
	s.Retention.Clock = c
	s.Guard.PerSender.Clock = c
}

// Register adds all routes to r.
func (s *Service) Register(r *router.Router[*core.RequestEvent]) {
	r.Bind(web.Headers())
	r.Bind(web.BlockBuiltin())
	s.Auth.Register(r)
	in := s.Auth.Internal(r)
	registerOps(s, in)
	if s.Def.Routes != nil {
		s.Def.Routes(s, r, in)
	}
	if s.Def.UI != nil {
		r.GET("/{path...}", web.UI(s.Def.UI))
	}
}

// Handler builds an http.Handler for tests.
func (s *Service) Handler() (http.Handler, error) {
	r, err := apis.NewRouter(s.App)
	if err != nil {
		return nil, err
	}
	s.Register(r)
	return r.BuildMux()
}

func (s *Service) applySettings() error {
	st := s.App.Settings()
	st.Meta.AppName = s.Def.Name
	st.Meta.AppURL = s.Config.BaseURL
	st.Meta.SenderAddress = s.Config.MailFrom
	st.Meta.SenderName = s.Config.MailFromName
	if s.Config.SMTPHost != "" {
		st.SMTP.Enabled = true
		st.SMTP.Host = s.Config.SMTPHost
		st.SMTP.Port = s.Config.SMTPPort
		st.SMTP.Username = s.Config.SMTPUser
		st.SMTP.Password = s.Config.SMTPPassword
		st.SMTP.TLS = s.Config.SMTPTLS
	}
	if s.Config.ProxyHeader != "" {
		st.TrustedProxy.Headers = []string{s.Config.ProxyHeader}
	}
	st.Backups.Cron = "0 2 * * *"
	st.Backups.CronMaxKeep = 14
	st.Batch.Enabled = false
	st.RateLimits.Enabled = false // public forms use guard.Limiter with the common error format
	return s.App.Save(st)
}

func (s *Service) registerJobs() error {
	c := s.App.Cron()
	c.SetTimezone(clock.Berlin)
	logErr := func(name string, err error) {
		if err != nil {
			s.App.Logger().Error("job failed", "job", name, "error", err.Error())
		}
	}
	c.MustAdd("fvSessions", "17 * * * *", func() { logErr("sessions", s.Auth.Cleanup(s.App)) })
	c.MustAdd("fvRetention", "30 3 * * *", func() { logErr("retention", s.Retention.Run(s.App)) })
	if len(s.Def.Templates) > 0 || s.Audiences != nil {
		c.MustAdd("fvOutbox", "* * * * *", func() {
			_, err := s.Outbox.Run(s.App)
			logErr("outbox", err)
		})
	}
	if s.Def.Jobs != nil {
		return s.Def.Jobs(s)
	}
	return nil
}

// Main runs the service binary. Flags of PocketBase stay (serve --http, --dir, superuser).
func Main(def Definition) {
	cfg, err := LoadConfig(def.NeedsFieldKey, auth.DevLogin)
	if err != nil {
		log.Fatalf("%s: %v", def.Name, err)
	}
	for _, m := range def.AllMigrations() {
		core.AppMigrations.Register(m.Up, nil, m.Name)
	}
	pb := pocketbase.NewWithConfig(pocketbase.Config{HideStartBanner: false, DefaultDataDir: "./data"})
	s, err := NewService(def, pb, cfg)
	if err != nil {
		log.Fatalf("%s: %v", def.Name, err)
	}
	pb.OnServe().BindFunc(func(se *core.ServeEvent) error {
		se.InstallerFunc = nil
		if err := s.applySettings(); err != nil {
			return err
		}
		s.Register(se.Router)
		if err := s.registerJobs(); err != nil {
			return err
		}
		return se.Next()
	})
	if def.Commands != nil {
		for _, cmd := range def.Commands(s) {
			pb.RootCmd.AddCommand(cmd)
		}
	}
	pb.RootCmd.AddCommand(&cobra.Command{
		Use:   "reapply-deletions",
		Short: "Delete again all manually deleted records (after a restore)",
		RunE: func(*cobra.Command, []string) error {
			if err := pb.RunAllMigrations(); err != nil {
				return err
			}
			n, kept, err := retention.ReapplyManual(pb)
			fmt.Printf("%d records deleted again\n", n)
			for _, k := range kept {
				fmt.Printf("kept, still in use: %s\n", k)
			}
			return err
		},
	})
	pb.RootCmd.AddCommand(&cobra.Command{
		Use:   "run-retention",
		Short: "Run the deletion run now (after a restore, before go-live)",
		RunE: func(*cobra.Command, []string) error {
			if err := pb.RunAllMigrations(); err != nil {
				return err
			}
			return s.Retention.Run(pb)
		},
	})
	pb.RootCmd.AddCommand(&cobra.Command{
		Use:   "end-sessions",
		Short: "Delete all staff sessions (after a restore)",
		RunE: func(*cobra.Command, []string) error {
			if err := pb.RunAllMigrations(); err != nil {
				return err
			}
			res, err := pb.DB().NewQuery("DELETE FROM sessions").Execute()
			if err != nil {
				return err
			}
			n, _ := res.RowsAffected()
			fmt.Printf("%d sessions ended\n", n)
			return nil
		},
	})
	if err := pb.Start(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
