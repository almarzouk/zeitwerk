package service

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/domain/arbzg"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// ---------------------------------------------------------------- templates & requirements

// TemplateInput creates or edits a shift template.
type TemplateInput struct {
	LocationID   uuid.NullUUID `json:"locationId"`
	Name         string        `json:"name"`
	Code         string        `json:"code"`
	StartTime    types.Clock   `json:"startTime"`
	EndTime      types.Clock   `json:"endTime"`
	BreakMinutes int32         `json:"breakMinutes"`
	Color        string        `json:"color"`
	Active       *bool         `json:"active,omitempty"`
}

// ListTemplates lists shift templates.
func (s *Service) ListTemplates(ctx context.Context, a Actor, loc uuid.NullUUID) ([]store.ShiftTemplate, error) {
	if err := a.Require(RoleEmployee, RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ShiftTemplate
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListShiftTemplates(ctx, loc)
		return err
	})
	return out, err
}

func shiftLength(start, end types.Clock) int {
	l := end.Minutes - start.Minutes
	if l <= 0 {
		l += 24 * 60 // overnight
	}
	return l
}

// SaveTemplate creates or updates a template (lead or HR).
func (s *Service) SaveTemplate(ctx context.Context, a Actor, id uuid.UUID, in TemplateInput) (store.ShiftTemplate, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return store.ShiftTemplate{}, err
	}
	v := apperr.V{}
	v.Check(len(clean(in.Name)) < 2, "name", "Bitte einen Namen angeben.")
	v.Check(len(clean(in.Code)) < 1 || len(in.Code) > 4, "code", "Kürzel mit 1 bis 4 Zeichen.")
	length := shiftLength(in.StartTime, in.EndTime)
	v.Check(length > 12*60, "endTime", "Eine Schicht darf höchstens 12 Stunden dauern.")
	v.Check(int(in.BreakMinutes) >= length || in.BreakMinutes < 0, "breakMinutes", "Ungültige Pausenlänge.")
	v.Check(length-int(in.BreakMinutes) > 6*60 && in.BreakMinutes < 30, "breakMinutes", "Über 6 Stunden sind mindestens 30 Minuten Pause nötig (§4 ArbZG).")
	v.Check(length-int(in.BreakMinutes) > 9*60 && in.BreakMinutes < 45, "breakMinutes", "Über 9 Stunden sind mindestens 45 Minuten Pause nötig (§4 ArbZG).")
	v.Check(!strings.HasPrefix(in.Color, "#") || len(in.Color) != 7, "color", "Farbe als #RRGGBB.")
	if err := v.Err(); err != nil {
		return store.ShiftTemplate{}, err
	}
	var out store.ShiftTemplate
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if id == uuid.Nil {
			out, err = q.CreateShiftTemplate(ctx, store.CreateShiftTemplateParams{TenantID: a.TenantID, LocationID: in.LocationID, Name: clean(in.Name),
				Code: strings.ToUpper(clean(in.Code)), StartTime: in.StartTime, EndTime: in.EndTime, BreakMinutes: in.BreakMinutes, Color: in.Color})
		} else {
			active := true
			if in.Active != nil {
				active = *in.Active
			}
			out, err = q.UpdateShiftTemplate(ctx, store.UpdateShiftTemplateParams{ID: id, LocationID: in.LocationID, Name: clean(in.Name),
				Code: strings.ToUpper(clean(in.Code)), StartTime: in.StartTime, EndTime: in.EndTime, BreakMinutes: in.BreakMinutes, Color: in.Color, Active: active})
		}
		return err
	})
	return out, err
}

// RequirementInput adds a staffing requirement.
type RequirementInput struct {
	LocationID      uuid.UUID     `json:"locationId"`
	TemplateID      uuid.UUID     `json:"templateId"`
	Weekday         int16         `json:"weekday"`
	QualificationID uuid.NullUUID `json:"qualificationId"`
	Headcount       int16         `json:"headcount"`
}

// ListRequirements lists the staffing needs of a location.
func (s *Service) ListRequirements(ctx context.Context, a Actor, loc uuid.UUID) ([]store.ListShiftRequirementsRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListShiftRequirementsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListShiftRequirements(ctx, loc)
		return err
	})
	return out, err
}

// CreateRequirement adds a requirement.
func (s *Service) CreateRequirement(ctx context.Context, a Actor, in RequirementInput) (store.ShiftRequirement, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return store.ShiftRequirement{}, err
	}
	v := apperr.V{}
	v.Check(in.Weekday < 1 || in.Weekday > 7, "weekday", "Wochentag 1 (Montag) bis 7 (Sonntag).")
	v.Check(in.Headcount < 1 || in.Headcount > 50, "headcount", "Zwischen 1 und 50 Personen.")
	v.Check(in.LocationID == uuid.Nil || in.TemplateID == uuid.Nil, "templateId", "Bitte Standort und Schichtvorlage wählen.")
	if err := v.Err(); err != nil {
		return store.ShiftRequirement{}, err
	}
	var out store.ShiftRequirement
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.CreateShiftRequirement(ctx, store.CreateShiftRequirementParams{TenantID: a.TenantID, LocationID: in.LocationID, TemplateID: in.TemplateID,
			Weekday: in.Weekday, QualificationID: in.QualificationID, Headcount: in.Headcount})
		return err
	})
	return out, err
}

// DeleteRequirement removes a requirement.
func (s *Service) DeleteRequirement(ctx context.Context, a Actor, id uuid.UUID) error {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error { return q.DeleteShiftRequirement(ctx, id) })
}

// ---------------------------------------------------------------- plans

// canEditPlan: HR always, leads for plans of a team they lead.
func (s *Service) canEditPlan(a Actor, p store.ShiftPlan) error {
	if a.Is(RoleHR) {
		return nil
	}
	if a.Role == RoleTeamLead && p.TeamID.Valid && contains(a.LedTeams, p.TeamID.UUID) {
		return nil
	}
	return apperr.Forbidden("Sie können nur Dienstpläne Ihres eigenen Teams bearbeiten.")
}

