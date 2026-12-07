// Command devdb runs a throw-away PostgreSQL 16 for local development and tests
// on machines without Docker. Data lives in ./.devdb and is kept between runs.
//
// The bootstrap user is a superuser, and superusers ignore row-level security.
// devdb therefore also creates the non-superuser role "zwapp" that owns the
// database "zeitwerk_app"; the app must connect as that role so RLS is enforced
// exactly as in production.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	embeddedpostgres "github.com/fergusstrange/embedded-postgres"
	"github.com/jackc/pgx/v5"
)

func main() {
	port := flag.Uint("port", 54329, "port to listen on")
	dir := flag.String("dir", ".devdb", "data directory")
	flag.Parse()
	abs, err := filepath.Abs(*dir)
	if err != nil {
		fail(err)
	}
	pg := embeddedpostgres.NewDatabase(embeddedpostgres.DefaultConfig().
		Version(embeddedpostgres.V16).
		Port(uint32(*port)).
		Username("zeitwerk").Password("zeitwerk").Database("zeitwerk").
		DataPath(filepath.Join(abs, "data")).
		RuntimePath(filepath.Join(abs, "runtime")).
		BinariesPath(filepath.Join(abs, "bin")).
		Locale("C").
		Logger(os.Stderr))
	if err := pg.Start(); err != nil {
		fail(err)
	}
	if err := ensureAppRole(*port); err != nil {
		_ = pg.Stop()
		fail(err)
	}
	fmt.Printf("DATABASE_URL=postgres://zwapp:zwapp@localhost:%d/zeitwerk_app?sslmode=disable\n", *port)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	<-sig
	if err := pg.Stop(); err != nil {
		fail(err)
	}
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, "devdb:", err)
	os.Exit(1)
}

// ensureAppRole creates the RLS-bound application role and its database once.
func ensureAppRole(port uint) error {
	ctx := context.Background()
	c, err := pgx.Connect(ctx, fmt.Sprintf("postgres://zeitwerk:zeitwerk@localhost:%d/zeitwerk?sslmode=disable", port))
	if err != nil {
		return err
	}
	defer func() { _ = c.Close(ctx) }()
	var n int
	if err := c.QueryRow(ctx, `SELECT count(*) FROM pg_roles WHERE rolname = 'zwapp'`).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		if _, err := c.Exec(ctx, `CREATE ROLE zwapp LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD 'zwapp'`); err != nil {
			return err
		}
	}
	if err := c.QueryRow(ctx, `SELECT count(*) FROM pg_database WHERE datname = 'zeitwerk_app'`).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		if _, err := c.Exec(ctx, `CREATE DATABASE zeitwerk_app OWNER zwapp`); err != nil {
			return err
		}
	}
	return nil
}
