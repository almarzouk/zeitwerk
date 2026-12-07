package service

import (
	"context"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// CustomerInput creates or edits a customer.
type CustomerInput struct {
	Name    string `json:"name"`
	Contact string `json:"contact"`
	Email   string `json:"email"`
	City    string `json:"city"`
	Active  *bool  `json:"active,omitempty"`
}

// ListCustomers lists customers.
func (s *Service) ListCustomers(ctx context.Context, a Actor) ([]store.ListCustomersRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListCustomersRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListCustomers(ctx)
		return err
	})
	return out, err
}

// SaveCustomer creates (id nil) or updates a customer.
func (s *Service) SaveCustomer(ctx context.Context, a Actor, id uuid.UUID, in CustomerInput) (store.Customer, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return store.Customer{}, err
	}
	v := apperr.V{}
	v.Check(len(clean(in.Name)) < 2 || len(in.Name) > 120, "name", "Bitte einen Namen mit 2 bis 120 Zeichen angeben.")
	v.Check(len(in.Contact) > 120 || len(in.Email) > 200 || len(in.City) > 120, "contact", "Eingabe zu lang.")
	if err := v.Err(); err != nil {
		return store.Customer{}, err
	}
	var out store.Customer
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if id == uuid.Nil {
			out, err = q.CreateCustomer(ctx, store.CreateCustomerParams{TenantID: a.TenantID, Name: clean(in.Name), Contact: clean(in.Contact), Email: clean(in.Email), City: clean(in.City)})
		} else {
			if _, err := q.GetCustomer(ctx, id); err != nil {
				return apperr.NotFound("Der Kunde")
			}
			active := in.Active == nil || *in.Active
			out, err = q.UpdateCustomer(ctx, store.UpdateCustomerParams{ID: id, Name: clean(in.Name), Contact: clean(in.Contact), Email: clean(in.Email), City: clean(in.City), Active: active})
		}
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "customer.saved", "customer", out.ID, nil)
	})
	return out, err
}

// ProjectInput creates or edits a project.
type ProjectInput struct {
	CustomerID      uuid.NullUUID `json:"customerId"`
	Code            string        `json:"code"`
	Name            string        `json:"name"`
	Billable        bool          `json:"billable"`
	BudgetMinutes   int32         `json:"budgetMinutes"`
	HourlyRateCents int32         `json:"hourlyRateCents"`
	StartsOn        *types.Date   `json:"startsOn"`
	EndsOn          *types.Date   `json:"endsOn"`
	Active          *bool         `json:"active,omitempty"`
}

// ListProjects lists projects; employees only see active ones, without rates.
func (s *Service) ListProjects(ctx context.Context, a Actor, activeOnly bool) ([]store.ListProjectsRow, error) {
	manager := a.Is(RoleHR, RoleTeamLead)
	if !manager {
		activeOnly = true
	}
	var out []store.ListProjectsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListProjects(ctx, activeOnly)
		return err
	})
	if !manager {
		for i := range out {
			out[i].HourlyRateCents = 0
			out[i].BudgetMinutes = 0
			out[i].BookedMinutes = 0
		}
	}
	return out, err
}

// ProjectDetail is a project with tasks and statistics.
type ProjectDetail struct {
	Project    store.GetProjectRow                `json:"project"`
	Tasks      []store.ListProjectTasksRow        `json:"tasks"`
	ByEmployee []store.ProjectBookedByEmployeeRow `json:"byEmployee"`
	ByMonth    []store.ProjectBookedByMonthRow    `json:"byMonth"`
}

// GetProject returns a project. Employees get the task list only.
func (s *Service) GetProject(ctx context.Context, a Actor, id uuid.UUID) (ProjectDetail, error) {
	manager := a.Is(RoleHR, RoleTeamLead)
	var out ProjectDetail
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if out.Project, err = q.GetProject(ctx, id); err != nil || (!manager && !out.Project.Active) {
			return apperr.NotFound("Das Projekt")
		}
		if out.Tasks, err = q.ListProjectTasks(ctx, id); err != nil {
			return err
		}
		if !manager {
			out.Project.HourlyRateCents, out.Project.BudgetMinutes = 0, 0
			out.ByEmployee, out.ByMonth = []store.ProjectBookedByEmployeeRow{}, []store.ProjectBookedByMonthRow{}
			return nil
		}
		if out.ByEmployee, err = q.ProjectBookedByEmployee(ctx, id); err != nil {
			return err
		}
		out.ByMonth, err = q.ProjectBookedByMonth(ctx, id)
		return err
	})
	return out, err
}

