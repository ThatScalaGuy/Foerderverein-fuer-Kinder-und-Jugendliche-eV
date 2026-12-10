package membership_test

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/thatscalaguy/foerderverein/internal/membership"
	"github.com/thatscalaguy/foerderverein/internal/platform/testutil"
)

// Wednesday 2027-03-03, 10:00 Berlin.
var now = time.Date(2027, 3, 3, 9, 0, 0, 0, time.UTC)

const iban = "DE89370400440532013000"

func key(i int) string { return fmt.Sprintf("vorgang-%04d-abcdefghijk", i) }

func application(k, last, email string) map[string]any {
	return map[string]any{
		"vorgang": k, "vorname": "Erika", "nachname": last, "strasse": "Hauptstr. 1", "plz": "97276", "ort": "Margetshöchheim",
		"email": email, "telefon": "0931 0",
		"angehoerige": []map[string]any{
			{"rolle": "erziehungsberechtigt", "vorname": "Max", "nachname": last, "email": "max." + strings.ToLower(last) + "@example.org", "im_verteiler": true},
			{"rolle": "kind", "vorname": "Mia", "nachname": last},
		},
		"kontoinhaber": "Erika " + last, "iban": "DE89 3704 0044 0532 0130 00", "mandat_zustimmung": true,
		"mandat_fassung": 0, "datenschutz_fassung": 0,
	}
}

type fixture struct {
	env     *testutil.Env
	board   testutil.Session
	mandate testutil.Session
}

func setup(t *testing.T) *fixture {
	env := testutil.New(t, membership.Definition(), now)
	return &fixture{env: env, board: env.Login("vorstand", membership.RoleBoard), mandate: env.Login("kasse", membership.RoleBoard, membership.RoleMandate)}
}

// admit submits and admits an application and returns the member id.
func (f *fixture) admit(t *testing.T, k, last, email, joined string) string {
	f.env.Do("POST", "/api/v1/antraege", application(k, last, email), nil).Expect(t, 202)
	list := f.env.Do("GET", "/api/v1/internal/applications?status=eingegangen", nil, &f.board).Expect(t, 200).List(t)
	var id string
	for _, a := range list {
		if a["nachname"] == last {
			id = a["id"].(string)
		}
	}
	f.env.Do("POST", "/api/v1/internal/applications/"+id+"/admit", map[string]string{"eintritt_am": joined}, &f.board).Expect(t, 200)
	a := f.env.Do("GET", "/api/v1/internal/applications/"+id, nil, &f.board).Expect(t, 200).JSON(t)
	return a["mitglied"].(string)
}

// admitted admits the received application with the given last name.
func (f *fixture) admitted(t *testing.T, last string) string {
	var id string
	for _, a := range f.env.Do("GET", "/api/v1/internal/applications?status=eingegangen", nil, &f.board).Expect(t, 200).List(t) {
		if a["nachname"] == last {
			id = a["id"].(string)
		}
	}
	f.env.Do("POST", "/api/v1/internal/applications/"+id+"/admit", map[string]string{"eintritt_am": "2027-01-01"}, &f.board).Expect(t, 200)
	return f.env.Do("GET", "/api/v1/internal/applications/"+id, nil, &f.board).Expect(t, 200).JSON(t)["mitglied"].(string)
}