// ListPlans lists plans in a period.
func (s *Service) ListPlans(ctx context.Context, a Actor, loc uuid.NullUUID, from, to types.Date) ([]store.ListShiftPlansRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListShiftPlansRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListShiftPlans(ctx, store.ListShiftPlansParams{LocationID: loc, FromDay: from, ToDay: to})
		return err
	})
	return out, err
}

// PlanInput creates a weekly plan.
type PlanInput struct {
	LocationID       uuid.UUID     `json:"locationId"`
	TeamID           uuid.NullUUID `json:"teamId"`
	WeekStart        types.Date    `json:"weekStart"`
	FromRequirements bool          `json:"fromRequirements"`
	CopyFromPrevious bool          `json:"copyFromPrevious"`
}

// CreatePlan creates a draft plan, optionally pre-filled from requirements or last week.
func (s *Service) CreatePlan(ctx context.Context, a Actor, in PlanInput) (store.ShiftPlan, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return store.ShiftPlan{}, err
	}
	if in.WeekStart.IsZero() || in.WeekStart.ISOWeekday() != 1 {
		return store.ShiftPlan{}, apperr.Validation(map[string]string{"weekStart": "Die Woche muss an einem Montag beginnen."})
	}
	if a.Role == RoleTeamLead && !(in.TeamID.Valid && contains(a.LedTeams, in.TeamID.UUID)) {
		return store.ShiftPlan{}, apperr.Forbidden("Sie können nur für Ihr eigenes Team planen.")
	}
	var out store.ShiftPlan
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.CreateShiftPlan(ctx, store.CreateShiftPlanParams{TenantID: a.TenantID, LocationID: in.LocationID, TeamID: in.TeamID, WeekStart: in.WeekStart, CreatedBy: nullUUID(a.UserID)})
		if err != nil {
			return err
		}
		switch {
		case in.CopyFromPrevious:
			prev, err := q.GetShiftPlanByWeek(ctx, store.GetShiftPlanByWeekParams{LocationID: in.LocationID, WeekStart: in.WeekStart.AddDays(-7)})
			if err != nil {
				return apperr.NotFound("Der Plan der Vorwoche")
			}
			shifts, err := q.ListShiftsForPlan(ctx, prev.ID)
			if err != nil {
				return err
			}
			assigns, err := q.ListAssignmentsForPlan(ctx, prev.ID)
			if err != nil {
				return err
			}
			for _, sh := range shifts {
				ns, err := q.InsertShift(ctx, store.InsertShiftParams{TenantID: a.TenantID, PlanID: out.ID, TemplateID: sh.TemplateID,
					StartsAt: sh.StartsAt.AddDate(0, 0, 7), EndsAt: sh.EndsAt.AddDate(0, 0, 7), BreakMinutes: sh.BreakMinutes,
					QualificationID: sh.QualificationID, IsOpen: sh.IsOpen, Note: sh.Note})
				if err != nil {
					return err
				}
				for _, as := range assigns {
					if as.ShiftID == sh.ID {
						if _, err := q.InsertAssignment(ctx, store.InsertAssignmentParams{TenantID: a.TenantID, ShiftID: ns.ID, EmployeeID: as.EmployeeID}); err != nil {
							return err
						}
					}
				}
			}
		case in.FromRequirements:
			reqs, err := q.ListShiftRequirements(ctx, in.LocationID)
			if err != nil {
				return err
			}
			for _, r := range reqs {
				t, err := q.GetShiftTemplate(ctx, r.TemplateID)
				if err != nil {
					return err
				}
				day := in.WeekStart.AddDays(int(r.Weekday) - 1)
				start := t.StartTime.On(day)
				end := t.EndTime.On(day)
				if !end.After(start) {
					end = t.EndTime.On(day.AddDays(1))
				}
				for i := 0; i < int(r.Headcount); i++ {
					if _, err := q.InsertShift(ctx, store.InsertShiftParams{TenantID: a.TenantID, PlanID: out.ID, TemplateID: nullUUID(t.ID), StartsAt: start, EndsAt: end,
						BreakMinutes: t.BreakMinutes, QualificationID: r.QualificationID}); err != nil {
						return err
					}
				}
			}
		}
		return audit(ctx, q, a, "plan.created", "shift_plan", out.ID, map[string]any{"week": in.WeekStart})
	})
	return out, err
}

// PlanEmployee is a person available for a plan.
type PlanEmployee struct {
	ID             uuid.UUID            `json:"id"`
	Name           string               `json:"name"`
	JobTitle       string               `json:"jobTitle"`
	WeeklyMinutes  int32                `json:"weeklyMinutes"`
	PlannedMinutes int                  `json:"plannedMinutes"`
	Qualifications []uuid.UUID          `json:"qualificationIds"`
	AbsentDays     []string             `json:"absentDays"`
	Unavailable    []store.Availability `json:"unavailable"`
}

// PlanDetail is the planning board.
type PlanDetail struct {
	Plan        store.ShiftPlan                   `json:"plan"`
	Location    store.Location                    `json:"location"`
	Shifts      []store.ListShiftsForPlanRow      `json:"shifts"`
	Assignments []store.ListAssignmentsForPlanRow `json:"assignments"`
	Employees   []PlanEmployee                    `json:"employees"`
	Issues      []PlanIssue                       `json:"issues"`
	Templates   []store.ShiftTemplate             `json:"templates"`
	CanEdit     bool                              `json:"canEdit"`
}

// PlanIssue is a validation finding on the board.
type PlanIssue struct {
	ShiftID    uuid.UUID      `json:"shiftId"`
	EmployeeID uuid.NullUUID  `json:"employeeId"`
	Rule       string         `json:"rule"`
	Severity   string         `json:"severity"`
	Message    string         `json:"message"`
	Detail     map[string]any `json:"detail"`
}

var ruleText = map[string]string{
	arbzg.RuleRest11h:  "Ruhezeit unter 11 Stunden (§5 ArbZG)",
	arbzg.RuleDailyMax: "Mehr als 10 Stunden Arbeitszeit (§3 ArbZG)",
	arbzg.RuleBreak6h:  "Pause zu kurz für die Schichtlänge (§4 ArbZG)",
	"overlap":          "Überschneidende Schichten",
	"qualification":    "Erforderliche Qualifikation fehlt",
	"absence":          "Mitarbeiter ist an diesem Tag abwesend",
	"unavailable":      "Mitarbeiter hat sich als nicht verfügbar gemeldet",
	"unstaffed":        "Schicht ist nicht besetzt",
}

