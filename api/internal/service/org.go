package service

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/auth"
	"github.com/almarzouk/zeitwerk/api/internal/domain/holidays"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

func validState(code string) bool { _, ok := holidays.States[code]; return ok }

func clean(s string) string { return strings.TrimSpace(s) }

// ---------------------------------------------------------------- tenant

// TenantInput edits the tenant and its rules.
type TenantInput struct {
	Name                string `json:"name"`
	Industry            string `json:"industry"`
	Street              string `json:"street"`
	Zip                 string `json:"zip"`
	City                string `json:"city"`
	StateCode           string `json:"stateCode"`
	MaxDailyMinutes     int32  `json:"maxDailyMinutes"`
	RegularDailyMinutes int32  `json:"regularDailyMinutes"`
	MinRestMinutes      int32  `json:"minRestMinutes"`
	BreakAfter6hMinutes int32  `json:"breakAfter6hMinutes"`
	BreakAfter9hMinutes int32  `json:"breakAfter9hMinutes"`
	GeoCaptureEnabled   bool   `json:"geoCaptureEnabled"`
	AutoCloseAfterHours int32  `json:"autoCloseAfterHours"`
	RetentionMonths     int32  `json:"retentionMonths"`
}

// GetTenant returns the current tenant.
func (s *Service) GetTenant(ctx context.Context, a Actor) (store.Tenant, error) {
	var t store.Tenant
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		t, err = q.GetTenant(ctx, a.TenantID)
		return err
	})
	return t, err
}

// UpdateTenant changes master data and rule settings. Statutory minimums cannot be undercut.
func (s *Service) UpdateTenant(ctx context.Context, a Actor, in TenantInput) (store.Tenant, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return store.Tenant{}, err
	}
	v := apperr.V{}
	v.Check(len(clean(in.Name)) < 2, "name", "Bitte einen Namen angeben.")
	v.Check(!validState(in.StateCode), "stateCode", "Unbekanntes Bundesland.")
	v.Check(in.MaxDailyMinutes < 60 || in.MaxDailyMinutes > 600, "maxDailyMinutes", "Höchstens 600 Minuten (10 Stunden, §3 ArbZG).")
	v.Check(in.RegularDailyMinutes < 60 || in.RegularDailyMinutes > in.MaxDailyMinutes, "regularDailyMinutes", "Muss zwischen 60 und der Höchstarbeitszeit liegen.")
	v.Check(in.MinRestMinutes < 660 || in.MinRestMinutes > 1440, "minRestMinutes", "Mindestens 660 Minuten (11 Stunden, §5 ArbZG).")
	v.Check(in.BreakAfter6hMinutes < 30 || in.BreakAfter6hMinutes > 120, "breakAfter6hMinutes", "Mindestens 30 Minuten (§4 ArbZG).")
	v.Check(in.BreakAfter9hMinutes < 45 || in.BreakAfter9hMinutes > 180, "breakAfter9hMinutes", "Mindestens 45 Minuten (§4 ArbZG).")
	v.Check(in.AutoCloseAfterHours < 10 || in.AutoCloseAfterHours > 24, "autoCloseAfterHours", "Zwischen 10 und 24 Stunden.")
	v.Check(in.RetentionMonths < 24 || in.RetentionMonths > 120, "retentionMonths", "Mindestens 24 Monate (§16 ArbZG).")
	if err := v.Err(); err != nil {
		return store.Tenant{}, err
	}
	var t store.Tenant
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		t, err = q.UpdateTenant(ctx, store.UpdateTenantParams{
			ID: a.TenantID, Name: clean(in.Name), Industry: clean(in.Industry), Street: clean(in.Street), Zip: clean(in.Zip),
			City: clean(in.City), StateCode: in.StateCode, MaxDailyMinutes: in.MaxDailyMinutes, RegularDailyMinutes: in.RegularDailyMinutes,
			MinRestMinutes: in.MinRestMinutes, BreakAfter6hMinutes: in.BreakAfter6hMinutes, BreakAfter9hMinutes: in.BreakAfter9hMinutes,
			GeoCaptureEnabled: in.GeoCaptureEnabled, AutoCloseAfterHours: in.AutoCloseAfterHours, RetentionMonths: in.RetentionMonths,
		})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "tenant.updated", "tenant", a.TenantID, map[string]any{"rules": in})
	})
	return t, err
}

// ListRoles returns the role catalogue.
func (s *Service) ListRoles(ctx context.Context, a Actor) ([]store.Role, error) {
	var out []store.Role
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListRoles(ctx)
		return err
	})
	return out, err
}

// ---------------------------------------------------------------- locations

// LocationInput creates or edits a location.
type LocationInput struct {
	Name      string `json:"name"`
	Street    string `json:"street"`
	Zip       string `json:"zip"`
	City      string `json:"city"`
	StateCode string `json:"stateCode"`
	Active    *bool  `json:"active,omitempty"`
}

func (in LocationInput) validate() error {
	v := apperr.V{}
	v.Check(len(clean(in.Name)) < 2, "name", "Bitte einen Namen angeben.")
	v.Check(!validState(in.StateCode), "stateCode", "Unbekanntes Bundesland.")
	v.Check(in.Zip != "" && len(clean(in.Zip)) != 5, "zip", "Postleitzahl hat 5 Ziffern.")
	return v.Err()
}

// ListLocations is readable by every role except payroll.
func (s *Service) ListLocations(ctx context.Context, a Actor) ([]store.ListLocationsRow, error) {
	if err := a.Require(RoleEmployee, RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListLocationsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListLocations(ctx)
		return err
	})
	return out, err
}

// GetLocation returns one location.
func (s *Service) GetLocation(ctx context.Context, a Actor, id uuid.UUID) (store.Location, error) {
	if err := a.Require(RoleEmployee, RoleTeamLead, RoleHR); err != nil {
		return store.Location{}, err
	}
	var out store.Location
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.GetLocation(ctx, id)
		return err
	})
	return out, err
}

