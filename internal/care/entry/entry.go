// Package entry holds the child and contact details that every care registration collects anew.
// There is no table of children or families: each registration stores its own copy.
package entry

import (
	"strings"

	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/guard"
	"github.com/thatscalaguy/foerderverein/internal/platform/schema"
	"github.com/thatscalaguy/foerderverein/internal/platform/texts"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Child as sent by the form. No date of birth.
type Child struct {
	FirstName string `json:"vorname"`
	LastName  string `json:"nachname"`
	Class     string `json:"klasse"`
}

// Contact as sent by the form. The first contact needs an email address.
type Contact struct {
	Name  string `json:"name"`
	Phone string `json:"telefon"`
	Email string `json:"email,omitempty"`
}

// Details are the shared fields of lunch registrations and holiday bookings.
type Details struct {
	RequestKey     string    `json:"vorgang"`
	Child          Child     `json:"kind"`
	Contacts       []Contact `json:"kontakte"`
	Remark         string    `json:"bemerkung"`
	PrivacyVersion int       `json:"datenschutz_fassung"`
	Honeypot       string    `json:"webseite,omitempty"`
}

func trim(s *string) { *s = strings.TrimSpace(*s) }

// Normalize trims all text fields.
func (d *Details) Normalize() {
	trim(&d.Child.FirstName)
	trim(&d.Child.LastName)
	trim(&d.Child.Class)
	trim(&d.Remark)
	for i := range d.Contacts {
		trim(&d.Contacts[i].Name)
		trim(&d.Contacts[i].Phone)
		trim(&d.Contacts[i].Email)
	}
}

// CheckPrivacy rejects a privacy text version that was never published. Staff entries come from paper and skip it.
func (d *Details) CheckPrivacy(app core.App, f web.Fields, staff bool) {
	f.If(!staff && !texts.Exists(app, "privacy", d.PrivacyVersion), "datenschutz_fassung", "ungueltig")
}

// Validate adds field errors for the shared fields.
func (d *Details) Validate(f web.Fields) {
	if !guard.RequestKeyValid(d.RequestKey) {
		f.Set("vorgang", "ungueltig")
	}
	f.Required("kind.vorname", d.Child.FirstName)
	f.Required("kind.nachname", d.Child.LastName)
	f.Required("kind.klasse", d.Child.Class)
	f.If(len(d.Child.FirstName) > 100, "kind.vorname", "zu_lang")
	f.If(len(d.Child.LastName) > 100, "kind.nachname", "zu_lang")
	f.If(len(d.Child.Class) > 20, "kind.klasse", "zu_lang")
	if len(d.Contacts) == 0 {
		f.Set("kontakte.0.name", "pflicht")
		f.Set("kontakte.0.telefon", "pflicht")
		f.Set("kontakte.0.email", "pflicht")
	}
	f.If(len(d.Contacts) > 2, "kontakte", "zu_viele")
	for i, c := range d.Contacts {
		p := "kontakte." + string(rune('0'+i)) + "."
		f.Required(p+"name", c.Name)
		f.Required(p+"telefon", c.Phone)
		f.If(len(c.Name) > 200, p+"name", "zu_lang")
		f.If(len(c.Phone) > 50, p+"telefon", "zu_lang")
		if i == 0 {
			f.Required(p+"email", c.Email)
		}
		f.If(c.Email != "" && !guard.EmailValid(c.Email), p+"email", "ungueltig")
	}
	f.If(len([]rune(d.Remark)) > 300, "bemerkung", "zu_lang")
}

// Fields returns the schema fields shared by lunch registrations and holiday bookings.
func Fields() []core.Field {
	return []core.Field{
		schema.Required("child_first_name"), schema.Required("child_last_name"), schema.Required("class"),
		schema.Required("contact1_name"), schema.Required("contact1_phone"), &core.EmailField{Name: "contact1_email", Required: true},
		schema.Text("contact2_name"), schema.Text("contact2_phone"),
		schema.Long("remark", 300), schema.Int("privacy_version"),
		schema.Select("source", "form", "team"),
		schema.Required("request_key"), schema.Required("content_hash"),
	}
}

// Store copies the details into a record.
func (d *Details) Store(r *core.Record, source string) {
	r.Set("child_first_name", d.Child.FirstName)
	r.Set("child_last_name", d.Child.LastName)
	r.Set("class", d.Child.Class)
	r.Set("contact1_name", d.Contacts[0].Name)
	r.Set("contact1_phone", d.Contacts[0].Phone)
	r.Set("contact1_email", strings.ToLower(d.Contacts[0].Email))
	if len(d.Contacts) > 1 {
		r.Set("contact2_name", d.Contacts[1].Name)
		r.Set("contact2_phone", d.Contacts[1].Phone)
	} else {
		r.Set("contact2_name", "")
		r.Set("contact2_phone", "")
	}
	r.Set("remark", d.Remark)
	r.Set("privacy_version", d.PrivacyVersion)
	r.Set("source", source)
}

// JSON returns the stored details in API form.
func JSON(r *core.Record) map[string]any {
	contacts := []Contact{{Name: r.GetString("contact1_name"), Phone: r.GetString("contact1_phone"), Email: r.GetString("contact1_email")}}
	if r.GetString("contact2_name") != "" || r.GetString("contact2_phone") != "" {
		contacts = append(contacts, Contact{Name: r.GetString("contact2_name"), Phone: r.GetString("contact2_phone")})
	}
	return map[string]any{
		"id":                  r.Id,
		"kind":                Child{r.GetString("child_first_name"), r.GetString("child_last_name"), r.GetString("class")},
		"kontakte":            contacts,
		"bemerkung":           r.GetString("remark"),
		"datenschutz_fassung": r.GetInt("privacy_version"),
		"quelle":              r.GetString("source"),
		"eingang":             r.GetDateTime("created").Time(),
	}
}

// Correction is the body to correct details internally (no request key).
type Correction struct {
	Child    Child     `json:"kind"`
	Contacts []Contact `json:"kontakte"`
	Remark   string    `json:"bemerkung"`
}

// Apply validates a correction and writes it. It returns the changed field names for the audit log.
func (c Correction) Apply(r *core.Record) ([]string, error) {
	d := Details{RequestKey: "korrektur-ohne-vorgang", Child: c.Child, Contacts: c.Contacts, Remark: c.Remark, PrivacyVersion: r.GetInt("privacy_version")}
	d.Normalize()
	f := web.Fields{}
	d.Validate(f)
	if err := f.Err(); err != nil {
		return nil, err
	}
	before := map[string]string{}
	names := []string{"child_first_name", "child_last_name", "class", "contact1_name", "contact1_phone", "contact1_email", "contact2_name", "contact2_phone", "remark"}
	for _, n := range names {
		before[n] = r.GetString(n)
	}
	d.Store(r, r.GetString("source"))
	var changed []string
	for _, n := range names {
		if r.GetString(n) != before[n] {
			changed = append(changed, n)
		}
	}
	return changed, nil
}
