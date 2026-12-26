// Package integration runs the API against a real PostgreSQL with the demo
// data set. The database role is a plain (non-superuser) role, so row-level
// security is enforced exactly as in production.
//
// ZW_TEST_ADMIN_URL may point at a PostgreSQL superuser connection (CI uses a
// service container). Without it the tests start an embedded PostgreSQL.
package integration

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	embeddedpostgres "github.com/fergusstrange/embedded-postgres"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/config"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/handler"
	"github.com/almarzouk/zeitwerk/api/internal/seed"
	"github.com/almarzouk/zeitwerk/api/internal/service"
	"github.com/almarzouk/zeitwerk/api/internal/store"
)

var (
	database *db.DB
	liveSrv  *httptest.Server // DEMO_MODE=false
	demoSrv  *httptest.Server // DEMO_MODE=true
)

func TestMain(m *testing.M) {
	flag.Parse()
	if testing.Short() {
		os.Exit(0)
	}
	code, err := run(m)
	if err != nil {
		fmt.Fprintln(os.Stderr, "integration setup:", err)
		os.Exit(1)
	}
	os.Exit(code)
}

func run(m *testing.M) (int, error) {
	ctx := context.Background()
	admin := os.Getenv("ZW_TEST_ADMIN_URL")
	if admin == "" {
		dir, err := os.MkdirTemp("", "zw-it-")
		if err != nil {
			return 0, err
		}
		defer func() { _ = os.RemoveAll(dir) }()
		pg := embeddedpostgres.NewDatabase(embeddedpostgres.DefaultConfig().
			Version(embeddedpostgres.V16).Port(54339).
			Username("postgres").Password("postgres").Database("postgres").
			RuntimePath(filepath.Join(dir, "rt")).DataPath(filepath.Join(dir, "data")).
			Locale("C").Logger(io.Discard))
		if err := pg.Start(); err != nil {
			return 0, err
		}
		defer func() { _ = pg.Stop() }()
		admin = "postgres://postgres:postgres@localhost:54339/postgres?sslmode=disable"
	}

	c, err := pgx.Connect(ctx, admin)
	if err != nil {
		return 0, err
	}
	for _, stmt := range []string{
		`DROP DATABASE IF EXISTS zeitwerk_it`,
		`DROP ROLE IF EXISTS zw_it`,
		`CREATE ROLE zw_it LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD 'zw_it'`,
		`CREATE DATABASE zeitwerk_it OWNER zw_it`,
	} {
		if _, err := c.Exec(ctx, stmt); err != nil {
			return 0, fmt.Errorf("%s: %w", stmt, err)
		}
	}
	_ = c.Close(ctx)
	u, _ := url.Parse(admin)
	u.User = url.UserPassword("zw_it", "zw_it")
	u.Path = "/zeitwerk_it"

	database, err = db.Open(ctx, u.String(), 8)
	if err != nil {
		return 0, err
	}
	defer database.Close()
	if _, err := database.Migrate(ctx); err != nil {
		return 0, err
	}
	cfg := config.Config{Env: "test", JWTSecret: []byte("integration-test-secret-0123456789abcdef"), DemoResetHour: -1}
	if _, err := seed.Run(ctx, service.New(database, cfg), time.Now()); err != nil {
		return 0, fmt.Errorf("seed: %w", err)
	}
	liveSrv = httptest.NewServer(handler.New(service.New(database, cfg), cfg).Router())
	defer liveSrv.Close()
	demoCfg := cfg
	demoCfg.DemoMode = true
	demoSrv = httptest.NewServer(handler.New(service.New(database, demoCfg), demoCfg).Router())
	defer demoSrv.Close()
	return m.Run(), nil
}

// ---------------------------------------------------------------- helpers

type client struct {
	t    *testing.T
	base string
	http *http.Client
}

func login(t *testing.T, srv *httptest.Server, email string) *client {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	c := &client{t: t, base: srv.URL + "/api/v1", http: &http.Client{Jar: jar}}
	status, body := c.do("POST", "/auth/login", map[string]string{"email": email, "password": seed.DemoPassword}, nil)
	if status != http.StatusOK {
		t.Fatalf("login %s: %d %s", email, status, body)
	}
	return c
}