// calendarFor returns (and creates on demand) the holiday calendar of a state, filled for this and next year.
func (s *Service) calendarFor(ctx context.Context, q *store.Queries, tenant uuid.UUID, state string) (uuid.UUID, error) {
	cal, err := q.CreateHolidayCalendar(ctx, store.CreateHolidayCalendarParams{TenantID: tenant, Name: "Feiertage " + holidays.States[state], StateCode: state})
	if err != nil {
		return uuid.Nil, err
	}
	y := s.Now().In(types.Berlin).Year()
	for _, year := range []int{y - 1, y, y + 1} {
		for _, h := range holidays.ForState(state, year) {
			if _, err := q.UpsertHoliday(ctx, store.UpsertHolidayParams{TenantID: tenant, CalendarID: cal.ID, Day: h.Day, Name: h.Name}); err != nil {
				return uuid.Nil, err
			}
		}
	}
	return cal.ID, nil
}

// CreateLocation adds a location and links the state's holiday calendar.
func (s *Service) CreateLocation(ctx context.Context, a Actor, in LocationInput) (store.Location, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return store.Location{}, err
	}
	if err := in.validate(); err != nil {
		return store.Location{}, err
	}
	var out store.Location
	err := s.tx(ctx, a, func(q *store.Queries) error {
		cal, err := s.calendarFor(ctx, q, a.TenantID, in.StateCode)
		if err != nil {
			return err
		}
		out, err = q.CreateLocation(ctx, store.CreateLocationParams{TenantID: a.TenantID, Name: clean(in.Name), Street: clean(in.Street),
			Zip: clean(in.Zip), City: clean(in.City), StateCode: in.StateCode, CalendarID: nullUUID(cal)})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "location.created", "location", out.ID, nil)
	})
	return out, err
}

// UpdateLocation edits a location; deactivating keeps history.
func (s *Service) UpdateLocation(ctx context.Context, a Actor, id uuid.UUID, in LocationInput) (store.Location, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return store.Location{}, err
	}
	if err := in.validate(); err != nil {
		return store.Location{}, err
	}
	var out store.Location
	err := s.tx(ctx, a, func(q *store.Queries) error {
		cur, err := q.GetLocation(ctx, id)
		if err != nil {
			return err
		}
		active := cur.Active
		if in.Active != nil {
			active = *in.Active
		}
		cal := cur.CalendarID
		if in.StateCode != cur.StateCode || !cal.Valid {
			id, err := s.calendarFor(ctx, q, a.TenantID, in.StateCode)
			if err != nil {
				return err
			}
			cal = nullUUID(id)
		}
		out, err = q.UpdateLocation(ctx, store.UpdateLocationParams{ID: id, Name: clean(in.Name), Street: clean(in.Street), Zip: clean(in.Zip),
			City: clean(in.City), StateCode: in.StateCode, CalendarID: cal, Active: active})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "location.updated", "location", id, nil)
	})
	return out, err
}

// ---------------------------------------------------------------- departments

// DepartmentInput creates or edits a department.
type DepartmentInput struct {
	Name       string `json:"name"`
	CostCenter string `json:"costCenter"`
}

// ListDepartments lists departments.
func (s *Service) ListDepartments(ctx context.Context, a Actor) ([]store.ListDepartmentsRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListDepartmentsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListDepartments(ctx)
		return err
	})
	return out, err
}

// SaveDepartment creates (id == Nil) or updates a department.
func (s *Service) SaveDepartment(ctx context.Context, a Actor, id uuid.UUID, in DepartmentInput) (store.Department, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return store.Department{}, err
	}
	if len(clean(in.Name)) < 2 {
		return store.Department{}, apperr.Validation(map[string]string{"name": "Bitte einen Namen angeben."})
	}
	var out store.Department
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if id == uuid.Nil {
			out, err = q.CreateDepartment(ctx, store.CreateDepartmentParams{TenantID: a.TenantID, Name: clean(in.Name), CostCenter: clean(in.CostCenter)})
		} else {
			out, err = q.UpdateDepartment(ctx, store.UpdateDepartmentParams{ID: id, Name: clean(in.Name), CostCenter: clean(in.CostCenter)})
		}
		return err
	})
	return out, err
}

// DeleteDepartment removes an empty department.
func (s *Service) DeleteDepartment(ctx context.Context, a Actor, id uuid.UUID) error {
	if err := a.Require(RoleAdmin); err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error {
		n, err := q.DeleteDepartment(ctx, id)
		if err != nil {
			return err
		}
		if n == 0 {
			return apperr.Conflict("department.in_use", "Die Abteilung hat noch Mitarbeiter oder existiert nicht.")
		}
		return nil
	})
}

// ---------------------------------------------------------------- teams

// TeamInput creates or edits a team.
type TeamInput struct {
	Name           string        `json:"name"`
	DepartmentID   uuid.NullUUID `json:"departmentId"`
	LocationID     uuid.NullUUID `json:"locationId"`
	LeadEmployeeID uuid.NullUUID `json:"leadEmployeeId"`
}

// TeamDetail is a team with its members.
type TeamDetail struct {
	Team    store.Team               `json:"team"`
	Members []store.ListEmployeesRow `json:"members"`
}

// ListTeams lists teams (leads see all teams, but only names and counts).
func (s *Service) ListTeams(ctx context.Context, a Actor) ([]store.ListTeamsRow, error) {
	if err := a.Require(RoleEmployee, RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListTeamsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListTeams(ctx)
		return err
	})
	return out, err
}