func TestApplicationToMember(t *testing.T) {
	f := setup(t)
	f.env.Do("POST", "/api/v1/antraege", application(key(1), "Muster", "erika@example.org"), nil).Expect(t, 202)
	// Same request again: same answer, no second application.
	f.env.Do("POST", "/api/v1/antraege", application(key(1), "Muster", "erika@example.org"), nil).Expect(t, 202)
	list := f.env.Do("GET", "/api/v1/internal/applications", nil, &f.board).Expect(t, 200).List(t)
	if len(list) != 1 {
		t.Fatalf("applications %d", len(list))
	}
	// Not in the active list before admission.
	if r := f.env.Do("GET", "/api/v1/internal/members", nil, &f.board).Expect(t, 200).JSON(t); r["gesamt"].(float64) != 0 {
		t.Fatal(r)
	}
	id := list[0]["id"].(string)
	detail := f.env.Do("GET", "/api/v1/internal/applications/"+id, nil, &f.board).Expect(t, 200).JSON(t)
	if _, ok := detail["iban_ende"]; ok {
		t.Fatal("board without mandate role sees bank data")
	}
	r := f.env.Do("POST", "/api/v1/internal/applications/"+id+"/admit", map[string]string{"eintritt_am": "2027-04-01"}, &f.board).Expect(t, 200).JSON(t)
	if r["mitgliedsnummer"].(float64) != 1 {
		t.Fatal(r)
	}
	f.env.Do("POST", "/api/v1/internal/applications/"+id+"/admit", map[string]string{"eintritt_am": "2027-04-01"}, &f.board).Expect(t, 409)

	members := f.env.Do("GET", "/api/v1/internal/members", nil, &f.board).Expect(t, 200).JSON(t)
	rows := members["eintraege"].([]any)
	if len(rows) != 1 {
		t.Fatal(members)
	}
	mid := rows[0].(map[string]any)["id"].(string)
	file := f.env.Do("GET", "/api/v1/internal/members/"+mid, nil, &f.board).Expect(t, 200)
	if strings.Contains(string(file.Body), "3000") || strings.Contains(string(file.Body), "kontoinhaber") {
		t.Fatal("bank data in file without mandate role")
	}
	if len(file.JSON(t)["angehoerige"].([]any)) != 2 {
		t.Fatal("relatives missing")
	}
	f.env.Do("GET", "/api/v1/internal/members/"+mid+"/mandate", nil, &f.board).Expect(t, 403)
	md := f.env.Do("GET", "/api/v1/internal/members/"+mid+"/mandate", nil, &f.mandate).Expect(t, 200).JSON(t)
	if md["iban"] != iban || md["mandatsreferenz"] != "FV-000001-1" {
		t.Fatal(md)
	}
	if n, _ := f.env.App.CountRecords("audit_log"); n == 0 {
		t.Fatal("no audit")
	}
	f.env.Do("GET", "/api/v1/internal/export/members.xlsx?bank=1", nil, &f.board).Expect(t, 403)
	f.env.Do("GET", "/api/v1/internal/export/members.xlsx?bank=1", nil, &f.mandate).Expect(t, 200)
	f.env.Do("GET", "/api/v1/internal/export/members.xlsx", nil, &f.board).Expect(t, 200)

	// Bank data are gone from the application and never in a mail.
	a := f.env.Do("GET", "/api/v1/internal/applications/"+id, nil, &f.mandate).Expect(t, 200).JSON(t)
	if a["bankdaten_vorhanden"] != false || a["iban_ende"] != "" {
		t.Fatal(a)
	}
	if _, err := f.env.S.Outbox.Run(f.env.App); err != nil {
		t.Fatal(err)
	}
	if f.env.Mail.Count() != 3 {
		t.Fatalf("mails %d (receipt, board notice, welcome)", f.env.Mail.Count())
	}
	for _, m := range f.env.Mail.Sent {
		if strings.Contains(m.Text, "3000") || strings.Contains(m.Text, "Hauptstr") {
			t.Fatal("form data in mail", m.Text)
		}
	}
}

func TestApplicationValidation(t *testing.T) {
	f := setup(t)
	b := application(key(1), "Muster", "erika@example.org")
	b["iban"] = "DE88370400440532013000"
	r := f.env.Do("POST", "/api/v1/antraege", b, nil).Expect(t, 422).JSON(t)
	if r["felder"].(map[string]any)["iban"] != "pruefziffer" {
		t.Fatal(r)
	}
	b = application(key(2), "Muster", "erika@example.org")
	b["mandat_zustimmung"] = false
	f.env.Do("POST", "/api/v1/antraege", b, nil).Expect(t, 422)
	b = application(key(3), "Muster", "erika@example.org")
	b["angehoerige"] = []map[string]any{{"rolle": "kind", "vorname": "Mia", "nachname": "X", "email": "kind@example.org"}}
	f.env.Do("POST", "/api/v1/antraege", b, nil).Expect(t, 422)
	b = application(key(1), "Anders", "erika@example.org")
	f.env.Do("POST", "/api/v1/antraege", application(key(1), "Muster", "erika@example.org"), nil).Expect(t, 202)
	f.env.Do("POST", "/api/v1/antraege", b, nil).Expect(t, 409)
}

