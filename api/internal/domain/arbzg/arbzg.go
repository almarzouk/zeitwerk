// Package arbzg checks working days against the German Working Hours Act
// (Arbeitszeitgesetz). It is pure: it gets intervals and returns findings.
package arbzg

import (
	"sort"
	"time"
)

// Rule codes, stable identifiers stored in rule_violations.rule.
const (
	RuleBreak6h      = "break_6h"      // §4: > 6 h work needs 30 min break
	RuleBreak9h      = "break_9h"      // §4: > 9 h work needs 45 min break
	RuleContinuous6h = "continuous_6h" // §4: never more than 6 h in a row without a break
	RuleDaily8h      = "daily_over_8h" // §3: over 8 h is allowed only with compensation (warning)
	RuleDailyMax     = "daily_max"     // §3: over 10 h is never allowed
	RuleRest11h      = "rest_11h"      // §5: 11 h uninterrupted rest between working days
	RuleSunday       = "sunday_work"   // §9: Sunday work needs an exemption (warning)
	RuleHoliday      = "holiday_work"  // §9: holiday work needs an exemption (warning)
)

// Severity of a finding.
const (
	Warning   = "warning"
	Violation = "violation"
)

// MinBreakBlock is the shortest pause that counts as Ruhepause (§4: blocks of at least 15 minutes).
const MinBreakBlock = 15 * time.Minute

// Config mirrors the per-tenant rule settings.
type Config struct {
	RegularDaily time.Duration // 8 h
	MaxDaily     time.Duration // 10 h
	MinRest      time.Duration // 11 h
	BreakAfter6h time.Duration // 30 min
	BreakAfter9h time.Duration // 45 min
}

// Default returns the statutory defaults.
func Default() Config {
	return Config{8 * time.Hour, 10 * time.Hour, 11 * time.Hour, 30 * time.Minute, 45 * time.Minute}
}

// Interval is a closed period of presence.
type Interval struct{ Start, End time.Time }

// Duration of the interval.
func (i Interval) Duration() time.Duration { return i.End.Sub(i.Start) }

// Day is the input for one working day.
type Day struct {
	Work        []Interval // presence periods (time entries)
	Breaks      []Interval // recorded pauses inside presence periods
	PreviousEnd *time.Time // end of the last work on the previous working day
	IsSunday    bool
	IsHoliday   bool
}

// Finding is one detected issue.
type Finding struct {
	Rule     string         `json:"rule"`
	Severity string         `json:"severity"`
	Detail   map[string]any `json:"detail"`
}

// Summary is the evaluated day.
type Summary struct {
	Worked     time.Duration // presence minus counted breaks
	BreakTotal time.Duration // counted pauses (recorded + gaps), each ≥ 15 min
	LongestRun time.Duration // longest work stretch without a counted pause
	Findings   []Finding
}

// Evaluate checks one day.
func Evaluate(cfg Config, d Day) Summary {
	work := normalize(d.Work)
	var s Summary
	if len(work) == 0 {
		return s
	}
	// Build the list of pauses: recorded breaks plus gaps between presence periods.
	pauses := normalize(d.Breaks)
	for i := 1; i < len(work); i++ {
		pauses = append(pauses, Interval{work[i-1].End, work[i].Start})
	}
	pauses = normalize(pauses)

	var presence time.Duration
	for _, w := range work {
		presence += w.Duration()
	}
	var recordedBreak time.Duration
	for _, b := range normalize(d.Breaks) {
		recordedBreak += overlap(b, work)
	}
	s.Worked = presence - recordedBreak

	// Pauses shorter than 15 minutes do not count as Ruhepause.
	var counted []Interval
	for _, p := range pauses {
		if p.Duration() >= MinBreakBlock {
			counted = append(counted, p)
			s.BreakTotal += p.Duration()
		}
	}
	s.LongestRun = longestRun(work, counted)

	add := func(rule, sev string, detail map[string]any) {
		s.Findings = append(s.Findings, Finding{rule, sev, detail})
	}
	min := func(x time.Duration) int { return int(x / time.Minute) }

	switch {
	case s.Worked > 9*time.Hour && s.BreakTotal < cfg.BreakAfter9h:
		add(RuleBreak9h, Violation, map[string]any{"workedMinutes": min(s.Worked), "breakMinutes": min(s.BreakTotal), "requiredMinutes": min(cfg.BreakAfter9h)})
	case s.Worked > 6*time.Hour && s.BreakTotal < cfg.BreakAfter6h:
		add(RuleBreak6h, Violation, map[string]any{"workedMinutes": min(s.Worked), "breakMinutes": min(s.BreakTotal), "requiredMinutes": min(cfg.BreakAfter6h)})
	}
	if s.LongestRun > 6*time.Hour {
		add(RuleContinuous6h, Violation, map[string]any{"longestRunMinutes": min(s.LongestRun)})
	}
	switch {
	case s.Worked > cfg.MaxDaily:
		add(RuleDailyMax, Violation, map[string]any{"workedMinutes": min(s.Worked), "maxMinutes": min(cfg.MaxDaily)})
	case s.Worked > cfg.RegularDaily:
		add(RuleDaily8h, Warning, map[string]any{"workedMinutes": min(s.Worked), "regularMinutes": min(cfg.RegularDaily)})
	}
	if d.PreviousEnd != nil {
		rest := work[0].Start.Sub(*d.PreviousEnd)
		if rest >= 0 && rest < cfg.MinRest {
			add(RuleRest11h, Violation, map[string]any{"restMinutes": min(rest), "requiredMinutes": min(cfg.MinRest)})
		}
	}
	if d.IsHoliday {
		add(RuleHoliday, Warning, map[string]any{})
	} else if d.IsSunday {
		add(RuleSunday, Warning, map[string]any{})
	}
	return s
}