// GetTeam returns a team with members; leads only for their own teams.
func (s *Service) GetTeam(ctx context.Context, a Actor, id uuid.UUID) (TeamDetail, error) {
	var out TeamDetail
	if !a.Is(RoleHR) && !(a.Role == RoleTeamLead && contains(a.LedTeams, id)) {
		return out, apperr.Forbidden("Kein Zugriff auf dieses Team.")
	}
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out.Team, err = q.GetTeam(ctx, id)
		if err != nil {
			return err
		}
		out.Members, err = q.ListEmployees(ctx, store.ListEmployeesParams{TeamID: nullUUID(id), Lim: 500})
		return err
	})
	return out, err
}

// SaveTeam creates or updates a team.
func (s *Service) SaveTeam(ctx context.Context, a Actor, id uuid.UUID, in TeamInput) (store.Team, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return store.Team{}, err
	}
	if len(clean(in.Name)) < 2 {
		return store.Team{}, apperr.Validation(map[string]string{"name": "Bitte einen Namen angeben."})
	}
	var out store.Team
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if id == uuid.Nil {
			out, err = q.CreateTeam(ctx, store.CreateTeamParams{TenantID: a.TenantID, Name: clean(in.Name), DepartmentID: in.DepartmentID, LocationID: in.LocationID, LeadEmployeeID: in.LeadEmployeeID})
		} else {
			out, err = q.UpdateTeam(ctx, store.UpdateTeamParams{ID: id, Name: clean(in.Name), DepartmentID: in.DepartmentID, LocationID: in.LocationID, LeadEmployeeID: in.LeadEmployeeID})
		}
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "team.saved", "team", out.ID, map[string]any{"lead": in.LeadEmployeeID})
	})
	return out, err
}

// DeleteTeam removes a team without members.
func (s *Service) DeleteTeam(ctx context.Context, a Actor, id uuid.UUID) error {
	if err := a.Require(RoleAdmin); err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error {
		n, err := q.DeleteTeam(ctx, id)
		if err != nil {
			return err
		}
		if n == 0 {
			return apperr.Conflict("team.in_use", "Das Team hat noch Mitglieder oder existiert nicht.")
		}
		return nil
	})
}

func contains(list []uuid.UUID, id uuid.UUID) bool {
	for _, x := range list {
		if x == id {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------- employees

// EmployeeFilter filters the employee list.
type EmployeeFilter struct {
	TeamID        uuid.NullUUID
	LocationID    uuid.NullUUID
	Q             string
	IncludeExited bool
	Limit, Offset int
}

// ListEmployees lists employees in the actor's scope.
func (s *Service) ListEmployees(ctx context.Context, a Actor, f EmployeeFilter) ([]store.ListEmployeesRow, int32, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, 0, err
	}
	var out []store.ListEmployeesRow
	var total int32
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListEmployees(ctx, store.ListEmployeesParams{TeamID: f.TeamID, LocationID: f.LocationID, TeamIds: a.TeamScope(),
			IncludeExited: f.IncludeExited, Q: f.Q, Lim: int32(f.Limit), Off: int32(f.Offset)})
		if err != nil {
			return err
		}
		total, err = q.CountEmployees(ctx, store.CountEmployeesParams{TeamID: f.TeamID, LocationID: f.LocationID, TeamIds: a.TeamScope(),
			IncludeExited: f.IncludeExited, Q: f.Q})
		return err
	})
	return out, total, err
}

// EmployeeDetail is the employee file.
type EmployeeDetail struct {
	Employee       store.Employee                        `json:"employee"`
	Contracts      []store.ListContractsRow              `json:"contracts"`
	Qualifications []store.ListEmployeeQualificationsRow `json:"qualifications"`
	HasPin         bool                                  `json:"hasPin"`
	UserEmail      string                                `json:"userEmail"`
	Role           string                                `json:"role"`
}

// GetEmployee returns the employee file.
func (s *Service) GetEmployee(ctx context.Context, a Actor, id uuid.UUID) (EmployeeDetail, error) {
	var out EmployeeDetail
	err := s.tx(ctx, a, func(q *store.Queries) error {
		emp, err := s.canSeeEmployee(ctx, q, a, id)
		if err != nil {
			return err
		}
		out.HasPin = emp.TerminalPinHash != ""
		emp.TerminalPinHash = ""
		if !a.Is(RoleHR) && !(a.EmployeeID.Valid && a.EmployeeID.UUID == id) {
			emp.TerminalBadge = ""
		}
		out.Employee = emp
		if out.Contracts, err = q.ListContracts(ctx, id); err != nil {
			return err
		}
		if !a.Is(RoleHR) && !(a.EmployeeID.Valid && a.EmployeeID.UUID == id) {
			for i := range out.Contracts {
				out.Contracts[i].HourlyWageCents = 0 // wages are HR-only
			}
		}
		if out.Qualifications, err = q.ListEmployeeQualifications(ctx, id); err != nil {
			return err
		}
		if m, err := q.GetMembershipByEmployee(ctx, nullUUID(id)); err == nil {
			out.Role = m.Role
			if u, err := q.GetUser(ctx, m.UserID); err == nil {
				out.UserEmail = u.Email
			}
		}
		return nil
	})
	return out, err
}

// EmployeeInput creates or edits an employee.
type EmployeeInput struct {
	PersonnelNo  string        `json:"personnelNo"`
	FirstName    string        `json:"firstName"`
	LastName     string        `json:"lastName"`
	Email        string        `json:"email"`
	Phone        string        `json:"phone"`
	BirthDate    *types.Date   `json:"birthDate"`
	Street       string        `json:"street"`
	Zip          string        `json:"zip"`
	City         string        `json:"city"`
	LocationID   uuid.NullUUID `json:"locationId"`
	DepartmentID uuid.NullUUID `json:"departmentId"`
	TeamID       uuid.NullUUID `json:"teamId"`
	JobTitle     string        `json:"jobTitle"`
	EntryDate    types.Date    `json:"entryDate"`
}

