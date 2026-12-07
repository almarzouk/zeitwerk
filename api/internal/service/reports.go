package service

import (
	"context"
	"sort"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/domain/accounts"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// RangeInput is a report period.
type RangeInput struct {
	From types.Date
	To   types.Date
}

func (r RangeInput) validate() error {
	if r.From.IsZero() || r.To.IsZero() || r.To.Before(r.From) || r.To.Sub(r.From.Time).Hours() > 24*370 {
		return apperr.Validation(map[string]string{"to": "Bitte einen Zeitraum von höchstens einem Jahr wählen."})
	}
	return nil
}

// AttendanceRow aggregates one employee's period.
type AttendanceRow struct {
	EmployeeID  uuid.UUID `json:"employeeId"`
	Name        string    `json:"name"`
	PersonnelNo string    `json:"personnelNo"`
	TeamName    string    `json:"teamName"`
	MonthTotals
}

// scopeEmployees loads the active employees the actor may report on.
func scopeEmployees(ctx context.Context, q *store.Queries, a Actor) ([]store.Employee, map[uuid.UUID]string, error) {
	rows, err := q.ListEmployees(ctx, store.ListEmployeesParams{TeamIds: a.TeamScope(), Lim: 5000})
	if err != nil {
		return nil, nil, err
	}
	teams := make(map[uuid.UUID]string, len(rows))
	out := make([]store.Employee, 0, len(rows))
	for _, r := range rows {
		e, err := q.GetEmployee(ctx, r.ID)
		if err != nil {
			return nil, nil, err
		}
		teams[e.ID] = r.TeamName
		out = append(out, e)
	}
	return out, teams, nil
}

func employeeIDs(emps []store.Employee) []uuid.UUID {
	ids := make([]uuid.UUID, len(emps))
	for i, e := range emps {
		ids[i] = e.ID
	}
	return ids
}

// ReportAttendance compares target and actual time per employee.
func (s *Service) ReportAttendance(ctx context.Context, a Actor, r RangeInput) ([]AttendanceRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	if err := r.validate(); err != nil {
		return nil, err
	}
	out := []AttendanceRow{}
	err := s.tx(ctx, a, func(q *store.Queries) error {
		emps, teams, err := scopeEmployees(ctx, q, a)
		if err != nil {
			return err
		}
		d, err := loadCalc(ctx, q, a.TenantID, employeeIDs(emps), r.From, r.To)
		if err != nil {
			return err
		}
		now := s.Now()
		for _, e := range emps {
			out = append(out, AttendanceRow{EmployeeID: e.ID, Name: e.LastName + ", " + e.FirstName, PersonnelNo: e.PersonnelNo, TeamName: teams[e.ID],
				MonthTotals: totals(d.days(e, r.From, r.To, now))})
		}
		return nil
	})
	return out, err
}

// AbsenceRateRow is the absence picture of one team.
type AbsenceRateRow struct {
	TeamName     string  `json:"teamName"`
	Employees    int     `json:"employees"`
	PresenceDays int     `json:"presenceDays"`
	SickDays     float64 `json:"sickDays"`
	VacationDays float64 `json:"vacationDays"`
	OtherDays    float64 `json:"otherDays"`
	SickRate     float64 `json:"sickRate"`
}

// ReportAbsenceRates aggregates sick, vacation and other absence days per team.
func (s *Service) ReportAbsenceRates(ctx context.Context, a Actor, r RangeInput) ([]AbsenceRateRow, error) {
	att, err := s.ReportAttendance(ctx, a, r)
	if err != nil {
		return nil, err
	}
	byTeam := map[string]*AbsenceRateRow{}
	for _, x := range att {
		name := x.TeamName
		if name == "" {
			name = "Ohne Team"
		}
		t, ok := byTeam[name]
		if !ok {
			t = &AbsenceRateRow{TeamName: name}
			byTeam[name] = t
		}
		t.Employees++
		t.PresenceDays += x.PresenceDays
		t.SickDays += x.SickDays
		t.VacationDays += x.VacationDays
		t.OtherDays += x.OtherAbsenceDays
	}
	out := make([]AbsenceRateRow, 0, len(byTeam))
	for _, t := range byTeam {
		if base := float64(t.PresenceDays) + t.SickDays; base > 0 {
			t.SickRate = float64(int(t.SickDays/base*1000+0.5)) / 10
		}
		out = append(out, *t)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].TeamName < out[j].TeamName })
	return out, nil
}

// ReportProjectHours sums project bookings per project.
func (s *Service) ReportProjectHours(ctx context.Context, a Actor, r RangeInput) ([]store.ReportProjectHoursRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	if err := r.validate(); err != nil {
		return nil, err
	}
	var out []store.ReportProjectHoursRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ReportProjectHours(ctx, store.ReportProjectHoursParams{FromDay: r.From, ToDay: r.To})
		return err
	})
	return out, err
}

// ViolationReport counts ArbZG findings by rule and lists them.
type ViolationReport struct {
	Counts []store.ReportViolationCountsRow `json:"counts"`
	Items  []store.ListViolationsRow        `json:"items"`
}