// normalize sorts intervals, drops empty ones and merges overlaps.
func normalize(in []Interval) []Interval {
	var out []Interval
	for _, i := range in {
		if i.End.After(i.Start) {
			out = append(out, i)
		}
	}
	sort.Slice(out, func(a, b int) bool { return out[a].Start.Before(out[b].Start) })
	merged := out[:0]
	for _, i := range out {
		if n := len(merged); n > 0 && !i.Start.After(merged[n-1].End) {
			if i.End.After(merged[n-1].End) {
				merged[n-1].End = i.End
			}
			continue
		}
		merged = append(merged, i)
	}
	return merged
}

func overlap(b Interval, work []Interval) time.Duration {
	var d time.Duration
	for _, w := range work {
		s, e := maxT(b.Start, w.Start), minT(b.End, w.End)
		if e.After(s) {
			d += e.Sub(s)
		}
	}
	return d
}

// longestRun is the longest span of work between counted pauses.
func longestRun(work, pauses []Interval) time.Duration {
	start, end := work[0].Start, work[len(work)-1].End
	var longest time.Duration
	cur := start
	for _, p := range pauses {
		if p.Start.After(cur) {
			if run := minT(p.Start, end).Sub(cur); run > longest {
				longest = run
			}
		}
		if p.End.After(cur) {
			cur = p.End
		}
	}
	if end.After(cur) && end.Sub(cur) > longest {
		longest = end.Sub(cur)
	}
	return longest
}

func maxT(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

func minT(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

// PlannedShift is a shift in a draft or published plan.
type PlannedShift struct {
	ID         string
	EmployeeID string
	Start, End time.Time
	Break      time.Duration
}

// PlanIssue is a rule finding for a planned shift.
type PlanIssue struct {
	ShiftID    string         `json:"shiftId"`
	EmployeeID string         `json:"employeeId"`
	Rule       string         `json:"rule"`
	Severity   string         `json:"severity"`
	Detail     map[string]any `json:"detail"`
}

// CheckPlan validates planned shifts per employee: 11 h rest, daily maximum,
// required break length and overlapping shifts. Shifts are grouped by employee
// and must include the neighbouring published shifts so rest periods across the
// plan boundary are checked too.
func CheckPlan(cfg Config, shifts []PlannedShift) []PlanIssue {
	byEmp := map[string][]PlannedShift{}
	for _, s := range shifts {
		byEmp[s.EmployeeID] = append(byEmp[s.EmployeeID], s)
	}
	var issues []PlanIssue
	for emp, list := range byEmp {
		sort.Slice(list, func(i, j int) bool { return list[i].Start.Before(list[j].Start) })
		for i, s := range list {
			length := s.End.Sub(s.Start)
			worked := length - s.Break
			if worked > cfg.MaxDaily {
				issues = append(issues, PlanIssue{s.ID, emp, RuleDailyMax, Violation, map[string]any{"workedMinutes": int(worked / time.Minute)}})
			}
			if worked > 9*time.Hour && s.Break < cfg.BreakAfter9h || worked > 6*time.Hour && s.Break < cfg.BreakAfter6h {
				issues = append(issues, PlanIssue{s.ID, emp, RuleBreak6h, Violation, map[string]any{"breakMinutes": int(s.Break / time.Minute)}})
			}
			if i > 0 {
				prev := list[i-1]
				if s.Start.Before(prev.End) {
					issues = append(issues, PlanIssue{s.ID, emp, "overlap", Violation, map[string]any{"otherShiftId": prev.ID}})
				} else if rest := s.Start.Sub(prev.End); rest < cfg.MinRest {
					issues = append(issues, PlanIssue{s.ID, emp, RuleRest11h, Violation, map[string]any{"restMinutes": int(rest / time.Minute), "otherShiftId": prev.ID}})
				}
			}
		}
	}
	sort.Slice(issues, func(i, j int) bool { return issues[i].ShiftID < issues[j].ShiftID })
	return issues
}
