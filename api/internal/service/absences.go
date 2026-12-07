package service

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/domain/vacation"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// AbsenceTypeInput creates or edits an absence type.
type AbsenceTypeInput struct {
	Code            string `json:"code"`
	Name            string `json:"name"`
	Color           string `json:"color"`
	Paid            bool   `json:"paid"`
	NeedsApproval   bool   `json:"needsApproval"`
	DeductsVacation bool   `json:"deductsVacation"`
	CountsAsWork    bool   `json:"countsAsWork"`
}

// ListAbsenceTypes lists types.
func (s *Service) ListAbsenceTypes(ctx context.Context, a Actor) ([]store.AbsenceType, error) {
	var out []store.AbsenceType
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListAbsenceTypes(ctx)
		return err
	})
	return out, err
}

// SaveAbsenceType creates or updates a type (HR).
func (s *Service) SaveAbsenceType(ctx context.Context, a Actor, id uuid.UUID, in AbsenceTypeInput) (store.AbsenceType, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.AbsenceType{}, err
	}
	v := apperr.V{}
	v.Check(id == uuid.Nil && (len(in.Code) < 2 || len(in.Code) > 4), "code", "Kürzel mit 2 bis 4 Zeichen.")
	v.Check(len(clean(in.Name)) < 2, "name", "Bitte einen Namen angeben.")
	v.Check(!strings.HasPrefix(in.Color, "#") || len(in.Color) != 7, "color", "Farbe als #RRGGBB.")
	if err := v.Err(); err != nil {
		return store.AbsenceType{}, err
	}
	var out store.AbsenceType
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if id == uuid.Nil {
			out, err = q.CreateAbsenceType(ctx, store.CreateAbsenceTypeParams{TenantID: a.TenantID, Code: strings.ToUpper(in.Code), Name: clean(in.Name), Color: in.Color,
				Paid: in.Paid, NeedsApproval: in.NeedsApproval, DeductsVacation: in.DeductsVacation, CountsAsWork: in.CountsAsWork})
		} else {
			out, err = q.UpdateAbsenceType(ctx, store.UpdateAbsenceTypeParams{ID: id, Name: clean(in.Name), Color: in.Color, Paid: in.Paid,
				NeedsApproval: in.NeedsApproval, DeductsVacation: in.DeductsVacation, CountsAsWork: in.CountsAsWork})
		}
		return err
	})
	return out, err
}

// workWeekFor derives the working days of an employee from the current contract and model.
func workWeekFor(ctx context.Context, q *store.Queries, emp uuid.UUID, day types.Date) (vacation.WorkWeek, error) {
	cs, err := q.ListContracts(ctx, emp)
	if err != nil {
		return vacation.WorkWeek{}, err
	}
	for _, c := range cs {
		if !day.Before(c.ValidFrom) && (c.ValidTo == nil || !day.After(*c.ValidTo)) {
			days, err := q.ListModelDays(ctx, c.WorkTimeModelID)
			if err != nil {
				return vacation.WorkWeek{}, err
			}
			var w vacation.WorkWeek
			n := 0
			for _, d := range days {
				if d.TargetMinutes > 0 {
					w[d.Weekday] = true
					n++
				}
			}
			if n > 0 && n == int(c.WorkDaysPerWeek) {
				return w, nil
			}
			return vacation.WeekFromDays(int(c.WorkDaysPerWeek)), nil
		}
	}
	return vacation.WeekFromDays(5), nil
}

func holidayFn(ctx context.Context, q *store.Queries, loc uuid.NullUUID, from, to types.Date) (vacation.HolidayFn, error) {
	m := map[types.Date]bool{}
	if loc.Valid {
		hs, err := q.ListHolidaysForLocation(ctx, store.ListHolidaysForLocationParams{ID: loc.UUID, FromDay: from, ToDay: to})
		if err != nil {
			return nil, err
		}
		for _, h := range hs {
			m[h.Day] = h.HalfDay
		}
	}
	return func(d types.Date) (bool, bool) { half, ok := m[d]; return ok, half }, nil
}

// AbsenceInput requests an absence.
type AbsenceInput struct {
	EmployeeID           uuid.NullUUID `json:"employeeId"`
	TypeID               uuid.UUID     `json:"typeId"`
	StartDate            types.Date    `json:"startDate"`
	EndDate              types.Date    `json:"endDate"`
	HalfDayStart         bool          `json:"halfDayStart"`
	HalfDayEnd           bool          `json:"halfDayEnd"`
	SubstituteEmployeeID uuid.NullUUID `json:"substituteEmployeeId"`
	Note                 string        `json:"note"`
}

