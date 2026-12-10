package care

import (
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/care/entry"
	"github.com/thatscalaguy/foerderverein/internal/platform/schema"
)

func periodFields() []core.Field {
	return []core.Field{
		&core.TextField{Name: "slug", Required: true, Max: 40, Pattern: `^[a-z0-9-]+$`},
		schema.Required("title"),
		schema.Instant("open_from"), schema.Instant("open_until"),
		schema.Select("status", "draft", "open", "closed", "archived"),
		schema.Long("notice", 5000),
	}
}

// migrateCollections creates the tables of S3.
func migrateCollections(app core.App) error {
	years := schema.New("school_years", append(periodFields(),
		schema.Day("starts_on"), schema.Day("ends_on"),
		schema.JSON("end_times"), // per weekday the selectable end times, {"mo":["14:00"]}
		schema.JSON("meal_days"), // weekdays with lunch offered
	)...)
	schema.Index(years, true, "slug", "")
	if err := schema.Save(app, years); err != nil {
		return err
	}

	regs := schema.New("lunch_registrations", append(entry.Fields(),
		&core.RelationField{Name: "school_year", CollectionId: years.Id, MaxSelect: 1, Required: true, CascadeDelete: true},
		schema.Select("status", "received", "accepted", "rejected", "ended"),
		schema.Day("starts_on"), schema.Day("ended_on"),
	)...)
	schema.Index(regs, true, "request_key", "")
	schema.Index(regs, false, "school_year, status", "")
	if err := schema.Save(app, regs); err != nil {
		return err
	}

	planFields := []core.Field{
		&core.RelationField{Name: "registration", CollectionId: regs.Id, MaxSelect: 1, Required: true, CascadeDelete: true},
		schema.Day("valid_from"), schema.Text("entered_by"),
	}
	for _, d := range []string{"mo", "tu", "we", "th", "fr"} {
		planFields = append(planFields,
			&core.TextField{Name: d + "_end", Max: 5, Pattern: `^(\d{2}:\d{2})?$`},
			&core.SelectField{Name: d + "_meal", Values: []string{"none", "vegetarian", "regular"}, MaxSelect: 1},
		)
	}
	plans := schema.New("lunch_plans", planFields...)
	schema.Index(plans, true, "registration, valid_from", "")

	periods := schema.New("holiday_periods", append(periodFields(),
		schema.JSON("end_times"), // selectable end times of the period
		schema.Bool("waitlist"), schema.Bool("confirm_by_link"),
	)...)
	schema.Index(periods, true, "slug", "")
	if err := schema.Save(app, plans, periods); err != nil {
		return err
	}

	days := schema.New("holiday_days",
		&core.RelationField{Name: "period", CollectionId: periods.Id, MaxSelect: 1, Required: true, CascadeDelete: true},
		schema.Day("date"), &core.NumberField{Name: "capacity", OnlyInt: true, Min: ptr(0)},
		schema.JSON("end_times"), // optional override for this day
	)
	schema.Index(days, true, "period, date", "")

	bookings := schema.New("holiday_bookings", append(entry.Fields(),
		&core.RelationField{Name: "period", CollectionId: periods.Id, MaxSelect: 1, Required: true, CascadeDelete: true},
		schema.Required("booking_number"),
	)...)
	schema.Index(bookings, true, "request_key", "")
	schema.Index(bookings, true, "booking_number", "")
	if err := schema.Save(app, days, bookings); err != nil {
		return err
	}

	places := schema.New("holiday_places",
		&core.RelationField{Name: "booking", CollectionId: bookings.Id, MaxSelect: 1, Required: true, CascadeDelete: true},
		&core.RelationField{Name: "day", CollectionId: days.Id, MaxSelect: 1, Required: true, CascadeDelete: true},
		&core.TextField{Name: "end_time", Max: 5, Pattern: `^\d{2}:\d{2}$`, Required: true},
		schema.Select("status", "booked", "cancelled", "waitlist"),
		schema.Text("changed_by"), schema.Instant("cancelled_at"),
	)
	schema.Index(places, true, "booking, day", "")
	schema.Index(places, false, "day, status", "")
	return schema.Save(app, places)
}

func ptr(f float64) *float64 { return &f }

// migrateConfirm adds confirmation by link: a hold time per period, the token hash per booking.
func migrateConfirm(app core.App) error {
	periods, err := app.FindCollectionByNameOrId("holiday_periods")
	if err != nil {
		return err
	}
	periods.Fields.Add(&core.NumberField{Name: "hold_hours", OnlyInt: true, Min: ptr(0), Max: ptr(168)})
	if err := app.Save(periods); err != nil {
		return err
	}
	bookings, err := app.FindCollectionByNameOrId("holiday_bookings")
	if err != nil {
		return err
	}
	bookings.Fields.Add(&core.TextField{Name: "confirm_hash", Max: 64}, schema.Instant("confirm_until"), schema.Instant("confirmed_at"))
	schema.Index(bookings, true, "confirm_hash", "confirm_hash != ''")
	return app.Save(bookings)
}

// migrateTariffs adds tariffs, homework days and the member answer (D33).
func migrateTariffs(app core.App) error {
	years, err := app.FindCollectionByNameOrId("school_years")
	if err != nil {
		return err
	}
	years.Fields.Add(schema.JSON("pricing"), schema.JSON("homework_days"))
	regs, err := app.FindCollectionByNameOrId("lunch_registrations")
	if err != nil {
		return err
	}
	regs.Fields.Add(&core.SelectField{Name: "member", Values: []string{"yes", "no"}, MaxSelect: 1})
	plans, err := app.FindCollectionByNameOrId("lunch_plans")
	if err != nil {
		return err
	}
	for _, d := range []string{"mo", "tu", "we", "th", "fr"} {
		plans.Fields.Add(schema.Bool(d + "_homework"))
	}
	plans.Fields.Add(schema.Text("tariff"),
		&core.NumberField{Name: "tariff_cents", OnlyInt: true, Min: ptr(0)},
		&core.NumberField{Name: "meal_cents", OnlyInt: true, Min: ptr(0)})
	return schema.Save(app, years, regs, plans)
}