func TestRejectClearsBankAndDuplicates(t *testing.T) {
	f := setup(t)
	f.admit(t, key(1), "Muster", "erika@example.org", "2027-04-01")
	f.env.Do("POST", "/api/v1/antraege", application(key(2), "Muster", "andere@example.org"), nil).Expect(t, 202)
	list := f.env.Do("GET", "/api/v1/internal/applications?status=eingegangen", nil, &f.board).Expect(t, 200).List(t)
	id := list[0]["id"].(string)
	d := f.env.Do("GET", "/api/v1/internal/applications/"+id, nil, &f.board).Expect(t, 200).JSON(t)
	dups := d["moegliche_dubletten"].([]any)
	if len(dups) != 1 || dups[0].(map[string]any)["grund"] != "name_plz" {
		t.Fatal(dups)
	}
	f.env.Do("POST", "/api/v1/internal/applications/"+id+"/reject", map[string]string{"notiz": "Dublette"}, &f.board).Expect(t, 204)
	rec, _ := f.env.App.FindRecordById("applications", id)
	if rec.GetString("iban_cipher") != "" || rec.GetString("status") != "rejected" {
		t.Fatal("bank data kept")
	}
	// A rejected application uses no member number.
	next := f.admit(t, key(3), "Neu", "neu@example.org", "2027-04-01")
	m, _ := f.env.App.FindRecordById("members", next)
	if m.GetInt("member_number") != 2 {
		t.Fatal(m.GetInt("member_number"))
	}
}

func cancellation(k, first, last, number string) map[string]any {
	return map[string]any{"vorgang": k, "vorname": first, "nachname": last, "anschrift": "Hauptstr. 1", "email": "erika@example.org", "mitgliedsnummer": number}
}

func TestCancellationExitAndDistribution(t *testing.T) {
	f := setup(t)
	mid := f.admit(t, key(1), "Muster", "erika@example.org", "2027-01-01")
	f.admit(t, key(2), "Bleibt", "bleibt@example.org", "2027-01-01")

	f.env.Do("POST", "/api/v1/kuendigungen", cancellation(key(3), "Erika", "Muster", "0001"), nil).Expect(t, 202)
	cs := f.env.Do("GET", "/api/v1/internal/cancellations", nil, &f.board).Expect(t, 200).List(t)
	cid := cs[0]["id"].(string)
	c := f.env.Do("GET", "/api/v1/internal/cancellations/"+cid, nil, &f.board).Expect(t, 200).JSON(t)
	if sug := c["vorschlaege"].([]any); len(sug) == 0 || sug[0].(map[string]any)["id"] != mid {
		t.Fatal(c)
	}
	if c["ende_vorschlag"] != "2027-12-31" {
		t.Fatal(c["ende_vorschlag"])
	}
	// The receipt does not end the membership.
	m, _ := f.env.App.FindRecordById("members", mid)
	if m.GetString("status") != "active" {
		t.Fatal("ended by input")
	}
	f.env.Do("POST", "/api/v1/internal/cancellations/"+cid+"/confirm", map[string]string{"wirksam_zum": "2027-03-31"}, &f.board).Expect(t, 409)
	f.env.Do("POST", "/api/v1/internal/cancellations/"+cid+"/assign", map[string]string{"mitglied": mid}, &f.board).Expect(t, 204)
	f.env.Do("POST", "/api/v1/internal/cancellations/"+cid+"/confirm", map[string]string{"wirksam_zum": "2027-03-31"}, &f.board).Expect(t, 204)

	count := func() float64 {
		r := f.env.Do("GET", "/api/v1/internal/mailings/recipients?zielgruppe=mitglieder", nil, &f.board).Expect(t, 200).JSON(t)
		return r["anzahl"].(float64)
	}
	// Two members plus one relative each.
	if n := count(); n != 4 {
		t.Fatalf("before exit %v", n)
	}
	// On the last day still a member.
	f.env.Now = time.Date(2027, 3, 31, 20, 0, 0, 0, time.UTC)
	f.board = f.env.Login("vorstand2", membership.RoleBoard)
	if n := count(); n != 4 {
		t.Fatalf("last day %v", n)
	}
	// The day after: out of the list even without the exit run (B19).
	f.env.Now = time.Date(2027, 4, 1, 8, 0, 0, 0, time.UTC)
	f.board = f.env.Login("vorstand3", membership.RoleBoard)
	if n := count(); n != 2 {
		t.Fatalf("after exit %v", n)
	}
	for range 2 {
		if _, err := membership.ExitRun(f.env.App, "2027-04-01"); err != nil {
			t.Fatal(err)
		}
	}
	former := f.env.Do("GET", "/api/v1/internal/former", nil, &f.board).Expect(t, 200).JSON(t)
	if former["gesamt"].(float64) != 1 {
		t.Fatal(former)
	}
	if n, _ := f.env.App.CountRecords("members"); n != 1 {
		t.Fatal("member not removed")
	}
	if n, _ := f.env.App.CountRecords("relatives"); n != 2 {
		t.Fatal("relatives not removed")
	}
	md, err := f.env.App.FindFirstRecordByData("mandates", "member_number", 1)
	if err != nil || md.GetString("status") != "ended" || md.GetString("member") != "" || md.GetString("ended_on") != "2027-03-31" {
		t.Fatal("mandate not ended", err)
	}
}

