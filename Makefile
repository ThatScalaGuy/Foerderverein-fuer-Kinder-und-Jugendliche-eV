# Build: web first, because the Go programs embed web/*/dist.
SERVICES := membership:fv-mitglied care:fv-betreuung documents:fv-dokumente surveys:fv-abfragen
BUILDFLAGS := -trimpath -ldflags="-s -w"

.PHONY: all web build dev test e2e check

all: check build

web/node_modules: web/package-lock.json
	cd web && npm ci
	touch $@

web: web/node_modules
	cd web && npm run build

build: web
	@mkdir -p bin
	@for s in $(SERVICES); do \
		dir=$${s%%:*}; name=$${s##*:}; \
		echo "go build $$name"; \
		CGO_ENABLED=0 go build $(BUILDFLAGS) -o bin/$$name ./cmd/$$dir || exit 1; \
	done

# Dev builds contain the test sign-in /anmelden/entwicklung. Never deploy them.
dev: web
	@mkdir -p bin
	@for s in $(SERVICES); do \
		dir=$${s%%:*}; name=$${s##*:}; \
		go build -tags dev -o bin/$$name-dev ./cmd/$$dir || exit 1; \
	done

test:
	go vet ./...
	go test ./...

e2e: web/node_modules
	cd web && npx playwright test

check: web/node_modules test
	cd web && npm run check
	test -z "$$(gofmt -l internal cmd web)"
