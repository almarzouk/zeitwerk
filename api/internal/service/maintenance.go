package service

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// systemScope runs fn for every tenant with that tenant's RLS settings.
func (s *Service) forEachTenant(ctx context.Context, fn func(t store.Tenant, q *store.Queries) error) error {
	var tenants []store.Tenant
	err := s.DB.Tx(ctx, db.Scope{Bypass: true}, func(q *store.Queries, _ pgx.Tx) error {
		var err error
		tenants, err = q.ListTenants(ctx)
		return err
	})
	if err != nil {
		return err
	}
	for _, t := range tenants {
		err := s.DB.Tx(ctx, db.Scope{TenantID: t.ID}, func(q *store.Queries, _ pgx.Tx) error { return fn(t, q) })
		if err != nil {
			slog.ErrorContext(ctx, "maintenance failed", "tenant", t.Slug, "err", err)
		}
	}
	return nil
}

// AutoCloseOpenEntries ends entries left open longer than the tenant allows. The entry
// is closed after the regular daily time plus the statutory break, never in the
// future, and the employee is asked to check it and file a correction if needed.
func (s *Service) AutoCloseOpenEntries(ctx context.Context) (int, error) {
	closed := 0
	now := s.Now()
	err := s.forEachTenant(ctx, func(t store.Tenant, q *store.Queries) error {
		limit := time.Duration(max(t.AutoCloseAfterHours, 12)) * time.Hour
		open, err := q.ListOpenEntriesOlderThan(ctx, now.Add(-limit))
		if err != nil {
			return err
		}
		for _, e := range open {
			if err := q.LockEmployee(ctx, e.EmployeeID); err != nil {
				return err
			}
			end := e.StartedAt.Add(time.Duration(t.RegularDailyMinutes+t.BreakAfter6hMinutes) * time.Minute)
			if end.After(now) {
				end = now
			}
			if b, err := q.GetOpenBreak(ctx, e.ID); err == nil {
				bEnd := end
				if !bEnd.After(b.StartedAt) {
					bEnd = b.StartedAt.Add(time.Minute)
				}
				if _, err := q.CloseBreak(ctx, store.CloseBreakParams{ID: b.ID, EndedAt: &bEnd}); err != nil {
					return err
				}
				if bEnd.After(end) {
					end = bEnd
				}
			}
			if _, err := q.CloseEntry(ctx, store.CloseEntryParams{ID: e.ID, EndedAt: &end}); err != nil {
				return err
			}
			if err := s.recompute(ctx, q, t.ID, []uuid.UUID{e.EmployeeID}, types.DateOf(e.StartedAt), types.DateOf(end)); err != nil {
				return err
			}
			day := e.StartedAt.In(types.Berlin).Format("02.01.2006")
			if err := notifyEmployee(ctx, q, t.ID, e.EmployeeID, "time.auto_closed", "Buchung automatisch beendet",
				fmt.Sprintf("Ihre Buchung vom %s war noch offen und wurde automatisch beendet. Bitte prüfen und bei Bedarf eine Korrektur beantragen.", day),
				"/zeiten?tag="+types.DateOf(e.StartedAt).String()); err != nil {
				return err
			}
			if err := q.InsertAudit(ctx, store.InsertAuditParams{TenantID: nullUUID(t.ID), Action: "time.auto_closed", Entity: "time_entry", EntityID: e.ID.String(), Detail: []byte("{}")}); err != nil {
				return err
			}
			closed++
		}
		return nil
	})
	return closed, err
}

// RecomputeDay refreshes violations, daily bookings and balances for a day.
func (s *Service) RecomputeDay(ctx context.Context, day types.Date) error {
	return s.forEachTenant(ctx, func(t store.Tenant, q *store.Queries) error {
		emps, err := q.ListActiveEmployeesAll(ctx, day)
		if err != nil {
			return err
		}
		ids := make([]uuid.UUID, len(emps))
		for i, e := range emps {
			ids[i] = e.ID
		}
		return s.recompute(ctx, q, t.ID, ids, day, day)
	})
}

