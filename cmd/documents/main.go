// Command fv-dokumente runs service S5: protected documents.
package main

import (
	"github.com/thatscalaguy/foerderverein/internal/documents"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
)

func main() { app.Main(documents.Definition()) }
