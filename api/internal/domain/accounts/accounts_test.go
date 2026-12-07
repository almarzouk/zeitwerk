package accounts

import (
	"testing"
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/types"
)

func fiveDay(weekly int) Contract {
	return Contract{From: types.NewDate(2020, 1, 1), WeeklyMinutes: weekly, ModelDays: [8]int{0, 480, 480, 480, 480, 480, 0, 0}}
}

func TestCalculate(t *testing.T) {
	mon := types.NewDate(2026, time.March, 9)
	sat := types.NewDate(2026, time.March, 14)
	tests := []struct {
		name      string
		contracts []Contract
		in        DayInput
		target    int
		delta     int
		ok        bool
	}{
		{"full-time exact", []Contract{fiveDay(2400)}, DayInput{Day: mon, WorkedMinutes: 480}, 480, 0, true},
		{"overtime", []Contract{fiveDay(2400)}, DayInput{Day: mon, WorkedMinutes: 540}, 480, 60, true},
		{"part-time 30h scales target", []Contract{fiveDay(1800)}, DayInput{Day: mon, WorkedMinutes: 300}, 360, -60, true},
		{"holiday has no target", []Contract{fiveDay(2400)}, DayInput{Day: mon, Holiday: true}, 0, 0, true},
		{"half holiday", []Contract{fiveDay(2400)}, DayInput{Day: mon, Holiday: true, HalfHoliday: true, WorkedMinutes: 240}, 240, 0, true},
		{"vacation credits target", []Contract{fiveDay(2400)}, DayInput{Day: mon, CreditedAbsence: 1}, 480, 0, true},
		{"unpaid leave removes target", []Contract{fiveDay(2400)}, DayInput{Day: mon, UnpaidAbsence: 1}, 0, 0, true},
		{"saturday work is overtime", []Contract{fiveDay(2400)}, DayInput{Day: sat, WorkedMinutes: 120}, 0, 120, true},
		{"no contract", []Contract{{From: types.NewDate(2027, 1, 1), WeeklyMinutes: 2400, ModelDays: [8]int{0, 480, 480, 480, 480, 480}}}, DayInput{Day: mon}, 0, 0, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r, ok := Calculate(tt.contracts, tt.in)
			if ok != tt.ok || r.TargetMinutes != tt.target || r.DeltaMinutes != tt.delta {
				t.Errorf("got %+v ok=%v, want target=%d delta=%d ok=%v", r, ok, tt.target, tt.delta, tt.ok)
			}
		})
	}
}