func (in EmployeeInput) validate(create bool) error {
	v := apperr.V{}
	v.Check(create && len(clean(in.PersonnelNo)) < 1, "personnelNo", "Bitte eine Personalnummer angeben.")
	v.Check(len(clean(in.FirstName)) < 1, "firstName", "Bitte den Vornamen angeben.")
	v.Check(len(clean(in.LastName)) < 1, "lastName", "Bitte den Nachnamen angeben.")
	v.Check(in.Email != "" && !strings.Contains(in.Email, "@"), "email", "Ungültige E-Mail-Adresse.")
	v.Check(in.EntryDate.IsZero(), "entryDate", "Bitte das Eintrittsdatum angeben.")
	v.Check(!in.LocationID.Valid, "locationId", "Bitte einen Standort wählen.")
	return v.Err()
}

// CreateEmployee adds an employee (HR).
func (s *Service) CreateEmployee(ctx context.Context, a Actor, in EmployeeInput) (store.Employee, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.Employee{}, err
	}
	if err := in.validate(true); err != nil {
		return store.Employee{}, err
	}
	var out store.Employee
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.CreateEmployee(ctx, store.CreateEmployeeParams{TenantID: a.TenantID, PersonnelNo: clean(in.PersonnelNo), FirstName: clean(in.FirstName),
			LastName: clean(in.LastName), Email: clean(in.Email), Phone: clean(in.Phone), BirthDate: in.BirthDate, Street: clean(in.Street), Zip: clean(in.Zip),
			City: clean(in.City), LocationID: in.LocationID, DepartmentID: in.DepartmentID, TeamID: in.TeamID, JobTitle: clean(in.JobTitle), EntryDate: in.EntryDate})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "employee.created", "employee", out.ID, nil)
	})
	out.TerminalPinHash = ""
	return out, err
}

// UpdateEmployee edits master data (HR).
func (s *Service) UpdateEmployee(ctx context.Context, a Actor, id uuid.UUID, in EmployeeInput) (store.Employee, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.Employee{}, err
	}
	if err := in.validate(false); err != nil {
		return store.Employee{}, err
	}
	var out store.Employee
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.UpdateEmployee(ctx, store.UpdateEmployeeParams{ID: id, FirstName: clean(in.FirstName), LastName: clean(in.LastName), Email: clean(in.Email),
			Phone: clean(in.Phone), BirthDate: in.BirthDate, Street: clean(in.Street), Zip: clean(in.Zip), City: clean(in.City), LocationID: in.LocationID,
			DepartmentID: in.DepartmentID, TeamID: in.TeamID, JobTitle: clean(in.JobTitle), EntryDate: in.EntryDate})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "employee.updated", "employee", id, nil)
	})
	out.TerminalPinHash = ""
	return out, err
}

// ExitInput records an exit.
type ExitInput struct {
	ExitDate types.Date `json:"exitDate"`
}

// SetEmployeeExit records the last working day and ends open contracts.
func (s *Service) SetEmployeeExit(ctx context.Context, a Actor, id uuid.UUID, in ExitInput) (store.Employee, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.Employee{}, err
	}
	var out store.Employee
	err := s.tx(ctx, a, func(q *store.Queries) error {
		emp, err := q.GetEmployee(ctx, id)
		if err != nil {
			return err
		}
		if in.ExitDate.IsZero() || in.ExitDate.Before(emp.EntryDate) {
			return apperr.Validation(map[string]string{"exitDate": "Das Austrittsdatum muss nach dem Eintritt liegen."})
		}
		out, err = q.SetEmployeeExit(ctx, store.SetEmployeeExitParams{ID: id, ExitDate: &in.ExitDate})
		if err != nil {
			return err
		}
		cs, err := q.ListContracts(ctx, id)
		if err != nil {
			return err
		}
		for _, c := range cs {
			if c.ValidTo == nil || c.ValidTo.After(in.ExitDate) {
				if _, err := q.EndContract(ctx, store.EndContractParams{ID: c.ID, ValidTo: &in.ExitDate}); err != nil {
					return err
				}
			}
		}
		return audit(ctx, q, a, "employee.exit", "employee", id, map[string]any{"exitDate": in.ExitDate})
	})
	out.TerminalPinHash = ""
	return out, err
}

// PinInput sets the terminal PIN.
type PinInput struct {
	Pin string `json:"pin"`
}

// SetTerminalPin sets a 4–6 digit PIN (HR, or the employee for themself).
func (s *Service) SetTerminalPin(ctx context.Context, a Actor, id uuid.UUID, in PinInput) error {
	if len(in.Pin) < 4 || len(in.Pin) > 6 || strings.Trim(in.Pin, "0123456789") != "" {
		return apperr.Validation(map[string]string{"pin": "Die PIN besteht aus 4 bis 6 Ziffern."})
	}
	self := a.EmployeeID.Valid && a.EmployeeID.UUID == id
	if !self && !a.Is(RoleHR) {
		return apperr.Forbidden("Nur die Personalabteilung oder der Mitarbeiter selbst kann die PIN setzen.")
	}
	h, err := auth.HashPassword(in.Pin)
	if err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := q.GetEmployee(ctx, id); err != nil {
			return err
		}
		if err := q.SetEmployeePin(ctx, store.SetEmployeePinParams{ID: id, TerminalPinHash: h}); err != nil {
			return err
		}
		return audit(ctx, q, a, "employee.pin_set", "employee", id, nil)
	})
}

// QualificationsInput replaces an employee's qualifications.
type QualificationsInput struct {
	Items []struct {
		QualificationID uuid.UUID   `json:"qualificationId"`
		ValidUntil      *types.Date `json:"validUntil"`
	} `json:"items"`
}

// SetEmployeeQualifications replaces the list (HR).
func (s *Service) SetEmployeeQualifications(ctx context.Context, a Actor, id uuid.UUID, in QualificationsInput) ([]store.ListEmployeeQualificationsRow, error) {
	if err := a.Require(RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListEmployeeQualificationsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		if err := q.DeleteEmployeeQualifications(ctx, id); err != nil {
			return err
		}
		for _, it := range in.Items {
			if err := q.InsertEmployeeQualification(ctx, store.InsertEmployeeQualificationParams{TenantID: a.TenantID, EmployeeID: id, QualificationID: it.QualificationID, ValidUntil: it.ValidUntil}); err != nil {
				return err
			}
		}
		var err error
		out, err = q.ListEmployeeQualifications(ctx, id)
		return err
	})
	return out, err
}

