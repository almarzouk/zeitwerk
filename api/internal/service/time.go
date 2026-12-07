package service

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// Stamp kinds.
const (
	StampIn         = "in"
	StampOut        = "out"
	StampBreakStart = "break_start"
	StampBreakEnd   = "break_end"
	StampToggle     = "toggle" // terminal: in when absent, out when present
)

// StampInput is one clock event.
type StampInput struct {
	ClientUUID *uuid.UUID `json:"clientUuid,omitempty"`
	Lat        *float64   `json:"lat,omitempty"`
	Lng        *float64   `json:"lng,omitempty"`
	LocationID *uuid.UUID `json:"locationId,omitempty"`
}

// stampCtx carries who/where/how of a stamp.
type stampCtx struct {
	tenant     uuid.UUID
	userID     uuid.NullUUID
	employee   store.Employee
	kind       string
	at         time.Time
	source     string
	clientUUID uuid.NullUUID
	terminalID uuid.NullUUID
	locationID uuid.NullUUID
	lat, lng   *float64
	offline    bool
}

// StampResult describes the state after a stamp.
type StampResult struct {
	Status       string    `json:"status"` // absent | working | on_break
	Kind         string    `json:"kind"`   // the event applied
	At           time.Time `json:"at"`
	EntryID      uuid.UUID `json:"entryId"`
	Duplicate    bool      `json:"duplicate"`
	Findings     []string  `json:"findings"`
	EmployeeName string    `json:"employeeName"`
}

func monthLocked(ctx context.Context, q *store.Queries, emp uuid.UUID, day types.Date) (bool, error) {
	return q.IsMonthLocked(ctx, store.IsMonthLockedParams{EmployeeID: emp, Year: int16(day.Year()), Month: int16(day.Month())})
}

