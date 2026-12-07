package service

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/domain/accounts"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// ListAccounts lists balances (lead: team, HR: all).
func (s *Service) ListAccounts(ctx context.Context, a Actor) ([]store.ListAccountsRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListAccountsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListAccounts(ctx, a.TeamScope())
		return err
	})
	return out, err
}

// AccountDetail is a balance with recent bookings and model caps.
type AccountDetail struct {
	EmployeeID      uuid.UUID                  `json:"employeeId"`
	BalanceMinutes  int32                      `json:"balanceMinutes"`
	CalculatedUntil *types.Date                `json:"calculatedUntil"`
	OvertimeCap     int32                      `json:"overtimeCapMinutes"`
	UndertimeCap    int32                      `json:"undertimeCapMinutes"`
	Bookings        []store.TimeAccountBooking `json:"bookings"`
	Months          []MonthBalance             `json:"months"`
}

// MonthBalance aggregates bookings per month.
type MonthBalance struct {
	Month         string `json:"month"`
	TargetMinutes int    `json:"targetMinutes"`
	ActualMinutes int    `json:"actualMinutes"`
	DeltaMinutes  int    `json:"deltaMinutes"`
	ManualMinutes int    `json:"manualMinutes"`
}

// GetAccount returns an employee's account.
func (s *Service) GetAccount(ctx context.Context, a Actor, emp uuid.UUID) (AccountDetail, error) {
	out := AccountDetail{EmployeeID: emp}
	err := s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := s.canSeeEmployee(ctx, q, a, emp); err != nil {
			return err
		}
		if acc, err := q.GetAccount(ctx, emp); err == nil {
			out.BalanceMinutes, out.CalculatedUntil = acc.BalanceMinutes, acc.CalculatedUntil
		}
		cs, err := q.ListContracts(ctx, emp)
		if err != nil {
			return err
		}
		if len(cs) > 0 {
			if m, err := q.GetWorkTimeModel(ctx, cs[0].WorkTimeModelID); err == nil {
				out.OvertimeCap, out.UndertimeCap = m.OvertimeCapMinutes, m.UndertimeCapMinutes
			}
		}
		today := types.DateOf(s.Now())
		all, err := q.ListBookings(ctx, store.ListBookingsParams{EmployeeID: emp, FromDay: today.AddDays(-400), ToDay: today})
		if err != nil {
			return err
		}
		months := map[string]*MonthBalance{}
		var order []string
		for _, b := range all {
			key := b.Day.Format("2006-01")
			m, ok := months[key]
			if !ok {
				m = &MonthBalance{Month: key}
				months[key] = m
				order = append(order, key)
			}
			if b.Kind == "daily" {
				m.TargetMinutes += int(b.TargetMinutes)
				m.ActualMinutes += int(b.ActualMinutes)
				m.DeltaMinutes += int(b.Minutes)
			} else {
				m.ManualMinutes += int(b.Minutes)
			}
		}
		for _, k := range order {
			out.Months = append(out.Months, *months[k])
		}
		if out.Months == nil {
			out.Months = []MonthBalance{}
		}
		out.Bookings = []store.TimeAccountBooking{}
		for _, b := range all {
			if b.Kind != "daily" || b.Day.After(today.AddDays(-45)) {
				out.Bookings = append(out.Bookings, b)
			}
		}
		return nil
	})
	return out, err
}

// BookingInput is a manual account booking.
type BookingInput struct {
	Day     types.Date `json:"day"`
	Kind    string     `json:"kind"` // manual | payout | carry_over
	Minutes int32      `json:"minutes"`
	Note    string     `json:"note"`
}