// ExpireCarryOver books the unused part of last year's carried-over leave as expired
// once its deadline (31 March by default, § 7 Abs. 3 BUrlG) has passed.
func (s *Service) ExpireCarryOver(ctx context.Context) (int, error) {
	n := 0
	today := types.DateOf(s.Now())
	err := s.forEachTenant(ctx, func(t store.Tenant, q *store.Queries) error {
		ens, err := q.ListExpiringCarryOvers(ctx, &today)
		if err != nil {
			return err
		}
		for _, en := range ens {
			used, err := q.VacationDaysUsedBefore(ctx, store.VacationDaysUsedBeforeParams{EmployeeID: en.EmployeeID, Year: int32(en.Year), UntilDay: *en.CarryOverExpires})
			if err != nil {
				return err
			}
			expired := max(0, en.DaysCarriedOver-used)
			if expired == en.DaysExpired {
				continue
			}
			if err := q.SetDaysExpired(ctx, store.SetDaysExpiredParams{ID: en.ID, DaysExpired: expired}); err != nil {
				return err
			}
			if expired > 0 {
				if err := notifyEmployee(ctx, q, t.ID, en.EmployeeID, "vacation.carry_over_expired", "Resturlaub verfallen",
					fmt.Sprintf("%.1f Tage Resturlaub aus dem Vorjahr sind verfallen.", expired), "/abwesenheiten"); err != nil {
					return err
				}
			}
			n++
		}
		return nil
	})
	return n, err
}

// RemindCarryOver tells employees in March how much carried-over leave is left.
func (s *Service) RemindCarryOver(ctx context.Context) error {
	year := types.DateOf(s.Now()).Year()
	return s.forEachTenant(ctx, func(t store.Tenant, q *store.Queries) error {
		ens, err := q.ListEntitlements(ctx, store.ListEntitlementsParams{Year: int16(year)})
		if err != nil {
			return err
		}
		for _, en := range ens {
			if en.DaysCarriedOver <= 0 || en.CarryOverExpires == nil {
				continue
			}
			used, err := q.VacationDaysUsedBefore(ctx, store.VacationDaysUsedBeforeParams{EmployeeID: en.EmployeeID, Year: int32(year), UntilDay: *en.CarryOverExpires})
			if err != nil {
				return err
			}
			if left := en.DaysCarriedOver - used; left > 0 {
				if err := notifyEmployee(ctx, q, t.ID, en.EmployeeID, "vacation.carry_over_reminder", "Resturlaub verfällt bald",
					fmt.Sprintf("Noch %.1f Tage Resturlaub aus dem Vorjahr verfallen am %s, wenn sie nicht genommen werden.", left, en.CarryOverExpires.Format("02.01.2006")),
					"/abwesenheiten/neu"); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// RemindMonthClosing asks employees to confirm last month.
func (s *Service) RemindMonthClosing(ctx context.Context) error {
	prev := types.DateOf(s.Now()).AddDate(0, -1, 0)
	y, m := prev.Year(), int(prev.Month())
	from := types.NewDate(y, time.Month(m), 1)
	to := from.AddDate(0, 1, -1)
	return s.forEachTenant(ctx, func(t store.Tenant, q *store.Queries) error {
		rows, err := q.ListClosings(ctx, store.ListClosingsParams{Year: int16(y), Month: int16(m), MonthStart: from, MonthEnd: types.DateOf(to)})
		if err != nil {
			return err
		}
		for _, r := range rows {
			if r.Status != "open" {
				continue
			}
			if err := notifyEmployee(ctx, q, t.ID, r.EmployeeID, "closing.reminder", "Monat bestätigen",
				fmt.Sprintf("Bitte prüfen und bestätigen Sie Ihre Zeiten für %02d/%d.", m, y), fmt.Sprintf("/monat?jahr=%d&monat=%d", y, m)); err != nil {
				return err
			}
		}
		return nil
	})
}

// Cleanup removes expired sessions, old jobs and old notifications.
func (s *Service) Cleanup(ctx context.Context) error {
	return s.DB.Tx(ctx, db.Scope{Bypass: true}, func(q *store.Queries, tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours'`); err != nil {
			return err
		}
		if err := q.DeleteExpiredRefreshTokens(ctx); err != nil {
			return err
		}
		if err := q.PurgeOldJobs(ctx); err != nil {
			return err
		}
		return q.DeleteOldNotifications(ctx)
	})
}

// RecomputeRange refreshes all employees of a tenant for a period (seeding, repairs).
func (s *Service) RecomputeRange(ctx context.Context, tenantID uuid.UUID, from, to types.Date) error {
	return s.DB.Tx(ctx, db.Scope{TenantID: tenantID}, func(q *store.Queries, _ pgx.Tx) error {
		emps, err := q.ListActiveEmployeesAll(ctx, from)
		if err != nil {
			return err
		}
		ids := make([]uuid.UUID, len(emps))
		for i, e := range emps {
			ids[i] = e.ID
		}
		return s.recompute(ctx, q, tenantID, ids, from, to)
	})
}