func (c *client) do(method, path string, in any, hdr map[string]string) (int, []byte) {
	c.t.Helper()
	var r io.Reader
	if in != nil {
		b, _ := json.Marshal(in)
		r = strings.NewReader(string(b))
	}
	req, _ := http.NewRequest(method, c.base+path, r)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(handler.CSRFHeader, "web")
	for k, v := range hdr {
		if v == "" {
			req.Header.Del(k)
		} else {
			req.Header.Set(k, v)
		}
	}
	res, err := c.http.Do(req)
	if err != nil {
		c.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer func() { _ = res.Body.Close() }()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, b
}

func (c *client) expect(method, path string, in any, want int) []byte {
	c.t.Helper()
	got, body := c.do(method, path, in, nil)
	if got != want {
		c.t.Fatalf("%s %s: status %d, want %d: %s", method, path, got, want, body)
	}
	return body
}

func problemCode(b []byte) string {
	var p struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(b, &p)
	return p.Code
}

const (
	employee = "markus.peters@sonnenkorn.example"
	lead     = "sandra.bergmann@sonnenkorn.example"
	hr       = "martina.kroeger@sonnenkorn.example"
	payroll  = "lohnbuero@kanzlei-hartwig.example"
	admin    = seed.DemoEmail
)

func tenantIDs(t *testing.T) []uuid.UUID {
	t.Helper()
	var ids []uuid.UUID
	err := database.Tx(context.Background(), db.Scope{Bypass: true}, func(_ *store.Queries, tx pgx.Tx) error {
		rows, err := tx.Query(context.Background(), `SELECT id FROM tenants ORDER BY created_at, id`)
		if err != nil {
			return err
		}
		ids, err = pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
		return err
	})
	if err != nil || len(ids) < 2 {
		t.Fatalf("tenants: %v (%d)", err, len(ids))
	}
	return ids
}

// ---------------------------------------------------------------- RLS

func TestRLSHidesOtherTenants(t *testing.T) {
	ctx := context.Background()
	ids := tenantIDs(t)
	total := 0
	for _, id := range ids {
		var n, foreign int
		err := database.Tx(ctx, db.Scope{TenantID: id}, func(_ *store.Queries, tx pgx.Tx) error {
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM employees`).Scan(&n); err != nil {
				return err
			}
			return tx.QueryRow(ctx, `SELECT count(*) FROM time_entries WHERE tenant_id <> $1`, id).Scan(&foreign)
		})
		if err != nil {
			t.Fatal(err)
		}
		if n == 0 || foreign != 0 {
			t.Fatalf("tenant %s: %d employees, %d foreign entries visible", id, n, foreign)
		}
		total += n
	}
	if total != 100 {
		t.Fatalf("expected 100 employees across tenants, got %d", total)
	}
	var none int
	err := database.Tx(ctx, db.Scope{}, func(_ *store.Queries, tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT count(*) FROM employees`).Scan(&none)
	})
	if err != nil || none != 0 {
		t.Fatalf("no scope should see nothing, saw %d (%v)", none, err)
	}
}

func TestRLSRejectsForeignWrites(t *testing.T) {
	ctx := context.Background()
	ids := tenantIDs(t)
	err := database.Tx(ctx, db.Scope{TenantID: ids[0]}, func(_ *store.Queries, tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO customers (tenant_id, name) VALUES ($1, 'Fremdkunde')`, ids[1])
		return err
	})
	if err == nil || !strings.Contains(err.Error(), "row-level security") {
		t.Fatalf("insert into another tenant must fail with RLS, got %v", err)
	}
}

// ---------------------------------------------------------------- auth

func TestLoginAndRoles(t *testing.T) {
	for _, email := range []string{employee, lead, hr, payroll, admin} {
		c := login(t, liveSrv, email)
		c.expect("GET", "/me", nil, http.StatusOK)
	}
	emp := login(t, liveSrv, employee)
	emp.expect("GET", "/employees", nil, http.StatusForbidden)
	emp.expect("GET", "/audit", nil, http.StatusForbidden)
	emp.expect("GET", "/payroll/exports", nil, http.StatusForbidden)
	emp.expect("POST", "/employees", map[string]any{}, http.StatusForbidden)

	ld := login(t, liveSrv, lead)
	ld.expect("GET", "/team/presence", nil, http.StatusOK)
	ld.expect("PUT", "/tenant", map[string]any{}, http.StatusForbidden)

	pay := login(t, liveSrv, payroll)
	pay.expect("GET", "/payroll/exports", nil, http.StatusOK)
	pay.expect("GET", "/employees", nil, http.StatusForbidden)
	pay.expect("GET", "/time/today", nil, http.StatusForbidden)
}

func TestWrongPasswordAndAnonymous(t *testing.T) {
	jar, _ := cookiejar.New(nil)
	c := &client{t: t, base: liveSrv.URL + "/api/v1", http: &http.Client{Jar: jar}}
	status, body := c.do("POST", "/auth/login", map[string]string{"email": employee, "password": "falsch"}, nil)
	if status != http.StatusUnauthorized {
		t.Fatalf("wrong password: %d %s", status, body)
	}
	c.expect("GET", "/me", nil, http.StatusUnauthorized)
}

func TestCSRFHeaderRequired(t *testing.T) {
	c := login(t, liveSrv, employee)
	status, body := c.do("POST", "/notifications/read-all", nil, map[string]string{handler.CSRFHeader: ""})
	if status != http.StatusForbidden {
		t.Fatalf("write without client header: %d %s", status, body)
	}
}

func TestRefreshRotationDetectsReuse(t *testing.T) {
	c := login(t, liveSrv, hr)
	u, _ := url.Parse(liveSrv.URL + "/api/v1/auth")
	var old string
	for _, ck := range c.http.Jar.Cookies(u) {
		if ck.Name == "zw_refresh" {
			old = ck.Value
		}
	}
	if old == "" {
		t.Fatal("no refresh cookie")
	}
	c.expect("POST", "/auth/refresh", nil, http.StatusOK)
	// Replaying the rotated token revokes the whole family.
	jar, _ := cookiejar.New(nil)
	jar.SetCookies(u, []*http.Cookie{{Name: "zw_refresh", Value: old, Path: "/api/v1/auth"}})
	thief := &client{t: t, base: c.base, http: &http.Client{Jar: jar}}
	thief.expect("POST", "/auth/refresh", nil, http.StatusUnauthorized)
	c.expect("POST", "/auth/refresh", nil, http.StatusUnauthorized)
}

// ---------------------------------------------------------------- tenant isolation over HTTP

func TestCrossTenantIDsAreNotFound(t *testing.T) {
	// An HR user of the bakery asks for an employee of the hotel by id.
	var foreign uuid.UUID
	err := database.Tx(context.Background(), db.Scope{Bypass: true}, func(_ *store.Queries, tx pgx.Tx) error {
		return tx.QueryRow(context.Background(),
			`SELECT e.id FROM employees e JOIN tenants t ON t.id = e.tenant_id WHERE t.slug = 'altepost' LIMIT 1`).Scan(&foreign)
	})
	if err != nil {
		t.Fatal(err)
	}
	c := login(t, liveSrv, hr)
	status, body := c.do("GET", "/employees/"+foreign.String(), nil, nil)
	if status != http.StatusNotFound {
		t.Fatalf("foreign employee: %d %s", status, body)
	}
}

// ---------------------------------------------------------------- demo

func TestDemoIsReadOnly(t *testing.T) {
	c := login(t, demoSrv, employee)
	c.expect("GET", "/time/today", nil, http.StatusOK)
	_, body := c.do("POST", "/time/clock-in", map[string]any{}, nil)
	if problemCode(body) != "demo.read_only" {
		t.Fatalf("demo write: %s", body)
	}
	a := login(t, demoSrv, admin)
	_, body = a.do("PUT", "/tenant", map[string]any{"name": "Gekapert"}, nil)
	if problemCode(body) != "demo.read_only" {
		t.Fatalf("demo admin write: %s", body)
	}
}

func TestDemoTerminalStampRollsBack(t *testing.T) {
	ctx := context.Background()
	count := func() int {
		var n int
		_ = database.Tx(ctx, db.Scope{Bypass: true}, func(_ *store.Queries, tx pgx.Tx) error {
			return tx.QueryRow(ctx, `SELECT count(*) FROM time_entries`).Scan(&n)
		})
		return n
	}
	before := count()
	req, _ := http.NewRequest("POST", demoSrv.URL+"/api/v1/terminal/stamp", strings.NewReader(`{"personnelNo":"B1015","pin":"`+seed.DemoPin+`"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(handler.CSRFHeader, "terminal")
	req.Header.Set("Authorization", "Terminal "+seed.TerminalKey("sonnenkorn", 1))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(res.Body)
	_ = res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("terminal stamp: %d %s", res.StatusCode, b)
	}
	if after := count(); after != before {
		t.Fatalf("demo stamp persisted: %d -> %d", before, after)
	}
}

// ---------------------------------------------------------------- workflows

func TestAbsenceWorkflowAndSelfApproval(t *testing.T) {
	emp := login(t, liveSrv, employee)
	var types []struct {
		ID   uuid.UUID `json:"id"`
		Code string    `json:"code"`
	}
	_ = json.Unmarshal(emp.expect("GET", "/absence-types", nil, http.StatusOK), &types)
	var vac uuid.UUID
	for _, ty := range types {
		if ty.Code == "URL" {
			vac = ty.ID
		}
	}
	start := time.Now().AddDate(0, 3, 0)
	for start.Weekday() != time.Monday {
		start = start.AddDate(0, 0, 1)
	}
	in := map[string]any{"typeId": vac, "startDate": start.Format("2006-01-02"), "endDate": start.AddDate(0, 0, 2).Format("2006-01-02")}
	var abs struct {
		ID     uuid.UUID `json:"id"`
		Status string    `json:"status"`
	}
	_ = json.Unmarshal(emp.expect("POST", "/absences", in, http.StatusCreated), &abs)
	if abs.Status != "pending" {
		t.Fatalf("new absence status %q", abs.Status)
	}
	emp.expect("POST", "/absences/"+abs.ID.String()+"/approve", map[string]any{}, http.StatusForbidden)
	ld := login(t, liveSrv, lead)
	_ = json.Unmarshal(ld.expect("POST", "/absences/"+abs.ID.String()+"/approve", map[string]any{"note": "ok"}, http.StatusOK), &abs)
	if abs.Status != "approved" {
		t.Fatalf("approved absence status %q", abs.Status)
	}
	// overlapping request is refused
	status, _ := emp.do("POST", "/absences", in, nil)
	if status < 400 || status >= 500 {
		t.Fatalf("overlapping absence: %d", status)
	}
}

func TestIdempotencyKeyReplays(t *testing.T) {
	c := login(t, liveSrv, lead)
	key := map[string]string{handler.IdempotencyHeader: uuid.NewString()}
	in := map[string]any{"name": "Idempotenz GmbH"}
	s1, b1 := c.do("POST", "/customers", in, key)
	s2, b2 := c.do("POST", "/customers", in, key)
	if s1 == http.StatusForbidden {
		// team leads may not create customers in every tenant; use HR then
		c = login(t, liveSrv, hr)
		s1, b1 = c.do("POST", "/customers", in, key)
		s2, b2 = c.do("POST", "/customers", in, key)
	}
	if s1 != http.StatusCreated || s2 != s1 || string(b1) != string(b2) {
		t.Fatalf("replay mismatch: %d %s / %d %s", s1, b1, s2, b2)
	}
	s3, b3 := c.do("POST", "/customers", map[string]any{"name": "Andere GmbH"}, key)
	if s3 != http.StatusUnprocessableEntity || problemCode(b3) != "idempotency.mismatch" {
		t.Fatalf("reuse with other body: %d %s", s3, b3)
	}
}

func TestPayrollNeedsLockedMonth(t *testing.T) {
	c := login(t, liveSrv, hr)
	next := time.Now().AddDate(0, 1, 0)
	_, body := c.do("POST", "/payroll/exports", map[string]any{"year": next.Year(), "month": int(next.Month())}, nil)
	if problemCode(body) != "payroll.nothing_locked" {
		t.Fatalf("export of an open month: %s", body)
	}
	var exports []struct {
		ID uuid.UUID `json:"id"`
	}
	_ = json.Unmarshal(c.expect("GET", "/payroll/exports", nil, http.StatusOK), &exports)
	if len(exports) == 0 {
		t.Fatal("seed should contain exports")
	}
	pay := login(t, liveSrv, payroll)
	csv := pay.expect("GET", "/payroll/exports/"+exports[0].ID.String()+"/csv", nil, http.StatusOK)
	if !strings.HasPrefix(string(csv), "\ufeffPersonalnummer;") {
		t.Fatalf("csv header: %q", string(csv[:min(60, len(csv))]))
	}
}

func TestOpenAPIDocument(t *testing.T) {
	res, err := http.Get(liveSrv.URL + "/api/v1/openapi.json")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	var doc struct {
		OpenAPI string         `json:"openapi"`
		Paths   map[string]any `json:"paths"`
	}
	if err := json.NewDecoder(res.Body).Decode(&doc); err != nil {
		t.Fatal(err)
	}
	if doc.OpenAPI != "3.1.0" || len(doc.Paths) < 100 {
		t.Fatalf("openapi %q with %d paths", doc.OpenAPI, len(doc.Paths))
	}
}

// The demo admin belongs to several companies; the user list of one company
// must still show each account once and only that company's accounts.
func TestMemberListStaysInTenant(t *testing.T) {
	c := login(t, liveSrv, admin)
	var rows []struct {
		UserID string `json:"userId"`
		Email  string `json:"email"`
	}
	if err := json.Unmarshal(c.expect("GET", "/members", nil, http.StatusOK), &rows); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, r := range rows {
		if seen[r.UserID] {
			t.Fatalf("user %s listed twice", r.Email)
		}
		seen[r.UserID] = true
		if strings.HasSuffix(r.Email, "@ib-albrecht.example") || strings.HasSuffix(r.Email, "@altepost-lueneburg.example") {
			t.Fatalf("foreign account %s in the list", r.Email)
		}
	}
}

// Successful sign-ins must not use up the per-account limit: the public demo
// accounts are used by many visitors.
func TestSuccessfulLoginsAreNotRateLimited(t *testing.T) {
	for i := 0; i < 12; i++ {
		login(t, liveSrv, hr)
	}
}

// Offline batches must not bypass the PIN attempt limit of single stamps.
func TestTerminalSyncKeepsPinLimit(t *testing.T) {
	var stamps []string
	at := time.Now().Add(-10 * time.Minute).UTC().Format(time.RFC3339)
	for i := 0; i < 15; i++ {
		stamps = append(stamps, fmt.Sprintf(`{"personnelNo":"B1020","pin":"%04d","at":"%s","clientUuid":"%s"}`, 1000+i, at, uuid.NewString()))
	}
	req, _ := http.NewRequest("POST", liveSrv.URL+"/api/v1/terminal/sync", strings.NewReader(`{"stamps":[`+strings.Join(stamps, ",")+`]}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(handler.CSRFHeader, "terminal")
	req.Header.Set("Authorization", "Terminal "+seed.TerminalKey("sonnenkorn", 2))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	var out []struct{ Result, Reason string }
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
		t.Fatalf("decode: %v (status %d)", err, res.StatusCode)
	}
	limited := 0
	for _, r := range out {
		if strings.Contains(r.Reason, "Zu viele") {
			limited++
		}
	}
	if len(out) != 15 || limited != 5 {
		t.Fatalf("want 15 results with 5 rate limited, got %d with %d", len(out), limited)
	}
}

// Platform admins and company roles must never reach each other's routes.
func TestPlatformAndCompanyRolesAreSeparated(t *testing.T) {
	p := login(t, liveSrv, seed.PlatformEmail)
	var me struct {
		Role string `json:"role"`
	}
	_ = json.Unmarshal(p.expect("GET", "/me", nil, http.StatusOK), &me)
	if me.Role != "platform" {
		t.Fatalf("platform role = %q", me.Role)
	}
	p.expect("GET", "/platform/stats", nil, http.StatusOK)
	var ts []struct{ Slug string }
	_ = json.Unmarshal(p.expect("GET", "/platform/tenants", nil, http.StatusOK), &ts)
	if len(ts) != 3 {
		t.Fatalf("platform sees %d companies, want 3", len(ts))
	}
	for _, path := range []string{"/employees", "/teams", "/time/today", "/members", "/audit", "/notifications"} {
		p.expect("GET", path, nil, http.StatusForbidden)
	}
	for _, email := range []string{admin, hr, employee, payroll} {
		c := login(t, liveSrv, email)
		c.expect("GET", "/platform/stats", nil, http.StatusForbidden)
		c.expect("GET", "/platform/tenants", nil, http.StatusForbidden)
		c.expect("PUT", "/platform/tenants/"+uuid.NewString(), map[string]any{"plan": "starter"}, http.StatusForbidden)
	}
}

// A suspended company cannot sign in until the platform reactivates it.
func TestSuspendedCompanyCannotSignIn(t *testing.T) {
	p := login(t, liveSrv, seed.PlatformEmail)
	var ts []struct {
		ID, Slug, Plan string
	}
	_ = json.Unmarshal(p.expect("GET", "/platform/tenants", nil, http.StatusOK), &ts)
	var id, plan string
	for _, x := range ts {
		if x.Slug == "albrecht" {
			id, plan = x.ID, x.Plan
		}
	}
	path := "/platform/tenants/" + id
	p.expect("PUT", path, map[string]any{"plan": plan, "suspended": true}, http.StatusUnprocessableEntity) // reason required
	p.expect("PUT", path, map[string]any{"plan": plan, "suspended": true, "reason": "Rechnung offen"}, http.StatusOK)
	t.Cleanup(func() { p.expect("PUT", path, map[string]any{"plan": plan}, http.StatusOK) })

	jar, _ := cookiejar.New(nil)
	c := &client{t: t, base: liveSrv.URL + "/api/v1", http: &http.Client{Jar: jar}}
	status, body := c.do("POST", "/auth/login", map[string]string{"email": "paul.berger@ib-albrecht.example", "password": seed.DemoPassword}, nil)
	if status != http.StatusForbidden || problemCode(body) != "tenant.suspended" {
		t.Fatalf("login into suspended company: %d %s", status, body)
	}
	// the demo admin of several companies still gets into the others
	a := login(t, liveSrv, admin)
	var me struct {
		Tenant      struct{ Slug string } `json:"tenant"`
		Memberships []struct {
			TenantSlug string `json:"tenantSlug"`
		} `json:"memberships"`
	}
	_ = json.Unmarshal(a.expect("GET", "/me", nil, http.StatusOK), &me)
	if me.Tenant.Slug == "albrecht" || len(me.Memberships) != 2 {
		t.Fatalf("admin landed in %s with %d memberships", me.Tenant.Slug, len(me.Memberships))
	}

	p.expect("PUT", path, map[string]any{"plan": plan}, http.StatusOK)
	login(t, liveSrv, "paul.berger@ib-albrecht.example")
}

func TestPlatformDemoIsReadOnly(t *testing.T) {
	p := login(t, demoSrv, seed.PlatformEmail)
	status, body := p.do("PUT", "/platform/tenants/"+uuid.NewString(), map[string]any{"plan": "starter"}, nil)
	if status != http.StatusForbidden || problemCode(body) != "demo.read_only" {
		t.Fatalf("platform demo write: %d %s", status, body)
	}
}

func TestWeekAndDailyReportsFollowScope(t *testing.T) {
	type person struct {
		EmployeeID uuid.UUID `json:"employeeId"`
		TeamName   string    `json:"teamName"`
		Blocks     []struct {
			Kind     string    `json:"kind"`
			StartsAt time.Time `json:"startsAt"`
			EndsAt   time.Time `json:"endsAt"`

			BreakMinutes int `json:"breakMinutes"`
		} `json:"blocks"`
		TotalMinutes int `json:"totalMinutes"`
		Rests        []struct {
			Minutes int  `json:"minutes"`
			Short   bool `json:"short"`
		} `json:"rests"`
	}
	type week struct {
		From, To       string
		MinRestMinutes int
		People         []person
	}
	load := func(c *client, path string) week {
		var w week
		if err := json.Unmarshal(c.expect("GET", path, nil, 200), &w); err != nil {
			t.Fatal(err)
		}
		return w
	}
	hrc := login(t, liveSrv, hr)
	past := time.Now().AddDate(0, 0, -21).Format(time.DateOnly)
	all := load(hrc, "/reports/week?from="+past)
	from, err := time.Parse(time.DateOnly, all.From)
	if err != nil || from.Weekday() != time.Monday || all.MinRestMinutes != 660 {
		t.Fatalf("week must start on Monday with an 11 h rule: %+v %v", all.From, all.MinRestMinutes)
	}
	var blocks int
	for _, p := range all.People {
		blocks += len(p.Blocks)
		for i, b := range p.Blocks {
			if b.Kind != "worked" || !b.EndsAt.After(b.StartsAt) || (i > 0 && b.StartsAt.Before(p.Blocks[i-1].StartsAt)) {
				t.Fatalf("%s: unexpected block %+v", p.EmployeeID, b)
			}
		}
		for _, r := range p.Rests {
			if r.Short != (r.Minutes < all.MinRestMinutes) {
				t.Fatalf("rest flag does not match: %+v", r)
			}
		}
	}
	if len(all.People) < 40 || blocks < 100 {
		t.Fatalf("company week looks empty: %d people, %d blocks", len(all.People), blocks)
	}

	// Next week is planned. The total counts the shifts without their breaks.
	var planned, pause int
	for _, p := range load(hrc, "/reports/week?from="+time.Now().AddDate(0, 0, 7).Format(time.DateOnly)).People {
		sum := 0
		for _, b := range p.Blocks {
			if b.Kind != "planned" {
				t.Fatalf("%s: recorded work in the future: %+v", p.EmployeeID, b)
			}
			planned, pause = planned+1, pause+b.BreakMinutes
			sum += int(b.EndsAt.Sub(b.StartsAt)/time.Minute) - b.BreakMinutes
		}
		if sum != p.TotalMinutes {
			t.Fatalf("%s: total %d, blocks add up to %d", p.EmployeeID, p.TotalMinutes, sum)
		}
	}
	if planned < 50 || pause == 0 {
		t.Fatalf("planned week looks empty: %d shifts, %d minutes of breaks", planned, pause)
	}

	// The team filter narrows the list; a lead sees the own team only, whatever is asked for.
	var teams []struct {
		ID   uuid.UUID `json:"id"`
		Name string    `json:"name"`
	}
	if err := json.Unmarshal(hrc.expect("GET", "/teams", nil, 200), &teams); err != nil {
		t.Fatal(err)
	}
	leadc := login(t, liveSrv, lead)
	own := load(leadc, "/reports/week?from="+past)
	if len(own.People) == 0 || len(own.People) >= len(all.People) {
		t.Fatalf("lead sees %d of %d people", len(own.People), len(all.People))
	}
	for _, tm := range teams {
		w := load(hrc, "/reports/week?from="+past+"&teamId="+tm.ID.String())
		for _, p := range w.People {
			if p.TeamName != tm.Name {
				t.Fatalf("filter %s returned %s", tm.Name, p.TeamName)
			}
		}
		if tm.Name != own.People[0].TeamName {
			if other := load(leadc, "/reports/week?from="+past+"&teamId="+tm.ID.String()); len(other.People) != 0 {
				t.Fatalf("lead can read team %s", tm.Name)
			}
		}
	}

	// The daily series adds up to the attendance report.
	span := "?from=" + past + "&to=" + time.Now().AddDate(0, 0, -8).Format(time.DateOnly)
	var days []struct {
		TargetMinutes, ActualMinutes, Heads int
		SickDays                            float64
	}
	var people []struct {
		TargetMinutes, ActualMinutes, PresenceDays int
		SickDays                                   float64
	}
	if err := json.Unmarshal(hrc.expect("GET", "/reports/daily"+span, nil, 200), &days); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(hrc.expect("GET", "/reports/attendance"+span, nil, 200), &people); err != nil {
		t.Fatal(err)
	}
	var target, actual, heads int
	var sick float64
	for _, d := range days {
		target, actual, heads, sick = target+d.TargetMinutes, actual+d.ActualMinutes, heads+d.Heads, sick+d.SickDays
	}
	for _, p := range people {
		target, actual, heads, sick = target-p.TargetMinutes, actual-p.ActualMinutes, heads-p.PresenceDays, sick-p.SickDays
	}
	if len(days) != 14 || target != 0 || actual != 0 || heads != 0 || sick != 0 {
		t.Fatalf("daily (%d days) and attendance differ: %d %d %d %v", len(days), target, actual, heads, sick)
	}

	// Employees and other roles have no access.
	for _, mail := range []string{employee, seed.PlatformEmail} {
		c := login(t, liveSrv, mail)
		c.expect("GET", "/reports/week", nil, 403)
		c.expect("GET", "/reports/daily", nil, 403)
	}
}

func TestPlatformStatsRange(t *testing.T) {
	c := login(t, liveSrv, seed.PlatformEmail)
	count := func(path string) int {
		var st struct {
			PerDay []struct {
				Day string `json:"day"`
			} `json:"perDay"`
		}
		if err := json.Unmarshal(c.expect("GET", path, nil, 200), &st); err != nil {
			t.Fatal(err)
		}
		return len(st.PerDay)
	}
	if short, long := count("/platform/stats"), count("/platform/stats?days=60"); short > 15 || long <= short {
		t.Fatalf("days: %d by default, %d for 60", short, long)
	}
	c.expect("GET", "/platform/stats?days=400", nil, 422)
}