// GetPlan returns the planning board with live validation.
func (s *Service) GetPlan(ctx context.Context, a Actor, id uuid.UUID) (PlanDetail, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return PlanDetail{}, err
	}
	var out PlanDetail
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		if out.Plan, err = q.GetShiftPlan(ctx, id); err != nil {
			return apperr.NotFound("Der Dienstplan")
		}
		out.CanEdit = s.canEditPlan(a, out.Plan) == nil
		if out.Location, err = q.GetLocation(ctx, out.Plan.LocationID); err != nil {
			return err
		}
		if out.Shifts, err = q.ListShiftsForPlan(ctx, id); err != nil {
			return err
		}
		if out.Assignments, err = q.ListAssignmentsForPlan(ctx, id); err != nil {
			return err
		}
		if out.Templates, err = q.ListShiftTemplates(ctx, nullUUID(out.Plan.LocationID)); err != nil {
			return err
		}
		out.Employees, err = s.planEmployees(ctx, q, out.Plan, out.Shifts, out.Assignments)
		if err != nil {
			return err
		}
		out.Issues, err = s.validatePlan(ctx, q, out.Plan, out.Shifts, out.Assignments)
		return err
	})
	return out, err
}

func (s *Service) planEmployees(ctx context.Context, q *store.Queries, p store.ShiftPlan, shifts []store.ListShiftsForPlanRow, assigns []store.ListAssignmentsForPlanRow) ([]PlanEmployee, error) {
	emps, err := q.ListEmployees(ctx, store.ListEmployeesParams{LocationID: nullUUID(p.LocationID), TeamID: p.TeamID, Lim: 500})
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, 0, len(emps))
	for _, e := range emps {
		ids = append(ids, e.ID)
	}
	quals, err := q.ListAllEmployeeQualifications(ctx)
	if err != nil {
		return nil, err
	}
	qmap := map[uuid.UUID][]uuid.UUID{}
	for _, eq := range quals {
		qmap[eq.EmployeeID] = append(qmap[eq.EmployeeID], eq.QualificationID)
	}
	abs, err := q.ListAbsencesForEmployees(ctx, store.ListAbsencesForEmployeesParams{Ids: ids, FromDay: p.WeekStart, ToDay: p.WeekStart.AddDays(6)})
	if err != nil {
		return nil, err
	}
	avs, err := q.ListAvailabilitiesForEmployees(ctx, ids)
	if err != nil {
		return nil, err
	}
	shiftByID := map[uuid.UUID]store.ListShiftsForPlanRow{}
	for _, sh := range shifts {
		shiftByID[sh.ID] = sh
	}
	planned := map[uuid.UUID]int{}
	for _, as := range assigns {
		sh := shiftByID[as.ShiftID]
		planned[as.EmployeeID] += int(sh.EndsAt.Sub(sh.StartsAt)/time.Minute) - int(sh.BreakMinutes)
	}
	out := make([]PlanEmployee, 0, len(emps))
	for _, e := range emps {
		pe := PlanEmployee{ID: e.ID, Name: e.FirstName + " " + e.LastName, JobTitle: e.JobTitle, WeeklyMinutes: e.WeeklyMinutes,
			PlannedMinutes: planned[e.ID], Qualifications: qmap[e.ID], AbsentDays: []string{}, Unavailable: []store.Availability{}}
		if pe.Qualifications == nil {
			pe.Qualifications = []uuid.UUID{}
		}
		for _, ab := range abs {
			if ab.EmployeeID != e.ID {
				continue
			}
			for d := ab.StartDate; !d.After(ab.EndDate); d = d.AddDays(1) {
				pe.AbsentDays = append(pe.AbsentDays, d.String())
			}
		}
		for _, av := range avs {
			if av.EmployeeID == e.ID && av.Kind == "unavailable" {
				pe.Unavailable = append(pe.Unavailable, av)
			}
		}
		out = append(out, pe)
	}
	return out, nil
}