func TestRevokeBeforeExit(t *testing.T) {
	f := setup(t)
	mid := f.admit(t, key(1), "Muster", "erika@example.org", "2027-01-01")
	cid := f.env.Do("POST", "/api/v1/internal/cancellations", map[string]string{"vorname": "Erika", "nachname": "Muster"}, &f.board).Expect(t, 201).JSON(t)["id"].(string)
	f.env.Do("POST", "/api/v1/internal/cancellations/"+cid+"/assign", map[string]string{"mitglied": mid}, &f.board).Expect(t, 204)
	f.env.Do("POST", "/api/v1/internal/cancellations/"+cid+"/confirm", map[string]string{"wirksam_zum": "2027-02-01"}, &f.board).Expect(t, 422)
	f.env.Do("POST", "/api/v1/internal/cancellations/"+cid+"/confirm", map[string]string{"wirksam_zum": "2027-06-30"}, &f.board).Expect(t, 204)
	f.env.Do("POST", "/api/v1/internal/members/"+mid+"/withdraw-cancellation", nil, &f.board).Expect(t, 204)
	m, _ := f.env.App.FindRecordById("members", mid)
	if m.GetString("status") != "active" || m.GetString("exit_on") != "" {
		t.Fatal("not revoked")
	}
	c, _ := f.env.App.FindRecordById("cancellations", cid)
	if c.GetString("status") != "withdrawn" {
		t.Fatal(c.GetString("status"))
	}
}

func TestMandateRoleOnly(t *testing.T) {
	f := setup(t)
	mid := f.admit(t, key(1), "Muster", "erika@example.org", "2027-01-01")
	body := map[string]any{"kontoinhaber": "Neu", "iban": "GB82WEST12345698765432"}
	f.env.Do("PUT", "/api/v1/internal/members/"+mid+"/mandate", body, &f.board).Expect(t, 403)
	r := f.env.Do("PUT", "/api/v1/internal/members/"+mid+"/mandate", body, &f.mandate).Expect(t, 200).JSON(t)
	if r["mandatsreferenz"] != "FV-000001-2" {
		t.Fatal(r)
	}
	if n, _ := f.env.App.CountRecords("mandates"); n != 2 {
		t.Fatal(n)
	}
	// Paper application with bank data needs the mandate role.
	paper := map[string]any{"vorname": "P", "nachname": "Papier", "strasse": "S", "plz": "1", "ort": "O", "email": "p@example.org",
		"eintritt_am": "2027-01-01", "bank": map[string]string{"kontoinhaber": "P", "iban": iban}}
	f.env.Do("POST", "/api/v1/internal/members", paper, &f.board).Expect(t, 403)
	f.env.Do("POST", "/api/v1/internal/members", paper, &f.mandate).Expect(t, 201)
	delete(paper, "bank")
	f.env.Do("POST", "/api/v1/internal/members", paper, &f.board).Expect(t, 201)
}

func TestImport(t *testing.T) {
	f := setup(t)
	m := membership.Membership{Keys: f.env.S.Keys, Clock: f.env.S.Clock, Outbox: f.env.S.Outbox}
	bad := "mitgliedsnummer;vorname;nachname;strasse;plz;ort;email;telefon;eintritt_am;kontoinhaber;iban\n" +
		"7;A;Alt;S 1;97276;M;a@example.org;;01.02.2010;A Alt;" + iban + "\n" +
		"7;B;Doppelt;S 2;97276;M;b@example.org;;2011-01-01;;\n"
	rep, err := m.Import(f.env.App, strings.NewReader(bad), true)
	if err != nil || len(rep.Errors) != 1 || rep.Applied {
		t.Fatal(rep, err)
	}
	if n, _ := f.env.App.CountRecords("members"); n != 0 {
		t.Fatal("imported with errors")
	}
	good := strings.Replace(bad, "7;B;", "12;B;", 1)
	rep, _ = m.Import(f.env.App, strings.NewReader(good), false)
	if rep.Valid != 2 || rep.Applied {
		t.Fatal(rep)
	}
	if n, _ := f.env.App.CountRecords("members"); n != 0 {
		t.Fatal("dry run wrote")
	}
	rep, err = m.Import(f.env.App, strings.NewReader(good), true)
	if err != nil || !rep.Applied || rep.Mandates != 1 {
		t.Fatal(rep, err)
	}
	// New members continue after the highest imported number.
	mid := f.admit(t, key(1), "Muster", "erika@example.org", "2027-04-01")
	rec, _ := f.env.App.FindRecordById("members", mid)
	if rec.GetInt("member_number") != 13 {
		t.Fatal(rec.GetInt("member_number"))
	}
	rep, _ = m.Import(f.env.App, strings.NewReader(good), false)
	if len(rep.Errors) != 2 {
		t.Fatal("second import not refused", rep)
	}
}

