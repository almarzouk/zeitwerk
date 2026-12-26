package seed

import (
	"hash/fnv"
	"math/rand/v2"
	"time"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// contract kinds
const (
	kFull    = "vollzeit"
	kPart    = "teilzeit"
	kMini    = "minijob"
	kStudent = "werkstudent"
	kTrainee = "azubi"
	minRest  = 11 * 60 // minimum rest in minutes
)

// emp is a generated employee with everything the generators need.
type emp struct {
	ID          uuid.UUID
	UserID      uuid.UUID
	Index       int // within tenant
	TeamIndex   int // within team, 0 = lead
	Team        *teamSpec
	TeamID      uuid.UUID
	LocationID  uuid.UUID
	First, Last string
	Female      bool
	Job         string
	Kind        string
	Weekly      int32
	Days        int16
	Entry       types.Date
	Role        string
	PersonnelNo string
	Email       string
	FlexStart   int // preferred start (flex), minutes
	FlexBias    int // daily over/under time tendency, minutes
	Wage        int32
}

// shift is a planned working block in local time.
type shift struct {
	Code       string // template code, "" for an individual shift
	Start, End time.Time
	Break      int
}

func seedOf(parts ...string) uint64 {
	h := fnv.New64a()
	for _, p := range parts {
		_, _ = h.Write([]byte(p))
		_, _ = h.Write([]byte{0})
	}
	return h.Sum64()
}

// rngFor is deterministic per employee and day so a reseed reproduces the same data.
func rngFor(e *emp, d types.Date, salt string) *rand.Rand {
	return rand.New(rand.NewPCG(seedOf(e.PersonnelNo, d.String(), salt), 0x5eed))
}

func at(d types.Date, minutes int) time.Time {
	return time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, types.Berlin).Add(time.Duration(minutes) * time.Minute)
}

func tmplShift(d types.Date, t templateSpec) shift {
	end := t.End
	if end <= t.Start {
		end += 24 * 60
	}
	return shift{Code: t.Code, Start: at(d, t.Start), End: at(d, end), Break: t.Break}
}

func customShift(d types.Date, start, minutes int) shift {
	brk := 0
	if minutes > 6*60 {
		brk = 30
	}
	return shift{Start: at(d, start), End: at(d, start+minutes+brk), Break: brk}
}

// weekIndex numbers ISO weeks continuously.
func weekIndex(d types.Date) int {
	y, w := d.ISOWeek()
	return y*53 + w
}

// planner produces each employee's schedule day by day and remembers the last
// shift so rest periods stay legal unless a violation is wanted.
type planner struct {
	spec    *tenantSpec
	tmpl    map[string]templateSpec
	lastEnd map[uuid.UUID]time.Time
	minijob [7]int32
}

func newPlanner(spec *tenantSpec) *planner {
	p := &planner{spec: spec, tmpl: map[string]templateSpec{}, lastEnd: map[uuid.UUID]time.Time{}, minijob: spec.Model.MinijobDays}
	for _, t := range spec.Templates {
		p.tmpl[t.Code] = t
	}
	return p
}

// offDays returns which ISO weekdays (1..7) are free in this week.
func offDays(e *emp, week int, openDays int) map[int]bool {
	free := map[int]bool{}
	need := openDays - int(e.Days)
	if need <= 0 {
		return free
	}
	start := (e.TeamIndex*2 + week) % openDays
	for i := 0; i < need; i++ {
		free[(start+i)%openDays+1] = true
	}
	return free
}

