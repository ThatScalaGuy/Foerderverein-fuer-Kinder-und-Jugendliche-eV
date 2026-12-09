package holiday

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Confirmation by link (Ausbau). With confirm_by_link on, a form booking holds its places as
// "booked" until confirm_until, so held places count as occupied everywhere. The mail link makes
// the booking final; ExpireUnconfirmed frees the places of bookings nobody confirmed.
// Only the hash of the token is stored.

// DefaultHoldHours applies when a period sets no hold time.
const DefaultHoldHours = 48

func newToken() (token, hash string) {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, tokenHash(token)
}

func tokenHash(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

// HoldHours is how long a form booking of the period holds its places.
func HoldHours(p *core.Record) int {
	if h := p.GetInt("hold_hours"); h > 0 {
		return h
	}
	return DefaultHoldHours
}

// pending tells whether a booking still waits for its confirmation.
func pending(b *core.Record) bool {
	return b.GetString("confirm_hash") != "" && b.GetDateTime("confirmed_at").IsZero()
}

// Confirm makes a held booking final. A second click on the same link returns the same result.
func (h *Holiday) Confirm(app core.App, token string) (Result, error) {
	var res Result
	if len(token) < 20 || len(token) > 100 {
		return res, web.NotFound()
	}
	now := h.Clock()
	err := app.RunInTransaction(func(tx core.App) error {
		b, err := tx.FindFirstRecordByData("holiday_bookings", "confirm_hash", tokenHash(token))
		if err != nil {
			return web.NotFound()
		}
		if !pending(b) {
			res = storedResult(tx, b)
			return nil
		}
		if !now.Before(b.GetDateTime("confirm_until").Time()) {
			return web.Closed("Die Frist zur Bestätigung ist abgelaufen. Die Plätze sind wieder frei.")
		}
		b.Set("confirmed_at", now.UTC())
		if err := tx.Save(b); err != nil {
			return err
		}
		res = storedResult(tx, b)
		p, err := tx.FindRecordById("holiday_periods", b.GetString("period"))
		if err != nil {
			return err
		}
		return h.Outbox.Add(tx, outbox.Job{
			Key: "holiday:" + b.Id + ":confirmed", Recipient: b.GetString("contact1_email"), Template: "holiday_confirmed",
			Data:         map[string]any{"number": res.BookingNumber, "period": p.GetString("title"), "days": formatDays(res.Days), "waitlist": formatDays(res.Waitlist), "contact": h.Notify},
			Confirmation: true,
		})
	})
	return res, err
}

// ExpireUnconfirmed cancels the places of bookings whose hold time has passed. Safe to run often.
func (h *Holiday) ExpireUnconfirmed(app core.App) (int, error) {
	now := h.Clock()
	recs, err := app.FindRecordsByFilter("holiday_bookings", "confirm_hash != '' && confirmed_at = '' && confirm_until != '' && confirm_until <= {:n}",
		"", 0, 0, dbx.Params{"n": clock.DB(now)})
	if err != nil {
		return 0, err
	}
	n := 0
	for _, r := range recs {
		done, err := h.Expire(app, r.Id)
		if err != nil {
			return n, err
		}
		if done {
			n++
		}
	}
	return n, nil
}

// Expire cancels the places of one unconfirmed booking whose hold time has passed.
// It reloads the booking in its transaction, so a confirmation that came in meanwhile wins.
func (h *Holiday) Expire(app core.App, id string) (bool, error) {
	now := h.Clock()
	done := false
	err := app.RunInTransaction(func(tx core.App) error {
		b, err := tx.FindRecordById("holiday_bookings", id)
		if err != nil || !pending(b) || now.Before(b.GetDateTime("confirm_until").Time()) {
			return err
		}
		_, err = tx.DB().NewQuery(`UPDATE holiday_places SET status = 'cancelled', cancelled_at = {:t}, changed_by = 'ohne Bestätigung'
			WHERE booking = {:b} AND status IN ('booked','waitlist')`).Bind(dbx.Params{"t": clock.DB(now), "b": b.Id}).Execute()
		if err != nil {
			return err
		}
		b.Set("confirm_hash", "")
		if err := tx.Save(b); err != nil {
			return err
		}
		done = true
		return h.Outbox.Add(tx, outbox.Job{
			Key: "holiday:" + b.Id + ":expired", Recipient: b.GetString("contact1_email"), Template: "holiday_expired",
			Data:         map[string]any{"number": b.GetString("booking_number"), "contact": h.Notify},
			Confirmation: true,
		})
	})
	return done && err == nil, err
}

// holdUntil is the end of the hold time of a new booking.
func holdUntil(p *core.Record, now time.Time) time.Time {
	return now.Add(time.Duration(HoldHours(p)) * time.Hour).UTC()
}
