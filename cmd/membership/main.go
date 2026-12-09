// Command fv-mitglied runs service S2: membership.
package main

import (
	"github.com/thatscalaguy/foerderverein/internal/membership"
	"github.com/thatscalaguy/foerderverein/internal/platform/app"
)

func main() { app.Main(membership.Definition()) }