// plan returns the planned shift for an employee on a day, or false for a free day.
func (p *planner) plan(e *emp, d types.Date, holiday bool) (shift, bool) {
	wd := d.ISOWeekday()
	week := weekIndex(d)
	var s shift
	ok := false
	switch e.Kind {
	case kMini, kStudent:
		mins := int(p.minijob[wd-1])
		if mins == 0 {
			return shift{}, false
		}
		start := 8 * 60
		switch e.Team.Pattern {
		case "retail":
			start = 7 * 60
		case "service", "kitchen":
			start = 18 * 60
		case "housekeeping":
			start = 9 * 60
		case "flex":
			start = 9*60 + (e.Index%3)*30
		}
		s, ok = customShift(d, start, mins), true
	default:
		s, ok = p.regular(e, d, wd, week, holiday)
		if ok && e.Kind == kPart && e.Team.Pattern != "flex" {
			// part-timers work shorter versions of the shift
			net := int(e.Weekly) / int(e.Days)
			brk := 0
			if net > 6*60 {
				brk = 30
			}
			s.End, s.Break = s.Start.Add(time.Duration(net+brk)*time.Minute), brk
		}
	}
	if !ok {
		return shift{}, false
	}
	// Keep 11 hours of rest after the previous shift.
	if last, had := p.lastEnd[e.ID]; had && s.Start.Before(last.Add(minRest*time.Minute)) {
		if late, ok2 := p.lateAlternative(s.Code); ok2 {
			s = tmplShift(d, late)
		}
		if s.Start.Before(last.Add(minRest * time.Minute)) {
			return shift{}, false
		}
	}
	s = p.standIn(e, d, s)
	p.lastEnd[e.ID] = s.End
	return s, true
}

// standIn puts a few people on an early shift right after a late one, the way it
// happens when a colleague calls in sick. The rest is then shorter than eleven
// hours, so the check for § 5 ArbZG has something to find. Never below nine hours.
func (p *planner) standIn(e *emp, d types.Date, s shift) shift {
	early, late := map[string]string{"S": "F", "RS": "RF", "KS": "KF", "SV": "SF"}[s.Code]
	last, had := p.lastEnd[e.ID]
	if !late || !had || e.Kind != kFull || rngFor(e, d, "stand-in").IntN(100) >= 14 {
		return s
	}
	if rest := s.Start.Sub(last); rest < minRest*time.Minute || rest > 20*time.Hour {
		return s // no shift the evening before
	}
	if t := tmplShift(d, p.tmpl[early]); t.Start.Sub(last) >= 9*time.Hour {
		return t
	}
	begin := last.Add(9*time.Hour + 30*time.Minute)
	return shift{Start: begin, End: begin.Add(8*time.Hour + 30*time.Minute), Break: 30}
}

func (p *planner) lateAlternative(code string) (templateSpec, bool) {
	alt := map[string]string{"F": "S", "RF": "RS", "KF": "KS", "SF": "SV"}[code]
	t, ok := p.tmpl[alt]
	return t, ok
}