// ---------------------------------------------------------------- contracts

// ContractInput adds a contract.
type ContractInput struct {
	Kind                string      `json:"kind"`
	ValidFrom           types.Date  `json:"validFrom"`
	ValidTo             *types.Date `json:"validTo"`
	WeeklyMinutes       int32       `json:"weeklyMinutes"`
	WorkDaysPerWeek     int16       `json:"workDaysPerWeek"`
	VacationDaysPerYear float64     `json:"vacationDaysPerYear"`
	HourlyWageCents     int32       `json:"hourlyWageCents"`
	WorkTimeModelID     uuid.UUID   `json:"workTimeModelId"`
	MinimumWageRelevant bool        `json:"minimumWageRelevant"`
}

// MinVacationDays is the statutory minimum per BUrlG §3: 24 days on a six-day week.
func MinVacationDays(daysPerWeek int16) float64 { return 24 * float64(daysPerWeek) / 6 }

// ListContracts returns an employee's contracts.
func (s *Service) ListContracts(ctx context.Context, a Actor, emp uuid.UUID) ([]store.ListContractsRow, error) {
	var out []store.ListContractsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := s.canSeeEmployee(ctx, q, a, emp); err != nil {
			return err
		}
		var err error
		out, err = q.ListContracts(ctx, emp)
		if err == nil && !a.Is(RoleHR) && !(a.EmployeeID.Valid && a.EmployeeID.UUID == emp) {
			for i := range out {
				out[i].HourlyWageCents = 0
			}
		}
		return err
	})
	return out, err
}

// CreateContract adds a contract; a running open contract ends the day before.
func (s *Service) CreateContract(ctx context.Context, a Actor, emp uuid.UUID, in ContractInput) (store.EmploymentContract, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.EmploymentContract{}, err
	}
	v := apperr.V{}
	kinds := map[string]bool{"vollzeit": true, "teilzeit": true, "minijob": true, "werkstudent": true, "azubi": true}
	v.Check(!kinds[in.Kind], "kind", "Unbekannte Vertragsart.")
	v.Check(in.ValidFrom.IsZero(), "validFrom", "Bitte ein Startdatum angeben.")
	v.Check(in.ValidTo != nil && in.ValidTo.Before(in.ValidFrom), "validTo", "Das Ende liegt vor dem Beginn.")
	v.Check(in.WeeklyMinutes < 60 || in.WeeklyMinutes > 48*60, "weeklyMinutes", "Zwischen 1 und 48 Stunden pro Woche (§3 ArbZG).")
	v.Check(in.WorkDaysPerWeek < 1 || in.WorkDaysPerWeek > 6, "workDaysPerWeek", "Zwischen 1 und 6 Arbeitstagen.")
	v.Check(in.VacationDaysPerYear < MinVacationDays(in.WorkDaysPerWeek), "vacationDaysPerYear",
		fmt.Sprintf("Mindestens %.0f Urlaubstage (§3 BUrlG).", MinVacationDays(in.WorkDaysPerWeek)))
	v.Check(in.HourlyWageCents < 0, "hourlyWageCents", "Ungültiger Stundenlohn.")
	v.Check(in.WorkTimeModelID == uuid.Nil, "workTimeModelId", "Bitte ein Arbeitszeitmodell wählen.")
	if err := v.Err(); err != nil {
		return store.EmploymentContract{}, err
	}
	var out store.EmploymentContract
	err := s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := q.GetEmployee(ctx, emp); err != nil {
			return err
		}
		cs, err := q.ListContracts(ctx, emp)
		if err != nil {
			return err
		}
		for _, c := range cs {
			if c.ValidTo == nil && c.ValidFrom.Before(in.ValidFrom) {
				end := in.ValidFrom.AddDays(-1)
				if _, err := q.EndContract(ctx, store.EndContractParams{ID: c.ID, ValidTo: &end}); err != nil {
					return err
				}
			}
		}
		out, err = q.CreateContract(ctx, store.CreateContractParams{TenantID: a.TenantID, EmployeeID: emp, Kind: in.Kind, ValidFrom: in.ValidFrom,
			ValidTo: in.ValidTo, WeeklyMinutes: in.WeeklyMinutes, WorkDaysPerWeek: in.WorkDaysPerWeek, VacationDaysPerYear: in.VacationDaysPerYear,
			HourlyWageCents: in.HourlyWageCents, WorkTimeModelID: in.WorkTimeModelID, MinimumWageRelevant: in.MinimumWageRelevant})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "contract.created", "employee", emp, map[string]any{"contract": out.ID, "weeklyMinutes": in.WeeklyMinutes})
	})
	return out, err
}

// EndContractInput ends a contract.
type EndContractInput struct {
	ValidTo types.Date `json:"validTo"`
}

// EndContract sets the end date of a contract.
func (s *Service) EndContract(ctx context.Context, a Actor, id uuid.UUID, in EndContractInput) (store.EmploymentContract, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.EmploymentContract{}, err
	}
	var out store.EmploymentContract
	err := s.tx(ctx, a, func(q *store.Queries) error {
		c, err := q.GetContract(ctx, id)
		if err != nil {
			return err
		}
		if in.ValidTo.Before(c.ValidFrom) {
			return apperr.Validation(map[string]string{"validTo": "Das Ende liegt vor dem Beginn."})
		}
		out, err = q.EndContract(ctx, store.EndContractParams{ID: id, ValidTo: &in.ValidTo})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "contract.ended", "employee", c.EmployeeID, map[string]any{"contract": id, "validTo": in.ValidTo})
	})
	return out, err
}

