package internal_test

import (
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The domain packages never import each other, so one service binary holds no code of another's tables.
func TestDomainsDoNotImportEachOther(t *testing.T) {
	const mod = "github.com/thatscalaguy/foerderverein/internal/"
	domains := []string{"membership", "care", "documents", "surveys"}
	for _, d := range domains {
		err := filepath.WalkDir(d, func(p string, e os.DirEntry, err error) error {
			if err != nil || e.IsDir() || !strings.HasSuffix(p, ".go") {
				return err
			}
			f, err := parser.ParseFile(token.NewFileSet(), p, nil, parser.ImportsOnly)
			if err != nil {
				return err
			}
			for _, imp := range f.Imports {
				path := strings.Trim(imp.Path.Value, `"`)
				for _, other := range domains {
					if other != d && strings.HasPrefix(path, mod+other) {
						t.Errorf("%s imports %s", p, path)
					}
				}
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}
