DATABASE_URL ?= $(shell grep -E '^DATABASE_URL=' .env 2>/dev/null | cut -d= -f2-)
CLI_PKG    = shellhaki/envi/internal/cli
CLI_ENV    ?= $(if $(CI),file,envi)
CLI_ORIGIN ?= cli

.PHONY: help dev dev-api dev-web dev-ui dev-cli envii dev-worker test test-api test-install test-web test-cli \
	secrets deploy deploy-api deploy-install deploy-web logs cli cli-env cli-ldflags db db-migrate diagram \
	release-patch release-minor release-major release-tag

help: ## List every target
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2}'

dev: dev-cli ## Build envii and start the local dashboard, API, PostgreSQL and Redis
	@python3 scripts/dev.py all

dev-api: ## Start the API with local dev data and hot reload
	@python3 scripts/dev.py api

dev-web: ## Start the local dashboard with hot reload
	@python3 scripts/dev.py web

dev-ui: dev-web

dev-cli: ## Build the isolated local CLI at ~/.local/bin/envii
	@mkdir -p "$(HOME)/.local/bin"
	@cd cli && go build -ldflags "-X main.version=dev-envii" -o "$(HOME)/.local/bin/envii" ./cmd/envi
	@echo "Built ~/.local/bin/envii (local API)"

envii: dev-cli

dev-worker: ## Run the API Worker locally against stand-ins for Neon and Upstash
	docker compose -f server/test/worker/compose.yml up -d
	cd server && bun run worker:local

test: test-api test-install test-web test-cli test-desktop ## Run every test

test-api: ## API tests and typecheck
	cd server && bun test && bun run typecheck

test-install: ## Install Worker tests and typecheck
	cd install && bun test && bun run typecheck

test-web: ## Site tests and lint
	cd web && bun test && bun run typecheck && bun run lint

test-cli: ## CLI vet and tests
	cd cli && go vet ./... && go test ./...

test-desktop: ## Desktop app tests and typecheck
	cd desktop && bun test src && bunx tsc --noEmit && cd src-tauri && cargo test

dev-desktop: ## Run the Mac app (ENVI_API_URL picks the API, as for the CLI)
	cd desktop && bun tauri dev

# Names set under [vars] in server/wrangler.toml are left out: Cloudflare refuses a secret and a var with one name.
secrets: ## Upload .env as the API Worker's secrets
	@vars=$$(sed -n '/^\[vars\]/,/^\[/p' server/wrangler.toml | grep -oE '^[A-Z_]+' | paste -sd'|' -); \
	file=$$(mktemp); \
	grep -vE "^($$vars)=" .env > $$file; \
	(cd server && bunx wrangler secret bulk $$file); status=$$?; \
	rm -f $$file; exit $$status

deploy: deploy-api deploy-install deploy-web ## Deploy every Worker

deploy-api: ## Deploy the API Worker (api.envisecrets.com)
	cd server && bunx wrangler deploy

deploy-install: ## Deploy the install Worker (install.envisecrets.com)
	cd install && bunx wrangler deploy

deploy-web: ## Build and deploy the website, docs and Envi Cloud dashboard Worker
	cd web && bun run deploy

logs: ## Stream the API Worker's logs
	cd server && bunx wrangler tail

cli: ## Build the CLI into ~/.local/bin/envitest (settings from Envi's "cli" origin)
	@flags="$$($(MAKE) -s cli-ldflags)" || exit 1; \
	cd cli && go build -ldflags "-X main.version=dev-local$$flags" -o ~/.local/bin/envitest ./cmd/envi; \
	echo "built dev-local ($(CLI_ENV)) with:$${flags:- (no settings; compiled defaults stand)}"

cli-env: ## Print the CLI's build settings (cli/.env.cli in CI)
	@if [ "$(CLI_ENV)" = "file" ]; then \
	  [ -f cli/.env.cli ] && cat cli/.env.cli; true; \
	else \
	  err=$$(mktemp); \
	  if envi copy --origin $(CLI_ORIGIN) --stdout 2>"$$err"; then rm -f "$$err"; \
	  else \
	    cat "$$err" >&2; rm -f "$$err"; \
	    echo "could not read the '$(CLI_ORIGIN)' origin from Envi; try: make cli CLI_ENV=file" >&2; \
	    exit 1; \
	  fi; \
	fi

# A failed fetch must stop the build, not compile the production API URL into a dev binary.
cli-ldflags: ## Print the -X flags the CLI is built with
	@settings="$$($(MAKE) -s cli-env)" || exit 1; \
	printf '%s\n' "$$settings" | \
	sed -e 's/[[:space:]]*#.*$$//' -e '/^[[:space:]]*$$/d' | \
	while IFS='=' read -r k v; do \
	  k=$$(printf '%s' "$$k" | tr -d '[:space:]'); \
	  v=$${v#\"}; v=$${v%\"}; \
	  [ -n "$$k" ] && [ -n "$$v" ] && printf ' -X %s.%s=%s' "$(CLI_PKG)" "$$k" "$$v"; \
	done; true


# CLI releases: tagging vX.Y.Z triggers the Release workflow (GoReleaser).
# The tree must be clean — commit first; the tag points at HEAD.
release-patch: ## Tag the next patch CLI release (e.g. v1.11.0 -> v1.11.1) and push it
	@$(MAKE) --no-print-directory release-tag BUMP=patch

release-minor: ## Tag the next minor CLI release (e.g. v1.11.0 -> v1.12.0) and push it
	@$(MAKE) --no-print-directory release-tag BUMP=minor

release-major: ## Tag the next major CLI release (e.g. v1.11.0 -> v2.0.0) and push it
	@$(MAKE) --no-print-directory release-tag BUMP=major

release-tag:
	@dirty=$$(git status --porcelain); \
	if [ -n "$$dirty" ]; then echo "working tree is dirty — commit first:"; echo "$$dirty" | head -5; exit 1; fi; \
	latest=$$(git tag --list 'v[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | head -1); \
	[ -n "$$latest" ] || { echo "no vX.Y.Z tag found to bump from"; exit 1; }; \
	ver=$${latest#v}; major=$${ver%%.*}; rest=$${ver#*.}; minor=$${rest%%.*}; patch=$${rest#*.}; \
	case "$(BUMP)" in \
	  patch) patch=$$((patch + 1)) ;; \
	  minor) minor=$$((minor + 1)); patch=0 ;; \
	  major) major=$$((major + 1)); minor=0; patch=0 ;; \
	  *) echo "BUMP must be patch, minor or major"; exit 1 ;; \
	esac; \
	next="v$$major.$$minor.$$patch"; \
	[ -z "$$(git tag -l $$next)" ] || { echo "tag $$next already exists"; exit 1; }; \
	echo "Tagging $$next (from $$latest) at $$(git rev-parse --short HEAD)"; \
	git tag -a $$next -m "$$next" && git push origin $$next && \
	echo "Pushed $$next — watch https://github.com/shellhaki/envi/actions"
db: ## Open psql on DATABASE_URL from .env
	psql "$(DATABASE_URL)"

db-migrate: ## Apply migrations/*.sql to DATABASE_URL from .env
	@for f in migrations/[0-9]*.sql; do echo "applying $$f"; psql "$(DATABASE_URL)" -v ON_ERROR_STOP=1 -q < $$f || exit 1; done

diagram: ## Rebuild docs/excalidraw.json
	python3 scripts/diagram.py
