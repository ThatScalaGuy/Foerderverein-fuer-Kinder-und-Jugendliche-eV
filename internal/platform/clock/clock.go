// Package clock handles calendar days (text YYYY-MM-DD) and instants evaluated in Europe/Berlin.
package clock

import (
	"fmt"
	"time"
	_ "time/tzdata" // servers without a zoneinfo database
)

// Clock returns the current time. Domain functions receive it so tests can fix a reference day.
type Clock func() time.Time

// Real is the system clock.
func Real() time.Time { return time.Now() }

// Fixed returns a clock that always returns t.
func Fixed(t time.Time) Clock { return func() time.Time { return t } }

// Berlin is the zone used for display and evaluation.
var Berlin = mustLoc("Europe/Berlin")

func mustLoc(name string) *time.Location {
	l, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return l
}

const Layout = "2006-01-02"

// DBLayout is how PocketBase stores datetimes.
const DBLayout = "2006-01-02 15:04:05.000Z"

// DB formats an instant for comparisons in SQL.
func DB(t time.Time) string { return t.UTC().Format(DBLayout) }

// Day returns the calendar day of t in Berlin.
func Day(t time.Time) string { return t.In(Berlin).Format(Layout) }

// Today is the calendar day of c in Berlin.
func Today(c Clock) string { return Day(c()) }

// Parse reads a calendar day as midnight in Berlin.
func Parse(day string) (time.Time, error) {
	t, err := time.ParseInLocation(Layout, day, Berlin)
	if err != nil {
		return time.Time{}, fmt.Errorf("invalid day %q", day)
	}
	return t, nil
}

// Valid reports whether day is a canonical YYYY-MM-DD date.
func Valid(day string) bool {
	t, err := Parse(day)
	return err == nil && t.Format(Layout) == day
}

// Add moves a calendar day by n days.
func Add(day string, n int) string {
	t, err := Parse(day)
	if err != nil {
		return day
	}
	return t.AddDate(0, 0, n).Format(Layout)
}

// Weekdays Monday to Friday as used in field names.
var Weekdays = []string{"mo", "tu", "we", "th", "fr"}

// Weekday returns "mo" to "su".
func Weekday(day string) string {
	t, err := Parse(day)
	if err != nil {
		return ""
	}
	return [...]string{"su", "mo", "tu", "we", "th", "fr", "sa"}[t.Weekday()]
}

// Monday returns the Monday of the week of day.
func Monday(day string) string {
	t, err := Parse(day)
	if err != nil {
		return day
	}
	d := (int(t.Weekday()) + 6) % 7
	return t.AddDate(0, 0, -d).Format(Layout)
}

// TimeOfDay checks the format HH:MM.
func TimeOfDay(s string) bool {
	if len(s) != 5 {
		return false
	}
	_, err := time.Parse("15:04", s)
	return err == nil
}