// validatePlan checks the plan, including published shifts in adjacent weeks.
func (s *Service) validatePlan(ctx context.Context, q *store.Queries, p store.ShiftPlan, shifts []store.ListShiftsForPlanRow, assigns []store.ListAssignmentsForPlanRow) ([]PlanIssue, error) {
	t, err := q.GetTenant(ctx, p.TenantID)
	if err != nil {
		return nil, err
	}
	issues := []PlanIssue{}
	byShift := map[uuid.UUID][]uuid.UUID{}
	empSet := map[uuid.UUID]bool{}
	for _, as := range assigns {
		byShift[as.ShiftID] = append(byShift[as.ShiftID], as.EmployeeID)
		empSet[as.EmployeeID] = true
	}
	ids := make([]uuid.UUID, 0, len(empSet))
	for id := range empSet {
		ids = append(ids, id)
	}
	weekStart := p.WeekStart.StartIn(types.Berlin)
	others, err := q.ListShiftsForEmployees(ctx, store.ListShiftsForEmployeesParams{Ids: ids, Since: weekStart.Add(-36 * time.Hour), Until: weekStart.Add(8*24*time.Hour + 12*time.Hour)})
	if err != nil {
		return nil, err
	}
	var planned []arbzg.PlannedShift
	for _, o := range others {
		planned = append(planned, arbzg.PlannedShift{ID: o.ID.String(), EmployeeID: o.EmployeeID.String(), Start: o.StartsAt, End: o.EndsAt, Break: time.Duration(o.BreakMinutes) * time.Minute})
	}
	inPlan := map[string]bool{}
	for _, sh := range shifts {
		inPlan[sh.ID.String()] = true
	}
	for _, pi := range arbzg.CheckPlan(ruleConfig(t), planned) {
		if !inPlan[pi.ShiftID] {
			continue
		}
		sid, _ := uuid.Parse(pi.ShiftID)
		eid, _ := uuid.Parse(pi.EmployeeID)
		issues = append(issues, PlanIssue{ShiftID: sid, EmployeeID: nullUUID(eid), Rule: pi.Rule, Severity: pi.Severity, Message: ruleText[pi.Rule], Detail: pi.Detail})
	}
	quals, err := q.ListAllEmployeeQualifications(ctx)
	if err != nil {
		return nil, err
	}
	has := map[[2]uuid.UUID]bool{}
	for _, eq := range quals {
		has[[2]uuid.UUID{eq.EmployeeID, eq.QualificationID}] = true
	}
	abs, err := q.ListAbsencesForEmployees(ctx, store.ListAbsencesForEmployeesParams{Ids: ids, FromDay: p.WeekStart, ToDay: p.WeekStart.AddDays(7)})
	if err != nil {
		return nil, err
	}
	avs, err := q.ListAvailabilitiesForEmployees(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, sh := range shifts {
		emps := byShift[sh.ID]
		if len(emps) == 0 {
			issues = append(issues, PlanIssue{ShiftID: sh.ID, Rule: "unstaffed", Severity: "warning", Message: ruleText["unstaffed"], Detail: map[string]any{}})
		}
		day := types.DateOf(sh.StartsAt)
		for _, e := range emps {
			if sh.QualificationID.Valid && !has[[2]uuid.UUID{e, sh.QualificationID.UUID}] {
				issues = append(issues, PlanIssue{ShiftID: sh.ID, EmployeeID: nullUUID(e), Rule: "qualification", Severity: "violation",
					Message: ruleText["qualification"] + ": " + sh.QualificationName, Detail: map[string]any{}})
			}
			for _, ab := range abs {
				if ab.EmployeeID == e && !day.Before(ab.StartDate) && !day.After(ab.EndDate) {
					issues = append(issues, PlanIssue{ShiftID: sh.ID, EmployeeID: nullUUID(e), Rule: "absence", Severity: "violation", Message: ruleText["absence"], Detail: map[string]any{"type": ab.TypeCode}})
				}
			}
			startMin := sh.StartsAt.In(types.Berlin).Hour()*60 + sh.StartsAt.In(types.Berlin).Minute()
			endMin := startMin + int(sh.EndsAt.Sub(sh.StartsAt)/time.Minute)
			for _, av := range avs {
				if av.EmployeeID == e && av.Kind == "unavailable" && int(av.Weekday) == day.ISOWeekday() &&
					startMin < av.ToTime.Minutes && av.FromTime.Minutes < endMin {
					issues = append(issues, PlanIssue{ShiftID: sh.ID, EmployeeID: nullUUID(e), Rule: "unavailable", Severity: "warning", Message: ruleText["unavailable"], Detail: map[string]any{"note": av.Note}})
				}
			}
		}
	}
	sort.SliceStable(issues, func(i, j int) bool { return issues[i].Severity > issues[j].Severity })
	return issues, nil
}

// ValidatePlan returns the current issues.
func (s *Service) ValidatePlan(ctx context.Context, a Actor, id uuid.UUID) ([]PlanIssue, error) {
	d, err := s.GetPlan(ctx, a, id)
	return d.Issues, err
}

// PublishInput can carry a documented HR override.
type PublishInput struct {
	OverrideReason string `json:"overrideReason"`
}

// PublishPlan publishes a plan. Rule violations block publishing unless HR documents an override.
func (s *Service) PublishPlan(ctx context.Context, a Actor, id uuid.UUID, in PublishInput) (store.ShiftPlan, error) {
	detail, err := s.GetPlan(ctx, a, id)
	if err != nil {
		return store.ShiftPlan{}, err
	}
	if err := s.canEditPlan(a, detail.Plan); err != nil {
		return store.ShiftPlan{}, err
	}
	var blocking []PlanIssue
	for _, i := range detail.Issues {
		if i.Severity == "violation" {
			blocking = append(blocking, i)
		}
	}
	reason := clean(in.OverrideReason)
	if len(blocking) > 0 {
		if !a.Is(RoleHR) || len(reason) < 10 {
			return store.ShiftPlan{}, apperr.Unprocessable("plan.violations", fmt.Sprintf("Der Plan verletzt %d Regel(n) und kann nicht veröffentlicht werden.", len(blocking))).
				With("issues", blocking)
		}
	} else {
		reason = ""
	}
	var out store.ShiftPlan
	err = s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.PublishShiftPlan(ctx, store.PublishShiftPlanParams{ID: id, PublishedBy: nullUUID(a.UserID), OverrideReason: reason})
		if err != nil {
			return err
		}
		notified := map[uuid.UUID]bool{}
		for _, as := range detail.Assignments {
			if notified[as.EmployeeID] {
				continue
			}
			notified[as.EmployeeID] = true
			if err := notifyEmployee(ctx, q, a.TenantID, as.EmployeeID, "plan.published", "Neuer Dienstplan",
				fmt.Sprintf("Der Dienstplan ab %s ist veröffentlicht.", detail.Plan.WeekStart.Format("02.01.2006")), "/dienstplan"); err != nil {
				return err
			}
		}
		return audit(ctx, q, a, "plan.published", "shift_plan", id, map[string]any{"override": reason, "violations": len(blocking)})
	})
	return out, err
}

// ReopenPlan sets a published plan back to draft.
func (s *Service) ReopenPlan(ctx context.Context, a Actor, id uuid.UUID) (store.ShiftPlan, error) {
	var out store.ShiftPlan
	err := s.tx(ctx, a, func(q *store.Queries) error {
		p, err := q.GetShiftPlan(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Dienstplan")
		}
		if err := s.canEditPlan(a, p); err != nil {
			return err
		}
		out, err = q.ReopenShiftPlan(ctx, id)
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "plan.reopened", "shift_plan", id, nil)
	})
	return out, err
}

// ShiftInput adds or edits a shift.
type ShiftInput struct {
	TemplateID      uuid.NullUUID `json:"templateId"`
	Day             types.Date    `json:"day"`
	StartTime       *types.Clock  `json:"startTime"`
	EndTime         *types.Clock  `json:"endTime"`
	BreakMinutes    *int32        `json:"breakMinutes"`
	QualificationID uuid.NullUUID `json:"qualificationId"`
	IsOpen          bool          `json:"isOpen"`
	Note            string        `json:"note"`
	EmployeeIDs     []uuid.UUID   `json:"employeeIds"`
}

