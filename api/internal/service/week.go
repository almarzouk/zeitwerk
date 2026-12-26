package service

import (
	"context"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// ReportFilter narrows a report to one team or location. The actor's own team
// scope always applies on top of it.
type ReportFilter struct {
	TeamID     uuid.NullUUID
	LocationID uuid.NullUUID
}

func (f ReportFilter) apply(emps []store.Employee) []store.Employee {
	return slices.DeleteFunc(emps, func(e store.Employee) bool {
		return (f.TeamID.Valid && e.TeamID != f.TeamID) || (f.LocationID.Valid && e.LocationID != f.LocationID)
	})
}

// WeekSpan is a stretch of time.
type WeekSpan struct {
	StartsAt time.Time `json:"startsAt"`
	EndsAt   time.Time `json:"endsAt"`
}

// WeekBlock is one stretch of work: recorded, or still planned.
type WeekBlock struct {
	Kind string `json:"kind"` // worked | planned
	WeekSpan
	Open   bool          `json:"open"`
	Draft  bool          `json:"draft"`
	Label  string        `json:"label"`
	PlanID uuid.NullUUID `json:"planId"`
	// BreakMinutes is the length of all breaks. A planned shift only knows this sum.
	BreakMinutes int        `json:"breakMinutes"`
	Breaks       []WeekSpan `json:"breaks"`
}

// WeekRest is the time off between two working days (§ 5 ArbZG).
type WeekRest struct {
	WeekSpan
	Minutes int  `json:"minutes"`
	Short   bool `json:"short"`
}

// WeekAbsence is an approved absence touching the week.
type WeekAbsence struct {
	TypeCode string     `json:"typeCode"`
	From     types.Date `json:"from"`
	To       types.Date `json:"to"`
}

// WeekPerson is one row of the week picture.
type WeekPerson struct {
	EmployeeID   uuid.UUID     `json:"employeeId"`
	Name         string        `json:"name"`
	JobTitle     string        `json:"jobTitle"`
	TeamID       uuid.NullUUID `json:"teamId"`
	TeamName     string        `json:"teamName"`
	Blocks       []WeekBlock   `json:"blocks"`
	Rests        []WeekRest    `json:"rests"`
	Absences     []WeekAbsence `json:"absences"`
	TotalMinutes int           `json:"totalMinutes"`
}

// WeekReport shows seven days of work and rest for everyone in scope.
type WeekReport struct {
	From           types.Date        `json:"from"`
	To             types.Date        `json:"to"`
	MinRestMinutes int               `json:"minRestMinutes"`
	Holidays       map[string]string `json:"holidays"`
	People         []WeekPerson      `json:"people"`
}

// ReportWeek returns recorded work, shifts still to come and the rest between
// them for the week that contains day. Recorded time wins over the plan.
func (s *Service) ReportWeek(ctx context.Context, a Actor, day types.Date, f ReportFilter) (WeekReport, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return WeekReport{}, err
	}
	if day.IsZero() {
		return WeekReport{}, apperr.Validation(map[string]string{"from": "Bitte einen Tag angeben."})
	}
	from := day.AddDays(1 - day.ISOWeekday())
	to := from.AddDays(6)
	out := WeekReport{From: from, To: to, Holidays: map[string]string{}, People: []WeekPerson{}}
	err := s.tx(ctx, a, func(q *store.Queries) error {
		emps, teams, err := scopeEmployees(ctx, q, a)
		if err != nil {
			return err
		}
		emps = f.apply(emps)
		ids := employeeIDs(emps)
		// One day more on the left: the rest before Monday belongs to the picture.
		d, err := loadCalc(ctx, q, a.TenantID, ids, from.AddDays(-1), to)
		if err != nil {
			return err
		}
		shifts, err := q.ListPlannedShifts(ctx, store.ListPlannedShiftsParams{Ids: ids, Since: from.AddDays(-1).StartIn(types.Berlin), Until: to.AddDays(1).StartIn(types.Berlin)})
		if err != nil {
			return err
		}
		planned := map[uuid.UUID][]store.ListPlannedShiftsRow{}
		for _, sh := range shifts {
			planned[sh.EmployeeID] = append(planned[sh.EmployeeID], sh)
		}
		out.MinRestMinutes = int(d.cfg.MinRest / time.Minute)
		now := s.Now()
		for _, e := range emps {
			if e.LocationID.Valid {
				for day, h := range d.holidays[e.LocationID.UUID] {
					if !day.Before(from) {
						out.Holidays[day.String()] = h.Name
					}
				}
			}
			p := WeekPerson{EmployeeID: e.ID, Name: e.FirstName + " " + e.LastName, JobTitle: e.JobTitle, TeamID: e.TeamID, TeamName: teams[e.ID],
				Blocks: d.weekBlocks(e.ID, planned[e.ID], now), Rests: []WeekRest{}, Absences: []WeekAbsence{}}
			for _, ab := range d.absences[e.ID] {
				p.Absences = append(p.Absences, WeekAbsence{TypeCode: ab.TypeCode, From: ab.StartDate, To: ab.EndDate})
			}
			p.Rests = weekRests(p.Blocks, d.cfg.MinRest)
			begin := from.StartIn(types.Berlin)
			p.Blocks = slices.DeleteFunc(p.Blocks, func(b WeekBlock) bool { return !b.EndsAt.After(begin) })
			p.Rests = slices.DeleteFunc(p.Rests, func(r WeekRest) bool { return !r.EndsAt.After(begin) })
			for _, b := range p.Blocks {
				p.TotalMinutes += int(b.EndsAt.Sub(b.StartsAt)/time.Minute) - b.BreakMinutes
			}
			out.People = append(out.People, p)
		}
		return nil
	})
	return out, err
}

