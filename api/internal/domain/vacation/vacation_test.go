package vacation

import (
	"testing"
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/types"
)

func noHolidays(types.Date) (bool, bool) { return false, false }

func TestCountDays(t *testing.T) {
	d := func(m time.Month, day int) types.Date { return types.NewDate(2026, m, day) }
	easter := func(x types.Date) (bool, bool) {
		return x == d(4, 3) || x == d(4, 6), false // Karfreitag, Ostermontag 2026
	}
	christmasEve := func(x types.Date) (bool, bool) { return x == d(12, 24), true }
	tests := []struct {
		name string
		r    Request
		week WorkWeek
		hol  HolidayFn
		want float64
	}{
		{"one full week", Request{Start: d(3, 9), End: d(3, 15)}, WeekFromDays(5), noHolidays, 5},
		{"easter week skips holidays", Request{Start: d(3, 30), End: d(4, 10)}, WeekFromDays(5), easter, 8},
		{"half day start and end", Request{Start: d(3, 9), End: d(3, 13), HalfDayStart: true, HalfDayEnd: true}, WeekFromDays(5), noHolidays, 4},
		{"six-day week counts saturday", Request{Start: d(3, 9), End: d(3, 15)}, WeekFromDays(6), noHolidays, 6},
		{"weekend only costs nothing", Request{Start: d(3, 14), End: d(3, 15)}, WeekFromDays(5), noHolidays, 0},
		{"half holiday counts half", Request{Start: d(12, 24), End: d(12, 24)}, WeekFromDays(5), christmasEve, 0.5},
		{"single half day", Request{Start: d(3, 10), End: d(3, 10), HalfDayStart: true}, WeekFromDays(5), noHolidays, 0.5},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := CountDays(tt.r, tt.week, tt.hol); got != tt.want {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}
}

func TestProRata(t *testing.T) {
	exit := types.NewDate(2026, time.June, 30)
	tests := []struct {
		name  string
		entry types.Date
		exit  *types.Date
		want  float64
	}{
		{"full year", types.NewDate(2020, 1, 1), nil, 30},
		{"entry 1 April", types.NewDate(2026, 4, 1), nil, 23},   // 9/12*30 = 22.5 → 23
		{"entry 15 April", types.NewDate(2026, 4, 15), nil, 20}, // 8 full months → 20
		{"exit end of June", types.NewDate(2019, 5, 1), &exit, 15},
		{"entry after year", types.NewDate(2027, 1, 1), nil, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := ProRata(30, 2026, tt.entry, tt.exit); got != tt.want {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}
}