// AddBooking adds a documented manual booking (HR).
func (s *Service) AddBooking(ctx context.Context, a Actor, emp uuid.UUID, in BookingInput) (store.TimeAccountBooking, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.TimeAccountBooking{}, err
	}
	v := apperr.V{}
	v.Check(in.Kind != "manual" && in.Kind != "payout" && in.Kind != "carry_over", "kind", "Unbekannte Buchungsart.")
	v.Check(in.Minutes == 0 || in.Minutes > 100*60 || in.Minutes < -100*60, "minutes", "Zwischen -6000 und 6000 Minuten, nicht 0.")
	v.Check(len(clean(in.Note)) < 5, "note", "Manuelle Buchungen müssen begründet werden.")
	v.Check(in.Day.IsZero(), "day", "Bitte ein Datum angeben.")
	if err := v.Err(); err != nil {
		return store.TimeAccountBooking{}, err
	}
	var out store.TimeAccountBooking
	err := s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := q.GetEmployee(ctx, emp); err != nil {
			return err
		}
		if locked, err := monthLocked(ctx, q, emp, in.Day); err != nil {
			return err
		} else if locked {
			return apperr.Conflict("time.month_locked", "Der Monat ist abgeschlossen.")
		}
		var err error
		out, err = q.InsertBooking(ctx, store.InsertBookingParams{TenantID: a.TenantID, EmployeeID: emp, Day: in.Day, Kind: in.Kind, Minutes: in.Minutes,
			Note: clean(in.Note), CreatedBy: nullUUID(a.UserID)})
		if err != nil {
			return err
		}
		bal, err := q.SumBookings(ctx, emp)
		if err != nil {
			return err
		}
		acc, _ := q.GetAccount(ctx, emp)
		if err := q.UpsertAccount(ctx, store.UpsertAccountParams{EmployeeID: emp, TenantID: a.TenantID, BalanceMinutes: bal, CalculatedUntil: acc.CalculatedUntil}); err != nil {
			return err
		}
		return audit(ctx, q, a, "account.booking", "employee", emp, map[string]any{"minutes": in.Minutes, "kind": in.Kind, "note": in.Note})
	})
	return out, err
}

// RecalculateInput selects a month.
type RecalculateInput struct {
	Year  int `json:"year"`
	Month int `json:"month"`
}

// Recalculate recomputes all accounts for a month (HR).
func (s *Service) Recalculate(ctx context.Context, a Actor, in RecalculateInput) (int, error) {
	if err := a.Require(RoleHR); err != nil {
		return 0, err
	}
	if in.Month < 1 || in.Month > 12 || in.Year < 2000 {
		return 0, apperr.Validation(map[string]string{"month": "Ungültiger Monat."})
	}
	from, to := accounts.MonthRange(in.Year, in.Month)
	n := 0
	err := s.tx(ctx, a, func(q *store.Queries) error {
		emps, err := q.ListActiveEmployeesAll(ctx, from)
		if err != nil {
			return err
		}
		ids := make([]uuid.UUID, 0, len(emps))
		for _, e := range emps {
			ids = append(ids, e.ID)
		}
		n = len(ids)
		if err := s.recompute(ctx, q, a.TenantID, ids, from, to); err != nil {
			return err
		}
		return audit(ctx, q, a, "account.recalculated", "tenant", a.TenantID, map[string]any{"year": in.Year, "month": in.Month})
	})
	return n, err
}

// ---------------------------------------------------------------- month closing

// MonthView is one employee's month for the closing screen.
type MonthView struct {
	Year       int                `json:"year"`
	Month      int                `json:"month"`
	Closing    store.MonthClosing `json:"closing"`
	Days       []DaySummary       `json:"days"`
	Totals     MonthTotals        `json:"totals"`
	CanConfirm bool               `json:"canConfirm"`
	Blockers   []string           `json:"blockers"`
}

// MonthTotals sums a month.
type MonthTotals struct {
	TargetMinutes    int     `json:"targetMinutes"`
	ActualMinutes    int     `json:"actualMinutes"`
	WorkedMinutes    int     `json:"workedMinutes"`
	DeltaMinutes     int     `json:"deltaMinutes"`
	NightMinutes     int     `json:"nightMinutes"`
	SundayMinutes    int     `json:"sundayMinutes"`
	HolidayMinutes   int     `json:"holidayMinutes"`
	VacationDays     float64 `json:"vacationDays"`
	SickDays         float64 `json:"sickDays"`
	OtherAbsenceDays float64 `json:"otherAbsenceDays"`
	Violations       int     `json:"violations"`
	PresenceDays     int     `json:"presenceDays"`
}

func totals(days []DaySummary) MonthTotals {
	var t MonthTotals
	for _, d := range days {
		t.TargetMinutes += d.TargetMinutes
		t.ActualMinutes += d.ActualMinutes
		t.WorkedMinutes += d.WorkedMinutes
		t.DeltaMinutes += d.DeltaMinutes
		t.NightMinutes += d.NightMinutes
		t.SundayMinutes += d.SundayMinutes
		t.HolidayMinutes += d.HolidayMinutes
		for _, f := range d.Findings {
			if f.Severity == "violation" {
				t.Violations++
			}
		}
		if d.WorkedMinutes > 0 {
			t.PresenceDays++
		}
		switch d.AbsenceCode {
		case "":
		case "URL":
			t.VacationDays += d.AbsenceDays
		case "KRK", "KKK":
			t.SickDays += d.AbsenceDays
		default:
			t.OtherAbsenceDays += d.AbsenceDays
		}
	}
	return t
}

