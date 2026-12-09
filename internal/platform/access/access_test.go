package access

import (
	"slices"
	"testing"
)

func TestFilter(t *testing.T) {
	got := Filter([]string{"gruppe-ferien", "mitglied-vorstand", "andere", "gruppe-ferien"}, []string{"dokumente-verwaltung", "gruppe-*"})
	if !slices.Equal(got, []string{"gruppe-ferien"}) {
		t.Fatal(got)
	}
}
