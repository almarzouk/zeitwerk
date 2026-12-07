package service

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// CorrectionInput requests a change to recorded time.
type CorrectionInput struct {
	EmployeeID      uuid.NullUUID `json:"employeeId"` // defaults to the caller
	Kind            string        `json:"kind"`       // add | change | delete
	OriginalEntryID uuid.NullUUID `json:"originalEntryId"`
	StartedAt       *time.Time    `json:"startedAt"`
	EndedAt         *time.Time    `json:"endedAt"`
	BreakMinutes    int32         `json:"breakMinutes"`
	Reason          string        `json:"reason"`
}

// CorrectionFilter filters the list.
type CorrectionFilter struct {
	Status     string
	EmployeeID uuid.NullUUID
	Limit      int
	Offset     int
}

// ListCorrections lists requests: own for employees, team for leads, all for HR.
func (s *Service) ListCorrections(ctx context.Context, a Actor, f CorrectionFilter) ([]store.ListCorrectionsRow, error) {
	var out []store.ListCorrectionsRow
	p := store.ListCorrectionsParams{EmployeeID: f.EmployeeID, Lim: int32(f.Limit), Off: int32(f.Offset)}
	if f.Status != "" {
		p.Status = &f.Status
	}
	if !a.Is(RoleHR, RoleTeamLead) {
		self, err := a.Self()
		if err != nil {
			return nil, err
		}
		p.EmployeeID = nullUUID(self)
	} else {
		p.TeamIds = a.TeamScope()
		if a.Role == RoleTeamLead && f.EmployeeID.Valid && a.EmployeeID == f.EmployeeID {
			p.TeamIds = nil // a lead's own requests
		}
	}
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListCorrections(ctx, p)
		return err
	})
	return out, err
}

// GetCorrection returns one request.
func (s *Service) GetCorrection(ctx context.Context, a Actor, id uuid.UUID) (store.TimeCorrection, error) {
	var out store.TimeCorrection
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.GetCorrection(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Korrekturantrag")
		}
		_, err = s.canSeeEmployee(ctx, q, a, out.EmployeeID)
		return err
	})
	return out, err
}