// AbsencePreview tells the requester what a request costs.
type AbsencePreview struct {
	Days       float64          `json:"days"`
	Balance    vacation.Balance `json:"balance"`
	Holidays   []string         `json:"holidays"`
	Conflicts  int32            `json:"conflicts"`
	TeamAbsent []string         `json:"teamAbsent"`
}

func (s *Service) preview(ctx context.Context, q *store.Queries, a Actor, emp store.Employee, t store.AbsenceType, in AbsenceInput) (AbsencePreview, error) {
	var out AbsencePreview
	week, err := workWeekFor(ctx, q, emp.ID, in.StartDate)
	if err != nil {
		return out, err
	}
	hol, err := holidayFn(ctx, q, emp.LocationID, in.StartDate, in.EndDate)
	if err != nil {
		return out, err
	}
	out.Days = vacation.CountDays(vacation.Request{Start: in.StartDate, End: in.EndDate, HalfDayStart: in.HalfDayStart, HalfDayEnd: in.HalfDayEnd}, week, hol)
	out.Holidays = []string{}
	if emp.LocationID.Valid {
		hs, err := q.ListHolidaysForLocation(ctx, store.ListHolidaysForLocationParams{ID: emp.LocationID.UUID, FromDay: in.StartDate, ToDay: in.EndDate})
		if err != nil {
			return out, err
		}
		for _, h := range hs {
			out.Holidays = append(out.Holidays, h.Day.Format("02.01.")+" "+h.Name)
		}
	}
	out.Balance, err = s.balance(ctx, q, emp, in.StartDate.Year())
	if err != nil {
		return out, err
	}
	out.Conflicts, err = q.OverlappingAbsences(ctx, store.OverlappingAbsencesParams{EmployeeID: emp.ID, FromDay: in.StartDate, ToDay: in.EndDate})
	if err != nil {
		return out, err
	}
	out.TeamAbsent = []string{}
	if emp.TeamID.Valid {
		others, err := q.ListAbsences(ctx, store.ListAbsencesParams{FromDay: in.StartDate, ToDay: in.EndDate, TeamIds: []uuid.UUID{emp.TeamID.UUID}, Status: ptr("approved")})
		if err != nil {
			return out, err
		}
		for _, o := range others {
			if o.EmployeeID != emp.ID {
				out.TeamAbsent = append(out.TeamAbsent, fmt.Sprintf("%s %s (%s–%s)", o.FirstName, o.LastName, o.StartDate.Format("02.01."), o.EndDate.Format("02.01.")))
			}
		}
	}
	return out, nil
}

// balance computes the vacation balance of a year.
func (s *Service) balance(ctx context.Context, q *store.Queries, emp store.Employee, year int) (vacation.Balance, error) {
	b := vacation.Balance{Year: year}
	en, err := q.GetEntitlement(ctx, store.GetEntitlementParams{EmployeeID: emp.ID, Year: int16(year)})
	if err == nil {
		b.Entitlement, b.CarriedOver, b.Expired = en.DaysTotal, en.DaysCarriedOver, en.DaysExpired
	} else {
		cs, err := q.ListContracts(ctx, emp.ID)
		if err != nil {
			return b, err
		}
		if len(cs) > 0 {
			b.Entitlement = vacation.ProRata(cs[0].VacationDaysPerYear, year, emp.EntryDate, emp.ExitDate)
		}
	}
	today := types.DateOf(s.Now())
	taken, err := q.VacationDaysUsedBefore(ctx, store.VacationDaysUsedBeforeParams{EmployeeID: emp.ID, Year: int32(year), UntilDay: today})
	if err != nil {
		return b, err
	}
	approved, err := q.VacationDaysUsed(ctx, store.VacationDaysUsedParams{EmployeeID: emp.ID, Statuses: []string{"approved"}, Year: int32(year)})
	if err != nil {
		return b, err
	}
	pending, err := q.VacationDaysUsed(ctx, store.VacationDaysUsedParams{EmployeeID: emp.ID, Statuses: []string{"pending"}, Year: int32(year)})
	if err != nil {
		return b, err
	}
	b.Taken, b.Planned, b.Pending = taken, approved-taken, pending
	return b.Compute(), nil
}

