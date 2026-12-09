package membership

import (
	"encoding/csv"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
	"github.com/thatscalaguy/foerderverein/internal/platform/clock"
	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// ImportColumns are the expected CSV header names (semicolon separated, UTF-8).
var ImportColumns = []string{"mitgliedsnummer", "vorname", "nachname", "strasse", "plz", "ort", "email", "telefon", "eintritt_am", "kontoinhaber", "iban"}

// ImportReport is the deviation report of a dry run or an import (B13).
type ImportReport struct {
	Rows     int      `json:"zeilen"`
	Valid    int      `json:"gueltig"`
	Mandates int      `json:"mandate"`
	Errors   []string `json:"fehler"`
	Warnings []string `json:"hinweise"`
	Applied  bool     `json:"uebernommen"`
}

// String formats the report for the console.
func (r ImportReport) String() string {
	var b strings.Builder
	fmt.Fprintf(&b, "rows %d, valid %d, mandates %d, applied %v\n", r.Rows, r.Valid, r.Mandates, r.Applied)
	for _, e := range r.Errors {
		fmt.Fprintf(&b, "ERROR %s\n", e)
	}
	for _, w := range r.Warnings {
		fmt.Fprintf(&b, "NOTE  %s\n", w)
	}
	return b.String()
}

type importRow struct {
	line   int
	number int
	person Person
	joined string
	holder string
	iban   string
}

// Import reads the initial members. Without apply nothing is written. With errors nothing is written.
// All rows go in one transaction, so a failed import leaves no partial list.
func (m *Membership) Import(app core.App, src io.Reader, apply bool) (ImportReport, error) {
	rep := ImportReport{Errors: []string{}, Warnings: []string{}}
	rd := csv.NewReader(src)
	rd.Comma = ';'
	rd.TrimLeadingSpace = true
	head, err := rd.Read()
	if err != nil {
		return rep, fmt.Errorf("read header: %w", err)
	}
	idx := map[string]int{}
	for i, h := range head {
		idx[strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, string(rune(0xFEFF)))))] = i
	}
	for _, c := range ImportColumns[:9] {
		if _, ok := idx[c]; !ok {
			return rep, fmt.Errorf("missing column %q", c)
		}
	}
	get := func(rec []string, c string) string {
		if i, ok := idx[c]; ok && i < len(rec) {
			return strings.TrimSpace(rec[i])
		}
		return ""
	}
	var rows []importRow
	numbers, emails := map[int]int{}, map[string]int{}
	line := 1
	for {
		rec, err := rd.Read()
		if err == io.EOF {
			break
		}
		line++
		if err != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("line %d: %v", line, err))
			continue
		}
		rep.Rows++
		row := importRow{line: line, joined: get(rec, "eintritt_am"), holder: get(rec, "kontoinhaber"), iban: NormalizeIBAN(get(rec, "iban"))}
		row.person = Person{get(rec, "vorname"), get(rec, "nachname"), get(rec, "strasse"), get(rec, "plz"), get(rec, "ort"), get(rec, "email"), get(rec, "telefon")}
		row.person.normalize()
		var problems []string
		f := web.Fields{}
		row.person.validate(f)
		for k, v := range f {
			problems = append(problems, k+" "+v)
		}
		n, err := strconv.Atoi(strings.TrimLeft(get(rec, "mitgliedsnummer"), "0"))
		if err != nil || n <= 0 {
			problems = append(problems, "mitgliedsnummer ungueltig")
		}
		row.number = n
		if d, ok := parseImportDay(row.joined); ok {
			row.joined = d
		} else {
			problems = append(problems, "eintritt_am ungueltig")
		}
		if row.iban != "" || row.holder != "" {
			if !IBANValid(row.iban) {
				problems = append(problems, "iban pruefziffer")
			}
			if row.holder == "" {
				problems = append(problems, "kontoinhaber fehlt")
			}
		}
		if prev, ok := numbers[n]; ok && n > 0 {
			problems = append(problems, fmt.Sprintf("mitgliedsnummer doppelt (auch Zeile %d)", prev))
		}
		numbers[n] = line
		if row.person.Email != "" {
			if prev, ok := emails[row.person.Email]; ok {
				rep.Warnings = append(rep.Warnings, fmt.Sprintf("line %d: email also in line %d (family?)", line, prev))
			}
			emails[row.person.Email] = line
		}
		if len(problems) > 0 {
			rep.Errors = append(rep.Errors, fmt.Sprintf("line %d: %s", line, strings.Join(problems, ", ")))
			continue
		}
		rep.Valid++
		if row.iban != "" {
			rep.Mandates++
		}
		rows = append(rows, row)
	}
	for _, r := range rows {
		if c, _ := app.CountRecords("members", dbx.HashExp{"member_number": r.number}); c > 0 {
			rep.Errors = append(rep.Errors, fmt.Sprintf("line %d: mitgliedsnummer %d exists already", r.line, r.number))
		}
		if c, _ := app.CountRecords("former_members", dbx.HashExp{"member_number": r.number}); c > 0 {
			rep.Errors = append(rep.Errors, fmt.Sprintf("line %d: mitgliedsnummer %d belongs to a former member", r.line, r.number))
		}
	}
	if !apply || len(rep.Errors) > 0 {
		return rep, nil
	}
	err = app.RunInTransaction(func(tx core.App) error {
		col, err := tx.FindCachedCollectionByNameOrId("members")
		if err != nil {
			return err
		}
		for _, r := range rows {
			mem := core.NewRecord(col)
			r.person.store(mem)
			mem.Set("member_number", r.number)
			mem.Set("status", "active")
			mem.Set("joined_on", r.joined)
			mem.Set("source", "import")
			if err := tx.Save(mem); err != nil {
				return fmt.Errorf("line %d: %w", r.line, err)
			}
			if r.iban != "" {
				cipher, last4, err := m.encryptIBAN(r.iban)
				if err != nil {
					return err
				}
				ev := map[string]any{"quelle": "import", "importiert_am": m.Clock().UTC()}
				if _, err := addMandate(tx, mem, r.holder, cipher, last4, 0, ev, m.Clock()); err != nil {
					return fmt.Errorf("line %d: %w", r.line, err)
				}
			}
		}
		return audit.Log(tx, nil, "import_anfangsbestand", "members", strconv.Itoa(len(rows)))
	})
	if err != nil {
		return rep, err
	}
	rep.Applied = true
	return rep, nil
}

// parseImportDay accepts YYYY-MM-DD and DD.MM.YYYY.
func parseImportDay(s string) (string, bool) {
	if clock.Valid(s) {
		return s, true
	}
	var d, m, y int
	if n, _ := fmt.Sscanf(s, "%d.%d.%d", &d, &m, &y); n == 3 {
		v := fmt.Sprintf("%04d-%02d-%02d", y, m, d)
		return v, clock.Valid(v)
	}
	return "", false
}
