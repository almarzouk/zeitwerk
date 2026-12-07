package service

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// AuditFilter filters the audit log.
type AuditFilter struct {
	Entity string
	Action string
	Limit  int
	Offset int
}

// ListAudit returns the tenant's audit log (admin and HR).
func (s *Service) ListAudit(ctx context.Context, a Actor, f AuditFilter) ([]store.ListAuditRow, error) {
	if err := a.Require(RoleHR); err != nil {
		return nil, err
	}
	if f.Limit <= 0 || f.Limit > 200 {
		f.Limit = 50
	}
	var out []store.ListAuditRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListAudit(ctx, store.ListAuditParams{Entity: f.Entity, Action: f.Action, Lim: int32(f.Limit), Off: int32(max(0, f.Offset))})
		return err
	})
	return out, err
}

// NotificationList is the caller's inbox.
type NotificationList struct {
	Items  []store.Notification `json:"items"`
	Unread int32                `json:"unread"`
}

// ListNotifications returns the caller's latest notifications.
func (s *Service) ListNotifications(ctx context.Context, a Actor) (NotificationList, error) {
	var out NotificationList
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if out.Items, err = q.ListNotifications(ctx, a.UserID); err != nil {
			return err
		}
		out.Unread, err = q.CountUnreadNotifications(ctx, a.UserID)
		return err
	})
	return out, err
}

// MarkNotificationRead marks one (id set) or all notifications as read.
func (s *Service) MarkNotificationRead(ctx context.Context, a Actor, id uuid.UUID) error {
	return s.tx(ctx, a, func(q *store.Queries) error {
		if id == uuid.Nil {
			return q.MarkAllNotificationsRead(ctx, a.UserID)
		}
		return q.MarkNotificationRead(ctx, store.MarkNotificationReadParams{ID: id, UserID: a.UserID})
	})
}

// DataRequestInput files a data subject request (Art. 15 / Art. 17 DSGVO).
type DataRequestInput struct {
	EmployeeID uuid.NullUUID `json:"employeeId"`
	Kind       string        `json:"kind"`
	Note       string        `json:"note"`
}

// ListDataRequests lists requests: own for employees, all for HR.
func (s *Service) ListDataRequests(ctx context.Context, a Actor) ([]store.ListDataRequestsRow, error) {
	filter := uuid.NullUUID{}
	if !a.Is(RoleHR) {
		self, err := a.Self()
		if err != nil {
			return nil, err
		}
		filter = nullUUID(self)
	}
	var out []store.ListDataRequestsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListDataRequests(ctx, filter)
		return err
	})
	return out, err
}

