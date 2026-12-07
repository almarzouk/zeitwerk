package holidays

import (
	"testing"
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/types"
)

func TestEaster(t *testing.T) {
	cases := map[int]types.Date{
		2024: types.NewDate(2024, time.March, 31),
		2025: types.NewDate(2025, time.April, 20),
		2026: types.NewDate(2026, time.April, 5),
		2027: types.NewDate(2027, time.March, 28),
	}
	for y, want := range cases {
		if got := Easter(y); got != want {
			t.Errorf("Easter(%d) = %s, want %s", y, got, want)
		}
	}
}

func TestForState(t *testing.T) {
	tests := []struct {
		state string
		year  int
		count int
		has   string
	}{
		{"NW", 2026, 11, "Fronleichnam"},
		{"BY", 2026, 12, "Heilige Drei Könige"},
		{"BE", 2026, 10, "Internationaler Frauentag"},
		{"SN", 2026, 11, "Buß- und Bettag"},
		{"HH", 2026, 10, "Reformationstag"},
		{"BB", 2026, 12, "Pfingstsonntag"},
	}
	for _, tt := range tests {
		got := ForState(tt.state, tt.year)
		if len(got) != tt.count {
			t.Errorf("%s %d: %d holidays, want %d", tt.state, tt.year, len(got), tt.count)
		}
		found := false
		for _, h := range got {
			if h.Name == tt.has {
				found = true
			}
		}
		if !found {
			t.Errorf("%s %d: missing %s", tt.state, tt.year, tt.has)
		}
	}
}

func TestBussUndBettag2026(t *testing.T) {
	for _, h := range ForState("SN", 2026) {
		if h.Name == "Buß- und Bettag" && h.Day != types.NewDate(2026, time.November, 18) {
			t.Fatalf("got %s", h.Day)
		}
	}
}
