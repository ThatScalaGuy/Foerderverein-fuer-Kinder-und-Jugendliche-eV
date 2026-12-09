package membership

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/crypt"
	"github.com/thatscalaguy/foerderverein/internal/platform/guard"
	"github.com/thatscalaguy/foerderverein/internal/platform/outbox"
	"github.com/thatscalaguy/foerderverein/internal/platform/texts"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Membership holds the dependencies of the domain logic.
type Membership struct {
	Outbox *outbox.Outbox
	Clock  clock.Clock
	Keys   *crypt.Keys
	Notify string // board mailbox
}

// Person is the address block of applications and members.
type Person struct {
	FirstName string `json:"vorname"`
	LastName  string `json:"nachname"`
	Street    string `json:"strasse"`
	Zip       string `json:"plz"`
	City      string `json:"ort"`
	Email     string `json:"email"`
	Phone     string `json:"telefon"`
}

func (p *Person) normalize() {
	for _, s := range []*string{&p.FirstName, &p.LastName, &p.Street, &p.Zip, &p.City, &p.Email, &p.Phone} {
		*s = strings.TrimSpace(*s)
	}
	p.Email = strings.ToLower(p.Email)
}

func (p *Person) validate(f web.Fields) {
	f.Required("vorname", p.FirstName)
	f.Required("nachname", p.LastName)
	f.Required("strasse", p.Street)
	f.Required("plz", p.Zip)
	f.Required("ort", p.City)
	f.Required("email", p.Email)
	f.If(p.Email != "" && !guard.EmailValid(p.Email), "email", "ungueltig")
	f.If(len(p.Zip) > 10, "plz", "ungueltig")
	for k, v := range map[string]string{"vorname": p.FirstName, "nachname": p.LastName, "strasse": p.Street, "ort": p.City} {
		f.If(len(v) > 200, k, "zu_lang")
	}
	f.If(len(p.Phone) > 50, "telefon", "zu_lang")
}

func (p Person) store(r *core.Record) {
	r.Set("first_name", p.FirstName)
	r.Set("last_name", p.LastName)
	r.Set("street", p.Street)
	r.Set("zip", p.Zip)
	r.Set("city", p.City)
	r.Set("email", p.Email)
	r.Set("phone", p.Phone)
}

func personOf(r *core.Record) Person {
	return Person{r.GetString("first_name"), r.GetString("last_name"), r.GetString("street"), r.GetString("zip"),
		r.GetString("city"), r.GetString("email"), r.GetString("phone")}
}

// Relative of a family (B2).
type Relative struct {
	Role           string `json:"rolle"` // erziehungsberechtigt, kind
	FirstName      string `json:"vorname"`
	LastName       string `json:"nachname"`
	Email          string `json:"email,omitempty"`
	InDistribution bool   `json:"im_verteiler,omitempty"`
}

var roleDB = map[string]string{"erziehungsberechtigt": "guardian", "kind": "child"}
var roleAPI = map[string]string{"guardian": "erziehungsberechtigt", "child": "kind"}

func validateRelatives(rs []Relative, f web.Fields) {
	f.If(len(rs) > 20, "angehoerige", "zu_viele")
	for i := range rs {
		r := &rs[i]
		r.FirstName, r.LastName, r.Email = strings.TrimSpace(r.FirstName), strings.TrimSpace(r.LastName), strings.ToLower(strings.TrimSpace(r.Email))
		k := fmt.Sprintf("angehoerige.%d.", i)
		f.If(roleDB[r.Role] == "", k+"rolle", "ungueltig")
		f.Required(k+"vorname", r.FirstName)
		f.Required(k+"nachname", r.LastName)
		f.If(r.Email != "" && !guard.EmailValid(r.Email), k+"email", "ungueltig")
		f.If(r.InDistribution && r.Email == "", k+"email", "pflicht")
		f.If(r.Role == "kind" && (r.Email != "" || r.InDistribution), k+"email", "nur_erziehungsberechtigte")
	}
}

// Bank is the direct debit part of an application.
type Bank struct {
	Holder  string `json:"kontoinhaber"`
	IBAN    string `json:"iban"`
	Consent bool   `json:"mandat_zustimmung"`
}

func (b *Bank) validate(f web.Fields) {
	b.Holder = strings.TrimSpace(b.Holder)
	b.IBAN = NormalizeIBAN(b.IBAN)
	f.Required("kontoinhaber", b.Holder)
	f.If(len(b.Holder) > 200, "kontoinhaber", "zu_lang")
	f.Required("iban", b.IBAN)
	f.If(b.IBAN != "" && !IBANValid(b.IBAN), "iban", "pruefziffer")
	f.If(!b.Consent, "mandat_zustimmung", "pflicht")
}

