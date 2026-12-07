# ZeitWerk

**Arbeitszeiterfassung und Schichtplanung für kleine und mittlere Betriebe in Deutschland.**
Stempeln per Web, Handy oder Terminal, Dienstpläne mit ArbZG-Prüfung, Abwesenheiten und Urlaub,
Zeitkonten, Monatsabschluss und Lohnexport, mandantenfähig mit PostgreSQL Row-Level Security.

> Portfolio-Projekt. Alle Firmen, Personen und Daten sind frei erfunden.

**Live-Demo:** https://zeitwerk.82-29-179-157.sslip.io — Ein-Klick-Anmeldung für jede Rolle,
schreibgeschützt, jede Nacht zurückgesetzt. Zugänge: [DEMO_USERS.md](DEMO_USERS.md).

*English summary at the end.*

## Funktionen

| Bereich | Was ZeitWerk kann |
| --- | --- |
| Zeiterfassung | Kommen/Gehen/Pause per Web, Handy und Stempel-Terminal (Personalnummer + PIN oder Ausweis), Korrekturanträge mit Begründung, Monatsbestätigung |
| Arbeitszeitgesetz | Prüfung von Höchstarbeitszeit (§ 3), Pausen (§ 4), Ruhezeit (§ 5) und Sonntagsarbeit; Verstöße mit Status und Kommentar |
| Schichtplanung | Wochenpläne je Standort, Vorlagen, Qualifikationen, offene Schichten, Tausch mit Zustimmung von Kollege und Leitung, Veröffentlichen mit Regelprüfung, iCal-Abo |
| Abwesenheiten | Urlaub, Krankheit, Sonderurlaub, Überstundenabbau; Vorschau der Tage inkl. Feiertagen je Bundesland, Genehmigung, Teamkalender, Urlaubsansprüche mit Resturlaub |
| Zeitkonten | Soll/Ist je Tag, Gleitzeitkonto mit Grenzen, Buchungen, Monatsabschluss (bestätigen → genehmigen → sperren) |
| Lohnbüro | CSV-Export gesperrter Monate nach Lohnarten (Grundlohn, Mehrarbeit, Zuschläge, Urlaub, Krankheit) mit Prüfsumme |
| Projekte | Projektzeiten, Kunden, Budgets und Auswertung je Mitarbeiter und Monat |
| Auswertungen | Soll/Ist, Fehlzeitenquote, Projektstunden, ArbZG, Mindestlohn (§ 17 MiLoG); CSV und Druck |
| Verwaltung | Standorte, Abteilungen, Teams, Arbeitszeitmodelle, Feiertage, Terminals, Benutzer und Rollen, Protokoll |
| Plattform | Betreiber-Ansicht über alle Betriebe: Kennzahlen, Tarife mit Platzgrenzen, Betrieb sperren und entsperren (mit Grund im Protokoll) |
| Datenschutz | Datenauskunft als JSON, Löschanträge, kein Tracking, Schriften vom eigenen Server, Krankheit ohne Diagnose |

**Rollen:** Mitarbeiter · Teamleitung · Personal · Administration · Lohnbüro (ein Lohnbüro kann mehrere Mandanten betreuen),
dazu der Plattform-Admin des Betreibers. Er sieht nur die Plattform-Seiten und keine Personaldaten der Betriebe; Firmenrollen
erreichen die Plattform nicht.

## Technik

- **API:** Go 1.27, chi, pgx/sqlc, PostgreSQL 16 mit Row-Level Security je Mandant (die App-Rolle ist kein Superuser und hat kein BYPASSRLS)
- **Web:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query, Radix UI
- **API-Design:** REST unter `/api/v1`, OpenAPI 3.1 ([api/openapi.json](api/openapi.json), live unter `/api/v1/openapi.json`), Fehler nach RFC 9457, `Idempotency-Key` für Schreibzugriffe
- **Sicherheit:** Argon2id, httpOnly-Cookies (Access 15 min, Refresh 30 Tage mit Rotation und Wiederverwendungserkennung), CSRF-Header, Rate-Limits, strikte CSP, Audit-Protokoll
- **Barrierefreiheit:** WCAG 2.1 AA, geprüft mit axe in den E2E-Tests; Deutsch zuerst, Englisch umschaltbar; Zeitzone Europe/Berlin
- **Betrieb:** Distroless-Image (non-root), Healthcheck `/api/health`, Caddy mit HTTPS, tägliches Datenbank-Backup

Zahlen: 47 Tabellen, 168 Endpunkte, 53 Seiten, 5 Firmenrollen plus Plattform-Admin, 100 Beispiel-Mitarbeitende in drei Betrieben.

```
api/            Go-API: cmd/ (api, seed, openapi, devdb), internal/ (handler, service, domain, db, store, seed, worker)
web/            Next.js-Frontend, e2e/ (Playwright + axe)
deploy/         Compose-Datei, Caddy-Site, Datenbank-Rolle für den Server
docs/           Datenschutz und Architektur
```

## Lokal starten

**Mit Docker:**

```bash
docker compose up --build -d
docker compose run --rm seed
```

Dann http://localhost:3000 öffnen.

**Ohne Docker** (Go 1.27, Node 22, ein PostgreSQL 16):

```bash
psql -U postgres -f deploy/init-db.sql
cd api
export DATABASE_URL=postgres://zeitwerk:zeitwerk@localhost:5432/zeitwerk?sslmode=disable
export JWT_SECRET=local-development-secret-at-least-32-bytes
go run ./cmd/seed
go run ./cmd/api
```

```bash
cd web && npm ci && npm run dev
```

`go run ./cmd/devdb` startet alternativ ein eingebettetes PostgreSQL samt App-Rolle.

## Tests

```bash
make test        # Go: Domänenregeln (ArbZG, Feiertage, Urlaub, Konten) und Integration gegen echtes PostgreSQL mit RLS
make lint        # golangci-lint, govulncheck, TypeScript, ESLint
make e2e         # Playwright + axe gegen den laufenden Stack
```

Die Integrationstests starten ein eingebettetes PostgreSQL oder nutzen `ZW_TEST_ADMIN_URL`. Sie prüfen u. a.
Mandantentrennung durch RLS, Rollenrechte, Demo-Schreibschutz, Refresh-Token-Diebstahlerkennung und Idempotenz.

## Demo-Modus

Mit `DEMO_MODE=true` sind alle Demo-Zugänge im Backend schreibgeschützt (`403 demo.read_only`); das Terminal prüft
Buchungen vollständig und rollt sie zurück. Der Worker setzt die Daten jede Nacht um 3 Uhr (Berlin) neu auf.

## Plattform-Admin anlegen

Ein privates Plattform-Konto (kein Demo-Konto, bleibt beim nächtlichen Zurücksetzen erhalten) legt der Betreiber auf dem Server an:

```bash
docker compose run --rm --no-deps api platform-admin admin@example.com "Plattform-Administration"
```

Der Befehl gibt das erzeugte Passwort einmal aus; erneut aufgerufen setzt er ein neues Passwort.

---

## English summary

ZeitWerk is a multi-tenant time tracking and shift planning app for German SMEs: clock in/out via web, phone or a
kiosk terminal, rosters checked against the German Working Hours Act, absences with state holidays, overtime accounts,
month closing and payroll CSV export. Go + PostgreSQL row-level security on the backend, Next.js + TypeScript on the
frontend, OpenAPI, RFC 9457 errors, Argon2id, httpOnly cookies, WCAG 2.1 AA (axe-tested), German UI with English
switch. The public demo is read-only and resets nightly. All data is fictional.
