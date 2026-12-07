package arbzg

import (
	"testing"
	"time"
)

var berlin, _ = time.LoadLocation("Europe/Berlin")

func at(day, hh, mm int) time.Time { return time.Date(2026, time.March, day, hh, mm, 0, 0, berlin) }

func rules(s Summary) map[string]string {
	m := map[string]string{}
	for _, f := range s.Findings {
		m[f.Rule] = f.Severity
	}
	return m
}

func TestEvaluate(t *testing.T) {
	prevLate := at(9, 23, 0)
	tests := []struct {
		name       string
		day        Day
		wantWorked time.Duration
		want       []string
		notWant    []string
	}{
		{"short day without break is fine",
			Day{Work: []Interval{{at(10, 8, 0), at(10, 14, 0)}}}, 6 * time.Hour, nil, []string{RuleBreak6h}},
		{"6h01 without break violates",
			Day{Work: []Interval{{at(10, 8, 0), at(10, 14, 1)}}}, 6*time.Hour + time.Minute, []string{RuleBreak6h, RuleContinuous6h}, nil},
		{"8h with 30 min break is fine",
			Day{Work: []Interval{{at(10, 8, 0), at(10, 16, 30)}}, Breaks: []Interval{{at(10, 12, 0), at(10, 12, 30)}}}, 8 * time.Hour, nil, []string{RuleBreak6h, RuleDaily8h}},
		{"break split in 2x15 counts",
			Day{Work: []Interval{{at(10, 8, 0), at(10, 16, 30)}}, Breaks: []Interval{{at(10, 10, 0), at(10, 10, 15)}, {at(10, 13, 0), at(10, 13, 15)}}}, 8 * time.Hour, nil, []string{RuleBreak6h}},
		{"10 minute pauses do not count",
			Day{Work: []Interval{{at(10, 8, 0), at(10, 15, 0)}}, Breaks: []Interval{{at(10, 10, 0), at(10, 10, 10)}, {at(10, 12, 0), at(10, 12, 10)}, {at(10, 13, 0), at(10, 13, 10)}}}, 6*time.Hour + 30*time.Minute, []string{RuleBreak6h}, nil},
		{"gap between two entries counts as pause",
			Day{Work: []Interval{{at(10, 8, 0), at(10, 12, 0)}, {at(10, 12, 45), at(10, 17, 0)}}}, 8*time.Hour + 15*time.Minute, []string{RuleDaily8h}, []string{RuleBreak6h, RuleContinuous6h}},
		{"9h30 with 30 min violates 9h rule",
			Day{Work: []Interval{{at(10, 7, 0), at(10, 17, 0)}}, Breaks: []Interval{{at(10, 12, 0), at(10, 12, 30)}}}, 9*time.Hour + 30*time.Minute, []string{RuleBreak9h, RuleDaily8h}, nil},
		{"over 10h is a hard violation",
			Day{Work: []Interval{{at(10, 6, 0), at(10, 17, 0)}}, Breaks: []Interval{{at(10, 11, 0), at(10, 11, 45)}}}, 10*time.Hour + 15*time.Minute, []string{RuleDailyMax}, []string{RuleDaily8h}},
		{"rest period under 11h",
			Day{Work: []Interval{{at(10, 6, 0), at(10, 12, 0)}}, PreviousEnd: &prevLate}, 6 * time.Hour, []string{RuleRest11h}, nil},
		{"sunday work is a warning",
			Day{Work: []Interval{{at(8, 9, 0), at(8, 13, 0)}}, IsSunday: true}, 4 * time.Hour, []string{RuleSunday}, nil},
		{"holiday beats sunday",
			Day{Work: []Interval{{at(8, 9, 0), at(8, 13, 0)}}, IsSunday: true, IsHoliday: true}, 4 * time.Hour, []string{RuleHoliday}, []string{RuleSunday}},
		{"night shift across midnight",
			Day{Work: []Interval{{at(10, 22, 0), at(11, 6, 30)}}, Breaks: []Interval{{at(11, 2, 0), at(11, 2, 30)}}}, 8 * time.Hour, nil, []string{RuleBreak6h, RuleContinuous6h}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := Evaluate(Default(), tt.day)
			if s.Worked != tt.wantWorked {
				t.Errorf("worked = %s, want %s", s.Worked, tt.wantWorked)
			}
			got := rules(s)
			for _, r := range tt.want {
				if _, ok := got[r]; !ok {
					t.Errorf("missing %s in %v", r, got)
				}
			}
			for _, r := range tt.notWant {
				if _, ok := got[r]; ok {
					t.Errorf("unexpected %s", r)
				}
			}
		})
	}
}

func TestEvaluateDST(t *testing.T) {
	// 29 March 2026: clocks jump from 02:00 to 03:00. 22:00–06:00 is only 7 real hours.
	s := Evaluate(Default(), Day{Work: []Interval{{time.Date(2026, 3, 28, 22, 0, 0, 0, berlin), time.Date(2026, 3, 29, 6, 0, 0, 0, berlin)}},
		Breaks: []Interval{{time.Date(2026, 3, 29, 1, 0, 0, 0, berlin), time.Date(2026, 3, 29, 1, 30, 0, 0, berlin)}}})
	if s.Worked != 6*time.Hour+30*time.Minute {
		t.Fatalf("worked = %s", s.Worked)
	}
}

func TestCheckPlan(t *testing.T) {
	shifts := []PlannedShift{
		{"a", "e1", at(10, 14, 0), at(10, 22, 30), 30 * time.Minute},
		{"b", "e1", at(11, 6, 0), at(11, 14, 30), 30 * time.Minute}, // only 7.5 h rest
		{"c", "e2", at(10, 6, 0), at(10, 17, 30), 45 * time.Minute}, // 10h45 worked
		{"d", "e3", at(10, 6, 0), at(10, 13, 0), 0},                 // 7 h without break
		{"e", "e4", at(10, 6, 0), at(10, 14, 30), 30 * time.Minute}, // fine
		{"f", "e4", at(11, 6, 0), at(11, 14, 30), 30 * time.Minute}, // fine
	}
	issues := CheckPlan(Default(), shifts)
	got := map[string]string{}
	for _, i := range issues {
		got[i.ShiftID] = i.Rule
	}
	want := map[string]string{"b": RuleRest11h, "c": RuleDailyMax, "d": RuleBreak6h}
	for id, r := range want {
		if got[id] != r {
			t.Errorf("shift %s: got %q, want %q", id, got[id], r)
		}
	}
	if _, ok := got["e"]; ok {
		t.Error("shift e should be clean")
	}
	if _, ok := got["f"]; ok {
		t.Error("shift f should be clean")
	}
}