func (in AbsenceInput) validate() error {
	v := apperr.V{}
	v.Check(in.TypeID == uuid.Nil, "typeId", "Bitte eine Abwesenheitsart wählen.")
	v.Check(in.StartDate.IsZero(), "startDate", "Bitte den Beginn angeben.")
	v.Check(in.EndDate.IsZero() || in.EndDate.Before(in.StartDate), "endDate", "Das Ende muss nach dem Beginn liegen.")
	v.Check(!in.EndDate.IsZero() && in.EndDate.Sub(in.StartDate.Time).Hours() > 24*366, "endDate", "Höchstens ein Jahr.")
	v.Check(in.StartDate.Year() != in.EndDate.Year(), "endDate", "Bitte Abwesenheiten über den Jahreswechsel getrennt beantragen.")
	v.Check(len(in.Note) > 500, "note", "Höchstens 500 Zeichen.")
	return v.Err()
}

// PreviewAbsence computes days and balance without saving.
func (s *Service) PreviewAbsence(ctx context.Context, a Actor, in AbsenceInput) (AbsencePreview, error) {
	if err := in.validate(); err != nil {
		return AbsencePreview{}, err
	}
	id, err := s.resolveEmployee(a, in.EmployeeID)
	if err != nil {
		return AbsencePreview{}, err
	}
	var out AbsencePreview
	err = s.tx(ctx, a, func(q *store.Queries) error {
		emp, err := s.canSeeEmployee(ctx, q, a, id)
		if err != nil {
			return err
		}
		t, err := q.GetAbsenceType(ctx, in.TypeID)
		if err != nil {
			return apperr.NotFound("Die Abwesenheitsart")
		}
		out, err = s.preview(ctx, q, a, emp, t, in)
		return err
	})
	return out, err
}

// CreateAbsence files an absence. Types without approval (e.g. sick leave) are recorded directly.
func (s *Service) CreateAbsence(ctx context.Context, a Actor, in AbsenceInput) (store.Absence, error) {
	if err := in.validate(); err != nil {
		return store.Absence{}, err
	}
	id, err := s.resolveEmployee(a, in.EmployeeID)
	if err != nil {
		return store.Absence{}, err
	}
	var out store.Absence
	err = s.tx(ctx, a, func(q *store.Queries) error {
		emp, err := s.canSeeEmployee(ctx, q, a, id)
		if err != nil {
			return err
		}
		t, err := q.GetAbsenceType(ctx, in.TypeID)
		if err != nil {
			return apperr.NotFound("Die Abwesenheitsart")
		}
		for d := in.StartDate; !d.After(in.EndDate); d = (types.Date{Time: d.AddDate(0, 1, 0)}) {
			if locked, err := monthLocked(ctx, q, id, d); err != nil {
				return err
			} else if locked {
				return apperr.Conflict("time.month_locked", "Der Zeitraum liegt in einem abgeschlossenen Monat.")
			}
		}
		pv, err := s.preview(ctx, q, a, emp, t, in)
		if err != nil {
			return err
		}
		if pv.Conflicts > 0 {
			return apperr.Conflict("absence.overlap", "Für diesen Zeitraum gibt es bereits eine Abwesenheit.")
		}
		if pv.Days <= 0 {
			return apperr.Unprocessable("absence.no_workdays", "Im gewählten Zeitraum liegen keine Arbeitstage.")
		}
		if t.DeductsVacation && pv.Days > pv.Balance.Remaining-pv.Balance.Pending {
			return apperr.Unprocessable("absence.balance", fmt.Sprintf("Nicht genügend Resturlaub: %.1f Tage verfügbar, %.1f beantragt.", pv.Balance.Remaining-pv.Balance.Pending, pv.Days))
		}
		status := "pending"
		manager := a.Is(RoleHR) || (a.Role == RoleTeamLead && !(a.EmployeeID.Valid && a.EmployeeID.UUID == id))
		if !t.NeedsApproval || manager {
			status = "approved"
		}
		out, err = q.InsertAbsence(ctx, store.InsertAbsenceParams{TenantID: a.TenantID, EmployeeID: id, TypeID: t.ID, StartDate: in.StartDate, EndDate: in.EndDate,
			HalfDayStart: in.HalfDayStart, HalfDayEnd: in.HalfDayEnd, Days: pv.Days, Status: status, SubstituteEmployeeID: in.SubstituteEmployeeID,
			Note: clean(in.Note), RequestedBy: nullUUID(a.UserID)})
		if err != nil {
			return err
		}
		if err := audit(ctx, q, a, "absence.created", "absence", out.ID, map[string]any{"type": t.Code, "days": pv.Days, "status": status}); err != nil {
			return err
		}
		if status == "approved" {
			if err := q.InsertAbsenceApproval(ctx, store.InsertAbsenceApprovalParams{TenantID: a.TenantID, AbsenceID: out.ID, DecidedBy: a.UserID, Decision: "approved", Note: "Direkt erfasst"}); err != nil {
				return err
			}
			return s.recompute(ctx, q, a.TenantID, []uuid.UUID{id}, in.StartDate, in.EndDate)
		}
		return notifyLeads(ctx, q, a.TenantID, id, "absence.requested", t.Name+" beantragt",
			fmt.Sprintf("%s %s: %s bis %s (%.1f Tage)", emp.FirstName, emp.LastName, in.StartDate.Format("02.01."), in.EndDate.Format("02.01.2006"), pv.Days), "/genehmigungen")
	})
	return out, err
}