func (s *Service) resolveShiftTimes(ctx context.Context, q *store.Queries, in ShiftInput) (time.Time, time.Time, int32, uuid.NullUUID, error) {
	var start, end types.Clock
	var brk int32
	tmpl := uuid.NullUUID{}
	if in.TemplateID.Valid {
		t, err := q.GetShiftTemplate(ctx, in.TemplateID.UUID)
		if err != nil {
			return time.Time{}, time.Time{}, 0, tmpl, apperr.NotFound("Die Schichtvorlage")
		}
		start, end, brk, tmpl = t.StartTime, t.EndTime, t.BreakMinutes, in.TemplateID
	}
	if in.StartTime != nil {
		start = *in.StartTime
	}
	if in.EndTime != nil {
		end = *in.EndTime
	}
	if in.BreakMinutes != nil {
		brk = *in.BreakMinutes
	}
	if !in.TemplateID.Valid && (in.StartTime == nil || in.EndTime == nil) {
		return time.Time{}, time.Time{}, 0, tmpl, apperr.Validation(map[string]string{"startTime": "Bitte Vorlage oder Beginn und Ende angeben."})
	}
	length := shiftLength(start, end)
	if length > 12*60 || brk < 0 || int(brk) >= length {
		return time.Time{}, time.Time{}, 0, tmpl, apperr.Validation(map[string]string{"endTime": "Ungültige Schichtlänge oder Pause."})
	}
	st := start.On(in.Day)
	en := st.Add(time.Duration(length) * time.Minute)
	return st, en, brk, tmpl, nil
}

func (s *Service) editablePlan(ctx context.Context, q *store.Queries, a Actor, planID uuid.UUID) (store.ShiftPlan, error) {
	p, err := q.GetShiftPlan(ctx, planID)
	if err != nil {
		return p, apperr.NotFound("Der Dienstplan")
	}
	return p, s.canEditPlan(a, p)
}

// AddShift adds a shift to a plan, optionally with employees.
func (s *Service) AddShift(ctx context.Context, a Actor, planID uuid.UUID, in ShiftInput) (store.Shift, error) {
	var out store.Shift
	err := s.tx(ctx, a, func(q *store.Queries) error {
		p, err := s.editablePlan(ctx, q, a, planID)
		if err != nil {
			return err
		}
		if in.Day.Before(p.WeekStart) || in.Day.After(p.WeekStart.AddDays(6)) {
			return apperr.Validation(map[string]string{"day": "Der Tag liegt nicht in der Planwoche."})
		}
		st, en, brk, tmpl, err := s.resolveShiftTimes(ctx, q, in)
		if err != nil {
			return err
		}
		out, err = q.InsertShift(ctx, store.InsertShiftParams{TenantID: a.TenantID, PlanID: planID, TemplateID: tmpl, StartsAt: st, EndsAt: en, BreakMinutes: brk,
			QualificationID: in.QualificationID, IsOpen: in.IsOpen, Note: clean(in.Note)})
		if err != nil {
			return err
		}
		for _, e := range in.EmployeeIDs {
			if err := s.assign(ctx, q, a, p, out.ID, e); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

// UpdateShift edits times or flags of a shift.
func (s *Service) UpdateShift(ctx context.Context, a Actor, id uuid.UUID, in ShiftInput) (store.Shift, error) {
	var out store.Shift
	err := s.tx(ctx, a, func(q *store.Queries) error {
		sh, err := q.GetShift(ctx, id)
		if err != nil {
			return apperr.NotFound("Die Schicht")
		}
		if _, err := s.editablePlan(ctx, q, a, sh.PlanID); err != nil {
			return err
		}
		if in.Day.IsZero() {
			in.Day = types.DateOf(sh.StartsAt)
		}
		if !in.TemplateID.Valid && in.StartTime == nil {
			in.TemplateID = sh.TemplateID
		}
		st, en, brk, _, err := s.resolveShiftTimes(ctx, q, in)
		if err != nil {
			return err
		}
		out, err = q.UpdateShift(ctx, store.UpdateShiftParams{ID: id, StartsAt: st, EndsAt: en, BreakMinutes: brk, QualificationID: in.QualificationID, IsOpen: in.IsOpen, Note: clean(in.Note)})
		return err
	})
	return out, err
}

// DeleteShift removes a shift.
func (s *Service) DeleteShift(ctx context.Context, a Actor, id uuid.UUID) error {
	return s.tx(ctx, a, func(q *store.Queries) error {
		sh, err := q.GetShift(ctx, id)
		if err != nil {
			return apperr.NotFound("Die Schicht")
		}
		if _, err := s.editablePlan(ctx, q, a, sh.PlanID); err != nil {
			return err
		}
		return q.DeleteShift(ctx, id)
	})
}

func (s *Service) assign(ctx context.Context, q *store.Queries, a Actor, p store.ShiftPlan, shiftID, emp uuid.UUID) error {
	e, err := q.GetEmployee(ctx, emp)
	if err != nil {
		return apperr.NotFound("Der Mitarbeiter")
	}
	if a.Role == RoleTeamLead && !(e.TeamID.Valid && contains(a.LedTeams, e.TeamID.UUID)) {
		return apperr.Forbidden("Sie können nur Mitarbeiter Ihres Teams einplanen.")
	}
	_, err = q.InsertAssignment(ctx, store.InsertAssignmentParams{TenantID: a.TenantID, ShiftID: shiftID, EmployeeID: emp})
	return err
}

// AssignInput assigns an employee.
type AssignInput struct {
	EmployeeID uuid.UUID `json:"employeeId"`
}

// AssignShift puts an employee on a shift.
func (s *Service) AssignShift(ctx context.Context, a Actor, shiftID uuid.UUID, in AssignInput) error {
	return s.tx(ctx, a, func(q *store.Queries) error {
		sh, err := q.GetShift(ctx, shiftID)
		if err != nil {
			return apperr.NotFound("Die Schicht")
		}
		p, err := s.editablePlan(ctx, q, a, sh.PlanID)
		if err != nil {
			return err
		}
		return s.assign(ctx, q, a, p, shiftID, in.EmployeeID)
	})
}

// Unassign removes an assignment.
func (s *Service) Unassign(ctx context.Context, a Actor, id uuid.UUID) error {
	return s.tx(ctx, a, func(q *store.Queries) error {
		as, err := q.GetAssignment(ctx, id)
		if err != nil {
			return apperr.NotFound("Die Zuordnung")
		}
		sh, err := q.GetShift(ctx, as.ShiftID)
		if err != nil {
			return err
		}
		if _, err := s.editablePlan(ctx, q, a, sh.PlanID); err != nil {
			return err
		}
		return q.DeleteAssignment(ctx, id)
	})
}

// ---------------------------------------------------------------- employee side

// MyShifts returns the caller's published shifts.
func (s *Service) MyShifts(ctx context.Context, a Actor, from, to types.Date) ([]store.ListMyShiftsRow, error) {
	self, err := a.Self()
	if err != nil {
		return nil, err
	}
	var out []store.ListMyShiftsRow
	err = s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListMyShifts(ctx, store.ListMyShiftsParams{EmployeeID: self, Since: from.StartIn(types.Berlin), Until: to.AddDays(1).StartIn(types.Berlin)})
		return err
	})
	return out, err
}

// OpenShifts lists unstaffed published shifts at the caller's location.
func (s *Service) OpenShifts(ctx context.Context, a Actor) ([]store.ListOpenShiftsRow, error) {
	var out []store.ListOpenShiftsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		loc := uuid.NullUUID{}
		if a.EmployeeID.Valid && !a.Is(RoleHR) {
			e, err := q.GetEmployee(ctx, a.EmployeeID.UUID)
			if err != nil {
				return err
			}
			loc = e.LocationID
		}
		var err error
		out, err = q.ListOpenShifts(ctx, loc)
		return err
	})
	return out, err
}