// weekBlocks merges recorded entries with the shifts that are still ahead.
func (d *calcData) weekBlocks(emp uuid.UUID, shifts []store.ListPlannedShiftsRow, now time.Time) []WeekBlock {
	out := []WeekBlock{}
	recorded := map[types.Date]bool{}
	for _, e := range d.entries[emp] {
		b := WeekBlock{Kind: "worked", WeekSpan: WeekSpan{e.StartedAt, now}, Open: e.EndedAt == nil, Breaks: []WeekSpan{}}
		if e.EndedAt != nil {
			b.EndsAt = *e.EndedAt
		}
		var pause time.Duration
		for _, br := range e.Breaks {
			end := now
			if br.EndedAt != nil {
				end = *br.EndedAt
			}
			b.Breaks = append(b.Breaks, WeekSpan{br.StartedAt, end})
			pause += end.Sub(br.StartedAt)
		}
		b.BreakMinutes = int(pause / time.Minute)
		recorded[types.DateOf(e.StartedAt)] = true
		out = append(out, b)
	}
	for _, sh := range shifts {
		day := types.DateOf(sh.StartsAt)
		if recorded[day] || !sh.EndsAt.After(now) {
			continue
		}
		if ab, _ := absenceOn(d.absences[emp], day); ab != nil {
			continue
		}
		out = append(out, WeekBlock{Kind: "planned", WeekSpan: WeekSpan{sh.StartsAt, sh.EndsAt}, Draft: sh.PlanStatus != "published", Label: sh.TemplateName,
			PlanID: uuid.NullUUID{UUID: sh.PlanID, Valid: true}, BreakMinutes: int(sh.BreakMinutes), Breaks: []WeekSpan{}})
	}
	slices.SortFunc(out, func(x, y WeekBlock) int { return x.StartsAt.Compare(y.StartsAt) })
	return out
}

// weekRests lists the rest between working days. A gap inside one day is a break, not a rest.
func weekRests(blocks []WeekBlock, minRest time.Duration) []WeekRest {
	out := []WeekRest{}
	for i := 1; i < len(blocks); i++ {
		a, b := blocks[i-1], blocks[i]
		if types.DateOf(a.StartsAt) == types.DateOf(b.StartsAt) || !b.StartsAt.After(a.EndsAt) {
			continue
		}
		gap := b.StartsAt.Sub(a.EndsAt)
		out = append(out, WeekRest{WeekSpan: WeekSpan{a.EndsAt, b.StartsAt}, Minutes: int(gap / time.Minute), Short: gap < minRest})
	}
	return out
}

// DailyRow is one day of a team, a location or the whole company.
type DailyRow struct {
	Day           types.Date `json:"day"`
	Holiday       string     `json:"holiday"`
	TargetMinutes int        `json:"targetMinutes"`
	ActualMinutes int        `json:"actualMinutes"`
	WorkedMinutes int        `json:"workedMinutes"`
	Heads         int        `json:"heads"`
	SickDays      float64    `json:"sickDays"`
	VacationDays  float64    `json:"vacationDays"`
	OtherDays     float64    `json:"otherDays"`
	Violations    int        `json:"violations"`
}

// ReportDaily is the time series behind the dashboard. It uses the same
// calculation as ReportAttendance, so both show the same totals; the findings
// come from the stored list that /violations shows.
func (s *Service) ReportDaily(ctx context.Context, a Actor, r RangeInput, f ReportFilter) ([]DailyRow, error) {
	if err := a.Require(RoleTeamLead, RoleHR); err != nil {
		return nil, err
	}
	if err := r.validate(); err != nil {
		return nil, err
	}
	out := []DailyRow{}
	err := s.tx(ctx, a, func(q *store.Queries) error {
		emps, _, err := scopeEmployees(ctx, q, a)
		if err != nil {
			return err
		}
		emps = f.apply(emps)
		ids := employeeIDs(emps)
		d, err := loadCalc(ctx, q, a.TenantID, ids, r.From, r.To)
		if err != nil {
			return err
		}
		index := map[types.Date]int{}
		for day := r.From; !day.After(r.To); day = day.AddDays(1) {
			index[day] = len(out)
			out = append(out, DailyRow{Day: day})
		}
		now := s.Now()
		for _, e := range emps {
			for i, x := range d.days(e, r.From, r.To, now) {
				row, t := &out[i], totals([]DaySummary{x})
				row.TargetMinutes += t.TargetMinutes
				row.ActualMinutes += t.ActualMinutes
				row.WorkedMinutes += t.WorkedMinutes
				row.Heads += t.PresenceDays
				row.SickDays += t.SickDays
				row.VacationDays += t.VacationDays
				row.OtherDays += t.OtherAbsenceDays
				if x.Holiday != "" {
					row.Holiday = x.Holiday
				}
			}
		}
		found, err := q.CountViolationsPerDay(ctx, store.CountViolationsPerDayParams{Ids: ids, FromDay: r.From, ToDay: r.To})
		if err != nil {
			return err
		}
		for _, v := range found {
			out[index[v.Day]].Violations = int(v.Count)
		}
		return nil
	})
	return out, err
}
