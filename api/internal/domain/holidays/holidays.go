// Package holidays computes the statutory public holidays of each German state.
package holidays

import (
	"sort"
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// States lists the 16 Bundesländer with their codes.
var States = map[string]string{
	"BW": "Baden-Württemberg", "BY": "Bayern", "BE": "Berlin", "BB": "Brandenburg",
	"HB": "Bremen", "HH": "Hamburg", "HE": "Hessen", "MV": "Mecklenburg-Vorpommern",
	"NI": "Niedersachsen", "NW": "Nordrhein-Westfalen", "RP": "Rheinland-Pfalz", "SL": "Saarland",
	"SN": "Sachsen", "ST": "Sachsen-Anhalt", "SH": "Schleswig-Holstein", "TH": "Thüringen",
}

// Holiday is one statutory holiday.
type Holiday struct {
	Day  types.Date `json:"day"`
	Name string     `json:"name"`
}

// Easter returns Easter Sunday (Gregorian, anonymous algorithm).
func Easter(year int) types.Date {
	a := year % 19
	b := year / 100
	c := year % 100
	d := b / 4
	e := b % 4
	f := (b + 8) / 25
	g := (b - f + 1) / 3
	h := (19*a + b - d - g + 15) % 30
	i := c / 4
	k := c % 4
	l := (32 + 2*e + 2*i - h - k) % 7
	m := (a + 11*h + 22*l) / 451
	month := (h + l - 7*m + 114) / 31
	day := ((h + l - 7*m + 114) % 31) + 1
	return types.NewDate(year, time.Month(month), day)
}

func in(state string, list ...string) bool {
	for _, s := range list {
		if s == state {
			return true
		}
	}
	return false
}

// ForState returns the holidays of a state in a year, sorted by day.
// Holidays that apply only in some municipalities (e.g. Fronleichnam in parts
// of Saxony) are left out; admins can add them per calendar.
func ForState(state string, year int) []Holiday {
	e := Easter(year)
	d := func(m time.Month, day int) types.Date { return types.NewDate(year, m, day) }
	h := []Holiday{
		{d(1, 1), "Neujahr"},
		{e.AddDays(-2), "Karfreitag"},
		{e.AddDays(1), "Ostermontag"},
		{d(5, 1), "Tag der Arbeit"},
		{e.AddDays(39), "Christi Himmelfahrt"},
		{e.AddDays(50), "Pfingstmontag"},
		{d(10, 3), "Tag der Deutschen Einheit"},
		{d(12, 25), "1. Weihnachtstag"},
		{d(12, 26), "2. Weihnachtstag"},
	}
	if in(state, "BW", "BY", "ST") {
		h = append(h, Holiday{d(1, 6), "Heilige Drei Könige"})
	}
	if state == "BE" || (state == "MV" && year >= 2023) {
		h = append(h, Holiday{d(3, 8), "Internationaler Frauentag"})
	}
	if state == "BB" {
		h = append(h, Holiday{e, "Ostersonntag"}, Holiday{e.AddDays(49), "Pfingstsonntag"})
	}
	if in(state, "BW", "BY", "HE", "NW", "RP", "SL") {
		h = append(h, Holiday{e.AddDays(60), "Fronleichnam"})
	}
	if state == "SL" {
		h = append(h, Holiday{d(8, 15), "Mariä Himmelfahrt"})
	}
	if state == "TH" && year >= 2019 {
		h = append(h, Holiday{d(9, 20), "Weltkindertag"})
	}
	if in(state, "BB", "MV", "SN", "ST", "TH") || (in(state, "HB", "HH", "NI", "SH") && year >= 2018) || year == 2017 {
		h = append(h, Holiday{d(10, 31), "Reformationstag"})
	}
	if in(state, "BW", "BY", "NW", "RP", "SL") {
		h = append(h, Holiday{d(11, 1), "Allerheiligen"})
	}
	if state == "SN" {
		// Wednesday before 23 November.
		bb := d(11, 22)
		for bb.Weekday() != time.Wednesday {
			bb = bb.AddDays(-1)
		}
		h = append(h, Holiday{bb, "Buß- und Bettag"})
	}
	sort.Slice(h, func(i, j int) bool { return h[i].Day.Before(h[j].Day) })
	return h
}