func validMonth(year, month int) error {
	if month < 1 || month > 12 || year < 2000 || year > 2100 {
		return apperr.Validation(map[string]string{"month": "Ungültiger Monat."})
	}
	return nil
}

// GetMonth returns an employee's month with closing state.
func (s *Service) GetMonth(ctx context.Context, a Actor, emp uuid.NullUUID, year, month int) (MonthView, error) {
	if err := validMonth(year, month); err != nil {
		return MonthView{}, err
	}
	id, err := s.resolveEmployee(a, emp)
	if err != nil {
		return MonthView{}, err
	}
	out := MonthView{Year: year, Month: month, Blockers: []string{}}
	from, to := accounts.MonthRange(year, month)
	err = s.tx(ctx, a, func(q *store.Queries) error {
		e, err := s.canSeeEmployee(ctx, q, a, id)
		if err != nil {
			return err
		}
		d, err := loadCalc(ctx, q, a.TenantID, []uuid.UUID{id}, from, to)
		if err != nil {
			return err
		}
		out.Days = d.days(e, from, to, s.Now())
		out.Totals = totals(out.Days)
		c, err := q.GetClosingFor(ctx, store.GetClosingForParams{EmployeeID: id, Year: int16(year), Month: int16(month)})
		if err != nil {
			c = store.MonthClosing{EmployeeID: id, Year: int16(year), Month: int16(month), Status: "open"}
		}
		out.Closing = c
		today := types.DateOf(s.Now())
		if !to.Before(today) {
			out.Blockers = append(out.Blockers, "month_not_over")
		}
		for _, day := range out.Days {
			if day.Open {
				out.Blockers = append(out.Blockers, "open_entry")
				break
			}
		}
		out.CanConfirm = c.Status == "open" && len(out.Blockers) == 0 && a.EmployeeID.Valid && a.EmployeeID.UUID == id
		return nil
	})
	return out, err
}

// MonthInput selects a month.
type MonthInput struct {
	Year  int `json:"year"`
	Month int `json:"month"`
}

// ConfirmMonth: the employee confirms their own month.
func (s *Service) ConfirmMonth(ctx context.Context, a Actor, in MonthInput) (store.MonthClosing, error) {
	view, err := s.GetMonth(ctx, a, uuid.NullUUID{}, in.Year, in.Month)
	if err != nil {
		return store.MonthClosing{}, err
	}
	if view.Closing.Status != "open" {
		return store.MonthClosing{}, apperr.Conflict("closing.state", "Der Monat wurde bereits bestätigt.")
	}
	if len(view.Blockers) > 0 {
		return store.MonthClosing{}, apperr.Conflict("closing.blocked", "Der Monat kann noch nicht bestätigt werden.").With("blockers", view.Blockers)
	}
	var out store.MonthClosing
	err = s.tx(ctx, a, func(q *store.Queries) error {
		c, err := q.EnsureClosing(ctx, store.EnsureClosingParams{TenantID: a.TenantID, EmployeeID: a.EmployeeID.UUID, Year: int16(in.Year), Month: int16(in.Month)})
		if err != nil {
			return err
		}
		now := s.Now()
		out, err = q.UpdateClosing(ctx, store.UpdateClosingParams{ID: c.ID, Status: "confirmed", TargetMinutes: int32(view.Totals.TargetMinutes),
			ActualMinutes: int32(view.Totals.ActualMinutes), ConfirmedAt: &now, ReopenCount: c.ReopenCount})
		if err != nil {
			return err
		}
		if err := audit(ctx, q, a, "closing.confirmed", "month_closing", c.ID, map[string]any{"year": in.Year, "month": in.Month}); err != nil {
			return err
		}
		return notifyLeads(ctx, q, a.TenantID, a.EmployeeID.UUID, "closing.confirmed", "Monat bestätigt",
			fmt.Sprintf("Ein Monatsnachweis %02d/%d wartet auf Freigabe.", in.Month, in.Year), "/abschluss")
	})
	return out, err
}

