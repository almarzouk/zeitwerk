// Package vacation computes leave days and pro-rata entitlements (BUrlG).
package vacation

import (
	"math"
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// WorkWeek says which ISO weekdays (1..7) are working days.
type WorkWeek [8]bool

// WeekFromDays returns Monday..Friday for 5 days, Monday..Saturday for 6, etc.
func WeekFromDays(n int) WorkWeek {
	var w WorkWeek
	for i := 1; i <= n && i <= 7; i++ {
		w[i] = true
	}
	return w
}

// HolidayFn reports whether a day is a public holiday and whether it is a half day.
type HolidayFn func(types.Date) (holiday bool, half bool)

// Request is a leave request to count.
type Request struct {
	Start, End               types.Date
	HalfDayStart, HalfDayEnd bool
}

// CountDays returns the leave days a request costs: working days in the range,
// minus public holidays, with half days counted as 0.5.
func CountDays(r Request, week WorkWeek, isHoliday HolidayFn) float64 {
	if r.End.Before(r.Start) {
		return 0
	}
	var days float64
	for d := r.Start; !d.After(r.End); d = d.AddDays(1) {
		if !week[d.ISOWeekday()] {
			continue
		}
		value := 1.0
		if hol, half := isHoliday(d); hol {
			if !half {
				continue
			}
			value = 0.5
		}
		if (d == r.Start && r.HalfDayStart) || (d == r.End && r.HalfDayEnd) {
			value = math.Min(value, 0.5)
		}
		days += value
	}
	return days
}

// ProRata returns the entitlement for a calendar year when employment starts or
// ends during the year: 1/12 per full month (§5 BUrlG). Fractions of at least
// half a day are rounded up to a full day; smaller fractions are kept to one decimal.
func ProRata(annual float64, year int, entry types.Date, exit *types.Date) float64 {
	yearStart := types.NewDate(year, time.January, 1)
	yearEnd := types.NewDate(year, time.December, 31)
	from := entry
	if from.Before(yearStart) {
		from = yearStart
	}
	to := yearEnd
	if exit != nil && exit.Before(yearEnd) {
		to = *exit
	}
	if to.Before(from) {
		return 0
	}
	// Full year with entry on or before 1 Jan and no exit: whole entitlement.
	if from == yearStart && to == yearEnd {
		return annual
	}
	months := fullMonths(from, to)
	raw := annual * float64(months) / 12
	whole, frac := math.Modf(raw)
	if frac >= 0.5 {
		return whole + 1
	}
	return math.Round(raw*10) / 10
}

// fullMonths counts calendar months fully covered by [from, to].
func fullMonths(from, to types.Date) int {
	n := 0
	for m := types.NewDate(from.Year(), from.Month(), 1); !m.After(to); m = (types.Date{Time: m.AddDate(0, 1, 0)}) {
		first := m
		last := types.Date{Time: m.AddDate(0, 1, -1)}
		if !first.Before(from) && !last.After(to) {
			n++
		}
	}
	return n
}

// Balance summarises a year.
type Balance struct {
	Year        int     `json:"year"`
	Entitlement float64 `json:"entitlement"`
	CarriedOver float64 `json:"carriedOver"`
	Expired     float64 `json:"expired"`
	Taken       float64 `json:"taken"`
	Planned     float64 `json:"planned"`
	Pending     float64 `json:"pending"`
	Remaining   float64 `json:"remaining"`
}

// Compute fills Remaining.
func (b Balance) Compute() Balance {
	b.Remaining = b.Entitlement + b.CarriedOver - b.Expired - b.Taken - b.Planned
	return b
}