// Colleague is the minimal view of a teammate an employee may see.
type Colleague struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

// Colleagues lists the caller's active teammates (names only), for swap requests.
func (s *Service) Colleagues(ctx context.Context, a Actor) ([]Colleague, error) {
	self, err := a.Self()
	if err != nil {
		return nil, err
	}
	out := []Colleague{}
	err = s.tx(ctx, a, func(q *store.Queries) error {
		e, err := q.GetEmployee(ctx, self)
		if err != nil {
			return err
		}
		if !e.TeamID.Valid {
			return nil
		}
		rows, err := q.ListEmployees(ctx, store.ListEmployeesParams{TeamID: e.TeamID, Lim: 500})
		if err != nil {
			return err
		}
		for _, r := range rows {
			if r.ID != self {
				out = append(out, Colleague{ID: r.ID, Name: r.FirstName + " " + r.LastName})
			}
		}
		return nil
	})
	return out, err
}

// ClaimShift lets an employee take an open shift when rules allow it.
func (s *Service) ClaimShift(ctx context.Context, a Actor, shiftID uuid.UUID) error {
	self, err := a.Self()
	if err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error {
		if err := q.LockEmployee(ctx, self); err != nil {
			return err
		}
		sh, err := q.GetShift(ctx, shiftID)
		if err != nil || !sh.IsOpen {
			return apperr.NotFound("Die offene Schicht")
		}
		n, err := q.CountAssignmentsForShift(ctx, shiftID)
		if err != nil {
			return err
		}
		if n > 0 {
			return apperr.Conflict("shift.taken", "Die Schicht wurde bereits vergeben.")
		}
		if err := s.checkEmployeeShift(ctx, q, a.TenantID, self, sh.ID, sh.StartsAt, sh.EndsAt, sh.BreakMinutes, sh.QualificationID); err != nil {
			return err
		}
		if _, err := q.InsertAssignment(ctx, store.InsertAssignmentParams{TenantID: a.TenantID, ShiftID: shiftID, EmployeeID: self}); err != nil {
			return err
		}
		if err := audit(ctx, q, a, "shift.claimed", "shift", shiftID, nil); err != nil {
			return err
		}
		return notifyLeads(ctx, q, a.TenantID, self, "shift.claimed", "Offene Schicht übernommen",
			fmt.Sprintf("Die Schicht am %s wurde übernommen.", sh.StartsAt.In(types.Berlin).Format("02.01. 15:04")), "/dienstplan")
	})
}

// checkEmployeeShift validates one employee taking one more shift.
func (s *Service) checkEmployeeShift(ctx context.Context, q *store.Queries, tenantID, emp, shiftID uuid.UUID, start, end time.Time, brk int32, qual uuid.NullUUID) error {
	t, err := q.GetTenant(ctx, tenantID)
	if err != nil {
		return err
	}
	others, err := q.ListShiftsForEmployees(ctx, store.ListShiftsForEmployeesParams{Ids: []uuid.UUID{emp}, Since: start.Add(-36 * time.Hour), Until: end.Add(36 * time.Hour)})
	if err != nil {
		return err
	}
	planned := []arbzg.PlannedShift{{ID: shiftID.String(), EmployeeID: emp.String(), Start: start, End: end, Break: time.Duration(brk) * time.Minute}}
	for _, o := range others {
		if o.ID != shiftID {
			planned = append(planned, arbzg.PlannedShift{ID: o.ID.String(), EmployeeID: emp.String(), Start: o.StartsAt, End: o.EndsAt, Break: time.Duration(o.BreakMinutes) * time.Minute})
		}
	}
	for _, i := range arbzg.CheckPlan(ruleConfig(t), planned) {
		return apperr.Unprocessable("shift.rule", ruleText[i.Rule]+".")
	}
	if qual.Valid {
		qs, err := q.ListEmployeeQualifications(ctx, emp)
		if err != nil {
			return err
		}
		ok := false
		for _, x := range qs {
			ok = ok || x.QualificationID == qual.UUID
		}
		if !ok {
			return apperr.Unprocessable("shift.qualification", "Für diese Schicht fehlt die erforderliche Qualifikation.")
		}
	}
	day := types.DateOf(start)
	abs, err := q.ListAbsencesForEmployees(ctx, store.ListAbsencesForEmployeesParams{Ids: []uuid.UUID{emp}, FromDay: day, ToDay: day})
	if err != nil {
		return err
	}
	if len(abs) > 0 {
		return apperr.Unprocessable("shift.absence", "An diesem Tag ist eine Abwesenheit eingetragen.")
	}
	return nil
}

// ---------------------------------------------------------------- swaps

