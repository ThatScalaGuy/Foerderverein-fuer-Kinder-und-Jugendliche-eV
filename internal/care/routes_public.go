package care

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"

	"github.com/thatscalaguy/foerderverein/internal/care/holiday"
	"github.com/thatscalaguy/foerderverein/internal/care/lunch"
	"github.com/thatscalaguy/foerderverein/internal/care/period"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/platform/auth"
	"github.com/thatscalaguy/foerderverein/internal/platform/texts"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

func routes(s *app.Service, r *router.Router[*core.RequestEvent], in *auth.Internal) {
	pub := r.Group("/api/v1")
	pub.Bind(s.Guard.Public())

	pub.GET("/datenschutz", web.H(func(e *core.RequestEvent) error {
		v, err := texts.Current(s.App, TextPrivacy, s.Clock())
		if err != nil {
			return err
		}
		return e.JSON(200, v)
	}))

	// Stable entries: open periods, or the next known deadline when none is open.
	overview := func(coll string, order string) func(e *core.RequestEvent) error {
		return web.H(func(e *core.RequestEvent) error {
			recs, err := s.App.FindRecordsByFilter(coll, "status = 'open'", order, 0, 0)
			if err != nil {
				return err
			}
			now := s.Clock()
			open, upcoming := []map[string]any{}, []map[string]any{}
			for _, rec := range recs {
				switch {
				case period.AcceptsPublic(rec, now):
					open = append(open, period.JSON(rec))
				case !rec.GetDateTime("open_from").IsZero() && now.Before(rec.GetDateTime("open_from").Time()):
					upcoming = append(upcoming, period.JSON(rec))
				}
			}
			return e.JSON(200, map[string]any{"offen": open, "demnaechst": upcoming})
		})
	}
	pub.GET("/mittag", overview("school_years", "starts_on"))
	pub.GET("/ferien", overview("holiday_periods", "open_from"))

	pub.GET("/mittag/{schuljahr}", web.H(func(e *core.RequestEvent) error {
		y, err := lunch.FindYear(s.App, e.Request.PathValue("schuljahr"))
		if err != nil || y.GetString("status") == "draft" || y.GetString("status") == "archived" {
			return web.NotFound()
		}
		return e.JSON(200, publicYear(s, y))
	}))
	pub.POST("/mittag/{schuljahr}/anmeldungen", web.H(func(e *core.RequestEvent) error {
		var in lunch.Input
		if err := web.Read(e, &in); err != nil {
			return err
		}
		res, err := domainOf(s).Lunch.Register(s.App, e.Request.PathValue("schuljahr"), in, nil)
		if err != nil {
			return err
		}
		return e.JSON(201, map[string]any{"id": res.ID, "status": "eingegangen"})
	}))

	pub.GET("/ferien/{zeitraum}", web.H(func(e *core.RequestEvent) error {
		p, err := holiday.FindPeriod(s.App, e.Request.PathValue("zeitraum"))
		if err != nil || p.GetString("status") == "draft" || p.GetString("status") == "archived" {
			return web.NotFound()
		}
		return e.JSON(200, publicPeriod(s, p))
	}))
	pub.GET("/ferien/{zeitraum}/tage", web.H(func(e *core.RequestEvent) error {
		p, err := holiday.FindPeriod(s.App, e.Request.PathValue("zeitraum"))
		if err != nil || p.GetString("status") == "draft" || p.GetString("status") == "archived" {
			return web.NotFound()
		}
		days, err := holiday.Days(s.App, p, false)
		if err != nil {
			return err
		}
		e.Response.Header().Set("Cache-Control", "no-store")
		return e.JSON(200, days)
	}))
	pub.POST("/ferien/{zeitraum}/buchungen", web.H(func(e *core.RequestEvent) error {
		var in holiday.BookingInput
		if err := web.Read(e, &in); err != nil {
			return err
		}
		res, err := domainOf(s).Holiday.Book(s.App, e.Request.PathValue("zeitraum"), in, nil)
		if err != nil {
			return err
		}
		res.ID = ""
		return e.JSON(201, res)
	}))

	pub.POST("/ferien/bestaetigung", web.H(func(e *core.RequestEvent) error {
		var in struct {
			Token string `json:"token"`
		}
		if err := web.Read(e, &in); err != nil {
			return err
		}
		res, err := domainOf(s).Holiday.Confirm(s.App, in.Token)
		if err != nil {
			return err
		}
		res.ID = ""
		return e.JSON(200, res)
	}))

	registerInternal(s, in)
}

func publicYear(s *app.Service, y *core.Record) map[string]any {
	m := period.JSON(y)
	m["beginn"] = y.GetString("starts_on")
	m["ende"] = y.GetString("ends_on")
	m["zeiten"] = lunch.EndTimes(y)
	m["essenstage"] = lunch.MealDays(y)
	m["hausaufgaben_tage"], m["preise"] = lunch.HomeworkDays(y), lunch.PricingOf(y)
	m["offen"] = period.AcceptsPublic(y, s.Clock())
	m["datenschutz"], _ = texts.Current(s.App, TextPrivacy, s.Clock())
	m["hinweis_text"], _ = texts.Current(s.App, TextLunchNotice, s.Clock())
	return m
}

func publicPeriod(s *app.Service, p *core.Record) map[string]any {
	m := period.JSON(p)
	m["zeiten"] = holiday.PeriodEndTimes(p)
	m["warteliste"] = p.GetBool("waitlist")
	m["bestaetigung_per_link"] = p.GetBool("confirm_by_link")
	m["offen"] = period.AcceptsPublic(p, s.Clock())
	m["datenschutz"], _ = texts.Current(s.App, TextPrivacy, s.Clock())
	m["hinweis_text"], _ = texts.Current(s.App, TextHolidayNotice, s.Clock())
	var last string
	_ = s.App.DB().NewQuery("SELECT COALESCE(MAX(date),'') FROM holiday_days WHERE period = {:p}").Bind(dbx.Params{"p": p.Id}).Row(&last)
	m["letzter_tag"] = last
	return m
}