// CreateCorrection files a correction request.
func (s *Service) CreateCorrection(ctx context.Context, a Actor, in CorrectionInput) (store.TimeCorrection, error) {
	emp, err := s.resolveEmployee(a, in.EmployeeID)
	if err != nil {
		return store.TimeCorrection{}, err
	}
	v := apperr.V{}
	v.Check(in.Kind != "add" && in.Kind != "change" && in.Kind != "delete", "kind", "Unbekannte Korrekturart.")
	v.Check(len(clean(in.Reason)) < 3, "reason", "Bitte eine Begründung angeben.")
	v.Check(len(in.Reason) > 1000, "reason", "Höchstens 1000 Zeichen.")
	v.Check(in.Kind != "add" && !in.OriginalEntryID.Valid, "originalEntryId", "Bitte die betroffene Buchung wählen.")
	if in.Kind != "delete" {
		v.Check(in.StartedAt == nil, "startedAt", "Bitte den Beginn angeben.")
		v.Check(in.EndedAt == nil, "endedAt", "Bitte das Ende angeben.")
		if in.StartedAt != nil && in.EndedAt != nil {
			v.Check(!in.EndedAt.After(*in.StartedAt), "endedAt", "Das Ende muss nach dem Beginn liegen.")
			v.Check(in.EndedAt.Sub(*in.StartedAt) > 16*time.Hour, "endedAt", "Eine Buchung darf höchstens 16 Stunden lang sein.")
			v.Check(in.EndedAt.After(s.Now()), "endedAt", "Zeiten in der Zukunft können nicht erfasst werden.")
			v.Check(time.Duration(in.BreakMinutes)*time.Minute >= in.EndedAt.Sub(*in.StartedAt), "breakMinutes", "Die Pause ist länger als die Arbeitszeit.")
		}
		v.Check(in.BreakMinutes < 0 || in.BreakMinutes > 240, "breakMinutes", "Zwischen 0 und 240 Minuten.")
	}
	if err := v.Err(); err != nil {
		return store.TimeCorrection{}, err
	}
	var out store.TimeCorrection
	err = s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := s.canSeeEmployee(ctx, q, a, emp); err != nil {
			return err
		}
		var workDay types.Date
		if in.OriginalEntryID.Valid {
			orig, err := q.GetEntry(ctx, in.OriginalEntryID.UUID)
			if err != nil || orig.EmployeeID != emp || orig.IsVoid {
				return apperr.NotFound("Die Zeitbuchung")
			}
			if sup, err := q.IsSuperseded(ctx, in.OriginalEntryID); err != nil {
				return err
			} else if sup {
				return apperr.Conflict("correction.superseded", "Diese Buchung wurde bereits korrigiert.")
			}
			if orig.EndedAt == nil {
				return apperr.Conflict("correction.open", "Laufende Buchungen können nicht korrigiert werden. Bitte zuerst ausstempeln.")
			}
			workDay = types.DateOf(orig.StartedAt)
		}
		if in.StartedAt != nil {
			workDay = types.DateOf(*in.StartedAt)
		}
		if locked, err := monthLocked(ctx, q, emp, workDay); err != nil {
			return err
		} else if locked {
			return apperr.Conflict("time.month_locked", "Der Monat ist abgeschlossen. Korrekturen sind nicht mehr möglich.")
		}
		var err error
		out, err = q.InsertCorrection(ctx, store.InsertCorrectionParams{TenantID: a.TenantID, EmployeeID: emp, Kind: in.Kind, OriginalEntryID: in.OriginalEntryID,
			WorkDate: workDay, StartedAt: in.StartedAt, EndedAt: in.EndedAt, BreakMinutes: in.BreakMinutes, Reason: clean(in.Reason), RequestedBy: a.UserID})
		if err != nil {
			return err
		}
		if err := audit(ctx, q, a, "correction.requested", "time_correction", out.ID, map[string]any{"kind": in.Kind, "day": workDay}); err != nil {
			return err
		}
		return notifyLeads(ctx, q, a.TenantID, emp, "correction.requested", "Neuer Korrekturantrag",
			fmt.Sprintf("Korrektur für den %s wartet auf Freigabe.", workDay.Format("02.01.2006")), "/genehmigungen")
	})
	return out, err
}

// DecisionInput approves or rejects.
type DecisionInput struct {
	Note string `json:"note"`
}