// SaveProject creates (id nil) or updates a project.
func (s *Service) SaveProject(ctx context.Context, a Actor, id uuid.UUID, in ProjectInput) (store.Project, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return store.Project{}, err
	}
	v := apperr.V{}
	v.Check(len(clean(in.Code)) < 2 || len(in.Code) > 20, "code", "Projektnummer mit 2 bis 20 Zeichen.")
	v.Check(len(clean(in.Name)) < 2 || len(in.Name) > 160, "name", "Bitte einen Namen mit 2 bis 160 Zeichen angeben.")
	v.Check(in.BudgetMinutes < 0 || in.HourlyRateCents < 0, "budgetMinutes", "Werte dürfen nicht negativ sein.")
	v.Check(in.StartsOn != nil && in.EndsOn != nil && in.EndsOn.Before(*in.StartsOn), "endsOn", "Das Ende liegt vor dem Beginn.")
	if err := v.Err(); err != nil {
		return store.Project{}, err
	}
	var out store.Project
	err := s.tx(ctx, a, func(q *store.Queries) error {
		if in.CustomerID.Valid {
			if _, err := q.GetCustomer(ctx, in.CustomerID.UUID); err != nil {
				return apperr.Validation(map[string]string{"customerId": "Kunde nicht gefunden."})
			}
		}
		var err error
		if id == uuid.Nil {
			out, err = q.CreateProject(ctx, store.CreateProjectParams{TenantID: a.TenantID, CustomerID: in.CustomerID, Code: clean(in.Code), Name: clean(in.Name),
				Billable: in.Billable, BudgetMinutes: in.BudgetMinutes, HourlyRateCents: in.HourlyRateCents, StartsOn: in.StartsOn, EndsOn: in.EndsOn})
		} else {
			if _, err := q.GetProject(ctx, id); err != nil {
				return apperr.NotFound("Das Projekt")
			}
			active := in.Active == nil || *in.Active
			out, err = q.UpdateProject(ctx, store.UpdateProjectParams{ID: id, CustomerID: in.CustomerID, Code: clean(in.Code), Name: clean(in.Name), Billable: in.Billable,
				BudgetMinutes: in.BudgetMinutes, HourlyRateCents: in.HourlyRateCents, StartsOn: in.StartsOn, EndsOn: in.EndsOn, Active: active})
		}
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "project.saved", "project", out.ID, map[string]any{"code": out.Code})
	})
	return out, err
}

// TaskInput creates or edits a project task.
type TaskInput struct {
	Name          string `json:"name"`
	BudgetMinutes int32  `json:"budgetMinutes"`
	Active        *bool  `json:"active,omitempty"`
}

// SaveTask creates (taskID nil) or updates a task of a project.
func (s *Service) SaveTask(ctx context.Context, a Actor, projectID, taskID uuid.UUID, in TaskInput) (store.ProjectTask, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return store.ProjectTask{}, err
	}
	v := apperr.V{}
	v.Check(len(clean(in.Name)) < 2 || len(in.Name) > 120, "name", "Bitte einen Namen mit 2 bis 120 Zeichen angeben.")
	v.Check(in.BudgetMinutes < 0, "budgetMinutes", "Werte dürfen nicht negativ sein.")
	if err := v.Err(); err != nil {
		return store.ProjectTask{}, err
	}
	var out store.ProjectTask
	err := s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := q.GetProject(ctx, projectID); err != nil {
			return apperr.NotFound("Das Projekt")
		}
		var err error
		if taskID == uuid.Nil {
			out, err = q.CreateProjectTask(ctx, store.CreateProjectTaskParams{TenantID: a.TenantID, ProjectID: projectID, Name: clean(in.Name), BudgetMinutes: in.BudgetMinutes})
			return err
		}
		t, err := q.GetProjectTask(ctx, taskID)
		if err != nil || t.ProjectID != projectID {
			return apperr.NotFound("Die Aufgabe")
		}
		active := in.Active == nil || *in.Active
		out, err = q.UpdateProjectTask(ctx, store.UpdateProjectTaskParams{ID: taskID, Name: clean(in.Name), BudgetMinutes: in.BudgetMinutes, Active: active})
		return err
	})
	return out, err
}

// BookingFilter filters project bookings.
type BookingFilter struct {
	From, To   types.Date
	EmployeeID uuid.NullUUID
	ProjectID  uuid.NullUUID
}

