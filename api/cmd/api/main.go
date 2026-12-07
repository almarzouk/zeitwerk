// Command api serves the ZeitWerk REST API and runs the background worker.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/config"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/handler"
	"github.com/almarzouk/zeitwerk/api/internal/seed"
	"github.com/almarzouk/zeitwerk/api/internal/service"
	"github.com/almarzouk/zeitwerk/api/internal/worker"
)

func main() {
	// "api healthcheck" lets the container check itself without a shell or curl.
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		os.Exit(healthcheck())
	}
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})))
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	database, err := db.Open(ctx, cfg.DatabaseURL, cfg.DBMaxConns)
	if err != nil {
		return err
	}
	defer database.Close()
	if _, err := database.Migrate(ctx); err != nil {
		return err
	}
	svc := service.New(database, cfg)

	if cfg.RunWorker {
		w := &worker.Worker{S: svc, ResetHour: cfg.DemoResetHour}
		if cfg.DemoMode {
			w.DemoReset = func(ctx context.Context) error {
				if err := seed.Reset(ctx, database); err != nil {
					return err
				}
				sum, err := seed.Run(ctx, svc, time.Now())
				slog.Info("demo data reset", "summary", sum)
				return err
			}
		}
		go w.Run(ctx)
	}

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           handler.New(svc, cfg).Router(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}
	errc := make(chan error, 1)
	go func() {
		slog.Info("listening", "addr", cfg.Addr, "env", cfg.Env, "demo", cfg.DemoMode)
		errc <- srv.ListenAndServe()
	}()
	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return srv.Shutdown(shutdown)
}

func healthcheck() int {
	addr := os.Getenv("HTTP_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	if addr[0] == ':' {
		addr = "127.0.0.1" + addr
	}
	c := http.Client{Timeout: 3 * time.Second}
	res, err := c.Get("http://" + addr + "/api/health") //nolint:gosec,noctx // fixed local address

	if err != nil {
		return 1
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}