// stamp applies one clock event under an advisory lock on the employee.
func (s *Service) stamp(ctx context.Context, q *store.Queries, c stampCtx) (StampResult, error) {
	res := StampResult{Kind: c.kind, At: c.at, Findings: []string{}, EmployeeName: c.employee.FirstName + " " + c.employee.LastName}
	if err := q.LockEmployee(ctx, c.employee.ID); err != nil {
		return res, err
	}
	if c.employee.ExitDate != nil && types.DateOf(c.at).After(*c.employee.ExitDate) {
		return res, apperr.Forbidden("Der Mitarbeiter ist ausgeschieden.")
	}
	if locked, err := monthLocked(ctx, q, c.employee.ID, types.DateOf(c.at)); err != nil {
		return res, err
	} else if locked {
		return res, apperr.Conflict("time.month_locked", "Der Monat ist abgeschlossen. Bitte wenden Sie sich an die Personalabteilung.")
	}
	if c.clientUUID.Valid && c.kind == StampIn {
		if e, err := q.GetEntryByClientUUID(ctx, c.clientUUID); err == nil {
			res.Duplicate, res.EntryID, res.Status = true, e.ID, "working"
			return res, nil
		}
	}
	open, err := q.GetOpenEntry(ctx, c.employee.ID)
	hasOpen := err == nil
	if err != nil && !db.IsNotFound(err) {
		return res, err
	}
	if c.kind == StampToggle {
		if hasOpen {
			c.kind = StampOut
		} else {
			c.kind = StampIn
		}
		res.Kind = c.kind
	}
	note := ""
	if c.offline {
		note = "Offline erfasst"
	}
	switch c.kind {
	case StampIn:
		if hasOpen {
			return res, apperr.Conflict("time.already_working", "Sie sind bereits eingestempelt.")
		}
		var lat, lng *float64
		if c.lat != nil && c.lng != nil {
			t, err := q.GetTenant(ctx, c.tenant)
			if err != nil {
				return res, err
			}
			if t.GeoCaptureEnabled {
				lat, lng = c.lat, c.lng
			}
		}
		loc := c.locationID
		if !loc.Valid {
			loc = c.employee.LocationID
		}
		e, err := q.InsertEntry(ctx, store.InsertEntryParams{TenantID: c.tenant, EmployeeID: c.employee.ID, StartedAt: c.at, Source: c.source,
			LocationID: loc, TerminalID: c.terminalID, ClientUuid: c.clientUUID, GeoLat: lat, GeoLng: lng, Note: note, CreatedBy: c.userID})
		if err != nil {
			return res, err
		}
		res.EntryID, res.Status = e.ID, "working"
	case StampOut:
		if !hasOpen {
			return res, apperr.Conflict("time.not_working", "Sie sind nicht eingestempelt.")
		}
		if !c.at.After(open.StartedAt) {
			return res, apperr.Conflict("time.order", "Das Ende liegt vor dem Beginn.")
		}
		if b, err := q.GetOpenBreak(ctx, open.ID); err == nil {
			if _, err := q.CloseBreak(ctx, store.CloseBreakParams{ID: b.ID, EndedAt: &c.at}); err != nil {
				return res, err
			}
		}
		if _, err := q.CloseEntry(ctx, store.CloseEntryParams{ID: open.ID, EndedAt: &c.at}); err != nil {
			return res, err
		}
		res.EntryID, res.Status = open.ID, "absent"
		start := types.DateOf(open.StartedAt)
		if err := s.recompute(ctx, q, c.tenant, []uuid.UUID{c.employee.ID}, start, types.DateOf(c.at)); err != nil {
			return res, err
		}
		vs, err := q.ListViolations(ctx, store.ListViolationsParams{FromDay: start, ToDay: start, EmployeeID: nullUUID(c.employee.ID)})
		if err != nil {
			return res, err
		}
		for _, v := range vs {
			res.Findings = append(res.Findings, v.Rule)
		}
	case StampBreakStart:
		if !hasOpen {
			return res, apperr.Conflict("time.not_working", "Sie sind nicht eingestempelt.")
		}
		if _, err := q.GetOpenBreak(ctx, open.ID); err == nil {
			return res, apperr.Conflict("time.already_on_break", "Die Pause läuft bereits.")
		}
		if !c.at.After(open.StartedAt) {
			return res, apperr.Conflict("time.order", "Die Pause liegt vor dem Arbeitsbeginn.")
		}
		if _, err := q.InsertBreak(ctx, store.InsertBreakParams{TenantID: c.tenant, EntryID: open.ID, StartedAt: c.at}); err != nil {
			return res, err
		}
		res.EntryID, res.Status = open.ID, "on_break"
	case StampBreakEnd:
		if !hasOpen {
			return res, apperr.Conflict("time.not_working", "Sie sind nicht eingestempelt.")
		}
		b, err := q.GetOpenBreak(ctx, open.ID)
		if err != nil {
			return res, apperr.Conflict("time.not_on_break", "Es läuft keine Pause.")
		}
		if !c.at.After(b.StartedAt) {
			return res, apperr.Conflict("time.order", "Das Pausenende liegt vor dem Pausenbeginn.")
		}
		if _, err := q.CloseBreak(ctx, store.CloseBreakParams{ID: b.ID, EndedAt: &c.at}); err != nil {
			return res, err
		}
		res.EntryID, res.Status = open.ID, "working"
	default:
		return res, apperr.BadRequest("time.kind", "Unbekannte Buchungsart.")
	}
	s.Live.Publish(c.tenant, map[string]any{"type": "presence", "employeeId": c.employee.ID, "status": res.Status, "at": c.at})
	return res, nil
}

// ClockAction performs a web or mobile stamp for the caller.
func (s *Service) ClockAction(ctx context.Context, a Actor, kind, source string, in StampInput) (StampResult, error) {
	self, err := a.Self()
	if err != nil {
		return StampResult{}, err
	}
	var res StampResult
	err = s.tx(ctx, a, func(q *store.Queries) error {
		emp, err := q.GetEmployee(ctx, self)
		if err != nil {
			return err
		}
		c := stampCtx{tenant: a.TenantID, userID: nullUUID(a.UserID), employee: emp, kind: kind, at: s.Now().Truncate(time.Second),
			source: source, lat: in.Lat, lng: in.Lng}
		if in.ClientUUID != nil {
			c.clientUUID = nullUUID(*in.ClientUUID)
		}
		if in.LocationID != nil {
			c.locationID = nullUUID(*in.LocationID)
		}
		res, err = s.stamp(ctx, q, c)
		return err
	})
	return res, err
}