// Mandate evidence: only published text versions are stored; a resend may not change the IBAN.
func TestTextVersionsAndResend(t *testing.T) {
	f := setup(t)
	f.env.Do("POST", "/api/v1/internal/texts", map[string]string{"schluessel": membership.TextMandate, "inhalt": "Mandat v1"}, &f.board).Expect(t, 201)
	a := application(key(1), "Muster", "erika@example.org")
	f.env.Do("POST", "/api/v1/antraege", a, nil).Expect(t, 422)
	a["mandat_fassung"] = 1
	f.env.Do("POST", "/api/v1/antraege", a, nil).Expect(t, 202)
	f.env.Do("POST", "/api/v1/antraege", a, nil).Expect(t, 202)
	a["iban"] = "GB82WEST12345698765432"
	f.env.Do("POST", "/api/v1/antraege", a, nil).Expect(t, 409)
	mid := f.admitted(t, "Muster")
	// After the decision the IBAN is gone; a late resend still gets the old answer.
	a["iban"] = "DE89 3704 0044 0532 0130 00"
	f.env.Do("POST", "/api/v1/antraege", a, nil).Expect(t, 202)
	f.env.Do("PUT", "/api/v1/internal/members/"+mid+"/mandate", map[string]any{"kontoinhaber": "Neu", "iban": iban, "mandat_fassung": 0}, &f.mandate).Expect(t, 422)
}

// A deleted mandate must not free its reference for the next one.
func TestMandateReferenceNeverReused(t *testing.T) {
	f := setup(t)
	mid := f.admit(t, key(1), "Muster", "erika@example.org", "2027-01-01")
	body := map[string]any{"kontoinhaber": "Neu", "iban": "GB82WEST12345698765432"}
	f.env.Do("PUT", "/api/v1/internal/members/"+mid+"/mandate", body, &f.mandate).Expect(t, 200)
	old, err := f.env.App.FindFirstRecordByData("mandates", "reference", "FV-000001-1")
	if err != nil {
		t.Fatal(err)
	}
	if err := f.env.App.Delete(old); err != nil {
		t.Fatal(err)
	}
	r := f.env.Do("PUT", "/api/v1/internal/members/"+mid+"/mandate", body, &f.mandate).Expect(t, 200).JSON(t)
	if r["mandatsreferenz"] != "FV-000001-3" {
		t.Fatal(r)
	}
}

// The full list sorts like the screen (German order), so the export matches it.
func TestMembersSortGerman(t *testing.T) {
	f := setup(t)
	for _, n := range []string{"Zimmer", "von Bach", "Özdemir", "Adam"} {
		p := map[string]any{"vorname": "X", "nachname": n, "strasse": "S", "plz": "1", "ort": "O", "email": "x@example.org", "eintritt_am": "2027-01-01"}
		f.env.Do("POST", "/api/v1/internal/members", p, &f.board).Expect(t, 201)
	}
	r := f.env.Do("GET", "/api/v1/internal/members?sortierung=nachname", nil, &f.board).Expect(t, 200).JSON(t)
	var got []string
	for _, m := range r["eintraege"].([]any) {
		got = append(got, m.(map[string]any)["nachname"].(string))
	}
	if strings.Join(got, ",") != "Adam,Özdemir,von Bach,Zimmer" {
		t.Fatal(got)
	}
}

// Receipt mails repeat no bank or child data (C10).
func TestTemplatesHoldNoBankOrChildData(t *testing.T) {
	for name, tpl := range membership.Definition().Templates {
		text := strings.ToLower(tpl.Subject + tpl.Body)
		for _, bad := range []string{".iban", ".bic", ".child", ".relatives", ".first_name", ".last_name", ".birth"} {
			if strings.Contains(text, bad) {
				t.Errorf("template %s uses %s", name, bad)
			}
		}
	}
}
