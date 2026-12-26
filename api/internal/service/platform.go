package service

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/auth"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/store"
)

// Plans and their seat limits (active employees). 0 means unlimited.
var planSeats = map[string]int32{"starter": 15, "business": 75, "enterprise": 0}

// PlatformTenant is one company as the platform admin sees it.
type PlatformTenant struct {
	store.PlatformTenantsRow
	SeatLimit int32 `json:"seatLimit"`
	OverLimit bool  `json:"overLimit"`
}

// PlatformDay is the number of time entries of one day across all companies.
type PlatformDay struct {
	Day     string `json:"day"`
	Entries int32  `json:"entries"`
}

// PlatformStats summarises the whole service.
type PlatformStats struct {
	store.PlatformCountsRow
	Plans    map[string]int32 `json:"plans"`
	PerDay   []PlatformDay    `json:"perDay"`
	Version  string           `json:"version"`
	Database string           `json:"database"`
}

// PlatformTenantInput changes plan and suspension of a company.
type PlatformTenantInput struct {
	Plan      string `json:"plan"`
	Suspended bool   `json:"suspended"`
	Reason    string `json:"reason"`
}

func (a Actor) requirePlatform() error {
	if a.Role != RolePlatform {
		return apperr.Forbidden("Nur für die Plattform-Administration.")
	}
	return nil
}

// platformTx runs across all companies. Callers must check requirePlatform first.
func (s *Service) platformTx(ctx context.Context, a Actor, fn func(q *store.Queries) error) error {
	return s.DB.Tx(ctx, db.Scope{Bypass: true, UserID: a.UserID}, func(q *store.Queries, _ pgx.Tx) error { return fn(q) })
}

// PlatformTenants lists every company with usage figures.
func (s *Service) PlatformTenants(ctx context.Context, a Actor) ([]PlatformTenant, error) {
	if err := a.requirePlatform(); err != nil {
		return nil, err
	}
	out := []PlatformTenant{}
	err := s.platformTx(ctx, a, func(q *store.Queries) error {
		rows, err := q.PlatformTenants(ctx)
		for _, r := range rows {
			lim := planSeats[r.Plan]
			out = append(out, PlatformTenant{PlatformTenantsRow: r, SeatLimit: lim, OverLimit: lim > 0 && r.ActiveEmployees > lim})
		}
		return err
	})
	return out, err
}

// PlatformStats returns counts across all companies and the entries of the last days.
func (s *Service) PlatformStats(ctx context.Context, a Actor, version string, lastDays int) (PlatformStats, error) {
	if err := a.requirePlatform(); err != nil {
		return PlatformStats{}, err
	}
	st := PlatformStats{Plans: map[string]int32{"starter": 0, "business": 0, "enterprise": 0}, PerDay: []PlatformDay{}, Version: version, Database: "PostgreSQL 16"}
	err := s.platformTx(ctx, a, func(q *store.Queries) error {
		var err error
		if st.PlatformCountsRow, err = q.PlatformCounts(ctx); err != nil {
			return err
		}
		ts, err := q.PlatformTenants(ctx)
		if err != nil {
			return err
		}
		for _, t := range ts {
			st.Plans[t.Plan]++
		}
		days, err := q.PlatformEntriesPerDay(ctx, int32(lastDays)) //nolint:gosec // bounded by the route
		for _, d := range days {
			st.PerDay = append(st.PerDay, PlatformDay{Day: d.Day.Format(time.DateOnly), Entries: d.Entries})
		}
		return err
	})
	return st, err
}

// UpdatePlatformTenant sets the plan and suspends or reactivates a company.
// Suspended companies cannot sign in; open sessions end at the next refresh.
func (s *Service) UpdatePlatformTenant(ctx context.Context, a Actor, id uuid.UUID, in PlatformTenantInput) (store.Tenant, error) {
	if err := a.requirePlatform(); err != nil {
		return store.Tenant{}, err
	}
	in.Reason = strings.TrimSpace(in.Reason)
	v := apperr.V{}
	_, ok := planSeats[in.Plan]
	v.Check(!ok, "plan", "Bitte einen gültigen Tarif wählen.")
	v.Check(in.Suspended && in.Reason == "", "reason", "Bitte einen Grund für die Sperre angeben.")
	v.Check(len(in.Reason) > 300, "reason", "Höchstens 300 Zeichen.")
	if err := v.Err(); err != nil {
		return store.Tenant{}, err
	}
	var out store.Tenant
	err := s.platformTx(ctx, a, func(q *store.Queries) error {
		before, err := q.GetTenant(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Betrieb")
		}
		out, err = q.UpdateTenantPlatform(ctx, store.UpdateTenantPlatformParams{ID: id, Plan: in.Plan, Suspended: in.Suspended, Reason: in.Reason})
		if err != nil {
			return err
		}
		scoped := a
		scoped.TenantID = id
		return audit(ctx, q, scoped, "platform.tenant_updated", "tenant", id, map[string]any{
			"plan": in.Plan, "previousPlan": before.Plan, "suspended": in.Suspended, "wasSuspended": before.SuspendedAt != nil, "reason": in.Reason,
		})
	})
	return out, err
}

// EnsurePlatformAdmin creates a private platform admin or resets its password.
// It returns the new password; it is meant for the operator's command line.
func (s *Service) EnsurePlatformAdmin(ctx context.Context, email, name string) (string, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if !strings.Contains(email, "@") {
		return "", apperr.BadRequest("platform.email", "Bitte eine E-Mail-Adresse angeben.")
	}
	pw, err := auth.RandomPassword()
	if err != nil {
		return "", err
	}
	hash, err := auth.HashPassword(pw)
	if err != nil {
		return "", err
	}
	err = s.DB.Tx(ctx, db.Scope{Bypass: true}, func(q *store.Queries, _ pgx.Tx) error {
		u, err := q.GetUserByEmail(ctx, email)
		if err == nil {
			if u.IsDemo {
				return apperr.BadRequest("platform.demo", "Demo-Konten können nicht verwendet werden.")
			}
			return q.PromotePlatformAdmin(ctx, store.PromotePlatformAdminParams{ID: u.ID, PasswordHash: hash})
		}
		if !db.IsNotFound(err) {
			return err
		}
		_, err = q.CreatePlatformAdmin(ctx, store.CreatePlatformAdminParams{Email: email, PasswordHash: hash, DisplayName: name, Locale: "de"})
		return err
	})
	return pw, err
}