// ApplicationInput is the body of POST /api/v1/antraege.
type ApplicationInput struct {
	RequestKey string `json:"vorgang"`
	Person
	Relatives []Relative `json:"angehoerige"`
	Bank
	MandateVersion int    `json:"mandat_fassung"`
	PrivacyVersion int    `json:"datenschutz_fassung"`
	WishedStart    string `json:"eintritt_wunsch"`
	Honeypot       string `json:"webseite,omitempty"`
}

func (in *ApplicationInput) validate() error {
	if err := guard.Honeypot(in.Honeypot); err != nil {
		return err
	}
	in.Person.normalize()
	f := web.Fields{}
	f.If(!guard.RequestKeyValid(in.RequestKey), "vorgang", "ungueltig")
	in.Person.validate(f)
	validateRelatives(in.Relatives, f)
	in.Bank.validate(f)
	f.If(in.WishedStart != "" && !clock.Valid(in.WishedStart), "eintritt_wunsch", "ungueltig")
	return f.Err()
}

// checkVersions rejects text versions that were never published: the stored version is the mandate evidence.
func checkVersions(app core.App, f web.Fields, mandate, privacy int) {
	f.If(!texts.Exists(app, TextMandate, mandate), "mandat_fassung", "ungueltig")
	f.If(privacy >= 0 && !texts.Exists(app, TextPrivacy, privacy), "datenschutz_fassung", "ungueltig")
}

// hash leaves the IBAN out: a plain checksum over it would be guessable from the other fields.
func (in ApplicationInput) hash() string {
	c := in
	c.IBAN = ""
	return guard.Hash(c)
}

func (m *Membership) encryptIBAN(iban string) (cipher, last4 string, err error) {
	cipher, err = m.Keys.Encrypt(iban)
	return cipher, iban[len(iban)-4:], err
}

// Submit stores a public application. The answer never says whether the person is already a member.
func (m *Membership) Submit(app core.App, in ApplicationInput) error {
	if err := in.validate(); err != nil {
		return err
	}
	f := web.Fields{}
	checkVersions(app, f, in.MandateVersion, in.PrivacyVersion)
	if err := f.Err(); err != nil {
		return err
	}
	hash := in.hash()
	cipher, last4, err := m.encryptIBAN(in.IBAN)
	if err != nil {
		return err
	}
	return app.RunInTransaction(func(tx core.App) error {
		if prev, err := tx.FindFirstRecordByData("applications", "request_key", in.RequestKey); err == nil {
			// The IBAN is not in the hash, so compare it in plain text. A decided application has no IBAN left.
			old := in.IBAN
			if c := prev.GetString("iban_cipher"); c != "" {
				if old, err = m.Keys.Decrypt(c); err != nil {
					return err
				}
			}
			if prev.GetString("content_hash") != hash || old != in.IBAN {
				return web.Conflict("Dieser Vorgang wurde bereits mit anderen Angaben gesendet. Bitte laden Sie das Formular neu.")
			}
			return nil
		}
		col, err := tx.FindCachedCollectionByNameOrId("applications")
		if err != nil {
			return err
		}
		r := core.NewRecord(col)
		in.Person.store(r)
		r.Set("status", "received")
		r.Set("request_key", in.RequestKey)
		r.Set("content_hash", hash)
		r.Set("relatives", in.Relatives)
		r.Set("account_holder", in.Holder)
		r.Set("iban_cipher", cipher)
		r.Set("iban_last4", last4)
		r.Set("mandate_version", in.MandateVersion)
		r.Set("privacy_version", in.PrivacyVersion)
		r.Set("wished_start", in.WishedStart)
		if err := tx.Save(r); err != nil {
			return err
		}
		// Neither mail repeats form data.
		if err := m.Outbox.Add(tx, outbox.Job{Key: "application:" + r.Id + ":received", Recipient: in.Email,
			Template: "application_received", Confirmation: true}); err != nil {
			return err
		}
		if m.Notify != "" {
			return m.Outbox.Add(tx, outbox.Job{Key: "application:" + r.Id + ":notice", Recipient: m.Notify, Template: "application_new"})
		}
		return nil
	})
}

var openApplication = []string{"received", "in_review"}

func findApplication(tx core.App, id string, states ...string) (*core.Record, error) {
	r, err := tx.FindRecordById("applications", id)
	if err != nil {
		return nil, web.NotFound()
	}
	for _, s := range states {
		if r.GetString("status") == s {
			return r, nil
		}
	}
	return nil, web.Conflict("Der Antrag ist bereits entschieden.")
}

// Review marks an application as in review, for example after a question to the family.
func (m *Membership) Review(app core.App, id, note string, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		r, err := findApplication(tx, id, openApplication...)
		if err != nil {
			return err
		}
		r.Set("status", "in_review")
		if note = strings.TrimSpace(note); note != "" {
			r.Set("note", note)
		}
		if err := tx.Save(r); err != nil {
			return err
		}
		return audit.Log(tx, who, "antrag_in_pruefung", "applications", r.Id, "status", "note")
	})
}