// ---------------------------------------------------------------- work time models

// ModelInput creates or edits a work-time model.
type ModelInput struct {
	Name                string       `json:"name"`
	Kind                string       `json:"kind"`
	CoreStart           *types.Clock `json:"coreStart"`
	CoreEnd             *types.Clock `json:"coreEnd"`
	OvertimeCapMinutes  int32        `json:"overtimeCapMinutes"`
	UndertimeCapMinutes int32        `json:"undertimeCapMinutes"`
	CarryOver           bool         `json:"carryOver"`
	Days                [7]int32     `json:"days"` // Monday..Sunday target minutes
}

// ModelDetail is a model with its weekday targets.
type ModelDetail struct {
	Model store.WorkTimeModel      `json:"model"`
	Days  []store.WorkTimeModelDay `json:"days"`
}

// ListModels lists work-time models.
func (s *Service) ListModels(ctx context.Context, a Actor) ([]store.ListWorkTimeModelsRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListWorkTimeModelsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListWorkTimeModels(ctx)
		return err
	})
	return out, err
}

// GetModel returns one model.
func (s *Service) GetModel(ctx context.Context, a Actor, id uuid.UUID) (ModelDetail, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return ModelDetail{}, err
	}
	var out ModelDetail
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if out.Model, err = q.GetWorkTimeModel(ctx, id); err != nil {
			return err
		}
		out.Days, err = q.ListModelDays(ctx, id)
		return err
	})
	return out, err
}

// SaveModel creates or updates a model (HR).
func (s *Service) SaveModel(ctx context.Context, a Actor, id uuid.UUID, in ModelInput) (ModelDetail, error) {
	if err := a.Require(RoleHR); err != nil {
		return ModelDetail{}, err
	}
	v := apperr.V{}
	v.Check(len(clean(in.Name)) < 2, "name", "Bitte einen Namen angeben.")
	v.Check(in.Kind != "fixed" && in.Kind != "flex" && in.Kind != "shift", "kind", "Unbekannte Modellart.")
	v.Check(in.Kind == "flex" && (in.CoreStart == nil) != (in.CoreEnd == nil), "coreEnd", "Kernzeit braucht Beginn und Ende.")
	v.Check(in.OvertimeCapMinutes < 0 || in.UndertimeCapMinutes < 0, "overtimeCapMinutes", "Grenzen dürfen nicht negativ sein.")
	total := int32(0)
	for i, d := range in.Days {
		v.Check(d < 0 || d > 600, fmt.Sprintf("days.%d", i), "Zwischen 0 und 600 Minuten.")
		total += d
	}
	v.Check(total == 0, "days", "Mindestens ein Arbeitstag braucht eine Sollzeit.")
	v.Check(total > 48*60, "days", "Höchstens 48 Stunden pro Woche (§3 ArbZG).")
	if err := v.Err(); err != nil {
		return ModelDetail{}, err
	}
	var out ModelDetail
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if id == uuid.Nil {
			out.Model, err = q.CreateWorkTimeModel(ctx, store.CreateWorkTimeModelParams{TenantID: a.TenantID, Name: clean(in.Name), Kind: in.Kind,
				CoreStart: in.CoreStart, CoreEnd: in.CoreEnd, OvertimeCapMinutes: in.OvertimeCapMinutes, UndertimeCapMinutes: in.UndertimeCapMinutes, CarryOver: in.CarryOver})
		} else {
			out.Model, err = q.UpdateWorkTimeModel(ctx, store.UpdateWorkTimeModelParams{ID: id, Name: clean(in.Name), Kind: in.Kind,
				CoreStart: in.CoreStart, CoreEnd: in.CoreEnd, OvertimeCapMinutes: in.OvertimeCapMinutes, UndertimeCapMinutes: in.UndertimeCapMinutes, CarryOver: in.CarryOver})
		}
		if err != nil {
			return err
		}
		if err := q.DeleteModelDays(ctx, out.Model.ID); err != nil {
			return err
		}
		for i, d := range in.Days {
			if err := q.InsertModelDay(ctx, store.InsertModelDayParams{ModelID: out.Model.ID, TenantID: a.TenantID, Weekday: int16(i + 1), TargetMinutes: d}); err != nil {
				return err
			}
		}
		out.Days, err = q.ListModelDays(ctx, out.Model.ID)
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "model.saved", "work_time_model", out.Model.ID, nil)
	})
	return out, err
}

// ---------------------------------------------------------------- qualifications

// QualificationInput creates a qualification.
type QualificationInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

// ListQualifications lists qualifications.
func (s *Service) ListQualifications(ctx context.Context, a Actor) ([]store.ListQualificationsRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListQualificationsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListQualifications(ctx)
		return err
	})
	return out, err
}

// CreateQualification adds a qualification (HR).
func (s *Service) CreateQualification(ctx context.Context, a Actor, in QualificationInput) (store.Qualification, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.Qualification{}, err
	}
	if len(clean(in.Name)) < 2 {
		return store.Qualification{}, apperr.Validation(map[string]string{"name": "Bitte einen Namen angeben."})
	}
	var out store.Qualification
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.CreateQualification(ctx, store.CreateQualificationParams{TenantID: a.TenantID, Name: clean(in.Name), Description: clean(in.Description)})
		return err
	})
	return out, err
}

// DeleteQualification removes a qualification (HR).
func (s *Service) DeleteQualification(ctx context.Context, a Actor, id uuid.UUID) error {
	if err := a.Require(RoleHR); err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error { return q.DeleteQualification(ctx, id) })
}

// ---------------------------------------------------------------- holidays

// ListCalendars lists holiday calendars.
func (s *Service) ListCalendars(ctx context.Context, a Actor) ([]store.ListHolidayCalendarsRow, error) {
	if err := a.Require(RoleEmployee, RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListHolidayCalendarsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListHolidayCalendars(ctx)
		return err
	})
	return out, err
}

