package membership

import (
	"slices"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"golang.org/x/text/collate"
	"golang.org/x/text/language"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/retention"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// ManualInput is a paper application entered by the board.
type ManualInput struct {
	Person
	Relatives      []Relative `json:"angehoerige"`
	Joined         string     `json:"eintritt_am"`
	Note           string     `json:"notiz"`
	Bank           *Bank      `json:"bank,omitempty"`
	MandateVersion int        `json:"mandat_fassung"`
}

// CreateManual adds a member without the form. Bank data need the mandate role.
func (m *Membership) CreateManual(app core.App, in ManualInput, who *access.Person, mandateRole bool) (*core.Record, error) {
	in.Person.normalize()
	f := web.Fields{}
	in.Person.validate(f)
	validateRelatives(in.Relatives, f)
	f.If(!clock.Valid(in.Joined), "eintritt_am", "ungueltig")
	if in.Bank != nil {
		in.Bank.Consent = true // the signed paper form is the consent
		in.Bank.validate(f)
	}
	if err := f.Err(); err != nil {
		return nil, err
	}
	if in.Bank != nil && !mandateRole {
		return nil, web.Forbidden()
	}
	var mem *core.Record
	err := app.RunInTransaction(func(tx core.App) error {
		var err error
		mem, err = newMember(tx, in.Person, in.Joined, "manual")
		if err != nil {
			return err
		}
		mem.Set("note", strings.TrimSpace(in.Note))
		if err := tx.Save(mem); err != nil {
			return err
		}
		if err := addRelatives(tx, mem.Id, in.Relatives); err != nil {
			return err
		}
		if in.Bank != nil {
			f := web.Fields{}
			checkVersions(tx, f, in.MandateVersion, -1)
			if err := f.Err(); err != nil {
				return err
			}
			cipher, last4, err := m.encryptIBAN(in.Bank.IBAN)
			if err != nil {
				return err
			}
			ev := map[string]any{"quelle": "papier", "erfasst_von": who.Name, "erfasst_am": m.Clock().UTC(), "mandat_fassung": in.MandateVersion}
			if _, err := addMandate(tx, mem, in.Bank.Holder, cipher, last4, in.MandateVersion, ev, m.Clock()); err != nil {
				return err
			}
		}
		return audit.Log(tx, who, "mitglied_erfasst", "members", mem.Id)
	})
	return mem, err
}

// Update changes the master data of a member. Only given fields change.
type Update struct {
	FirstName *string `json:"vorname"`
	LastName  *string `json:"nachname"`
	Street    *string `json:"strasse"`
	Zip       *string `json:"plz"`
	City      *string `json:"ort"`
	Email     *string `json:"email"`
	Phone     *string `json:"telefon"`
	Joined    *string `json:"eintritt_am"`
	Note      *string `json:"notiz"`
}

// Apply validates and writes the update. It returns the changed field names.
func (u Update) Apply(r *core.Record) ([]string, error) {
	p := personOf(r)
	for src, dst := range map[*string]*string{u.FirstName: &p.FirstName, u.LastName: &p.LastName, u.Street: &p.Street, u.Zip: &p.Zip, u.City: &p.City, u.Email: &p.Email, u.Phone: &p.Phone} {
		if src != nil {
			*dst = *src
		}
	}
	p.normalize()
	f := web.Fields{}
	p.validate(f)
	f.If(u.Joined != nil && !clock.Valid(*u.Joined), "eintritt_am", "ungueltig")
	if err := f.Err(); err != nil {
		return nil, err
	}
	before := personOf(r)
	p.store(r)
	var changed []string
	for k, v := range map[string][2]string{"first_name": {before.FirstName, p.FirstName}, "last_name": {before.LastName, p.LastName},
		"street": {before.Street, p.Street}, "zip": {before.Zip, p.Zip}, "city": {before.City, p.City}, "email": {before.Email, p.Email}, "phone": {before.Phone, p.Phone}} {
		if v[0] != v[1] {
			changed = append(changed, k)
		}
	}
	if u.Joined != nil && *u.Joined != r.GetString("joined_on") {
		r.Set("joined_on", *u.Joined)
		changed = append(changed, "joined_on")
	}
	if u.Note != nil && strings.TrimSpace(*u.Note) != r.GetString("note") {
		r.Set("note", strings.TrimSpace(*u.Note))
		changed = append(changed, "note")
	}
	return changed, nil
}

// ReplaceRelatives replaces all relatives of a member.
func ReplaceRelatives(app core.App, memberID string, rs []Relative, who *access.Person) error {
	f := web.Fields{}
	validateRelatives(rs, f)
	if err := f.Err(); err != nil {
		return err
	}
	return app.RunInTransaction(func(tx core.App) error {
		if _, err := tx.FindRecordById("members", memberID); err != nil {
			return web.NotFound()
		}
		var old []string
		if err := tx.DB().NewQuery("SELECT id FROM relatives WHERE member = {:m}").Bind(dbx.Params{"m": memberID}).Column(&old); err != nil {
			return err
		}
		if _, err := tx.DB().NewQuery("DELETE FROM relatives WHERE member = {:m}").Bind(dbx.Params{"m": memberID}).Execute(); err != nil {
			return err
		}
		for _, id := range old {
			if err := retention.RecordManual(tx, "relatives", id); err != nil {
				return err
			}
		}
		if err := addRelatives(tx, memberID, rs); err != nil {
			return err
		}
		return audit.Log(tx, who, "angehoerige_ersetzt", "members", memberID, "relatives")
	})
}

// Relatives returns the relatives of a member.
func Relatives(app core.App, memberID string) ([]Relative, error) {
	recs, err := app.FindRecordsByFilter("relatives", "member = {:m}", "role,last_name,first_name", 0, 0, dbx.Params{"m": memberID})
	if err != nil {
		return nil, err
	}
	out := []Relative{}
	for _, r := range recs {
		out = append(out, Relative{roleAPI[r.GetString("role")], r.GetString("first_name"), r.GetString("last_name"), r.GetString("email"), r.GetBool("in_distribution")})
	}
	return out, nil
}

// ActiveMandate returns the active mandate of a member or nil.
func ActiveMandate(app core.App, memberID string) *core.Record {
	r, err := app.FindFirstRecordByFilter("mandates", "member = {:m} && status = 'active'", dbx.Params{"m": memberID})
	if err != nil {
		return nil
	}
	return r
}

// MandateFull returns the mandate with the clear IBAN. Every call is logged (mitglied-mandat only).
func (m *Membership) MandateFull(app core.App, memberID string, who *access.Person) (map[string]any, error) {
	md := ActiveMandate(app, memberID)
	if md == nil {
		return nil, web.NotFound()
	}
	iban, err := m.Keys.Decrypt(md.GetString("iban_cipher"))
	if err != nil {
		return nil, err
	}
	if err := audit.Log(app, who, "iban_angezeigt", "mandates", md.Id); err != nil {
		return nil, err
	}
	return map[string]any{
		"mandatsreferenz": md.GetString("reference"), "kontoinhaber": md.GetString("account_holder"), "iban": iban,
		"erteilt_am": md.GetDateTime("granted_at").Time().UTC(), "mandat_fassung": md.GetInt("mandate_version"),
	}, nil
}

// ReplaceMandate stores a new mandate. The previous one becomes "replaced".
func (m *Membership) ReplaceMandate(app core.App, memberID string, b Bank, version int, who *access.Person) (string, error) {
	b.Consent = true
	f := web.Fields{}
	b.validate(f)
	checkVersions(app, f, version, -1)
	if err := f.Err(); err != nil {
		return "", err
	}
	cipher, last4, err := m.encryptIBAN(b.IBAN)
	if err != nil {
		return "", err
	}
	var ref string
	err = app.RunInTransaction(func(tx core.App) error {
		mem, err := tx.FindRecordById("members", memberID)
		if err != nil {
			return web.NotFound()
		}
		ev := map[string]any{"quelle": "vorstand", "erfasst_von": who.Name, "erfasst_am": m.Clock().UTC(), "mandat_fassung": version}
		md, err := addMandate(tx, mem, b.Holder, cipher, last4, version, ev, m.Clock())
		if err != nil {
			return err
		}
		ref = md.GetString("reference")
		return audit.Log(tx, who, "mandat_ersetzt", "mandates", md.Id)
	})
	return ref, err
}

// StatusAPI maps states to the API.
var StatusAPI = map[string]string{
	"active": "aktiv", "cancelled": "gekuendigt",
	"received": "eingegangen", "in_review": "in_pruefung", "admitted": "aufgenommen", "rejected": "abgelehnt", "withdrawn": "zurueckgezogen",
	"assigned": "zugeordnet", "confirmed": "bestaetigt", "refused": "zurueckgewiesen",
}

func statusFromAPI(s string) string {
	for k, v := range StatusAPI {
		if v == s {
			return k
		}
	}
	return ""
}

// MemberRow is one line of the active list.
type MemberRow struct {
	ID        string `json:"id"`
	Number    int    `json:"mitgliedsnummer"`
	Status    string `json:"status"`
	FirstName string `json:"vorname"`
	LastName  string `json:"nachname"`
	Street    string `json:"strasse"`
	Zip       string `json:"plz"`
	City      string `json:"ort"`
	Email     string `json:"email"`
	Phone     string `json:"telefon"`
	Joined    string `json:"eintritt_am"`
	Exit      string `json:"austritt_am,omitempty"`
	Source    string `json:"quelle"`
}

func memberRow(r *core.Record) MemberRow {
	src := map[string]string{"form": "formular", "manual": "manuell", "import": "import"}[r.GetString("source")]
	return MemberRow{r.Id, r.GetInt("member_number"), StatusAPI[r.GetString("status")], r.GetString("first_name"), r.GetString("last_name"),
		r.GetString("street"), r.GetString("zip"), r.GetString("city"), r.GetString("email"), r.GetString("phone"),
		r.GetString("joined_on"), r.GetString("exit_on"), src}
}

// ListQuery is search, filter, sort and page of a list (B21 to B27).
type ListQuery struct {
	Search string
	Status string // API value
	Sort   string // nachname, mitgliedsnummer, eintritt_am, austritt_am; "-" for descending
	Page   int    // 1 based, 0 = all
	Size   int
}

var sortColumns = map[string]string{"nachname": "last_name,first_name", "ort": "city,street", "email": "email", "status": "status", "mitgliedsnummer": "member_number", "eintritt_am": "joined_on", "austritt_am": "exit_on"}

func (q ListQuery) build(collection string, statusAllowed bool) (string, string, dbx.Params, error) {
	filter := "id != ''"
	params := dbx.Params{}
	if s := strings.TrimSpace(q.Search); s != "" {
		filter += " && (first_name ~ {:q} || last_name ~ {:q} || member_number = {:n}"
		if collection == "members" {
			filter += " || email ~ {:q} || city ~ {:q}"
		}
		filter += ")"
		params["q"] = s
		params["n"] = strings.TrimLeft(s, "0")
	}
	if q.Status != "" && statusAllowed {
		st := statusFromAPI(q.Status)
		if st == "" {
			return "", "", nil, web.Invalid(map[string]string{"status": "ungueltig"})
		}
		filter += " && status = {:s}"
		params["s"] = st
	}
	key, desc := strings.CutPrefix(q.Sort, "-")
	if key == "" {
		key = "nachname"
	}
	col, ok := sortColumns[key]
	if !ok {
		return "", "", nil, web.Invalid(map[string]string{"sortierung": "ungueltig"})
	}
	if desc {
		parts := strings.Split(col, ",")
		for i := range parts {
			parts[i] = "-" + parts[i]
		}
		col = strings.Join(parts, ",")
	}
	return filter, col, params, nil
}

// textSort holds the fields of the text sort keys. SQLite sorts them bytewise; the list on
// screen sorts in German order (umlauts, case), so full lists are sorted here the same way.
var textSort = map[string][]string{"nachname": {"last_name", "first_name"}, "ort": {"city", "street"}, "email": {"email"}}

func (q ListQuery) sortText(recs []*core.Record) {
	key, desc := strings.CutPrefix(q.Sort, "-")
	if key == "" {
		key = "nachname"
	}
	fields, ok := textSort[key]
	if !ok || q.Page > 0 {
		return
	}
	c := collate.New(language.German, collate.IgnoreCase)
	text := func(r *core.Record) string {
		parts := make([]string, len(fields))
		for i, f := range fields {
			parts[i] = r.GetString(f)
		}
		return strings.Join(parts, " ")
	}
	slices.SortStableFunc(recs, func(a, b *core.Record) int {
		r := c.CompareString(text(a), text(b))
		if desc {
			return -r
		}
		return r
	})
}

// Members lists the active list.
func Members(app core.App, q ListQuery) ([]MemberRow, int, error) {
	filter, sort, params, err := q.build("members", true)
	if err != nil {
		return nil, 0, err
	}
	total, err := countFilter(app, "members", filter, params)
	if err != nil {
		return nil, 0, err
	}
	limit, offset := q.window()
	recs, err := app.FindRecordsByFilter("members", filter, sort, limit, offset, params)
	if err != nil {
		return nil, 0, err
	}
	q.sortText(recs)
	out := []MemberRow{}
	for _, r := range recs {
		out = append(out, memberRow(r))
	}
	return out, total, nil
}

// FormerRow is one line of the former list. Only these fields exist (B18).
type FormerRow struct {
	ID        string `json:"id"`
	Number    int    `json:"mitgliedsnummer"`
	FirstName string `json:"vorname"`
	LastName  string `json:"nachname"`
	Joined    string `json:"eintritt_am"`
	Exit      string `json:"austritt_am"`
}

// Former lists former members.
func Former(app core.App, q ListQuery) ([]FormerRow, int, error) {
	filter, sort, params, err := q.build("former_members", false)
	if err != nil {
		return nil, 0, err
	}
	total, err := countFilter(app, "former_members", filter, params)
	if err != nil {
		return nil, 0, err
	}
	limit, offset := q.window()
	recs, err := app.FindRecordsByFilter("former_members", filter, sort, limit, offset, params)
	if err != nil {
		return nil, 0, err
	}
	q.sortText(recs)
	out := []FormerRow{}
	for _, r := range recs {
		out = append(out, FormerRow{r.Id, r.GetInt("member_number"), r.GetString("first_name"), r.GetString("last_name"), r.GetString("joined_on"), r.GetString("exit_on")})
	}
	return out, total, nil
}

func (q ListQuery) window() (int, int) {
	if q.Page <= 0 {
		return 0, 0
	}
	size := q.Size
	if size <= 0 || size > 200 {
		size = 50
	}
	return size, (q.Page - 1) * size
}

func countFilter(app core.App, collection, filter string, params dbx.Params) (int, error) {
	recs, err := app.FindRecordsByFilter(collection, filter, "", 0, 0, params)
	return len(recs), err
}

// Recipients of member mail: members whose exit day is empty or not before today, and relatives marked for the list.
// Evaluated at send time, so a failed exit run still sends nothing to former members (B19, C11).
func Recipients(app core.App, today string) ([]string, error) {
	var out []string
	err := app.DB().NewQuery(`SELECT email FROM members WHERE email != '' AND (exit_on = '' OR exit_on >= {:t})
		UNION SELECT r.email FROM relatives r JOIN members m ON m.id = r.member
		WHERE r.in_distribution AND r.email != '' AND (m.exit_on = '' OR m.exit_on >= {:t})`).Bind(dbx.Params{"t": today}).Column(&out)
	return out, err
}