// SyncStamp is a stamp recorded offline.
type SyncStamp struct {
	ClientUUID uuid.UUID `json:"clientUuid"`
	Kind       string    `json:"kind"`
	At         time.Time `json:"at"`
}

// SyncInput is a batch of offline stamps.
type SyncInput struct {
	Stamps []SyncStamp `json:"stamps"`
}

// SyncResult reports each stamp.
type SyncResult struct {
	ClientUUID uuid.UUID `json:"clientUuid"`
	Result     string    `json:"result"` // applied | duplicate | rejected
	Reason     string    `json:"reason,omitempty"`
}

// maxOfflineAge is how old an offline stamp may be.
const maxOfflineAge = 72 * time.Hour

// syncStamps applies offline stamps in time order, each in its own transaction so
// one rejected stamp does not undo the others.
func (s *Service) syncStamps(ctx context.Context, scope db.Scope, emp uuid.UUID, source string, terminal uuid.NullUUID, user uuid.NullUUID, stamps []SyncStamp) []SyncResult {
	now := s.Now()
	ordered := append([]SyncStamp(nil), stamps...)
	for i := 1; i < len(ordered); i++ {
		for j := i; j > 0 && ordered[j].At.Before(ordered[j-1].At); j-- {
			ordered[j], ordered[j-1] = ordered[j-1], ordered[j]
		}
	}
	out := make([]SyncResult, 0, len(ordered))
	for _, st := range ordered {
		r := SyncResult{ClientUUID: st.ClientUUID}
		switch {
		case st.At.After(now.Add(2 * time.Minute)):
			r.Result, r.Reason = "rejected", "Zeitpunkt liegt in der Zukunft."
		case now.Sub(st.At) > maxOfflineAge:
			r.Result, r.Reason = "rejected", "Zu alt für die Offline-Übertragung. Bitte Korrekturantrag stellen."
		default:
			err := s.DB.Tx(ctx, scope, func(q *store.Queries, _ pgx.Tx) error {
				e, err := q.GetEmployee(ctx, emp)
				if err != nil {
					return err
				}
				res, err := s.stamp(ctx, q, stampCtx{tenant: scope.TenantID, userID: user, employee: e, kind: st.Kind, at: st.At.Truncate(time.Second),
					source: source, clientUUID: nullUUID(st.ClientUUID), terminalID: terminal, offline: true})
				if err != nil {
					return err
				}
				if res.Duplicate {
					r.Result = "duplicate"
				} else {
					r.Result = "applied"
				}
				return nil
			})
			if err != nil {
				if ae, ok := apperr.As(err); ok {
					r.Result, r.Reason = "rejected", ae.Detail
				} else {
					r.Result, r.Reason = "rejected", "Interner Fehler."
				}
			}
		}
		out = append(out, r)
	}
	return out
}

// SyncOffline applies the caller's offline stamps from the mobile app.
func (s *Service) SyncOffline(ctx context.Context, a Actor, in SyncInput) ([]SyncResult, error) {
	self, err := a.Self()
	if err != nil {
		return nil, err
	}
	if len(in.Stamps) > 200 {
		return nil, apperr.BadRequest("sync.too_many", "Höchstens 200 Buchungen pro Übertragung.")
	}
	return s.syncStamps(ctx, db.Scope{TenantID: a.TenantID, UserID: a.UserID}, self, "mobile", uuid.NullUUID{}, nullUUID(a.UserID), in.Stamps), nil
}

// TodayStatus is the "Heute" screen.
type TodayStatus struct {
	Status         string                 `json:"status"`
	OpenEntry      *EntryView             `json:"openEntry"`
	Today          DaySummary             `json:"today"`
	Week           []DaySummary           `json:"week"`
	BalanceMinutes int32                  `json:"balanceMinutes"`
	ServerTime     time.Time              `json:"serverTime"`
	NextShift      *store.ListMyShiftsRow `json:"nextShift"`
}

