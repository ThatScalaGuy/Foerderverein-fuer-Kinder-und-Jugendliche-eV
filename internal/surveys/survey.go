package surveys

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/web"
)

// Field is one question. The kinds are fixed; a survey holds no sensitive data, so there is no
// field for dates of birth, bank data or health.
type Field struct {
	Kind     string   `json:"art"` // text, langtext, zahl, auswahl, mehrfach, janein
	Label    string   `json:"beschriftung"`
	Required bool     `json:"pflicht"`
	Choices  []string `json:"werte,omitempty"`
}

var kinds = []string{"text", "langtext", "zahl", "auswahl", "mehrfach", "janein"}

func hasChoices(kind string) bool { return kind == "auswahl" || kind == "mehrfach" }

// validateFields checks a field list. Errors go to "felder.<n>.<attribute>".
func validateFields(fields []Field, f web.Fields) {
	if len(fields) == 0 || len(fields) > 50 {
		f.Set("felder", "ungueltig")
		return
	}
	for i := range fields {
		x := &fields[i]
		k := fmt.Sprintf("felder.%d.", i)
		x.Label = strings.TrimSpace(x.Label)
		f.If(!slices.Contains(kinds, x.Kind), k+"art", "ungueltig")
		f.If(x.Label == "", k+"beschriftung", "pflicht")
		f.If(len(x.Label) > 200, k+"beschriftung", "zu_lang")
		if !hasChoices(x.Kind) {
			x.Choices = nil
			continue
		}
		var clean []string
		for _, c := range x.Choices {
			if c = strings.TrimSpace(c); c != "" && !slices.Contains(clean, c) {
				clean = append(clean, c)
			}
		}
		x.Choices = clean
		f.If(len(clean) < 2 || len(clean) > 30, k+"werte", "ungueltig")
		for _, c := range clean {
			f.If(len(c) > 100, k+"werte", "zu_lang")
		}
	}
}

// fieldsOf returns the fields of one version of a survey.
func fieldsOf(s *core.Record, version int) []Field {
	var out []Field
	if version == s.GetInt("version") {
		_ = s.UnmarshalJSONField("fields", &out)
		return out
	}
	var hist [][]Field
	_ = s.UnmarshalJSONField("history", &hist)
	if version >= 1 && version <= len(hist) {
		return hist[version-1]
	}
	return nil
}

// setFields stores new fields. Once the survey is open or has answers, the old fields move to the
// history and the version goes up: earlier answers keep their meaning, and a form loaded before
// the change is refused instead of being stored against questions nobody saw.
func setFields(app core.App, s *core.Record, fields []Field) error {
	old := fieldsOf(s, s.GetInt("version"))
	a, _ := json.Marshal(old)
	b, _ := json.Marshal(fields)
	if string(a) == string(b) {
		return nil
	}
	n, err := app.CountRecords("answers", dbx.HashExp{"survey": s.Id, "version": s.GetInt("version")})
	if err != nil {
		return err
	}
	if n > 0 || s.GetString("status") == "open" {
		var hist [][]Field
		_ = s.UnmarshalJSONField("history", &hist)
		s.Set("history", append(hist, old))
		s.Set("version", s.GetInt("version")+1)
	}
	s.Set("fields", fields)
	return nil
}

// accepts tells whether the public form takes answers now.
func accepts(s *core.Record, now time.Time) bool {
	d := s.GetDateTime("deadline")
	return s.GetString("status") == "open" && (d.IsZero() || now.Before(d.Time()))
}

// validateAnswer checks the values against the fields and returns them cleaned.
// A value is a string (text, langtext, auswahl), a number (zahl), a list of strings (mehrfach)
// or a boolean (janein). Missing optional values are null.
func validateAnswer(fields []Field, raw []json.RawMessage, f web.Fields) []any {
	if len(raw) != len(fields) {
		f.Set("werte", "ungueltig")
		return nil
	}
	out := make([]any, len(fields))
	for i, x := range fields {
		k := fmt.Sprintf("werte.%d", i)
		v := raw[i]
		if len(v) == 0 || string(v) == "null" {
			f.If(x.Required, k, "pflicht")
			continue
		}
		switch x.Kind {
		case "text", "langtext", "auswahl":
			var s string
			if json.Unmarshal(v, &s) != nil {
				f.Set(k, "ungueltig")
				continue
			}
			s = strings.TrimSpace(s)
			max := map[string]int{"text": 500, "langtext": 5000, "auswahl": 100}[x.Kind]
			switch {
			case s == "":
				f.If(x.Required, k, "pflicht")
				continue
			case len(s) > max:
				f.Set(k, "zu_lang")
			case x.Kind == "auswahl" && !slices.Contains(x.Choices, s):
				f.Set(k, "ungueltig")
			}
			out[i] = s
		case "zahl":
			var n float64
			if json.Unmarshal(v, &n) != nil || n < -1e9 || n > 1e9 {
				f.Set(k, "ungueltig")
				continue
			}
			out[i] = n
		case "mehrfach":
			var list []string
			if json.Unmarshal(v, &list) != nil {
				f.Set(k, "ungueltig")
				continue
			}
			var picked []string
			for _, c := range x.Choices { // keeps the order of the choices and drops duplicates
				if slices.Contains(list, c) {
					picked = append(picked, c)
				}
			}
			if len(picked) != len(slices.Compact(slices.Sorted(slices.Values(list)))) {
				f.Set(k, "ungueltig")
				continue
			}
			if len(picked) == 0 {
				f.If(x.Required, k, "pflicht")
				continue
			}
			out[i] = picked
		case "janein":
			var b bool
			if json.Unmarshal(v, &b) != nil {
				f.Set(k, "ungueltig")
				continue
			}
			out[i] = b
		}
	}
	return out
}

// Result sums the answers of one field. No answer is linked to a person.
type Result struct {
	Field
	Answered int            `json:"beantwortet"`
	Counts   map[string]int `json:"zaehlung,omitempty"` // auswahl, mehrfach, janein
	Texts    []string       `json:"texte,omitempty"`    // text, langtext
	Average  *float64       `json:"durchschnitt,omitempty"`
}

func results(fields []Field, answers [][]any) []Result {
	out := make([]Result, len(fields))
	for i, x := range fields {
		r := Result{Field: x}
		if hasChoices(x.Kind) || x.Kind == "janein" {
			r.Counts = map[string]int{}
			for _, c := range x.Choices {
				r.Counts[c] = 0
			}
		}
		sum := 0.0
		for _, a := range answers {
			if i >= len(a) || a[i] == nil {
				continue
			}
			r.Answered++
			switch v := a[i].(type) {
			case string:
				if x.Kind == "auswahl" {
					r.Counts[v]++
				} else {
					r.Texts = append(r.Texts, v)
				}
			case float64:
				sum += v
			case bool:
				r.Counts[map[bool]string{true: "ja", false: "nein"}[v]]++
			case []any:
				for _, c := range v {
					if s, ok := c.(string); ok {
						r.Counts[s]++
					}
				}
			}
		}
		if x.Kind == "zahl" && r.Answered > 0 {
			avg := sum / float64(r.Answered)
			r.Average = &avg
		}
		out[i] = r
	}
	return out
}