// SwapInput requests a swap.
type SwapInput struct {
	AssignmentID uuid.UUID `json:"assignmentId"`
	ToEmployeeID uuid.UUID `json:"toEmployeeId"`
	Message      string    `json:"message"`
}

// ListSwaps lists swap requests (own, or team for leads, all for HR).
func (s *Service) ListSwaps(ctx context.Context, a Actor) ([]store.ListSwapsRow, error) {
	p := store.ListSwapsParams{}
	if a.Is(RoleHR, RoleTeamLead) {
		p.TeamIds = a.TeamScope()
	} else {
		self, err := a.Self()
		if err != nil {
			return nil, err
		}
		p.EmployeeID = nullUUID(self)
	}
	var out []store.ListSwapsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListSwaps(ctx, p)
		return err
	})
	return out, err
}

// CreateSwap asks a colleague to take over one of the caller's shifts.
func (s *Service) CreateSwap(ctx context.Context, a Actor, in SwapInput) (store.ShiftSwapRequest, error) {
	self, err := a.Self()
	if err != nil {
		return store.ShiftSwapRequest{}, err
	}
	var out store.ShiftSwapRequest
	err = s.tx(ctx, a, func(q *store.Queries) error {
		as, err := q.GetAssignment(ctx, in.AssignmentID)
		if err != nil || as.EmployeeID != self {
			return apperr.NotFound("Die Schicht")
		}
		sh, err := q.GetShift(ctx, as.ShiftID)
		if err != nil {
			return err
		}
		if sh.StartsAt.Before(s.Now()) {
			return apperr.Conflict("swap.past", "Vergangene Schichten können nicht getauscht werden.")
		}
		to, err := q.GetEmployee(ctx, in.ToEmployeeID)
		if err != nil || to.ID == self {
			return apperr.NotFound("Der Kollege")
		}
		me, err := q.GetEmployee(ctx, self)
		if err != nil {
			return err
		}
		if to.LocationID != me.LocationID {
			return apperr.Unprocessable("swap.location", "Tausch nur mit Kollegen am selben Standort.")
		}
		out, err = q.InsertSwap(ctx, store.InsertSwapParams{TenantID: a.TenantID, AssignmentID: as.ID, FromEmployeeID: self, ToEmployeeID: to.ID, Message: clean(in.Message)})
		if err != nil {
			return err
		}
		return notifyEmployee(ctx, q, a.TenantID, to.ID, "swap.requested", "Schichttausch angefragt",
			fmt.Sprintf("%s %s fragt, ob Sie die Schicht am %s übernehmen.", me.FirstName, me.LastName, sh.StartsAt.In(types.Berlin).Format("02.01. 15:04")), "/dienstplan")
	})
	return out, err
}

// AcceptSwap: the colleague agrees; the lead must still approve.
func (s *Service) AcceptSwap(ctx context.Context, a Actor, id uuid.UUID) (store.ShiftSwapRequest, error) {
	self, err := a.Self()
	if err != nil {
		return store.ShiftSwapRequest{}, err
	}
	var out store.ShiftSwapRequest
	err = s.tx(ctx, a, func(q *store.Queries) error {
		w, err := q.GetSwap(ctx, id)
		if err != nil || w.ToEmployeeID != self {
			return apperr.NotFound("Die Tauschanfrage")
		}
		if w.Status != "pending_colleague" {
			return apperr.Conflict("swap.state", "Die Anfrage ist nicht mehr offen.")
		}
		as, err := q.GetAssignment(ctx, w.AssignmentID)
		if err != nil {
			return err
		}
		sh, err := q.GetShift(ctx, as.ShiftID)
		if err != nil {
			return err
		}
		if err := s.checkEmployeeShift(ctx, q, a.TenantID, self, sh.ID, sh.StartsAt, sh.EndsAt, sh.BreakMinutes, sh.QualificationID); err != nil {
			return err
		}
		out, err = q.SetSwapStatus(ctx, store.SetSwapStatusParams{ID: id, Status: "pending_lead"})
		if err != nil {
			return err
		}
		return notifyLeads(ctx, q, a.TenantID, w.FromEmployeeID, "swap.accepted", "Schichttausch zur Freigabe", "Ein Schichttausch wartet auf Ihre Freigabe.", "/genehmigungen")
	})
	return out, err
}

// DecideSwap: the lead approves (reassigns) or rejects; the colleague may also reject.
func (s *Service) DecideSwap(ctx context.Context, a Actor, id uuid.UUID, approve bool) (store.ShiftSwapRequest, error) {
	var out store.ShiftSwapRequest
	err := s.tx(ctx, a, func(q *store.Queries) error {
		w, err := q.GetSwap(ctx, id)
		if err != nil {
			return apperr.NotFound("Die Tauschanfrage")
		}
		isColleague := a.EmployeeID.Valid && a.EmployeeID.UUID == w.ToEmployeeID
		isRequester := a.EmployeeID.Valid && a.EmployeeID.UUID == w.FromEmployeeID
		if approve || !(isColleague || isRequester) {
			if _, err := s.canManageEmployee(ctx, q, a, w.FromEmployeeID); err != nil {
				return err
			}
			// a lead who takes over the shift must not approve the swap alone
			if approve && isColleague && !a.Is(RoleAdmin) {
				return apperr.Forbidden("Eigene Anträge können nicht selbst genehmigt werden.")
			}
		}
		if w.Status != "pending_colleague" && w.Status != "pending_lead" {
			return apperr.Conflict("swap.state", "Die Anfrage ist nicht mehr offen.")
		}
		if approve {
			if w.Status != "pending_lead" {
				return apperr.Conflict("swap.state", "Der Kollege hat noch nicht zugestimmt.")
			}
			as, err := q.GetAssignment(ctx, w.AssignmentID)
			if err != nil {
				return err
			}
			sh, err := q.GetShift(ctx, as.ShiftID)
			if err != nil {
				return err
			}
			if err := s.checkEmployeeShift(ctx, q, a.TenantID, w.ToEmployeeID, sh.ID, sh.StartsAt, sh.EndsAt, sh.BreakMinutes, sh.QualificationID); err != nil {
				return err
			}
			if _, err := q.ReassignAssignment(ctx, store.ReassignAssignmentParams{ID: as.ID, EmployeeID: w.ToEmployeeID}); err != nil {
				return err
			}
		}
		status := "rejected"
		if approve {
			status = "approved"
		} else if isRequester && !a.Is(RoleHR, RoleTeamLead) {
			status = "withdrawn"
		}
		out, err = q.SetSwapStatus(ctx, store.SetSwapStatusParams{ID: id, Status: status, DecidedBy: nullUUID(a.UserID)})
		if err != nil {
			return err
		}
		if err := audit(ctx, q, a, "swap."+status, "shift_swap", id, nil); err != nil {
			return err
		}
		title := "Schichttausch abgelehnt"
		if approve {
			title = "Schichttausch genehmigt"
		}
		if err := notifyEmployee(ctx, q, a.TenantID, w.FromEmployeeID, "swap."+status, title, "", "/dienstplan"); err != nil {
			return err
		}
		return notifyEmployee(ctx, q, a.TenantID, w.ToEmployeeID, "swap."+status, title, "", "/dienstplan")
	})
	return out, err
}

