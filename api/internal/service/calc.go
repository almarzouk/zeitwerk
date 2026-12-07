package service

import (
	"context"
	"encoding/json"
	"sort"
	"time"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/domain/accounts"
	"github.com/almarzouk/zeitwerk/api/internal/domain/arbzg"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// BreakView is a recorded break.
type BreakView struct {
	ID        uuid.UUID  `json:"id"`
	StartedAt time.Time  `json:"startedAt"`
	EndedAt   *time.Time `json:"endedAt"`
}

// EntryView is an effective time entry with its breaks.
type EntryView struct {
	ID           uuid.UUID     `json:"id"`
	EmployeeID   uuid.UUID     `json:"employeeId"`
	StartedAt    time.Time     `json:"startedAt"`
	EndedAt      *time.Time    `json:"endedAt"`
	Source       string        `json:"source"`
	SupersedesID uuid.NullUUID `json:"supersedesId"`
	Note         string        `json:"note"`
	Breaks       []BreakView   `json:"breaks"`
}

// DaySummary is the evaluated day shown in timesheets and used for accounts.
type DaySummary struct {
	Day            types.Date      `json:"day"`
	Weekday        int             `json:"weekday"`
	HasContract    bool            `json:"hasContract"`
	TargetMinutes  int             `json:"targetMinutes"`
	WorkedMinutes  int             `json:"workedMinutes"`
	CreditMinutes  int             `json:"creditMinutes"`
	ActualMinutes  int             `json:"actualMinutes"`
	DeltaMinutes   int             `json:"deltaMinutes"`
	BreakMinutes   int             `json:"breakMinutes"`
	NightMinutes   int             `json:"nightMinutes"`
	SundayMinutes  int             `json:"sundayMinutes"`
	HolidayMinutes int             `json:"holidayMinutes"`
	FirstStart     *time.Time      `json:"firstStart"`
	LastEnd        *time.Time      `json:"lastEnd"`
	Open           bool            `json:"open"`
	Holiday        string          `json:"holiday"`
	AbsenceCode    string          `json:"absenceCode"`
	AbsenceDays    float64         `json:"absenceDays"`
	Entries        []EntryView     `json:"entries"`
	Findings       []arbzg.Finding `json:"findings"`
}

// calcData is everything needed to evaluate days for a set of employees.
type calcData struct {
	tenant    store.Tenant
	cfg       arbzg.Config
	contracts map[uuid.UUID][]accounts.Contract
	entries   map[uuid.UUID][]EntryView
	absences  map[uuid.UUID][]store.ListAbsencesForEmployeesRow
	holidays  map[uuid.UUID]map[types.Date]store.ListAllHolidaysByLocationRow
}

func ruleConfig(t store.Tenant) arbzg.Config {
	m := func(n int32) time.Duration { return time.Duration(n) * time.Minute }
	return arbzg.Config{RegularDaily: m(t.RegularDailyMinutes), MaxDaily: m(t.MaxDailyMinutes), MinRest: m(t.MinRestMinutes),
		BreakAfter6h: m(t.BreakAfter6hMinutes), BreakAfter9h: m(t.BreakAfter9hMinutes)}
}

// loadCalc loads data for employees between from and to (plus one day before for rest periods).
func loadCalc(ctx context.Context, q *store.Queries, tenantID uuid.UUID, ids []uuid.UUID, from, to types.Date) (*calcData, error) {
	t, err := q.GetTenant(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	d := &calcData{tenant: t, cfg: ruleConfig(t), contracts: map[uuid.UUID][]accounts.Contract{}, entries: map[uuid.UUID][]EntryView{},
		absences: map[uuid.UUID][]store.ListAbsencesForEmployeesRow{}, holidays: map[uuid.UUID]map[types.Date]store.ListAllHolidaysByLocationRow{}}

	modelDays, err := q.ListAllModelDays(ctx)
	if err != nil {
		return nil, err
	}
	days := map[uuid.UUID][8]int{}
	for _, md := range modelDays {
		x := days[md.ModelID]
		x[md.Weekday] = int(md.TargetMinutes)
		days[md.ModelID] = x
	}
	cs, err := q.ListContractsForEmployees(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, c := range cs {
		ac := accounts.Contract{From: c.ValidFrom, WeeklyMinutes: int(c.WeeklyMinutes), ModelDays: days[c.WorkTimeModelID]}
		if c.ValidTo != nil {
			ac.To = *c.ValidTo
		}
		d.contracts[c.EmployeeID] = append(d.contracts[c.EmployeeID], ac)
	}

	since := from.AddDays(-1).StartIn(types.Berlin)
	until := to.AddDays(1).StartIn(types.Berlin)
	es, err := q.ListEffectiveEntriesForEmployees(ctx, store.ListEffectiveEntriesForEmployeesParams{Ids: ids, Since: since, Until: until})
	if err != nil {
		return nil, err
	}
	entryIDs := make([]uuid.UUID, 0, len(es))
	for _, e := range es {
		entryIDs = append(entryIDs, e.ID)
	}
	brs, err := q.ListBreaksForEntries(ctx, entryIDs)
	if err != nil {
		return nil, err
	}
	byEntry := map[uuid.UUID][]BreakView{}
	for _, b := range brs {
		byEntry[b.EntryID] = append(byEntry[b.EntryID], BreakView{b.ID, b.StartedAt, b.EndedAt})
	}
	for _, e := range es {
		bv := byEntry[e.ID]
		if bv == nil {
			bv = []BreakView{}
		}
		d.entries[e.EmployeeID] = append(d.entries[e.EmployeeID], EntryView{e.ID, e.EmployeeID, e.StartedAt, e.EndedAt, e.Source, e.SupersedesID, e.Note, bv})
	}

	abs, err := q.ListAbsencesForEmployees(ctx, store.ListAbsencesForEmployeesParams{Ids: ids, FromDay: from, ToDay: to})
	if err != nil {
		return nil, err
	}
	for _, a := range abs {
		d.absences[a.EmployeeID] = append(d.absences[a.EmployeeID], a)
	}
	hs, err := q.ListAllHolidaysByLocation(ctx, store.ListAllHolidaysByLocationParams{FromDay: from, ToDay: to})
	if err != nil {
		return nil, err
	}
	for _, h := range hs {
		if d.holidays[h.LocationID] == nil {
			d.holidays[h.LocationID] = map[types.Date]store.ListAllHolidaysByLocationRow{}
		}
		d.holidays[h.LocationID][h.Day] = h
	}
	return d, nil
}

// absenceOn returns the approved absence covering day and the fraction of the day.
func absenceOn(list []store.ListAbsencesForEmployeesRow, day types.Date) (*store.ListAbsencesForEmployeesRow, float64) {
	for i := range list {
		a := &list[i]
		if day.Before(a.StartDate) || day.After(a.EndDate) {
			continue
		}
		frac := 1.0
		if (day == a.StartDate && a.HalfDayStart) || (day == a.EndDate && a.HalfDayEnd) {
			frac = 0.5
		}
		return a, frac
	}
	return nil, 0
}

// days evaluates each day of [from, to] for one employee.
func (d *calcData) days(emp store.Employee, from, to types.Date, now time.Time) []DaySummary {
	entries := d.entries[emp.ID]
	var hol map[types.Date]store.ListAllHolidaysByLocationRow
	if emp.LocationID.Valid {
		hol = d.holidays[emp.LocationID.UUID]
	}
	byDay := map[types.Date][]EntryView{}
	for _, e := range entries {
		day := types.DateOf(e.StartedAt)
		byDay[day] = append(byDay[day], e)
	}
	var out []DaySummary
	for day := from; !day.After(to); day = day.AddDays(1) {
		s := DaySummary{Day: day, Weekday: day.ISOWeekday(), Entries: byDay[day], Findings: []arbzg.Finding{}}
		if s.Entries == nil {
			s.Entries = []EntryView{}
		}
		h, isHol := hol[day]
		if isHol {
			s.Holiday = h.Name
		}
		// Evaluate presence.
		var work, breaks []arbzg.Interval
		for _, e := range s.Entries {
			end := now
			if e.EndedAt != nil {
				end = *e.EndedAt
			} else {
				s.Open = true
			}
			work = append(work, arbzg.Interval{Start: e.StartedAt, End: end})
			for _, b := range e.Breaks {
				bend := now
				if b.EndedAt != nil {
					bend = *b.EndedAt
				}
				breaks = append(breaks, arbzg.Interval{Start: b.StartedAt, End: bend})
			}
		}
		if len(work) > 0 {
			first, last := work[0].Start, work[len(work)-1].End
			s.FirstStart, s.LastEnd = &first, &last
		}
		var prevEnd *time.Time
		for _, e := range entries {
			if e.EndedAt != nil && e.StartedAt.Before(day.StartIn(types.Berlin)) {
				end := *e.EndedAt
				if prevEnd == nil || end.After(*prevEnd) {
					prevEnd = &end
				}
			}
		}
		sum := arbzg.Evaluate(d.cfg, arbzg.Day{Work: work, Breaks: breaks, PreviousEnd: prevEnd, IsSunday: day.ISOWeekday() == 7, IsHoliday: isHol && !h.HalfDay})
		s.WorkedMinutes = int(sum.Worked / time.Minute)
		s.BreakMinutes = int(sum.BreakTotal / time.Minute)
		if !s.Open {
			s.Findings = append(s.Findings, sum.Findings...)
		}
		net := subtract(work, breaks)
		s.NightMinutes = minutesIn(net, nightWindows(day))
		if day.ISOWeekday() == 7 {
			s.SundayMinutes = s.WorkedMinutes
		}
		if isHol && !h.HalfDay {
			s.HolidayMinutes = s.WorkedMinutes
		}
		// Account calculation.
		in := accounts.DayInput{Day: day, WorkedMinutes: s.WorkedMinutes, Holiday: isHol, HalfHoliday: isHol && h.HalfDay}
		if a, frac := absenceOn(d.absences[emp.ID], day); a != nil {
			s.AbsenceCode, s.AbsenceDays = a.TypeCode, frac
			switch {
			case a.CountsAsWork: // vacation, sick leave, training: target is credited
				in.CreditedAbsence = frac
			case !a.Paid: // unpaid leave: no target
				in.UnpaidAbsence = frac
			default: // time off in lieu (Überstundenabbau): target stays, the account goes down
			}
		}
		if r, ok := accounts.Calculate(d.contracts[emp.ID], in); ok {
			s.HasContract = true
			s.TargetMinutes, s.ActualMinutes, s.DeltaMinutes = r.TargetMinutes, r.ActualMinutes, r.DeltaMinutes
			s.CreditMinutes = r.ActualMinutes - s.WorkedMinutes
		} else {
			s.ActualMinutes = s.WorkedMinutes
		}
		out = append(out, s)
	}
	return out
}

// nightWindows returns the night time (23:00–06:00, §2 ArbZG) touching a day.
func nightWindows(day types.Date) []arbzg.Interval {
	return []arbzg.Interval{
		{Start: day.AddDays(-1).StartIn(types.Berlin).Add(23 * time.Hour), End: day.StartIn(types.Berlin).Add(6 * time.Hour)},
		{Start: day.StartIn(types.Berlin).Add(23 * time.Hour), End: day.AddDays(1).StartIn(types.Berlin).Add(6 * time.Hour)},
	}
}

// subtract removes break intervals from work intervals.
func subtract(work, breaks []arbzg.Interval) []arbzg.Interval {
	sort.Slice(breaks, func(i, j int) bool { return breaks[i].Start.Before(breaks[j].Start) })
	var out []arbzg.Interval
	for _, w := range work {
		cur := w.Start
		for _, b := range breaks {
			if !b.End.After(cur) || !b.Start.Before(w.End) {
				continue
			}
			if b.Start.After(cur) {
				out = append(out, arbzg.Interval{Start: cur, End: b.Start})
			}
			if b.End.After(cur) {
				cur = b.End
			}
		}
		if w.End.After(cur) {
			out = append(out, arbzg.Interval{Start: cur, End: w.End})
		}
	}
	return out
}

func minutesIn(intervals, windows []arbzg.Interval) int {
	var d time.Duration
	for _, i := range intervals {
		for _, w := range windows {
			s, e := i.Start, i.End
			if w.Start.After(s) {
				s = w.Start
			}
			if w.End.Before(e) {
				e = w.End
			}
			if e.After(s) {
				d += e.Sub(s)
			}
		}
	}
	return int(d / time.Minute)
}

// recompute stores violations and daily account bookings for employees and updates balances.
func (s *Service) recompute(ctx context.Context, q *store.Queries, tenantID uuid.UUID, ids []uuid.UUID, from, to types.Date) error {
	if len(ids) == 0 {
		return nil
	}
	now := s.Now()
	today := types.DateOf(now)
	if to.After(today) {
		to = today
	}
	if to.Before(from) {
		return nil
	}
	d, err := loadCalc(ctx, q, tenantID, ids, from, to)
	if err != nil {
		return err
	}
	for _, id := range ids {
		emp, err := q.GetEmployee(ctx, id)
		if err != nil {
			return err
		}
		for _, day := range d.days(emp, from, to, now) {
			if day.Open {
				continue
			}
			keep := []string{}
			for _, f := range day.Findings {
				if f.Severity != "violation" {
					continue // warnings are shown in the day view only
				}
				detail, _ := json.Marshal(f.Detail)
				if err := q.UpsertViolation(ctx, store.UpsertViolationParams{TenantID: tenantID, EmployeeID: id, WorkDate: day.Day, Rule: f.Rule, Severity: f.Severity, Detail: detail}); err != nil {
					return err
				}
				keep = append(keep, f.Rule)
			}
			if err := q.DeleteViolationsNotIn(ctx, store.DeleteViolationsNotInParams{EmployeeID: id, WorkDate: day.Day, Keep: keep}); err != nil {
				return err
			}
			if day.HasContract && day.Day.Before(today) {
				if err := q.UpsertDailyBooking(ctx, store.UpsertDailyBookingParams{TenantID: tenantID, EmployeeID: id, Day: day.Day,
					Minutes: int32(day.DeltaMinutes), TargetMinutes: int32(day.TargetMinutes), ActualMinutes: int32(day.ActualMinutes)}); err != nil {
					return err
				}
			}
		}
		bal, err := q.SumBookings(ctx, id)
		if err != nil {
			return err
		}
		until := today.AddDays(-1)
		if err := q.UpsertAccount(ctx, store.UpsertAccountParams{EmployeeID: id, TenantID: tenantID, BalanceMinutes: bal, CalculatedUntil: &until}); err != nil {
			return err
		}
	}
	return nil
}