// ApproveCorrection applies a correction by appending entries; originals stay untouched.
func (s *Service) ApproveCorrection(ctx context.Context, a Actor, id uuid.UUID, in DecisionInput) (store.TimeCorrection, error) {
	var out store.TimeCorrection
	err := s.tx(ctx, a, func(q *store.Queries) error {
		c, err := q.GetCorrection(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Korrekturantrag")
		}
		if _, err := s.canManageEmployee(ctx, q, a, c.EmployeeID); err != nil {
			return err
		}
		if c.Status != "pending" {
			return apperr.Conflict("correction.decided", "Der Antrag wurde bereits entschieden.")
		}
		if err := q.LockEmployee(ctx, c.EmployeeID); err != nil {
			return err
		}
		if locked, err := monthLocked(ctx, q, c.EmployeeID, c.WorkDate); err != nil {
			return err
		} else if locked {
			return apperr.Conflict("time.month_locked", "Der Monat ist abgeschlossen.")
		}
		var resulting uuid.NullUUID
		recomputeFrom, recomputeTo := c.WorkDate, c.WorkDate
		if c.OriginalEntryID.Valid {
			if sup, err := q.IsSuperseded(ctx, c.OriginalEntryID); err != nil {
				return err
			} else if sup {
				return apperr.Conflict("correction.superseded", "Die Buchung wurde inzwischen anders korrigiert.")
			}
		}
		switch c.Kind {
		case "delete":
			orig, err := q.GetEntry(ctx, c.OriginalEntryID.UUID)
			if err != nil {
				return err
			}
			e, err := q.InsertEntry(ctx, store.InsertEntryParams{TenantID: a.TenantID, EmployeeID: c.EmployeeID, StartedAt: orig.StartedAt, EndedAt: orig.EndedAt,
				Source: "correction", LocationID: orig.LocationID, SupersedesID: c.OriginalEntryID, IsVoid: true, Note: "Storniert: " + c.Reason, CreatedBy: nullUUID(a.UserID)})
			if err != nil {
				return err
			}
			resulting = nullUUID(e.ID)
		default:
			if err := s.checkOverlap(ctx, q, c.EmployeeID, *c.StartedAt, *c.EndedAt, c.OriginalEntryID); err != nil {
				return err
			}
			emp, err := q.GetEmployee(ctx, c.EmployeeID)
			if err != nil {
				return err
			}
			loc := emp.LocationID
			if c.OriginalEntryID.Valid {
				orig, err := q.GetEntry(ctx, c.OriginalEntryID.UUID)
				if err != nil {
					return err
				}
				loc = orig.LocationID
				recomputeFrom = minDate(recomputeFrom, types.DateOf(orig.StartedAt))
			}
			e, err := q.InsertEntry(ctx, store.InsertEntryParams{TenantID: a.TenantID, EmployeeID: c.EmployeeID, StartedAt: *c.StartedAt, EndedAt: c.EndedAt,
				Source: "correction", LocationID: loc, SupersedesID: c.OriginalEntryID, Note: c.Reason, CreatedBy: nullUUID(a.UserID)})
			if err != nil {
				return err
			}
			if c.BreakMinutes > 0 {
				mid := c.StartedAt.Add(c.EndedAt.Sub(*c.StartedAt) / 2).Truncate(time.Minute)
				bs := mid.Add(-time.Duration(c.BreakMinutes) * time.Minute / 2)
				be := bs.Add(time.Duration(c.BreakMinutes) * time.Minute)
				if _, err := q.InsertBreak(ctx, store.InsertBreakParams{TenantID: a.TenantID, EntryID: e.ID, StartedAt: bs, EndedAt: &be}); err != nil {
					return err
				}
			}
			resulting = nullUUID(e.ID)
			recomputeTo = maxDate(recomputeTo, types.DateOf(*c.EndedAt))
		}
		out, err = q.DecideCorrection(ctx, store.DecideCorrectionParams{ID: id, Status: "approved", DecidedBy: nullUUID(a.UserID), DecisionNote: clean(in.Note), ResultingEntryID: resulting})
		if err != nil {
			return err
		}
		if err := s.recompute(ctx, q, a.TenantID, []uuid.UUID{c.EmployeeID}, recomputeFrom, recomputeTo.AddDays(1)); err != nil {
			return err
		}
		if err := audit(ctx, q, a, "correction.approved", "time_correction", id, map[string]any{"resultingEntry": resulting}); err != nil {
			return err
		}
		return notifyEmployee(ctx, q, a.TenantID, c.EmployeeID, "correction.approved", "Korrektur genehmigt",
			fmt.Sprintf("Ihre Korrektur für den %s wurde übernommen.", c.WorkDate.Format("02.01.2006")), "/zeiten")
	})
	return out, err
}

// RejectCorrection rejects a request; a note is required.
func (s *Service) RejectCorrection(ctx context.Context, a Actor, id uuid.UUID, in DecisionInput) (store.TimeCorrection, error) {
	if len(clean(in.Note)) < 3 {
		return store.TimeCorrection{}, apperr.Validation(map[string]string{"note": "Bitte die Ablehnung begründen."})
	}
	var out store.TimeCorrection
	err := s.tx(ctx, a, func(q *store.Queries) error {
		c, err := q.GetCorrection(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Korrekturantrag")
		}
		if _, err := s.canManageEmployee(ctx, q, a, c.EmployeeID); err != nil {
			return err
		}
		out, err = q.DecideCorrection(ctx, store.DecideCorrectionParams{ID: id, Status: "rejected", DecidedBy: nullUUID(a.UserID), DecisionNote: clean(in.Note)})
		if err != nil {
			if db.IsNotFound(err) {
				return apperr.Conflict("correction.decided", "Der Antrag wurde bereits entschieden.")
			}
			return err
		}
		if err := audit(ctx, q, a, "correction.rejected", "time_correction", id, nil); err != nil {
			return err
		}
		return notifyEmployee(ctx, q, a.TenantID, c.EmployeeID, "correction.rejected", "Korrektur abgelehnt", clean(in.Note), "/korrekturen")
	})
	return out, err
}