// Today returns the caller's live status, today and this week.
func (s *Service) Today(ctx context.Context, a Actor) (TodayStatus, error) {
	self, err := a.Self()
	if err != nil {
		return TodayStatus{}, err
	}
	now := s.Now()
	today := types.DateOf(now)
	monday := today.AddDays(1 - today.ISOWeekday())
	out := TodayStatus{Status: "absent", ServerTime: now}
	err = s.tx(ctx, a, func(q *store.Queries) error {
		emp, err := q.GetEmployee(ctx, self)
		if err != nil {
			return err
		}
		d, err := loadCalc(ctx, q, a.TenantID, []uuid.UUID{self}, monday, monday.AddDays(6))
		if err != nil {
			return err
		}
		out.Week = d.days(emp, monday, monday.AddDays(6), now)
		for _, day := range out.Week {
			if day.Day == today {
				out.Today = day
			}
		}
		for i, e := range d.entries[self] {
			if e.EndedAt == nil {
				ev := d.entries[self][i]
				out.OpenEntry = &ev
				out.Status = "working"
				for _, b := range e.Breaks {
					if b.EndedAt == nil {
						out.Status = "on_break"
					}
				}
			}
		}
		if acc, err := q.GetAccount(ctx, self); err == nil {
			out.BalanceMinutes = acc.BalanceMinutes
		}
		shifts, err := q.ListMyShifts(ctx, store.ListMyShiftsParams{EmployeeID: self, Since: now, Until: now.Add(14 * 24 * time.Hour)})
		if err != nil {
			return err
		}
		if len(shifts) > 0 {
			out.NextShift = &shifts[0]
		}
		return nil
	})
	return out, err
}

// DaysInput selects an employee and a range.
type DaysInput struct {
	EmployeeID uuid.NullUUID
	From, To   types.Date
}

func (s *Service) resolveEmployee(a Actor, id uuid.NullUUID) (uuid.UUID, error) {
	if id.Valid {
		return id.UUID, nil
	}
	return a.Self()
}

// Days returns day summaries (timesheet) for an employee in the actor's scope.
func (s *Service) Days(ctx context.Context, a Actor, in DaysInput) ([]DaySummary, error) {
	emp, err := s.resolveEmployee(a, in.EmployeeID)
	if err != nil {
		return nil, err
	}
	if in.To.Before(in.From) || in.To.Sub(in.From.Time) > 62*24*time.Hour {
		return nil, apperr.Validation(map[string]string{"to": "Zeitraum von höchstens 62 Tagen wählen."})
	}
	var out []DaySummary
	err = s.tx(ctx, a, func(q *store.Queries) error {
		e, err := s.canSeeEmployee(ctx, q, a, emp)
		if err != nil {
			return err
		}
		d, err := loadCalc(ctx, q, a.TenantID, []uuid.UUID{emp}, in.From, in.To)
		if err != nil {
			return err
		}
		out = d.days(e, in.From, in.To, s.Now())
		return nil
	})
	return out, err
}

// EntryDetail is an entry with its correction history.
type EntryDetail struct {
	Entry      store.TimeEntry           `json:"entry"`
	Breaks     []store.TimeEntryBreak    `json:"breaks"`
	History    []store.ListEntryChainRow `json:"history"`
	Superseded bool                      `json:"superseded"`
}

// GetEntry returns one entry with its history.
func (s *Service) GetEntry(ctx context.Context, a Actor, id uuid.UUID) (EntryDetail, error) {
	var out EntryDetail
	err := s.tx(ctx, a, func(q *store.Queries) error {
		e, err := q.GetEntry(ctx, id)
		if err != nil {
			return apperr.NotFound("Die Zeitbuchung")
		}
		if _, err := s.canSeeEmployee(ctx, q, a, e.EmployeeID); err != nil {
			return err
		}
		out.Entry = e
		if out.Breaks, err = q.ListBreaksForEntries(ctx, []uuid.UUID{id}); err != nil {
			return err
		}
		if out.History, err = q.ListEntryChain(ctx, id); err != nil {
			return err
		}
		out.Superseded, err = q.IsSuperseded(ctx, nullUUID(id))
		return err
	})
	return out, err
}

// Presence lists who is working right now (team lead: own teams, HR: all).
func (s *Service) Presence(ctx context.Context, a Actor, location uuid.NullUUID) ([]store.ListPresenceRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	var out []store.ListPresenceRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListPresence(ctx, store.ListPresenceParams{TeamIds: a.TeamScope(), LocationID: location})
		return err
	})
	return out, err
}
