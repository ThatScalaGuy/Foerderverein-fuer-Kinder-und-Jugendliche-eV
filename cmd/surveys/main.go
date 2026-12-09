// Command fv-abfragen runs service S4: general surveys.
package main

import (
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
	"github.com/thatscalaguy/foerderverein/internal/surveys"
)

func main() { app.Main(surveys.Definition()) }