// ListHolidays lists holidays of a calendar in a year.
func (s *Service) ListHolidays(ctx context.Context, a Actor, cal uuid.UUID, year int) ([]store.PublicHoliday, error) {
	if err := a.Require(RoleEmployee, RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.PublicHoliday
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListHolidays(ctx, store.ListHolidaysParams{CalendarID: cal, FromDay: types.NewDate(year, 1, 1), ToDay: types.NewDate(year, 12, 31)})
		return err
	})
	return out, err
}

// HolidayInput adds a holiday (e.g. a local one).
type HolidayInput struct {
	Day     types.Date `json:"day"`
	Name    string     `json:"name"`
	HalfDay bool       `json:"halfDay"`
}

// AddHoliday adds or renames a holiday in a calendar (admin).
func (s *Service) AddHoliday(ctx context.Context, a Actor, cal uuid.UUID, in HolidayInput) (store.PublicHoliday, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return store.PublicHoliday{}, err
	}
	if in.Day.IsZero() || len(clean(in.Name)) < 2 {
		return store.PublicHoliday{}, apperr.Validation(map[string]string{"name": "Bitte Datum und Namen angeben."})
	}
	var out store.PublicHoliday
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.UpsertHoliday(ctx, store.UpsertHolidayParams{TenantID: a.TenantID, CalendarID: cal, Day: in.Day, Name: clean(in.Name), HalfDay: in.HalfDay})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "holiday.saved", "holiday_calendar", cal, map[string]any{"day": in.Day, "name": in.Name})
	})
	return out, err
}

// DeleteHoliday removes a holiday (admin).
func (s *Service) DeleteHoliday(ctx context.Context, a Actor, id uuid.UUID) error {
	if err := a.Require(RoleAdmin); err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error {
		if err := q.DeleteHoliday(ctx, id); err != nil {
			return err
		}
		return audit(ctx, q, a, "holiday.deleted", "public_holiday", id, nil)
	})
}

// GenerateHolidays fills a calendar with the statutory holidays of a year (admin).
func (s *Service) GenerateHolidays(ctx context.Context, a Actor, cal uuid.UUID, year int) ([]store.PublicHoliday, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return nil, err
	}
	if year < 2000 || year > 2100 {
		return nil, apperr.Validation(map[string]string{"year": "Ungültiges Jahr."})
	}
	var out []store.PublicHoliday
	err := s.tx(ctx, a, func(q *store.Queries) error {
		cals, err := q.ListHolidayCalendars(ctx)
		if err != nil {
			return err
		}
		state := ""
		for _, c := range cals {
			if c.ID == cal {
				state = c.StateCode
			}
		}
		if state == "" {
			return apperr.NotFound("Der Feiertagskalender")
		}
		for _, h := range holidays.ForState(state, year) {
			if _, err := q.UpsertHoliday(ctx, store.UpsertHolidayParams{TenantID: a.TenantID, CalendarID: cal, Day: h.Day, Name: h.Name}); err != nil {
				return err
			}
		}
		out, err = q.ListHolidays(ctx, store.ListHolidaysParams{CalendarID: cal, FromDay: types.NewDate(year, 1, 1), ToDay: types.NewDate(year, 12, 31)})
		return err
	})
	return out, err
}

// ---------------------------------------------------------------- terminals

// TerminalInput creates or edits a terminal.
type TerminalInput struct {
	Name       string    `json:"name"`
	LocationID uuid.UUID `json:"locationId"`
	Active     *bool     `json:"active,omitempty"`
}

// TerminalWithKey is returned once on creation or key rotation.
type TerminalWithKey struct {
	Terminal store.CreateTerminalRow `json:"terminal"`
	Key      string                  `json:"key"`
}

func newTerminalKey() (key, prefix string, hash []byte, err error) {
	b := make([]byte, 24)
	if _, err = rand.Read(b); err != nil {
		return
	}
	key = "zwt_" + base64.RawURLEncoding.EncodeToString(b)
	return key, key[:10], auth.HashToken(key), nil
}

// ListTerminals lists terminals (admin).
func (s *Service) ListTerminals(ctx context.Context, a Actor) ([]store.ListTerminalsRow, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return nil, err
	}
	var out []store.ListTerminalsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListTerminals(ctx)
		return err
	})
	return out, err
}

// CreateTerminal registers a terminal and returns its device key once.
func (s *Service) CreateTerminal(ctx context.Context, a Actor, in TerminalInput) (TerminalWithKey, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return TerminalWithKey{}, err
	}
	if len(clean(in.Name)) < 2 || in.LocationID == uuid.Nil {
		return TerminalWithKey{}, apperr.Validation(map[string]string{"name": "Bitte Namen und Standort angeben."})
	}
	key, prefix, hash, err := newTerminalKey()
	if err != nil {
		return TerminalWithKey{}, err
	}
	var out TerminalWithKey
	err = s.tx(ctx, a, func(q *store.Queries) error {
		t, err := q.CreateTerminal(ctx, store.CreateTerminalParams{TenantID: a.TenantID, LocationID: in.LocationID, Name: clean(in.Name), KeyPrefix: prefix, KeyHash: hash})
		if err != nil {
			return err
		}
		out = TerminalWithKey{Terminal: t, Key: key}
		return audit(ctx, q, a, "terminal.created", "terminal", t.ID, nil)
	})
	return out, err
}

// UpdateTerminal renames, moves or deactivates a terminal.
func (s *Service) UpdateTerminal(ctx context.Context, a Actor, id uuid.UUID, in TerminalInput) (store.UpdateTerminalRow, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return store.UpdateTerminalRow{}, err
	}
	active := true
	if in.Active != nil {
		active = *in.Active
	}
	var out store.UpdateTerminalRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.UpdateTerminal(ctx, store.UpdateTerminalParams{ID: id, Name: clean(in.Name), LocationID: in.LocationID, Active: active})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "terminal.updated", "terminal", id, map[string]any{"active": active})
	})
	return out, err
}