// AbsenceFilter filters absences.
type AbsenceFilter struct {
	From, To   types.Date
	EmployeeID uuid.NullUUID
	Status     string
	TeamID     uuid.NullUUID
}

// ListAbsences lists absences in scope. Employees see their own; the team calendar is separate.
func (s *Service) ListAbsences(ctx context.Context, a Actor, f AbsenceFilter) ([]store.ListAbsencesRow, error) {
	p := store.ListAbsencesParams{FromDay: f.From, ToDay: f.To, EmployeeID: f.EmployeeID}
	if f.Status != "" {
		p.Status = &f.Status
	}
	if a.Is(RoleHR, RoleTeamLead) {
		p.TeamIds = a.TeamScope()
		if f.TeamID.Valid {
			if p.TeamIds != nil && !contains(p.TeamIds, f.TeamID.UUID) {
				return nil, apperr.Forbidden("Kein Zugriff auf dieses Team.")
			}
			p.TeamIds = []uuid.UUID{f.TeamID.UUID}
		}
		if a.Role == RoleTeamLead && f.EmployeeID.Valid && a.EmployeeID == f.EmployeeID {
			p.TeamIds = nil
		}
	} else {
		self, err := a.Self()
		if err != nil {
			return nil, err
		}
		p.EmployeeID = nullUUID(self)
	}
	var out []store.ListAbsencesRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListAbsences(ctx, p)
		return err
	})
	return out, err
}

// CalendarEntry is a team calendar item without private details.
type CalendarEntry struct {
	EmployeeID uuid.UUID  `json:"employeeId"`
	Name       string     `json:"name"`
	StartDate  types.Date `json:"startDate"`
	EndDate    types.Date `json:"endDate"`
	Kind       string     `json:"kind"` // "absent" for colleagues, the type for own/managed
	Color      string     `json:"color"`
	Status     string     `json:"status"`
}

// TeamCalendar shows who is away. Colleagues only see "abwesend", never the reason (DSGVO).
func (s *Service) TeamCalendar(ctx context.Context, a Actor, from, to types.Date) ([]CalendarEntry, error) {
	var out []CalendarEntry
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var teams []uuid.UUID
		if a.Is(RoleHR) {
			teams = nil
		} else if a.Role == RoleTeamLead {
			teams = a.TeamScope()
		} else {
			self, err := a.Self()
			if err != nil {
				return err
			}
			e, err := q.GetEmployee(ctx, self)
			if err != nil {
				return err
			}
			if !e.TeamID.Valid {
				teams = []uuid.UUID{uuid.Nil}
			} else {
				teams = []uuid.UUID{e.TeamID.UUID}
			}
		}
		rows, err := q.ListAbsences(ctx, store.ListAbsencesParams{FromDay: from, ToDay: to, TeamIds: teams})
		if err != nil {
			return err
		}
		out = make([]CalendarEntry, 0, len(rows))
		for _, r := range rows {
			if r.Status == "rejected" || r.Status == "cancelled" {
				continue
			}
			e := CalendarEntry{EmployeeID: r.EmployeeID, Name: r.FirstName + " " + r.LastName, StartDate: r.StartDate, EndDate: r.EndDate, Kind: r.TypeName, Color: r.Color, Status: r.Status}
			own := a.EmployeeID.Valid && a.EmployeeID.UUID == r.EmployeeID
			if !a.Is(RoleHR, RoleTeamLead) && !own {
				e.Kind, e.Color = "Abwesend", "#94a3b8"
			}
			out = append(out, e)
		}
		return nil
	})
	return out, err
}