// ListProjectBookings returns own bookings for employees, team bookings for leads, all for HR.
func (s *Service) ListProjectBookings(ctx context.Context, a Actor, f BookingFilter) ([]store.ListProjectBookingsRow, error) {
	if f.To.Before(f.From) || f.To.Sub(f.From.Time).Hours() > 24*370 {
		return nil, apperr.Validation(map[string]string{"to": "Zeitraum von höchstens einem Jahr wählen."})
	}
	p := store.ListProjectBookingsParams{FromDay: f.From, ToDay: f.To, EmployeeID: f.EmployeeID, ProjectID: f.ProjectID}
	switch {
	case a.Is(RoleHR):
	case a.Role == RoleTeamLead && !(f.EmployeeID.Valid && f.EmployeeID == a.EmployeeID):
		p.TeamIds = a.TeamScope()
	default:
		self, err := a.Self()
		if err != nil {
			return nil, err
		}
		p.EmployeeID = nullUUID(self)
	}
	var out []store.ListProjectBookingsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListProjectBookings(ctx, p)
		return err
	})
	return out, err
}

// ProjectBookingInput books time on a project.
type ProjectBookingInput struct {
	ProjectID uuid.UUID     `json:"projectId"`
	TaskID    uuid.NullUUID `json:"taskId"`
	Day       types.Date    `json:"day"`
	Minutes   int32         `json:"minutes"`
	Note      string        `json:"note"`
}

// CreateProjectBooking books the caller's own time on a project.
func (s *Service) CreateProjectBooking(ctx context.Context, a Actor, in ProjectBookingInput) (store.ProjectTimeBooking, error) {
	self, err := a.Self()
	if err != nil {
		return store.ProjectTimeBooking{}, err
	}
	today := types.DateOf(s.Now())
	v := apperr.V{}
	v.Check(in.ProjectID == uuid.Nil, "projectId", "Bitte ein Projekt wählen.")
	v.Check(in.Minutes < 1 || in.Minutes > 720, "minutes", "Zwischen 1 und 720 Minuten.")
	v.Check(in.Day.IsZero() || in.Day.After(today) || in.Day.Before(today.AddDays(-62)), "day", "Buchungen nur für die letzten 62 Tage.")
	v.Check(len(in.Note) > 500, "note", "Höchstens 500 Zeichen.")
	if err := v.Err(); err != nil {
		return store.ProjectTimeBooking{}, err
	}
	var out store.ProjectTimeBooking
	err = s.tx(ctx, a, func(q *store.Queries) error {
		p, err := q.GetProject(ctx, in.ProjectID)
		if err != nil || !p.Active {
			return apperr.NotFound("Das Projekt")
		}
		if in.TaskID.Valid {
			t, err := q.GetProjectTask(ctx, in.TaskID.UUID)
			if err != nil || t.ProjectID != p.ID || !t.Active {
				return apperr.NotFound("Die Aufgabe")
			}
		}
		locked, err := monthLocked(ctx, q, self, in.Day)
		if err != nil {
			return err
		}
		if locked {
			return apperr.Conflict("time.month_locked", "Der Monat ist bereits abgeschlossen.")
		}
		out, err = q.InsertProjectBooking(ctx, store.InsertProjectBookingParams{TenantID: a.TenantID, EmployeeID: self, ProjectID: p.ID, TaskID: in.TaskID,
			Day: in.Day, Minutes: in.Minutes, Billable: p.Billable, Note: clean(in.Note)})
		return err
	})
	return out, err
}

// DeleteProjectBooking removes a booking in an open month (owner or HR).
func (s *Service) DeleteProjectBooking(ctx context.Context, a Actor, id uuid.UUID) error {
	return s.tx(ctx, a, func(q *store.Queries) error {
		b, err := q.GetProjectBooking(ctx, id)
		if err != nil {
			return apperr.NotFound("Die Buchung")
		}
		own := a.EmployeeID.Valid && a.EmployeeID.UUID == b.EmployeeID
		if !own && !a.Is(RoleHR) {
			return apperr.NotFound("Die Buchung")
		}
		locked, err := monthLocked(ctx, q, b.EmployeeID, b.Day)
		if err != nil {
			return err
		}
		if locked {
			return apperr.Conflict("time.month_locked", "Der Monat ist bereits abgeschlossen.")
		}
		if err := q.DeleteProjectBooking(ctx, id); err != nil {
			return err
		}
		return audit(ctx, q, a, "project_booking.deleted", "project_time_booking", id, nil)
	})
}
