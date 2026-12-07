// Package accounts turns days of work into time-account bookings.
package accounts

import (
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// Contract is the part of an employment contract the calculation needs.
type Contract struct {
	From, To      types.Date // To zero = open ended
	WeeklyMinutes int
	ModelDays     [8]int // ISO weekday → target minutes of the work-time model
}

// Covers reports whether the contract is valid on d.
func (c Contract) Covers(d types.Date) bool {
	return !d.Before(c.From) && (c.To.IsZero() || !d.After(c.To))
}

// TargetMinutes returns the target for a day: the model's weekday target scaled
// to the contract's weekly hours, zero on holidays, half on half holidays.
func (c Contract) TargetMinutes(d types.Date, holiday, halfHoliday bool) int {
	sum := 0
	for _, m := range c.ModelDays[1:] {
		sum += m
	}
	if sum == 0 {
		return 0
	}
	t := float64(c.ModelDays[d.ISOWeekday()]) * float64(c.WeeklyMinutes) / float64(sum)
	if holiday {
		if !halfHoliday {
			return 0
		}
		t /= 2
	}
	return int(t + 0.5)
}

// DayInput is what happened on a day.
type DayInput struct {
	Day           types.Date
	WorkedMinutes int
	Holiday       bool
	HalfHoliday   bool
	// Absence that counts as work (vacation, sick leave, training): credits the target.
	CreditedAbsence float64 // 0, 0.5 or 1 day
	// Absence that removes the target (unpaid leave).
	UnpaidAbsence float64
}

// DayResult is the booking for one day.
type DayResult struct {
	Day           types.Date `json:"day"`
	TargetMinutes int        `json:"targetMinutes"`
	ActualMinutes int        `json:"actualMinutes"`
	DeltaMinutes  int        `json:"deltaMinutes"`
}

// Calculate returns the day booking, or ok=false when no contract covers the day.
func Calculate(contracts []Contract, in DayInput) (DayResult, bool) {
	var c *Contract
	for i := range contracts {
		if contracts[i].Covers(in.Day) {
			c = &contracts[i]
			break
		}
	}
	if c == nil {
		return DayResult{}, false
	}
	target := c.TargetMinutes(in.Day, in.Holiday, in.HalfHoliday)
	target = int(float64(target) * (1 - in.UnpaidAbsence))
	actual := in.WorkedMinutes + int(float64(target)*in.CreditedAbsence+0.5)
	return DayResult{in.Day, target, actual, actual - target}, true
}

// MonthRange returns the first and last day of a month.
func MonthRange(year, month int) (types.Date, types.Date) {
	first := types.NewDate(year, time.Month(month), 1)
	return first, types.Date{Time: first.AddDate(0, 1, -1)}
}
