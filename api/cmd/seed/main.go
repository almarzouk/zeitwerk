// Command seed replaces all data with the deterministic demo data set.
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/config"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/seed"
	"github.com/almarzouk/zeitwerk/api/internal/service"
)

func main() {
	force := flag.Bool("force", false, "allow seeding when APP_ENV=production")
	flag.Parse()
	if err := run(*force); err != nil {
		fmt.Fprintln(os.Stderr, "seed:", err)
		os.Exit(1)
	}
}

func run(force bool) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	if cfg.Env == "production" && !cfg.DemoMode && !force {
		return fmt.Errorf("refusing to wipe a production database that is not in demo mode (use -force)")
	}
	ctx := context.Background()
	database, err := db.Open(ctx, cfg.DatabaseURL, 4)
	if err != nil {
		return err
	}
	defer database.Close()
	if _, err := database.Migrate(ctx); err != nil {
		return err
	}
	start := time.Now()
	if err := seed.Reset(ctx, database); err != nil {
		return err
	}
	sum, err := seed.Run(ctx, service.New(database, cfg), time.Now())
	if err != nil {
		return err
	}
	slog.Info("seed complete", "duration", time.Since(start).Round(time.Millisecond).String(), "summary", fmt.Sprintf("%+v", sum))
	return nil
}