// ReportViolations summarises working-time-act findings in the period.
func (s *Service) ReportViolations(ctx context.Context, a Actor, r RangeInput) (ViolationReport, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return ViolationReport{}, err
	}
	if err := r.validate(); err != nil {
		return ViolationReport{}, err
	}
	var out ViolationReport
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if out.Counts, err = q.ReportViolationCounts(ctx, store.ReportViolationCountsParams{FromDay: r.From, ToDay: r.To, TeamIds: a.TeamScope()}); err != nil {
			return err
		}
		out.Items, err = q.ListViolations(ctx, store.ListViolationsParams{FromDay: r.From, ToDay: r.To, TeamIds: a.TeamScope()})
		return err
	})
	return out, err
}

// MinimumWageRow documents start, end and duration per working day (§ 17 MiLoG).
type MinimumWageRow struct {
	EmployeeID   uuid.UUID    `json:"employeeId"`
	Name         string       `json:"name"`
	PersonnelNo  string       `json:"personnelNo"`
	Days         []MinWageDay `json:"days"`
	TotalMinutes int          `json:"totalMinutes"`
}

// MinWageDay is one documented day.
type MinWageDay struct {
	Day     types.Date `json:"day"`
	Start   string     `json:"start"`
	End     string     `json:"end"`
	Minutes int        `json:"minutes"`
}

// ReportMinimumWage lists the daily records of employees with minimum-wage relevant contracts.
func (s *Service) ReportMinimumWage(ctx context.Context, a Actor, in MonthInput) ([]MinimumWageRow, error) {
	if err := a.Require(RoleHR); err != nil {
		return nil, err
	}
	if err := validMonth(in.Year, in.Month); err != nil {
		return nil, err
	}
	from, to := accounts.MonthRange(in.Year, in.Month)
	out := []MinimumWageRow{}
	err := s.tx(ctx, a, func(q *store.Queries) error {
		emps, _, err := scopeEmployees(ctx, q, a)
		if err != nil {
			return err
		}
		cs, err := q.ListContractsForEmployees(ctx, employeeIDs(emps))
		if err != nil {
			return err
		}
		relevant := map[uuid.UUID]bool{}
		for _, c := range cs {
			if c.MinimumWageRelevant && !c.ValidFrom.After(to) && (c.ValidTo == nil || !c.ValidTo.Before(from)) {
				relevant[c.EmployeeID] = true
			}
		}
		var sel []store.Employee
		for _, e := range emps {
			if relevant[e.ID] {
				sel = append(sel, e)
			}
		}
		d, err := loadCalc(ctx, q, a.TenantID, employeeIDs(sel), from, to)
		if err != nil {
			return err
		}
		for _, e := range sel {
			row := MinimumWageRow{EmployeeID: e.ID, Name: e.LastName + ", " + e.FirstName, PersonnelNo: e.PersonnelNo, Days: []MinWageDay{}}
			for _, day := range d.days(e, from, to, s.Now()) {
				if day.WorkedMinutes == 0 || day.FirstStart == nil || day.LastEnd == nil {
					continue
				}
				row.Days = append(row.Days, MinWageDay{Day: day.Day, Start: day.FirstStart.In(types.Berlin).Format("15:04"),
					End: day.LastEnd.In(types.Berlin).Format("15:04"), Minutes: day.WorkedMinutes})
				row.TotalMinutes += day.WorkedMinutes
			}
			out = append(out, row)
		}
		return nil
	})
	return out, err
}

// Dashboard is the role-specific start page.
type Dashboard struct {
	Role     string                        `json:"role"`
	Counts   *store.DashboardCountsRow     `json:"counts"`
	Today    *TodayStatus                  `json:"today"`
	Vacation *EntitlementView              `json:"vacation"`
	Payroll  []store.ListPayrollExportsRow `json:"payroll"`
	Periods  []store.LockedPeriodsRow      `json:"periods"`
}

// GetDashboard assembles the start page for the caller's role.
func (s *Service) GetDashboard(ctx context.Context, a Actor) (Dashboard, error) {
	out := Dashboard{Role: a.Role, Payroll: []store.ListPayrollExportsRow{}, Periods: []store.LockedPeriodsRow{}}
	if a.Is(RolePayroll, RoleHR) {
		err := s.tx(ctx, a, func(q *store.Queries) error {
			var err error
			if out.Payroll, err = q.ListPayrollExports(ctx); err != nil {
				return err
			}
			out.Periods, err = q.LockedPeriods(ctx)
			return err
		})
		if err != nil {
			return out, err
		}
	}
	if a.EmployeeID.Valid {
		t, err := s.Today(ctx, a)
		if err != nil {
			return out, err
		}
		out.Today = &t
		v, err := s.ListEntitlements(ctx, a, types.DateOf(s.Now()).Year(), a.EmployeeID)
		if err != nil {
			return out, err
		}
		if len(v) > 0 {
			out.Vacation = &v[0]
		}
	}
	if a.Is(RoleTeamLead, RoleHR) {
		err := s.tx(ctx, a, func(q *store.Queries) error {
			c, err := q.DashboardCounts(ctx, a.TeamScope())
			out.Counts = &c
			return err
		})
		if err != nil {
			return out, err
		}
	}
	return out, nil
}
