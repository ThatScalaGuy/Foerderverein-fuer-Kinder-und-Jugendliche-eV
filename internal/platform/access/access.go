// Package access maps Pocket ID groups to roles and checks them per route.
package access

import (
	"slices"
	"strings"
)

// Person is the signed-in person of a session.
type Person struct {
	ID      string   `json:"-"` // record id in people
	Sub     string   `json:"sub"`
	Name    string   `json:"name"`
	Email   string   `json:"email"`
	Roles   []string `json:"rollen"`
	Session string   `json:"-"`
	CSRF    string   `json:"csrf"`
}

// SignedIn stands for any valid session of the service.
const SignedIn = "@signed-in"

// Has reports whether the person holds one of the roles.
func (p *Person) Has(roles ...string) bool {
	if p == nil {
		return false
	}
	for _, r := range roles {
		if r == SignedIn || slices.Contains(p.Roles, r) {
			return true
		}
	}
	return false
}

// Filter keeps the groups of a token that are roles of this service.
// An entry ending with "*" is a prefix, e.g. "gruppe-*".
func Filter(groups []string, allowed []string) []string {
	var out []string
	for _, g := range groups {
		for _, a := range allowed {
			if g == a || (strings.HasSuffix(a, "*") && strings.HasPrefix(g, strings.TrimSuffix(a, "*"))) {
				out = append(out, g)
				break
			}
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}
