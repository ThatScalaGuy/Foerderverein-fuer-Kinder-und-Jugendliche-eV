// Command fv-betreuung runs service S3: lunch and holiday care.
package main

import (
	"github.com/thatscalaguy/foerderverein/internal/care"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
)

func main() { app.Main(care.Definition()) }