// Close rejects or withdraws an application. Bank data are emptied at once.
func (m *Membership) Close(app core.App, id, to, note string, who *access.Person) error {
	return app.RunInTransaction(func(tx core.App) error {
		r, err := findApplication(tx, id, openApplication...)
		if err != nil {
			return err
		}
		r.Set("status", to)
		r.Set("iban_cipher", "")
		r.Set("iban_last4", "")
		r.Set("account_holder", "")
		r.Set("decided_by", who.Name)
		r.Set("decided_at", m.Clock().UTC())
		if note = strings.TrimSpace(note); note != "" {
			r.Set("note", note)
		}
		if err := tx.Save(r); err != nil {
			return err
		}
		return audit.Log(tx, who, "antrag_"+to, "applications", r.Id, "status", "iban_cipher")
	})
}

// nextNumber increments the member number counter inside the caller's transaction (B7).
func nextNumber(tx core.App) (int, error) {
	c, err := tx.FindFirstRecordByData("counters", "name", "member_number")
	if err != nil {
		col, err := tx.FindCachedCollectionByNameOrId("counters")
		if err != nil {
			return 0, err
		}
		c = core.NewRecord(col)
		c.Set("name", "member_number")
	}
	// The counter never falls below an imported number.
	var maxNo int
	_ = tx.DB().NewQuery("SELECT COALESCE(MAX(member_number), 0) FROM members").Row(&maxNo)
	var maxFormer int
	_ = tx.DB().NewQuery("SELECT COALESCE(MAX(member_number), 0) FROM former_members").Row(&maxFormer)
	n := max(c.GetInt("value"), maxNo, maxFormer) + 1
	c.Set("value", n)
	return n, tx.Save(c)
}

// nextMandateSeq counts per member number. A counter, not a row count: deleted mandates must not free their reference.
func nextMandateSeq(tx core.App, number int) (int, error) {
	name := fmt.Sprintf("mandate_%d", number)
	c, err := tx.FindFirstRecordByData("counters", "name", name)
	if err != nil {
		col, err := tx.FindCachedCollectionByNameOrId("counters")
		if err != nil {
			return 0, err
		}
		c = core.NewRecord(col)
		c.Set("name", name)
	}
	n, err := tx.CountRecords("mandates", dbx.HashExp{"member_number": number})
	if err != nil {
		return 0, err
	}
	seq := max(c.GetInt("value"), int(n)) + 1
	c.Set("value", seq)
	return seq, tx.Save(c)
}

// Reference builds the mandate reference from the member number and a running suffix.
func Reference(number, seq int) string { return fmt.Sprintf("FV-%06d-%d", number, seq) }

func addMandate(tx core.App, member *core.Record, holder, cipher, last4 string, version int, evidence map[string]any, now time.Time) (*core.Record, error) {
	seq, err := nextMandateSeq(tx, member.GetInt("member_number"))
	if err != nil {
		return nil, err
	}
	if _, err := tx.DB().NewQuery("UPDATE mandates SET status = 'replaced', ended_on = {:d} WHERE member = {:m} AND status = 'active'").
		Bind(dbx.Params{"m": member.Id, "d": clock.Day(now)}).Execute(); err != nil {
		return nil, err
	}
	col, err := tx.FindCachedCollectionByNameOrId("mandates")
	if err != nil {
		return nil, err
	}
	md := core.NewRecord(col)
	md.Set("member", member.Id)
	md.Set("member_number", member.GetInt("member_number"))
	md.Set("reference", Reference(member.GetInt("member_number"), seq))
	md.Set("account_holder", holder)
	md.Set("iban_cipher", cipher)
	md.Set("iban_last4", last4)
	md.Set("granted_at", now.UTC())
	md.Set("mandate_version", version)
	md.Set("evidence", evidence)
	md.Set("status", "active")
	return md, tx.Save(md)
}

func addRelatives(tx core.App, memberID string, rs []Relative) error {
	col, err := tx.FindCachedCollectionByNameOrId("relatives")
	if err != nil {
		return err
	}
	for _, x := range rs {
		r := core.NewRecord(col)
		r.Set("member", memberID)
		r.Set("role", roleDB[x.Role])
		r.Set("first_name", x.FirstName)
		r.Set("last_name", x.LastName)
		r.Set("email", x.Email)
		r.Set("in_distribution", x.InDistribution)
		if err := tx.Save(r); err != nil {
			return err
		}
	}
	return nil
}