// CreateDataRequest files a request for the caller, or for any employee when HR records it.
func (s *Service) CreateDataRequest(ctx context.Context, a Actor, in DataRequestInput) (store.DataRequest, error) {
	v := apperr.V{}
	v.Check(in.Kind != "export" && in.Kind != "erasure", "kind", "Bitte Auskunft oder Löschung wählen.")
	v.Check(len(in.Note) > 1000, "note", "Höchstens 1000 Zeichen.")
	if err := v.Err(); err != nil {
		return store.DataRequest{}, err
	}
	emp := in.EmployeeID
	if !emp.Valid || !a.Is(RoleHR) {
		self, err := a.Self()
		if err != nil {
			return store.DataRequest{}, err
		}
		emp = nullUUID(self)
	}
	var out store.DataRequest
	err := s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := q.GetEmployee(ctx, emp.UUID); err != nil {
			return apperr.NotFound("Der Mitarbeiter")
		}
		var err error
		out, err = q.InsertDataRequest(ctx, store.InsertDataRequestParams{TenantID: a.TenantID, EmployeeID: emp.UUID, Kind: in.Kind, Note: clean(in.Note), RequestedBy: nullUUID(a.UserID)})
		if err != nil {
			return err
		}
		if err := audit(ctx, q, a, "data_request.created", "data_request", out.ID, map[string]any{"kind": in.Kind}); err != nil {
			return err
		}
		hr, err := q.UserIDsByRoles(ctx, []string{RoleHR, RoleAdmin})
		if err != nil {
			return err
		}
		for _, u := range hr {
			if err := notify(ctx, q, a.TenantID, u, "data_request.created", "Neue Datenschutzanfrage", "Eine Anfrage nach DSGVO wartet auf Bearbeitung.", "/datenschutzanfragen"); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

// DecideDataRequestInput completes or rejects a request.
type DecideDataRequestInput struct {
	Status string `json:"status"` // done | rejected
	Note   string `json:"note"`
}

// DecideDataRequest closes a request (HR). Completing an erasure anonymises the employee.
func (s *Service) DecideDataRequest(ctx context.Context, a Actor, id uuid.UUID, in DecideDataRequestInput) (store.DataRequest, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.DataRequest{}, err
	}
	v := apperr.V{}
	v.Check(in.Status != "done" && in.Status != "rejected", "status", "Ungültiger Status.")
	v.Check(in.Status == "rejected" && len(clean(in.Note)) < 10, "note", "Bitte die Ablehnung begründen (mindestens 10 Zeichen).")
	v.Check(len(in.Note) > 1000, "note", "Höchstens 1000 Zeichen.")
	if err := v.Err(); err != nil {
		return store.DataRequest{}, err
	}
	var out store.DataRequest
	err := s.tx(ctx, a, func(q *store.Queries) error {
		r, err := q.GetDataRequest(ctx, id)
		if err != nil {
			return apperr.NotFound("Die Anfrage")
		}
		if r.Status != "open" {
			return apperr.Conflict("data_request.closed", "Die Anfrage ist bereits abgeschlossen.")
		}
		if r.Kind == "erasure" && in.Status == "done" {
			if err := s.anonymize(ctx, q, r.EmployeeID); err != nil {
				return err
			}
		}
		out, err = q.CompleteDataRequest(ctx, store.CompleteDataRequestParams{ID: id, Status: in.Status, HandledBy: nullUUID(a.UserID), Note: clean(in.Note)})
		if err != nil {
			return err
		}
		if err := audit(ctx, q, a, "data_request."+in.Status, "data_request", id, map[string]any{"kind": r.Kind}); err != nil {
			return err
		}
		if r.RequestedBy.Valid && !(r.Kind == "erasure" && in.Status == "done") {
			return notify(ctx, q, a.TenantID, r.RequestedBy.UUID, "data_request.decided", "Datenschutzanfrage bearbeitet", "Ihre Anfrage wurde bearbeitet.", "/profil")
		}
		return nil
	})
	return out, err
}

// anonymize erases personal data of an employee who has left. Time records stay,
// pseudonymised, because § 16 ArbZG and tax law require their retention.
func (s *Service) anonymize(ctx context.Context, q *store.Queries, emp uuid.UUID) error {
	e, err := q.GetEmployee(ctx, emp)
	if err != nil {
		return apperr.NotFound("Der Mitarbeiter")
	}
	if e.ExitDate == nil || !e.ExitDate.Before(types.DateOf(s.Now())) {
		return apperr.Unprocessable("data_request.still_employed",
			"Eine Löschung ist erst nach dem Austritt möglich. Bitte zuerst das Austrittsdatum setzen.")
	}
	if err := q.AnonymizeEmployee(ctx, emp); err != nil {
		return err
	}
	if err := q.DeleteEmployeeQualifications(ctx, emp); err != nil {
		return err
	}
	if err := q.DeleteEmployeeAvailability(ctx, emp); err != nil {
		return err
	}
	if err := q.ClearEntryGeo(ctx, emp); err != nil {
		return err
	}
	users, err := q.UsersForEmployee(ctx, nullUUID(emp))
	if err != nil {
		return err
	}
	for _, u := range users {
		if err := q.AnonymizeUser(ctx, u); err != nil {
			return err
		}
		if err := q.RevokeAllUserTokens(ctx, u); err != nil {
			return err
		}
	}
	return nil
}

// DataExport is the Art. 15 DSGVO copy of an employee's data.
type DataExport struct {
	GeneratedAt  time.Time                      `json:"generatedAt"`
	Employee     store.Employee                 `json:"employee"`
	Contracts    []store.ListContractsRow       `json:"contracts"`
	TimeEntries  []store.TimeEntry              `json:"timeEntries"`
	Corrections  []store.ListCorrectionsRow     `json:"corrections"`
	Absences     []store.ListAbsencesRow        `json:"absences"`
	Bookings     []store.TimeAccountBooking     `json:"accountBookings"`
	Projects     []store.ListProjectBookingsRow `json:"projectBookings"`
	Availability []store.Availability           `json:"availability"`
	Requests     []store.ListDataRequestsRow    `json:"dataRequests"`
	Notice       string                         `json:"notice"`
}

// ExportPersonalData returns all stored data of an employee: self or HR.
func (s *Service) ExportPersonalData(ctx context.Context, a Actor, emp uuid.UUID) (DataExport, error) {
	if emp == uuid.Nil {
		self, err := a.Self()
		if err != nil {
			return DataExport{}, err
		}
		emp = self
	}
	isSelf := a.EmployeeID.Valid && a.EmployeeID.UUID == emp
	if !isSelf && !a.Is(RoleHR) {
		return DataExport{}, apperr.NotFound("Der Mitarbeiter")
	}
	out := DataExport{GeneratedAt: s.Now(), Notice: "Auskunft nach Art. 15 DSGVO. Zeitdaten werden nach § 16 Abs. 2 ArbZG mindestens zwei Jahre aufbewahrt."}
	since := time.Date(2000, 1, 1, 0, 0, 0, 0, types.Berlin)
	until := s.Now().AddDate(1, 0, 0)
	from, to := types.DateOf(since), types.DateOf(until)
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if out.Employee, err = q.GetEmployee(ctx, emp); err != nil {
			return apperr.NotFound("Der Mitarbeiter")
		}
		if out.Contracts, err = q.ListContracts(ctx, emp); err != nil {
			return err
		}
		if out.TimeEntries, err = q.ListEffectiveEntries(ctx, store.ListEffectiveEntriesParams{EmployeeID: emp, Since: since, Until: until}); err != nil {
			return err
		}
		if out.Corrections, err = q.ListCorrections(ctx, store.ListCorrectionsParams{EmployeeID: nullUUID(emp), Lim: 10000}); err != nil {
			return err
		}
		if out.Absences, err = q.ListAbsences(ctx, store.ListAbsencesParams{FromDay: from, ToDay: to, EmployeeID: nullUUID(emp)}); err != nil {
			return err
		}
		if out.Bookings, err = q.ListBookings(ctx, store.ListBookingsParams{EmployeeID: emp, FromDay: from, ToDay: to}); err != nil {
			return err
		}
		if out.Projects, err = q.ListProjectBookings(ctx, store.ListProjectBookingsParams{FromDay: from, ToDay: to, EmployeeID: nullUUID(emp)}); err != nil {
			return err
		}
		if out.Availability, err = q.ListAvailabilities(ctx, emp); err != nil {
			return err
		}
		if out.Requests, err = q.ListDataRequests(ctx, nullUUID(emp)); err != nil {
			return err
		}
		if a.Demo && s.Cfg.DemoMode {
			return nil
		}
		return audit(ctx, q, a, "personal_data.exported", "employee", emp, nil)
	})
	return out, err
}