func (s *Service) closingTransition(ctx context.Context, a Actor, id uuid.UUID, from []string, to string, action string) (store.MonthClosing, error) {
	var out store.MonthClosing
	err := s.tx(ctx, a, func(q *store.Queries) error {
		c, err := q.GetClosing(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Monatsabschluss")
		}
		if to == "approved" {
			if _, err := s.canManageEmployee(ctx, q, a, c.EmployeeID); err != nil {
				return err
			}
		} else if err := a.Require(RoleHR); err != nil {
			return err
		}
		ok := false
		for _, f := range from {
			ok = ok || c.Status == f
		}
		if !ok {
			return apperr.Conflict("closing.state", "Dieser Schritt ist im aktuellen Status nicht möglich.")
		}
		now := s.Now()
		p := store.UpdateClosingParams{ID: id, Status: to, TargetMinutes: c.TargetMinutes, ActualMinutes: c.ActualMinutes, ConfirmedAt: c.ConfirmedAt,
			ApprovedBy: c.ApprovedBy, ApprovedAt: c.ApprovedAt, LockedBy: c.LockedBy, LockedAt: c.LockedAt, ReopenCount: c.ReopenCount}
		switch to {
		case "approved":
			p.ApprovedBy, p.ApprovedAt = nullUUID(a.UserID), &now
		case "locked":
			from, toDay := accounts.MonthRange(int(c.Year), int(c.Month))
			if err := s.recompute(ctx, q, a.TenantID, []uuid.UUID{c.EmployeeID}, from, toDay); err != nil {
				return err
			}
			if p.ApprovedAt == nil {
				p.ApprovedBy, p.ApprovedAt = nullUUID(a.UserID), &now
			}
			p.LockedBy, p.LockedAt = nullUUID(a.UserID), &now
		case "open":
			p.ConfirmedAt, p.ApprovedAt, p.ApprovedBy, p.LockedAt, p.LockedBy = nil, nil, uuid.NullUUID{}, nil, uuid.NullUUID{}
			p.ReopenCount++
		}
		out, err = q.UpdateClosing(ctx, p)
		if err != nil {
			return err
		}
		if err := audit(ctx, q, a, action, "month_closing", id, map[string]any{"from": c.Status, "to": to}); err != nil {
			return err
		}
		if to == "open" {
			return notifyEmployee(ctx, q, a.TenantID, c.EmployeeID, "closing.reopened", "Monat wieder geöffnet",
				fmt.Sprintf("Ihr Monat %02d/%d wurde zur Korrektur wieder geöffnet.", c.Month, c.Year), "/monat")
		}
		return nil
	})
	return out, err
}

// ApproveClosing: lead or HR approves a confirmed month.
func (s *Service) ApproveClosing(ctx context.Context, a Actor, id uuid.UUID) (store.MonthClosing, error) {
	return s.closingTransition(ctx, a, id, []string{"confirmed"}, "approved", "closing.approved")
}

// LockClosing: HR locks an approved (or confirmed) month.
func (s *Service) LockClosing(ctx context.Context, a Actor, id uuid.UUID) (store.MonthClosing, error) {
	return s.closingTransition(ctx, a, id, []string{"approved", "confirmed"}, "locked", "closing.locked")
}

// ReopenClosing: HR reopens a month; this is logged.
func (s *Service) ReopenClosing(ctx context.Context, a Actor, id uuid.UUID) (store.MonthClosing, error) {
	return s.closingTransition(ctx, a, id, []string{"locked", "approved", "confirmed"}, "open", "closing.reopened")
}

// LockAll locks every approved closing of a month (HR).
func (s *Service) LockAll(ctx context.Context, a Actor, in MonthInput) (int, error) {
	if err := a.Require(RoleHR); err != nil {
		return 0, err
	}
	if err := validMonth(in.Year, in.Month); err != nil {
		return 0, err
	}
	list, err := s.ListClosings(ctx, a, in.Year, in.Month)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, c := range list {
		if c.Status == "approved" && c.ClosingID.Valid {
			if _, err := s.LockClosing(ctx, a, c.ClosingID.UUID); err != nil {
				return n, err
			}
			n++
		}
	}
	return n, nil
}

// ListClosings is the closing overview for a month.
func (s *Service) ListClosings(ctx context.Context, a Actor, year, month int) ([]store.ListClosingsRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	if err := validMonth(year, month); err != nil {
		return nil, err
	}
	from, to := accounts.MonthRange(year, month)
	var out []store.ListClosingsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListClosings(ctx, store.ListClosingsParams{Year: int16(year), Month: int16(month), MonthStart: from, MonthEnd: to, TeamIds: a.TeamScope()})
		return err
	})
	return out, err
}

// GetClosing returns one closing with its month view.
func (s *Service) GetClosing(ctx context.Context, a Actor, id uuid.UUID) (MonthView, error) {
	var c store.MonthClosing
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		c, err = q.GetClosing(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Monatsabschluss")
		}
		return nil
	})
	if err != nil {
		return MonthView{}, err
	}
	return s.GetMonth(ctx, a, nullUUID(c.EmployeeID), int(c.Year), int(c.Month))
}

var _ = time.Second