// RotateTerminalKey replaces the device key; the old key stops working at once.
func (s *Service) RotateTerminalKey(ctx context.Context, a Actor, id uuid.UUID) (string, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return "", err
	}
	key, prefix, hash, err := newTerminalKey()
	if err != nil {
		return "", err
	}
	err = s.tx(ctx, a, func(q *store.Queries) error {
		if err := q.RotateTerminalKey(ctx, store.RotateTerminalKeyParams{ID: id, KeyPrefix: prefix, KeyHash: hash}); err != nil {
			return err
		}
		return audit(ctx, q, a, "terminal.key_rotated", "terminal", id, nil)
	})
	return key, err
}

// ---------------------------------------------------------------- users & roles

// ListMembers lists user accounts of the tenant (admin).
func (s *Service) ListMembers(ctx context.Context, a Actor) ([]store.ListMembersRow, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return nil, err
	}
	var out []store.ListMembersRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListMembers(ctx)
		return err
	})
	return out, err
}

// MemberInput creates a user account.
type MemberInput struct {
	Email       string        `json:"email"`
	DisplayName string        `json:"displayName"`
	Role        string        `json:"role"`
	EmployeeID  uuid.NullUUID `json:"employeeId"`
}

// CreatedMember carries the initial password, shown once.
type CreatedMember struct {
	Membership      store.Membership `json:"membership"`
	InitialPassword string           `json:"initialPassword"`
}

func validRole(r string) bool {
	switch r {
	case RoleEmployee, RoleTeamLead, RoleHR, RoleAdmin, RolePayroll:
		return true
	}
	return false
}

// CreateMember creates a login for an employee or the payroll office (admin).
func (s *Service) CreateMember(ctx context.Context, a Actor, in MemberInput) (CreatedMember, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return CreatedMember{}, err
	}
	v := apperr.V{}
	in.Email = strings.ToLower(clean(in.Email))
	v.Check(!strings.Contains(in.Email, "@") || len(in.Email) > 200, "email", "Ungültige E-Mail-Adresse.")
	v.Check(len(clean(in.DisplayName)) < 2, "displayName", "Bitte einen Namen angeben.")
	v.Check(!validRole(in.Role), "role", "Unbekannte Rolle.")
	v.Check(in.Role != RolePayroll && !in.EmployeeID.Valid, "employeeId", "Nur das Lohnbüro braucht keinen Mitarbeiter.")
	if err := v.Err(); err != nil {
		return CreatedMember{}, err
	}
	pwBytes := make([]byte, 12)
	if _, err := rand.Read(pwBytes); err != nil {
		return CreatedMember{}, err
	}
	pw := base64.RawURLEncoding.EncodeToString(pwBytes)
	hash, err := auth.HashPassword(pw)
	if err != nil {
		return CreatedMember{}, err
	}
	var out CreatedMember
	err = s.tx(ctx, a, func(q *store.Queries) error {
		u, err := q.GetUserByEmail(ctx, in.Email)
		if err != nil {
			u, err = q.CreateUser(ctx, store.CreateUserParams{Email: in.Email, PasswordHash: hash, DisplayName: clean(in.DisplayName), Locale: "de"})
			if err != nil {
				return err
			}
			out.InitialPassword = pw
		}
		out.Membership, err = q.CreateMembership(ctx, store.CreateMembershipParams{TenantID: a.TenantID, UserID: u.ID, Role: in.Role, EmployeeID: in.EmployeeID})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "member.created", "membership", out.Membership.ID, map[string]any{"role": in.Role})
	})
	return out, err
}

// RoleInput changes a role.
type RoleInput struct {
	Role string `json:"role"`
}

// SetMemberRole changes a member's role. Admins cannot demote themselves.
func (s *Service) SetMemberRole(ctx context.Context, a Actor, id uuid.UUID, in RoleInput) (store.Membership, error) {
	if err := a.Require(RoleAdmin); err != nil {
		return store.Membership{}, err
	}
	if !validRole(in.Role) {
		return store.Membership{}, apperr.Validation(map[string]string{"role": "Unbekannte Rolle."})
	}
	var out store.Membership
	err := s.tx(ctx, a, func(q *store.Queries) error {
		m, err := q.GetMemberByID(ctx, id)
		if err != nil {
			return err
		}
		if m.UserID == a.UserID {
			return apperr.Conflict("member.self", "Die eigene Rolle kann nicht geändert werden.")
		}
		out, err = q.UpdateMembershipRole(ctx, store.UpdateMembershipRoleParams{ID: id, Role: in.Role})
		if err != nil {
			return err
		}
		if err := q.RevokeAllUserTokens(ctx, m.UserID); err != nil {
			return err
		}
		return audit(ctx, q, a, "member.role_changed", "membership", id, map[string]any{"from": m.Role, "to": in.Role})
	})
	return out, err
}

// DisableInput locks or unlocks a user.
type DisableInput struct {
	Disabled bool `json:"disabled"`
}

// SetMemberDisabled locks or unlocks a user account and ends its sessions.
func (s *Service) SetMemberDisabled(ctx context.Context, a Actor, id uuid.UUID, in DisableInput) error {
	if err := a.Require(RoleAdmin); err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error {
		m, err := q.GetMemberByID(ctx, id)
		if err != nil {
			return err
		}
		if m.UserID == a.UserID {
			return apperr.Conflict("member.self", "Sie können sich nicht selbst sperren.")
		}
		if err := q.SetUserDisabled(ctx, store.SetUserDisabledParams{ID: m.UserID, Disabled: in.Disabled}); err != nil {
			return err
		}
		if err := q.RevokeAllUserTokens(ctx, m.UserID); err != nil {
			return err
		}
		return audit(ctx, q, a, "member.disabled", "membership", id, map[string]any{"disabled": in.Disabled})
	})
}
