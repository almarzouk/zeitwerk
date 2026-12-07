.PHONY: help dev-db seed api web test lint e2e openapi sqlc images

help: ## Show targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-10s %s\n", $$1, $$2}'

dev-db: ## Start an embedded PostgreSQL with the app role (no Docker needed)
	cd api && go run ./cmd/devdb

seed: ## Replace all data with the demo data set (100 users)
	cd api && go run ./cmd/seed

api: ## Run the API on :8080
	cd api && go run ./cmd/api

web: ## Run the web app on :3000
	cd web && npm run dev

test: ## Go unit and integration tests (RLS against a real PostgreSQL)
	cd api && go test -count=1 ./...

lint: ## golangci-lint, govulncheck, TypeScript, ESLint
	cd api && go vet ./... && golangci-lint run ./... && govulncheck ./...
	cd web && npm run typecheck && npm run lint

e2e: ## Playwright + axe against the running stack (BASE_URL, CHROME_PATH)
	cd web && npx playwright test

openapi: ## Regenerate openapi.json and the typed web client
	cd api && go run ./cmd/openapi -o openapi.json
	cd web && npm run gen:api

sqlc: ## Regenerate the query layer
	cd api && sqlc generate

images: ## Build the production images
	docker build --target prod -t zeitwerk-api ./api
	docker build --target prod -t zeitwerk-web ./web