// ---------------------------------------------------------------- availability

// AvailabilityInput replaces the caller's availability pattern.
type AvailabilityInput struct {
	Items []struct {
		Weekday  int16       `json:"weekday"`
		FromTime types.Clock `json:"fromTime"`
		ToTime   types.Clock `json:"toTime"`
		Kind     string      `json:"kind"`
		Note     string      `json:"note"`
	} `json:"items"`
}

// GetAvailability returns an employee's availability.
func (s *Service) GetAvailability(ctx context.Context, a Actor, emp uuid.NullUUID) ([]store.Availability, error) {
	id, err := s.resolveEmployee(a, emp)
	if err != nil {
		return nil, err
	}
	var out []store.Availability
	err = s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := s.canSeeEmployee(ctx, q, a, id); err != nil {
			return err
		}
		out, err = q.ListAvailabilities(ctx, id)
		return err
	})
	return out, err
}

// SetAvailability replaces the caller's availability.
func (s *Service) SetAvailability(ctx context.Context, a Actor, in AvailabilityInput) ([]store.Availability, error) {
	self, err := a.Self()
	if err != nil {
		return nil, err
	}
	v := apperr.V{}
	for i, it := range in.Items {
		v.Check(it.Weekday < 1 || it.Weekday > 7, fmt.Sprintf("items.%d.weekday", i), "Ungültiger Wochentag.")
		v.Check(it.ToTime.Minutes <= it.FromTime.Minutes, fmt.Sprintf("items.%d.toTime", i), "Ende muss nach dem Beginn liegen.")
		v.Check(it.Kind != "available" && it.Kind != "unavailable", fmt.Sprintf("items.%d.kind", i), "Unbekannte Art.")
	}
	v.Check(len(in.Items) > 50, "items", "Höchstens 50 Einträge.")
	if err := v.Err(); err != nil {
		return nil, err
	}
	var out []store.Availability
	err = s.tx(ctx, a, func(q *store.Queries) error {
		if err := q.DeleteAvailabilities(ctx, self); err != nil {
			return err
		}
		for _, it := range in.Items {
			if err := q.InsertAvailability(ctx, store.InsertAvailabilityParams{TenantID: a.TenantID, EmployeeID: self, Weekday: it.Weekday, FromTime: it.FromTime,
				ToTime: it.ToTime, Kind: it.Kind, Note: clean(it.Note)}); err != nil {
				return err
			}
		}
		out, err = q.ListAvailabilities(ctx, self)
		return err
	})
	return out, err
}

// ---------------------------------------------------------------- iCal

// ICalToken returns a signed, revocable-by-secret token for the caller's shift feed.
func (s *Service) ICalToken(a Actor) (string, error) {
	if _, err := a.Self(); err != nil {
		return "", err
	}
	payload := a.TenantID.String() + "." + a.EmployeeID.UUID.String()
	mac := hmac.New(sha256.New, s.Cfg.JWTSecret)
	mac.Write([]byte("ical:" + payload))
	return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil)[:18]), nil
}

// ICalFeed renders the shift feed for a token.
func (s *Service) ICalFeed(ctx context.Context, token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return "", apperr.NotFound("Der Kalender")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", apperr.NotFound("Der Kalender")
	}
	mac := hmac.New(sha256.New, s.Cfg.JWTSecret)
	mac.Write([]byte("ical:" + string(raw)))
	want := base64.RawURLEncoding.EncodeToString(mac.Sum(nil)[:18])
	if !hmac.Equal([]byte(want), []byte(parts[1])) {
		return "", apperr.NotFound("Der Kalender")
	}
	ids := strings.Split(string(raw), ".")
	tenant, err1 := uuid.Parse(ids[0])
	emp, err2 := uuid.Parse(ids[len(ids)-1])
	if err1 != nil || err2 != nil {
		return "", apperr.NotFound("Der Kalender")
	}
	a := Actor{TenantID: tenant, EmployeeID: nullUUID(emp), Role: RoleEmployee}
	now := s.Now()
	shifts, err := s.MyShifts(ctx, a, types.DateOf(now).AddDays(-30), types.DateOf(now).AddDays(90))
	if err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//ZeitWerk//Dienstplan//DE\r\nCALSCALE:GREGORIAN\r\nX-WR-CALNAME:Dienstplan\r\n")
	for _, sh := range shifts {
		fmt.Fprintf(&b, "BEGIN:VEVENT\r\nUID:%s@zeitwerk\r\nDTSTAMP:%s\r\nDTSTART:%s\r\nDTEND:%s\r\nSUMMARY:%s\r\nLOCATION:%s\r\nEND:VEVENT\r\n",
			sh.ID, now.UTC().Format("20060102T150405Z"), sh.StartsAt.UTC().Format("20060102T150405Z"), sh.EndsAt.UTC().Format("20060102T150405Z"),
			icsEscape("Schicht "+sh.TemplateName), icsEscape(sh.LocationName))
	}
	b.WriteString("END:VCALENDAR\r\n")
	return b.String(), nil
}

func icsEscape(s string) string {
	return strings.NewReplacer(`\`, `\\`, ";", `\;`, ",", `\,`, "\n", `\n`).Replace(s)
}
