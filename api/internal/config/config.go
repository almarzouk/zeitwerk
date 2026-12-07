// Package config reads and validates the environment at start-up.
package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Config is the runtime configuration.
type Config struct {
	Env           string // development | production | test
	Addr          string
	DatabaseURL   string
	JWTSecret     []byte
	PublicURL     string // e.g. https://zeitwerk.example.com
	CookieSecure  bool
	DemoMode      bool // read-only demo users are blocked from writing
	RunWorker     bool
	DemoResetHour int // hour (Berlin) of the nightly demo reset, -1 disables
	DBMaxConns    int32
}

// Load reads the environment. It fails fast on missing or weak settings.
func Load() (Config, error) {
	c := Config{
		Env:         get("APP_ENV", "development"),
		Addr:        get("HTTP_ADDR", ":8080"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		JWTSecret:   []byte(os.Getenv("JWT_SECRET")),
		PublicURL:   strings.TrimRight(get("PUBLIC_URL", "http://localhost:3000"), "/"),
		DemoMode:    get("DEMO_MODE", "true") == "true",
		RunWorker:   get("RUN_WORKER", "true") == "true",
	}
	var errs []string
	if c.DatabaseURL == "" {
		errs = append(errs, "DATABASE_URL is required")
	}
	if len(c.JWTSecret) < 32 {
		errs = append(errs, "JWT_SECRET must be at least 32 bytes")
	}
	switch c.Env {
	case "development", "production", "test":
	default:
		errs = append(errs, "APP_ENV must be development, production or test")
	}
	c.CookieSecure = strings.HasPrefix(c.PublicURL, "https://")
	if c.Env == "production" && !c.CookieSecure {
		errs = append(errs, "PUBLIC_URL must use https in production")
	}
	h, err := strconv.Atoi(get("DEMO_RESET_HOUR", "3"))
	if err != nil || h < -1 || h > 23 {
		errs = append(errs, "DEMO_RESET_HOUR must be -1..23")
	}
	c.DemoResetHour = h
	n, err := strconv.Atoi(get("DB_MAX_CONNS", "8"))
	if err != nil || n < 1 || n > 200 {
		errs = append(errs, "DB_MAX_CONNS must be 1..200")
	}
	c.DBMaxConns = int32(n) //nolint:gosec // bounded to 1..200 above
	if len(errs) > 0 {
		return c, fmt.Errorf("invalid configuration: %s", strings.Join(errs, "; "))
	}
	return c, nil
}

func get(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