func (s *Service) decideAbsence(ctx context.Context, a Actor, id uuid.UUID, decision string, note string) (store.Absence, error) {
	var out store.Absence
	err := s.tx(ctx, a, func(q *store.Queries) error {
		ab, err := q.GetAbsence(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Antrag")
		}
		self := a.EmployeeID.Valid && a.EmployeeID.UUID == ab.EmployeeID
		if decision == "cancelled" && self {
			if _, err := s.canSeeEmployee(ctx, q, a, ab.EmployeeID); err != nil {
				return err
			}
			if ab.Status == "approved" && !ab.StartDate.After(types.DateOf(s.Now())) {
				return apperr.Conflict("absence.started", "Begonnene Abwesenheiten kann nur die Personalabteilung stornieren.")
			}
		} else if _, err := s.canManageEmployee(ctx, q, a, ab.EmployeeID); err != nil {
			return err
		}
		switch decision {
		case "approved", "rejected":
			if ab.Status != "pending" {
				return apperr.Conflict("absence.state", "Der Antrag wurde bereits entschieden.")
			}
		case "cancelled":
			if ab.Status != "pending" && ab.Status != "approved" {
				return apperr.Conflict("absence.state", "Der Antrag ist nicht mehr aktiv.")
			}
		}
		if locked, err := monthLocked(ctx, q, ab.EmployeeID, ab.StartDate); err != nil {
			return err
		} else if locked {
			return apperr.Conflict("time.month_locked", "Der Zeitraum liegt in einem abgeschlossenen Monat.")
		}
		if decision == "approved" {
			t, err := q.GetAbsenceType(ctx, ab.TypeID)
			if err != nil {
				return err
			}
			if t.DeductsVacation {
				emp, err := q.GetEmployee(ctx, ab.EmployeeID)
				if err != nil {
					return err
				}
				b, err := s.balance(ctx, q, emp, ab.StartDate.Year())
				if err != nil {
					return err
				}
				if ab.Days > b.Remaining {
					return apperr.Unprocessable("absence.balance", fmt.Sprintf("Nicht genügend Resturlaub (%.1f Tage).", b.Remaining))
				}
			}
		}
		out, err = q.SetAbsenceStatus(ctx, store.SetAbsenceStatusParams{ID: id, Status: decision})
		if err != nil {
			return err
		}
		if err := q.InsertAbsenceApproval(ctx, store.InsertAbsenceApprovalParams{TenantID: a.TenantID, AbsenceID: id, DecidedBy: a.UserID, Decision: decision, Note: clean(note)}); err != nil {
			return err
		}
		if err := audit(ctx, q, a, "absence."+decision, "absence", id, nil); err != nil {
			return err
		}
		if err := s.recompute(ctx, q, a.TenantID, []uuid.UUID{ab.EmployeeID}, ab.StartDate, ab.EndDate); err != nil {
			return err
		}
		if !self {
			titles := map[string]string{"approved": "Antrag genehmigt", "rejected": "Antrag abgelehnt", "cancelled": "Abwesenheit storniert"}
			return notifyEmployee(ctx, q, a.TenantID, ab.EmployeeID, "absence."+decision, titles[decision],
				fmt.Sprintf("%s bis %s. %s", ab.StartDate.Format("02.01."), ab.EndDate.Format("02.01.2006"), clean(note)), "/abwesenheiten")
		}
		return nil
	})
	return out, err
}

// ApproveAbsence approves a pending request.
func (s *Service) ApproveAbsence(ctx context.Context, a Actor, id uuid.UUID, in DecisionInput) (store.Absence, error) {
	return s.decideAbsence(ctx, a, id, "approved", in.Note)
}

// RejectAbsence rejects with a reason.
func (s *Service) RejectAbsence(ctx context.Context, a Actor, id uuid.UUID, in DecisionInput) (store.Absence, error) {
	if len(clean(in.Note)) < 3 {
		return store.Absence{}, apperr.Validation(map[string]string{"note": "Bitte die Ablehnung begründen."})
	}
	return s.decideAbsence(ctx, a, id, "rejected", in.Note)
}

// CancelAbsence cancels a request or a future absence.
func (s *Service) CancelAbsence(ctx context.Context, a Actor, id uuid.UUID, in DecisionInput) (store.Absence, error) {
	return s.decideAbsence(ctx, a, id, "cancelled", in.Note)
}