// WithdrawCorrection lets the requester withdraw a pending request.
func (s *Service) WithdrawCorrection(ctx context.Context, a Actor, id uuid.UUID) (store.TimeCorrection, error) {
	var out store.TimeCorrection
	err := s.tx(ctx, a, func(q *store.Queries) error {
		c, err := q.GetCorrection(ctx, id)
		if err != nil || c.RequestedBy != a.UserID {
			return apperr.NotFound("Der Korrekturantrag")
		}
		out, err = q.WithdrawCorrection(ctx, id)
		if err != nil {
			return apperr.Conflict("correction.decided", "Der Antrag wurde bereits entschieden.")
		}
		return nil
	})
	return out, err
}

// checkOverlap rejects a new period that overlaps another effective entry.
func (s *Service) checkOverlap(ctx context.Context, q *store.Queries, emp uuid.UUID, start, end time.Time, ignore uuid.NullUUID) error {
	es, err := q.ListEffectiveEntries(ctx, store.ListEffectiveEntriesParams{EmployeeID: emp, Since: start.Add(-24 * time.Hour), Until: end.Add(24 * time.Hour)})
	if err != nil {
		return err
	}
	for _, e := range es {
		if ignore.Valid && e.ID == ignore.UUID {
			continue
		}
		eEnd := s.Now()
		if e.EndedAt != nil {
			eEnd = *e.EndedAt
		}
		if start.Before(eEnd) && e.StartedAt.Before(end) {
			return apperr.Conflict("time.overlap", fmt.Sprintf("Überschneidung mit der Buchung %s–%s.",
				e.StartedAt.In(types.Berlin).Format("02.01. 15:04"), eEnd.In(types.Berlin).Format("15:04")))
		}
	}
	return nil
}

func minDate(a, b types.Date) types.Date {
	if a.Before(b) {
		return a
	}
	return b
}

func maxDate(a, b types.Date) types.Date {
	if a.After(b) {
		return a
	}
	return b
}

// ---------------------------------------------------------------- violations

// ViolationFilter filters violations.
type ViolationFilter struct {
	From, To   types.Date
	EmployeeID uuid.NullUUID
	OpenOnly   bool
}

// ListViolations lists ArbZG findings in the actor's scope.
func (s *Service) ListViolations(ctx context.Context, a Actor, f ViolationFilter) ([]store.ListViolationsRow, error) {
	p := store.ListViolationsParams{FromDay: f.From, ToDay: f.To, EmployeeID: f.EmployeeID, OpenOnly: f.OpenOnly}
	if a.Is(RoleHR, RoleTeamLead) {
		p.TeamIds = a.TeamScope()
	} else {
		self, err := a.Self()
		if err != nil {
			return nil, err
		}
		p.EmployeeID = nullUUID(self)
	}
	var out []store.ListViolationsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListViolations(ctx, p)
		return err
	})
	return out, err
}

// AcknowledgeViolation records that a lead or HR has reviewed a finding.
func (s *Service) AcknowledgeViolation(ctx context.Context, a Actor, id uuid.UUID, in DecisionInput) (store.RuleViolation, error) {
	if len(clean(in.Note)) < 3 {
		return store.RuleViolation{}, apperr.Validation(map[string]string{"note": "Bitte eine Stellungnahme angeben."})
	}
	var out store.RuleViolation
	err := s.tx(ctx, a, func(q *store.Queries) error {
		v, err := q.GetViolation(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Verstoß")
		}
		if _, err := s.canManageEmployee(ctx, q, a, v.EmployeeID); err != nil {
			return err
		}
		out, err = q.AcknowledgeViolation(ctx, store.AcknowledgeViolationParams{ID: id, AcknowledgedBy: nullUUID(a.UserID), AckNote: clean(in.Note)})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "violation.acknowledged", "rule_violation", id, map[string]any{"rule": v.Rule})
	})
	return out, err
}
