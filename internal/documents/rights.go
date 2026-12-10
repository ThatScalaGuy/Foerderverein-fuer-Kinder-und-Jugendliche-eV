package documents

import (
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/access"
)

// Right levels. There are no denials: the strongest share wins.
const (
	None  = 0
	Read  = 1
	Write = 2
)

// RoleAdmin may change folders and shares everywhere and so reads everything.
const RoleAdmin = "dokumente-verwaltung"

// RoleOps sees the operations pages: retention, sessions and the outbox.
const RoleOps = "dokumente-betrieb"

var rightLevel = map[string]int{"read": Read, "write": Write}

// share holds the shares relevant for one person, loaded once per request.
type rights struct {
	admin    bool
	folders  map[string]int // direct shares by folder id
	docs     map[string]int
	parents  map[string]string
	resolved map[string]int
}

// Rights loads the shares that apply to the person (its groups and its sub).
func Rights(app core.App, p *access.Person) (*rights, error) {
	r := &rights{admin: p.Has(RoleAdmin), folders: map[string]int{}, docs: map[string]int{}, parents: map[string]string{}, resolved: map[string]int{}}
	if r.admin {
		return r, nil
	}
	var rows []struct {
		Folder   string `db:"folder"`
		Document string `db:"document"`
		Right    string `db:"right"`
	}
	groups := []any{}
	for _, g := range p.Roles {
		groups = append(groups, g)
	}
	q := app.DB().Select("folder", "document", "right").From("shares").Where(dbx.Or(
		dbx.And(dbx.HashExp{"kind": "person", "recipient": p.Sub}),
		dbx.And(dbx.HashExp{"kind": "group"}, dbx.In("recipient", groups...)),
	))
	if err := q.All(&rows); err != nil {
		return nil, err
	}
	for _, s := range rows {
		lvl := rightLevel[s.Right]
		if s.Folder != "" {
			r.folders[s.Folder] = max(r.folders[s.Folder], lvl)
		}
		if s.Document != "" {
			r.docs[s.Document] = max(r.docs[s.Document], lvl)
		}
	}
	var tree []struct {
		ID     string `db:"id"`
		Parent string `db:"parent"`
	}
	if err := app.DB().Select("id", "parent").From("folders").All(&tree); err != nil {
		return nil, err
	}
	for _, f := range tree {
		r.parents[f.ID] = f.Parent
	}
	return r, nil
}

// Folder is the right on a folder: the strongest share on it or any ancestor.
func (r *rights) Folder(id string) int {
	if r.admin {
		return Write
	}
	if v, ok := r.resolved[id]; ok {
		return v
	}
	lvl, seen := None, map[string]bool{}
	for cur := id; cur != "" && !seen[cur]; cur = r.parents[cur] {
		seen[cur] = true
		lvl = max(lvl, r.folders[cur])
	}
	r.resolved[id] = lvl
	return lvl
}

// Document is the right on a document: its own shares and those of its folder chain.
func (r *rights) Document(doc *core.Record) int {
	if r.admin {
		return Write
	}
	return max(r.docs[doc.Id], r.Folder(doc.GetString("folder")))
}

// Admin reports the admin role.
func (r *rights) Admin() bool { return r.admin }

// CanWriteSomewhere reports any write right (needed to look up persons for a share).
func (r *rights) CanWriteSomewhere() bool {
	if r.admin {
		return true
	}
	for _, v := range r.folders {
		if v == Write {
			return true
		}
	}
	for _, v := range r.docs {
		if v == Write {
			return true
		}
	}
	return false
}

// SharedRoots are folders and documents shared directly whose parent the person cannot read.
// They are the entry points next to the top level areas.
func (r *rights) SharedRoots() (folders, docs []string) {
	for id := range r.folders {
		if p := r.parents[id]; p != "" && r.Folder(p) == None {
			folders = append(folders, id)
		}
	}
	for id := range r.docs {
		docs = append(docs, id)
	}
	return
}

func groupName(s string) bool {
	if s == RoleAdmin {
		return true
	}
	rest, ok := strings.CutPrefix(s, "gruppe-")
	if !ok || rest == "" || len(s) > 60 {
		return false
	}
	for _, c := range rest {
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
			return false
		}
	}
	return true
}