// AbsenceDetail is an absence with its decision log.
type AbsenceDetail struct {
	Absence   store.Absence                   `json:"absence"`
	Type      store.AbsenceType               `json:"type"`
	Approvals []store.ListAbsenceApprovalsRow `json:"approvals"`
}

// GetAbsence returns one absence.
func (s *Service) GetAbsence(ctx context.Context, a Actor, id uuid.UUID) (AbsenceDetail, error) {
	var out AbsenceDetail
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if out.Absence, err = q.GetAbsence(ctx, id); err != nil {
			return apperr.NotFound("Die Abwesenheit")
		}
		if _, err := s.canSeeEmployee(ctx, q, a, out.Absence.EmployeeID); err != nil {
			return err
		}
		if out.Type, err = q.GetAbsenceType(ctx, out.Absence.TypeID); err != nil {
			return err
		}
		out.Approvals, err = q.ListAbsenceApprovals(ctx, id)
		return err
	})
	return out, err
}

// EntitlementView is an entitlement row with computed balance.
type EntitlementView struct {
	EmployeeID  uuid.UUID        `json:"employeeId"`
	Name        string           `json:"name"`
	PersonnelNo string           `json:"personnelNo"`
	Balance     vacation.Balance `json:"balance"`
}

// ListEntitlements: own balance for employees, team for leads, all for HR.
func (s *Service) ListEntitlements(ctx context.Context, a Actor, year int, emp uuid.NullUUID) ([]EntitlementView, error) {
	var out []EntitlementView
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var emps []store.Employee
		if emp.Valid || !a.Is(RoleHR, RoleTeamLead) {
			id, err := s.resolveEmployee(a, emp)
			if err != nil {
				return err
			}
			e, err := s.canSeeEmployee(ctx, q, a, id)
			if err != nil {
				return err
			}
			emps = []store.Employee{e}
		} else {
			rows, err := q.ListEmployees(ctx, store.ListEmployeesParams{TeamIds: a.TeamScope(), Lim: 1000})
			if err != nil {
				return err
			}
			for _, r := range rows {
				e, err := q.GetEmployee(ctx, r.ID)
				if err != nil {
					return err
				}
				emps = append(emps, e)
			}
		}
		for _, e := range emps {
			b, err := s.balance(ctx, q, e, year)
			if err != nil {
				return err
			}
			out = append(out, EntitlementView{EmployeeID: e.ID, Name: e.FirstName + " " + e.LastName, PersonnelNo: e.PersonnelNo, Balance: b})
		}
		return nil
	})
	if out == nil {
		out = []EntitlementView{}
	}
	return out, err
}

// EntitlementInput sets a year's entitlement.
type EntitlementInput struct {
	DaysTotal        float64     `json:"daysTotal"`
	DaysCarriedOver  float64     `json:"daysCarriedOver"`
	CarryOverExpires *types.Date `json:"carryOverExpires"`
}

// SetEntitlement stores the entitlement for a year (HR).
func (s *Service) SetEntitlement(ctx context.Context, a Actor, emp uuid.UUID, year int, in EntitlementInput) (store.AbsenceEntitlement, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.AbsenceEntitlement{}, err
	}
	v := apperr.V{}
	v.Check(in.DaysTotal < 0 || in.DaysTotal > 60, "daysTotal", "Zwischen 0 und 60 Tagen.")
	v.Check(in.DaysCarriedOver < 0 || in.DaysCarriedOver > 60, "daysCarriedOver", "Zwischen 0 und 60 Tagen.")
	if err := v.Err(); err != nil {
		return store.AbsenceEntitlement{}, err
	}
	if in.CarryOverExpires == nil && in.DaysCarriedOver > 0 {
		d := types.NewDate(year, 3, 31) // §7 Abs. 3 BUrlG
		in.CarryOverExpires = &d
	}
	var out store.AbsenceEntitlement
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.UpsertEntitlement(ctx, store.UpsertEntitlementParams{TenantID: a.TenantID, EmployeeID: emp, Year: int16(year), DaysTotal: in.DaysTotal,
			DaysCarriedOver: in.DaysCarriedOver, CarryOverExpires: in.CarryOverExpires})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "entitlement.set", "employee", emp, map[string]any{"year": year, "days": in.DaysTotal})
	})
	return out, err
}