func (p *planner) regular(e *emp, d types.Date, wd, week int, holiday bool) (shift, bool) {
	switch e.Team.Pattern {
	case "bakery":
		if e.TeamIndex == 0 {
			if wd > 5 || holiday {
				return shift{}, false
			}
			return tmplShift(d, p.tmpl["BS"]), true
		}
		if wd == 7 || holiday || offDays(e, week, 6)[wd] {
			return shift{}, false
		}
		return tmplShift(d, p.tmpl["BS"]), true
	case "retail":
		if holiday {
			return shift{}, false
		}
		if wd == 7 {
			// Sunday sales only in the main shop, two people in rotation.
			if e.Team.Location != p.spec.Locations[0].Name || e.TeamIndex == 0 {
				return shift{}, false
			}
			n := e.Team.Size - 1
			if (e.TeamIndex-1) != (week*2)%n && (e.TeamIndex-1) != (week*2+1)%n {
				return shift{}, false
			}
			return tmplShift(d, p.tmpl["SO"]), true
		}
		if e.TeamIndex == 0 {
			if wd > 5 {
				return shift{}, false
			}
			return tmplShift(d, p.tmpl["F"]), true
		}
		if offDays(e, week, 6)[wd] {
			return shift{}, false
		}
		if (e.TeamIndex+week)%2 == 0 {
			return tmplShift(d, p.tmpl["F"]), true
		}
		return tmplShift(d, p.tmpl["S"]), true
	case "office_early", "office":
		if wd > 5 || holiday || offDays(e, week, 5)[wd] {
			return shift{}, false
		}
		if t, ok := p.tmpl["V"]; ok {
			return tmplShift(d, t), true
		}
		return customShift(d, 8*60, 8*60), true
	case "flex":
		if wd > 5 || holiday || offDays(e, week, 5)[wd] {
			return shift{}, false
		}
		r := rngFor(e, d, "flex")
		start := e.FlexStart + r.IntN(41) - 20
		daily := int(e.Weekly) / int(e.Days)
		if wd == 5 {
			daily -= 75
		} else if wd <= 4 && e.Days == 5 {
			daily += 19
		}
		net := daily + e.FlexBias + r.IntN(61) - 30
		brk := 30 + r.IntN(3)*10
		if net > 8*60+30 {
			brk = 45 + r.IntN(2)*15
		}
		if net <= 6*60 {
			brk = r.IntN(2) * 30
		}
		return shift{Start: at(d, start), End: at(d, start+net+brk), Break: brk}, true
	case "reception":
		if e.TeamIndex == 0 {
			if wd > 5 {
				return shift{}, false
			}
			return tmplShift(d, p.tmpl["RF"]), true
		}
		if offDays(e, week, 7)[wd] {
			return shift{}, false
		}
		if e.Job == "Nachtportier" {
			return tmplShift(d, p.tmpl["N"]), true
		}
		if (e.TeamIndex+week)%2 == 0 {
			return tmplShift(d, p.tmpl["RF"]), true
		}
		return tmplShift(d, p.tmpl["RS"]), true
	case "housekeeping":
		if offDays(e, week, 7)[wd] {
			return shift{}, false
		}
		return tmplShift(d, p.tmpl["HK"]), true
	case "kitchen":
		if offDays(e, week, 7)[wd] {
			return shift{}, false
		}
		if (e.TeamIndex+week)%2 == 0 {
			return tmplShift(d, p.tmpl["KF"]), true
		}
		return tmplShift(d, p.tmpl["KS"]), true
	case "service":
		if offDays(e, week, 7)[wd] {
			return shift{}, false
		}
		if e.Kind == kPart {
			return tmplShift(d, p.tmpl["SF"]), true
		}
		return tmplShift(d, p.tmpl["SV"]), true
	}
	return shift{}, false
}

// actual turns a planned shift into recorded times with realistic noise and a
// small share of deliberate working-time-act findings.
type actual struct {
	Start, End         time.Time
	BreakStart, BreakE time.Time
	HasBreak           bool
	Source             string
}

func record(e *emp, d types.Date, s shift, extraMinutes int) actual {
	r := rngFor(e, d, "rec")
	a := actual{Source: []string{"terminal", "terminal", "mobile", "web"}[r.IntN(4)]}
	if e.Team.Pattern == "flex" {
		a.Source = []string{"web", "web", "mobile"}[r.IntN(3)]
	}
	a.Start = s.Start.Add(time.Duration(r.IntN(13)-7) * time.Minute)
	a.End = s.End.Add(time.Duration(r.IntN(15)-7+extraMinutes) * time.Minute)
	brk := s.Break
	roll := r.IntN(1000)
	switch {
	case roll < 6 && brk > 0:
		brk = 0 // forgotten break
	case roll < 12 && brk >= 30:
		brk = 20 // break too short
	case brk > 0:
		brk += r.IntN(6)
	}
	if roll >= 12 && roll < 17 {
		a.End = a.End.Add(150 * time.Minute) // long day, may exceed 10 hours
		if brk > 0 && brk < 45 {
			brk = 45
		}
	}
	if brk > 0 {
		mid := a.Start.Add(a.End.Sub(a.Start) * 2 / 5).Add(time.Duration(r.IntN(31)-15) * time.Minute)
		a.HasBreak, a.BreakStart, a.BreakE = true, mid.Truncate(time.Minute), mid.Truncate(time.Minute).Add(time.Duration(brk)*time.Minute)
	}
	a.Start, a.End = a.Start.Truncate(time.Minute), a.End.Truncate(time.Minute)
	return a
}