func newMember(tx core.App, p Person, joined, source string) (*core.Record, error) {
	no, err := nextNumber(tx)
	if err != nil {
		return nil, err
	}
	col, err := tx.FindCachedCollectionByNameOrId("members")
	if err != nil {
		return nil, err
	}
	mem := core.NewRecord(col)
	p.store(mem)
	mem.Set("member_number", no)
	mem.Set("status", "active")
	mem.Set("joined_on", joined)
	mem.Set("source", source)
	return mem, tx.Save(mem)
}

// Admit turns an application into a member in one transaction. On error no number is used.
func (m *Membership) Admit(app core.App, id, joined string, who *access.Person) (int, error) {
	if !clock.Valid(joined) {
		return 0, web.Invalid(map[string]string{"eintritt_am": "ungueltig"})
	}
	var number int
	err := app.RunInTransaction(func(tx core.App) error {
		a, err := findApplication(tx, id, openApplication...)
		if err != nil {
			return err
		}
		mem, err := newMember(tx, personOf(a), joined, "form")
		if err != nil {
			return err
		}
		number = mem.GetInt("member_number")
		mem.Set("application_id", a.Id)
		if err := tx.Save(mem); err != nil {
			return err
		}
		var rs []Relative
		_ = a.UnmarshalJSONField("relatives", &rs)
		if err := addRelatives(tx, mem.Id, rs); err != nil {
			return err
		}
		evidence := map[string]any{"antrag": a.Id, "eingang": a.GetDateTime("created").Time().UTC(), "mandat_fassung": a.GetInt("mandate_version"), "quelle": "formular"}
		md, err := addMandate(tx, mem, a.GetString("account_holder"), a.GetString("iban_cipher"), a.GetString("iban_last4"),
			a.GetInt("mandate_version"), evidence, a.GetDateTime("created").Time())
		if err != nil {
			return err
		}
		a.Set("status", "admitted")
		a.Set("member_id", mem.Id)
		a.Set("iban_cipher", "")
		a.Set("iban_last4", "")
		a.Set("account_holder", "")
		a.Set("decided_by", who.Name)
		a.Set("decided_at", m.Clock().UTC())
		if err := tx.Save(a); err != nil {
			return err
		}
		if err := m.Outbox.Add(tx, outbox.Job{Key: "member:" + mem.Id + ":welcome", Recipient: mem.GetString("email"), Template: "welcome",
			Data: map[string]any{"number": number, "reference": md.GetString("reference"), "joined": formatDay(joined)}}); err != nil && !errors.Is(err, outbox.ErrDuplicate) {
			return err
		}
		return audit.Log(tx, who, "antrag_aufgenommen", "members", mem.Id)
	})
	return number, err
}

// Duplicate is a hint for the board: same email, or same last name with the same zip code.
type Duplicate struct {
	Kind   string `json:"art"` // mitglied, antrag
	ID     string `json:"id"`
	Name   string `json:"name"`
	Number int    `json:"mitgliedsnummer,omitempty"`
	Reason string `json:"grund"` // email, name_plz
}

// Duplicates finds possible duplicates among members and open applications. Never shown publicly.
func Duplicates(app core.App, p Person, excludeApplication string) ([]Duplicate, error) {
	out := []Duplicate{}
	params := dbx.Params{"e": strings.ToLower(p.Email), "n": strings.ToLower(p.LastName), "z": p.Zip, "x": excludeApplication}
	var rows []struct {
		ID     string `db:"id"`
		First  string `db:"first_name"`
		Last   string `db:"last_name"`
		Email  string `db:"email"`
		Zip    string `db:"zip"`
		Number int    `db:"member_number"`
	}
	where := "(LOWER(email) = {:e} AND {:e} != '') OR (LOWER(last_name) = {:n} AND zip = {:z})"
	if err := app.DB().NewQuery("SELECT id, first_name, last_name, email, zip, member_number FROM members WHERE " + where).Bind(params).All(&rows); err != nil {
		return nil, err
	}
	reason := func(email string) string {
		if strings.EqualFold(email, p.Email) && p.Email != "" {
			return "email"
		}
		return "name_plz"
	}
	for _, r := range rows {
		out = append(out, Duplicate{"mitglied", r.ID, r.First + " " + r.Last, r.Number, reason(r.Email)})
	}
	rows = nil
	if err := app.DB().NewQuery("SELECT id, first_name, last_name, email, zip, 0 AS member_number FROM applications WHERE status IN ('received','in_review') AND id != {:x} AND (" + where + ")").
		Bind(params).All(&rows); err != nil {
		return nil, err
	}
	for _, r := range rows {
		out = append(out, Duplicate{"antrag", r.ID, r.First + " " + r.Last, 0, reason(r.Email)})
	}
	return out, nil
}

func formatDay(d string) string {
	if t, err := clock.Parse(d); err == nil {
		return t.Format("02.01.2006")
	}
	return d
}
