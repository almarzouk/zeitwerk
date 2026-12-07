package seed

import (
	"fmt"
	"math/rand/v2"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/almarzouk/zeitwerk/api/internal/domain/vacation"
	"github.com/almarzouk/zeitwerk/api/internal/service"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

func pu(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: id != uuid.Nil} }

func (sd *seeder) exitDay() types.Date {
	return types.DateOf(sd.start.AddDate(0, 3, -1).Add(12 * time.Hour))
}

// lead returns the team lead of an employee (HR for leads themselves).
func (tc *tenantCtx) approverFor(e *emp) uuid.UUID {
	lead := tc.byTeam[e.Team.Name][0]
	if lead == e {
		return tc.hr.UserID
	}
	return lead.UserID
}

func (tc *tenantCtx) actorFor(e *emp) service.Actor {
	a := service.Actor{UserID: e.UserID, TenantID: tc.id, Role: e.Role, EmployeeID: uuid.NullUUID{UUID: e.ID, Valid: true}}
	if e.Role == service.RoleTeamLead || (e.Role == service.RoleAdmin && e.TeamIndex == 0) {
		a.LedTeams = []uuid.UUID{e.TeamID}
	}
	return a
}

// ---------------------------------------------------------------- absences

type absenceRow struct {
	e          *emp
	code       string
	start, end types.Date
	status     string
	note       string
	cert       bool
}

func (sd *seeder) holidayFn(tc *tenantCtx) vacation.HolidayFn {
	return func(d types.Date) (bool, bool) {
		_, ok := tc.holidays[d]
		return ok, false
	}
}

// spanWorkdays returns the end date after n work days from start (Mon–Fri week).
func spanWorkdays(start types.Date, n int, week vacation.WorkWeek, hol vacation.HolidayFn) types.Date {
	d, count := start, 0
	for {
		if h, _ := hol(d); week[d.ISOWeekday()] && !h {
			count++
			if count >= n {
				return d
			}
		}
		d = d.AddDays(1)
	}
}

func (sd *seeder) absences(tc *tenantCtx) error {
	hol := sd.holidayFn(tc)
	var rows []absenceRow
	used := map[uuid.UUID]map[types.Date]bool{}
	add := func(e *emp, code string, start types.Date, days int, status, note string) {
		if days < 1 {
			return
		}
		week := vacation.WeekFromDays(int(e.Days))
		for !week[start.ISOWeekday()] {
			start = start.AddDays(1)
		}
		end := spanWorkdays(start, days, week, hol)
		if start.Year() != end.Year() || start.Before(e.Entry) || (e == tc.exited && end.After(sd.exitDay())) {
			return
		}
		u := used[e.ID]
		if u == nil {
			u = map[types.Date]bool{}
			used[e.ID] = u
		}
		for d := start.AddDays(-1); !d.After(end.AddDays(1)); d = d.AddDays(1) {
			if u[d] {
				return
			}
		}
		for d := start; !d.After(end); d = d.AddDays(1) {
			u[d] = true
		}
		rows = append(rows, absenceRow{e: e, code: code, start: start, end: end, status: status, note: note, cert: code == "KRK" && days > 3})
	}
	y := sd.today.Year()
	for _, e := range tc.emps {
		r := rand.New(rand.NewPCG(seedOf(e.PersonnelNo, "absence"), 3))
		bakery := tc.spec.Slug == "sonnenkorn"
		if e.Kind != kMini {
			// earlier this year (before the recorded history)
			add(e, "URL", types.NewDate(y, time.Month(2+r.IntN(3)), 1+r.IntN(25)), 3+r.IntN(3), "approved", "")
			// summer
			add(e, "URL", types.NewDate(y, time.Month(7+r.IntN(2)), 1+r.IntN(24)), 5+5*r.IntN(2), "approved", []string{"", "Sommerurlaub", "Familienurlaub"}[r.IntN(3)])
			if r.IntN(10) < 6 {
				add(e, "URL", types.NewDate(y, 10, 1+r.IntN(24)), 3+r.IntN(3), "approved", "Herbstferien")
			}
			if r.IntN(10) < 3 {
				add(e, "URL", types.NewDate(y, time.Month(9+2*r.IntN(2)), 1+r.IntN(27)), 1+r.IntN(2), "approved", "Brückentag")
			}
			if !bakery && r.IntN(10) < 4 {
				add(e, "URL", types.NewDate(y, 12, 22), 5, "approved", "Weihnachten")
			} else if r.IntN(10) < 2 {
				add(e, "URL", types.NewDate(y+1, 1, 2+r.IntN(10)), 3+r.IntN(5), "approved", "")
			}
		} else if r.IntN(2) == 0 {
			add(e, "URL", types.NewDate(y, time.Month(7+r.IntN(3)), 1+r.IntN(20)), 2, "approved", "")
		}
		// sickness
		for i, n := 0, r.IntN(3); i < n; i++ {
			day := sd.start.AddDays(r.IntN(int(sd.today.Sub(sd.start.Time).Hours()/24) - 3))
			add(e, "KRK", day, 1+r.IntN(5), "approved", "")
		}
		if e.Index%23 == 7 || e.Index%31 == 3 {
			add(e, "KRK", sd.today.AddDays(-1-r.IntN(2)), 3+r.IntN(3), "approved", "")
		}
		if r.IntN(100) < 15 && e.Kind != kStudent {
			day := sd.start.AddDays(r.IntN(150))
			add(e, "KKK", day, 1+r.IntN(2), "approved", "Kinderkrankengeld beantragt")
		}
		if tc.spec.Projects && r.IntN(10) < 4 && e.Kind == kFull {
			add(e, "FBW", types.NewDate(y, time.Month(9+r.IntN(3)), 1+r.IntN(25)), 2, "approved", []string{"Seminar Eurocode 2", "BIM-Grundlagen", "Brandschutz im Bestand", "Revit MEP Aufbaukurs"}[r.IntN(4)])
		}
		if tc.spec.Projects && r.IntN(10) < 2 {
			add(e, "UAB", sd.start.AddDays(20+r.IntN(140)), 1, "approved", "Gleitzeitausgleich")
		}
		if r.IntN(40) == 0 {
			add(e, "SUR", sd.start.AddDays(r.IntN(160)), 1, "approved", []string{"Umzug", "Eigene Hochzeit", "Geburt eines Kindes"}[r.IntN(3)])
		}
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].start.Before(rows[j].start) })
	ctx := sd.ctx
	err := sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
		for _, a := range rows {
			week := vacation.WeekFromDays(int(a.e.Days))
			days := vacation.CountDays(vacation.Request{Start: a.start, End: a.end}, week, hol)
			ab, err := q.InsertAbsence(ctx, store.InsertAbsenceParams{TenantID: tc.id, EmployeeID: a.e.ID, TypeID: tc.absTypes[a.code], StartDate: a.start, EndDate: a.end,
				Days: days, Status: a.status, Note: a.note, CertificateReceived: a.cert, RequestedBy: uuid.NullUUID{UUID: a.e.UserID, Valid: true}})
			if err != nil {
				return err
			}
			if a.status == "approved" && a.code != "KRK" && a.code != "KKK" {
				if err := q.InsertAbsenceApproval(ctx, store.InsertAbsenceApprovalParams{TenantID: tc.id, AbsenceID: ab.ID, DecidedBy: tc.approverFor(a.e), Decision: "approved", Note: ""}); err != nil {
					return err
				}
			}
			if a.status == "approved" {
				m := tc.absent[a.e.ID]
				if m == nil {
					m = map[types.Date]string{}
					tc.absent[a.e.ID] = m
				}
				for d := a.start; !d.After(a.end); d = d.AddDays(1) {
					m[d] = a.code
				}
			}
			sd.sum.Absences++
		}
		// leave entitlements for this and next year
		for _, e := range tc.emps {
			r := rand.New(rand.NewPCG(seedOf(e.PersonnelNo, "entitlement"), 5))
			annual := 30.0
			if e.Days < 5 {
				annual = float64(6 * int(e.Days))
			}
			if e.Kind == kTrainee {
				annual = 28
			}
			for _, yr := range []int{y, y + 1} {
				var exit *types.Date
				if e == tc.exited {
					x := sd.exitDay()
					exit = &x
					if yr > y {
						continue
					}
				}
				total := vacation.ProRata(annual, yr, e.Entry, exit)
				carried := 0.0
				var expires *types.Date
				if yr == y && e.Entry.Year() < y {
					carried = float64(r.IntN(7))
					x := types.NewDate(yr, 3, 31)
					expires = &x
				}
				if _, err := q.UpsertEntitlement(ctx, store.UpsertEntitlementParams{TenantID: tc.id, EmployeeID: e.ID, Year: int16(yr), DaysTotal: total,
					DaysCarriedOver: carried, CarryOverExpires: expires}); err != nil {
					return err
				}
			}
		}
		return nil
	})
	return err
}

// ---------------------------------------------------------------- time entries

var forgotReasons = []string{
	"Ausstempeln vergessen, Feierabend war um %s.",
	"Terminal war gestört, tatsächliches Ende %s.",
	"Handy-Akku leer, bin um %s gegangen.",
	"Nach Lieferannahme vergessen zu stempeln, Ende %s.",
}

func (sd *seeder) entries(tc *tenantCtx) error {
	ctx := sd.ctx
	now := sd.now
	var entryRows, breakRows, superRows, superBreakRows, bookingRows [][]any
	type corr struct {
		e          *emp
		orig, repl uuid.UUID
		day        types.Date
		start, end time.Time
		brk        int
		reason     string
	}
	var corrections []corr
	for _, e := range tc.emps {
		days := make([]types.Date, 0, len(tc.plans[e.ID]))
		for d := range tc.plans[e.ID] {
			if !d.After(sd.today) {
				days = append(days, d)
			}
		}
		sort.Slice(days, func(i, j int) bool { return days[i].Before(days[j]) })
		for _, d := range days {
			if _, absent := tc.absent[e.ID][d]; absent {
				continue
			}
			s := tc.plans[e.ID][d]
			if !s.Start.Before(now) {
				continue
			}
			extra := 0
			if tc.spec.Slug == "sonnenkorn" && d.Month() == 12 && e.Team.Pattern == "bakery" {
				extra = 45 // Christmas season
			}
			a := record(e, d, s, extra)
			id := uuid.New()
			var end any = a.End
			open := !a.End.Before(now)
			if open {
				end = nil
			}
			entryRows = append(entryRows, []any{pu(id), pu(tc.id), pu(e.ID), a.Start, end, a.Source, pu(e.LocationID), "", pu(e.UserID), a.Start})
			sd.sum.Entries++
			if a.HasBreak && a.BreakStart.Before(now) {
				var bEnd any = a.BreakE
				if !a.BreakE.Before(now) {
					bEnd = nil
				}
				if !open && bEnd == nil {
					bEnd = a.BreakE
				}
				breakRows = append(breakRows, []any{pu(uuid.New()), pu(tc.id), pu(id), a.BreakStart, bEnd})
			}
			r := rngFor(e, d, "corr")
			if !open && d.Before(sd.today.AddDays(-10)) && r.IntN(1000) < 15 {
				// the original was closed hours too late; an approved correction replaces it
				repl := uuid.New()
				wrongEnd := a.End.Add(time.Duration(120+r.IntN(240)) * time.Minute)
				entryRows[len(entryRows)-1][4] = wrongEnd
				entryRows[len(entryRows)-1][7] = "Automatisch beendet"
				superRows = append(superRows, []any{pu(repl), pu(tc.id), pu(e.ID), a.Start, a.End, "correction", pu(e.LocationID), "Korrektur genehmigt", pu(e.UserID), a.End.Add(20 * time.Hour), pu(id)})
				brk := 0
				if a.HasBreak {
					superBreakRows = append(superBreakRows, []any{pu(uuid.New()), pu(tc.id), pu(repl), a.BreakStart, a.BreakE})
					brk = int(a.BreakE.Sub(a.BreakStart).Minutes())
				}
				corrections = append(corrections, corr{e: e, orig: id, repl: repl, day: d, start: a.Start, end: a.End, brk: brk,
					reason: fmt.Sprintf(forgotReasons[r.IntN(len(forgotReasons))], a.End.In(types.Berlin).Format("15:04"))})
			}
			// project bookings for engineering staff
			if tc.spec.Projects && !open && len(tc.projectsOf(e)) > 0 {
				worked := int(a.End.Sub(a.Start).Minutes())
				if a.HasBreak {
					worked -= int(a.BreakE.Sub(a.BreakStart).Minutes())
				}
				share := worked * (80 + r.IntN(21)) / 100
				ps := tc.projectsOf(e)
				n := 1 + r.IntN(min(3, len(ps)))
				for i := 0; i < n && share > 0; i++ {
					p := ps[(r.IntN(len(ps))+i)%len(ps)]
					m := share / (n - i)
					if i == n-1 {
						m = share
					}
					m = max(15, (m/15)*15)
					if m > 720 {
						m = 720
					}
					share -= m
					task := p.tasks[r.IntN(len(p.tasks))]
					bookingRows = append(bookingRows, []any{pu(uuid.New()), pu(tc.id), pu(e.ID), pu(p.id), pu(task.id), d, int32(m), p.billable, task.note(r), a.End})
					sd.sum.Bookings++
				}
			}
		}
	}
	return sd.scoped(tc.id, func(q *store.Queries, tx pgx.Tx) error {
		cols := []string{"id", "tenant_id", "employee_id", "started_at", "ended_at", "source", "location_id", "note", "created_by", "created_at"}
		if _, err := bulkInsert(ctx, tx, "time_entries", cols, entryRows); err != nil {
			return fmt.Errorf("copy entries: %w", err)
		}
		bcols := []string{"id", "tenant_id", "entry_id", "started_at", "ended_at"}
		if _, err := bulkInsert(ctx, tx, "time_entry_breaks", bcols, breakRows); err != nil {
			return fmt.Errorf("copy breaks: %w", err)
		}
		if _, err := bulkInsert(ctx, tx, "time_entries", append(cols, "supersedes_id"), superRows); err != nil {
			return fmt.Errorf("copy corrected entries: %w", err)
		}
		if _, err := bulkInsert(ctx, tx, "time_entry_breaks", bcols, superBreakRows); err != nil {
			return err
		}
		pcols := []string{"id", "tenant_id", "employee_id", "project_id", "task_id", "day", "minutes", "billable", "note", "created_at"}
		if _, err := bulkInsert(ctx, tx, "project_time_bookings", pcols, bookingRows); err != nil {
			return fmt.Errorf("copy bookings: %w", err)
		}
		for _, c := range corrections {
			start, end := c.start, c.end
			row, err := q.InsertCorrection(ctx, store.InsertCorrectionParams{TenantID: tc.id, EmployeeID: c.e.ID, Kind: "change", OriginalEntryID: uuid.NullUUID{UUID: c.orig, Valid: true},
				WorkDate: c.day, StartedAt: &start, EndedAt: &end, BreakMinutes: int32(c.brk), Reason: c.reason, RequestedBy: c.e.UserID})
			if err != nil {
				return err
			}
			if _, err := q.DecideCorrection(ctx, store.DecideCorrectionParams{ID: row.ID, Status: "approved", DecidedBy: uuid.NullUUID{UUID: tc.approverFor(c.e), Valid: true},
				ResultingEntryID: uuid.NullUUID{UUID: c.repl, Valid: true}}); err != nil {
				return err
			}
			sd.sum.Corrections++
		}
		// carried-over balances from the previous system
		for _, e := range tc.emps {
			if e.Kind == kMini || e.Entry.After(sd.start) {
				continue
			}
			r := rand.New(rand.NewPCG(seedOf(e.PersonnelNo, "carry"), 9))
			m := int32(r.IntN(1380) - 480)
			if _, err := q.InsertBooking(ctx, store.InsertBookingParams{TenantID: tc.id, EmployeeID: e.ID, Day: sd.start, Kind: "carry_over", Minutes: m,
				Note: "Übertrag aus dem bisherigen Zeiterfassungssystem", CreatedBy: uuid.NullUUID{UUID: tc.hr.UserID, Valid: true}}); err != nil {
				return err
			}
		}
		return nil
	})
}

// ---------------------------------------------------------------- projects

type seedTask struct {
	id    uuid.UUID
	name  string
	notes []string
}

func (t seedTask) note(r *rand.Rand) string {
	if len(t.notes) == 0 || r.IntN(3) == 0 {
		return ""
	}
	return t.notes[r.IntN(len(t.notes))]
}

type seedProject struct {
	id       uuid.UUID
	team     string
	billable bool
	tasks    []seedTask
}

var projectCatalog = []struct {
	customer, city, contact string
	projects                []struct {
		code, name, team string
		budgetH, rate    int
		billable         bool
	}
}{
	{"Wohnbau Isarauen GmbH", "München", "Dr. Petra Lindner", []struct {
		code, name, team string
		budgetH, rate    int
		billable         bool
	}{{"P-2026-014", "Wohnanlage Isarauen, Bauteil B", "Tragwerksplanung", 1400, 11500, true}, {"P-2026-021", "Tiefgarage Isarauen – Sanierung", "Tragwerksplanung", 600, 11500, true}}},
	{"Stadtwerke Augsburg", "Augsburg", "Michael Graf", []struct {
		code, name, team string
		budgetH, rate    int
		billable         bool
	}{{"P-2026-009", "Betriebshof Lechhausen – Haustechnik", "TGA", 1100, 10500, true}, {"P-2026-031", "Wärmepumpen-Nachrüstung Verwaltungsgebäude", "TGA", 450, 10500, true}}},
	{"Klinikum Schwabing Immobilien", "München", "Andrea Vogt", []struct {
		code, name, team string
		budgetH, rate    int
		billable         bool
	}{{"P-2025-077", "Bettenhaus Nord – Lüftung und Kälte", "TGA", 2200, 12000, true}, {"P-2026-002", "Bettenhaus Nord – Tragwerk Aufstockung", "Tragwerksplanung", 1800, 12000, true}}},
	{"Gemeinde Gauting", "Gauting", "Bürgermeisteramt", []struct {
		code, name, team string
		budgetH, rate    int
		billable         bool
	}{{"P-2026-018", "Grundschule Gauting – Erweiterungsbau", "Tragwerksplanung", 900, 9800, true}}},
	{"Ingenieurbüro Albrecht (intern)", "München", "", []struct {
		code, name, team string
		budgetH, rate    int
		billable         bool
	}{{"INT-01", "Akquise und Angebote", "", 0, 0, false}, {"INT-02", "Weiterbildung und Normenpflege", "", 0, 0, false}}},
}

var taskCatalog = map[string][]seedTask{
	"Tragwerksplanung": {{name: "Vorplanung (LPH 2)", notes: []string{"Variantenvergleich Decke", "Lastannahmen abgestimmt"}}, {name: "Statische Berechnung (LPH 4)", notes: []string{"Positionsplan aktualisiert", "Durchstanznachweis", "Bemessung Unterzüge"}},
		{name: "Ausführungsplanung (LPH 5)", notes: []string{"Bewehrungspläne", "Schalplanprüfung"}}, {name: "Baustellentermin", notes: []string{"Bewehrungsabnahme vor Ort", "Jour fixe"}}},
	"TGA": {{name: "Heizlastberechnung", notes: []string{"Raumweise Heizlast nach DIN EN 12831"}}, {name: "Lüftungsplanung", notes: []string{"Kanalnetz dimensioniert", "Abstimmung Brandschutzklappen"}},
		{name: "Elektroplanung", notes: []string{"Leitungsdimensionierung", "Verteilerschema"}}, {name: "Ausschreibung (LPH 6)", notes: []string{"LV erstellt", "Mengen ermittelt"}}},
	"": {{name: "Allgemein", notes: []string{"Angebot vorbereitet", "Normen gesichtet"}}},
}

func (tc *tenantCtx) projectsOf(e *emp) []seedProject {
	var out []seedProject
	for _, p := range tc.projectList {
		if p.team == e.Team.Name || (p.team == "" && e.TeamIndex%3 == 0) {
			out = append(out, p)
		}
	}
	if e.Team.Name == "Verwaltung" {
		return nil
	}
	return out
}

func (sd *seeder) projects(tc *tenantCtx) error {
	if !tc.spec.Projects {
		return nil
	}
	ctx := sd.ctx
	a := tc.admin
	for _, c := range projectCatalog {
		cust, err := sd.s.SaveCustomer(ctx, a, uuid.Nil, service.CustomerInput{Name: c.customer, City: c.city, Contact: c.contact})
		if err != nil {
			return err
		}
		for _, p := range c.projects {
			starts := sd.start.AddDays(-60)
			in := service.ProjectInput{CustomerID: uuid.NullUUID{UUID: cust.ID, Valid: true}, Code: p.code, Name: p.name, Billable: p.billable,
				BudgetMinutes: int32(p.budgetH * 60), HourlyRateCents: int32(p.rate), StartsOn: &starts}
			proj, err := sd.s.SaveProject(ctx, a, uuid.Nil, in)
			if err != nil {
				return err
			}
			sp := seedProject{id: proj.ID, team: p.team, billable: p.billable}
			for _, t := range taskCatalog[p.team] {
				budget := int32(0)
				if p.budgetH > 0 {
					budget = int32(p.budgetH * 60 / len(taskCatalog[p.team]))
				}
				task, err := sd.s.SaveTask(ctx, a, proj.ID, uuid.Nil, service.TaskInput{Name: t.name, BudgetMinutes: budget})
				if err != nil {
					return err
				}
				sp.tasks = append(sp.tasks, seedTask{id: task.ID, name: t.name, notes: t.notes})
			}
			tc.projectList = append(tc.projectList, sp)
		}
	}
	return nil
}

// ---------------------------------------------------------------- shift plans

func monday(d types.Date) types.Date { return d.AddDays(1 - d.ISOWeekday()) }

func (sd *seeder) shiftPlans(tc *tenantCtx) error {
	if len(tc.spec.Templates) == 0 {
		return nil
	}
	ctx := sd.ctx
	first := monday(sd.today).AddDays(-35)
	last := monday(sd.today).AddDays(14)
	draftWeek := last
	return sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
		for li, loc := range tc.locations {
			var lead *emp
			for _, e := range tc.emps {
				if e.LocationID == loc && e.TeamIndex == 0 {
					lead = e
					break
				}
			}
			for wk := first; !wk.After(last); wk = wk.AddDays(7) {
				plan, err := q.CreateShiftPlan(ctx, store.CreateShiftPlanParams{TenantID: tc.id, LocationID: loc, WeekStart: wk, CreatedBy: uuid.NullUUID{UUID: lead.UserID, Valid: true}})
				if err != nil {
					return err
				}
				type key struct {
					code       string
					start, end time.Time
				}
				groups := map[key][]*emp{}
				var keys []key
				for _, e := range tc.emps {
					if e.LocationID != loc {
						continue
					}
					for d := wk; d.Before(wk.AddDays(7)); d = d.AddDays(1) {
						s, ok := tc.plans[e.ID][d]
						if !ok {
							continue
						}
						if _, absent := tc.absent[e.ID][d]; absent && wk != draftWeek {
							continue
						}
						k := key{s.Code, s.Start, s.End}
						if _, seen := groups[k]; !seen {
							keys = append(keys, k)
						}
						groups[k] = append(groups[k], e)
					}
				}
				sort.Slice(keys, func(i, j int) bool { return keys[i].start.Before(keys[j].start) })
				var nextAssign []uuid.UUID
				for _, k := range keys {
					es := groups[k]
					brk := int32(es[0].planBreak(tc, k.start))
					var tmpl uuid.NullUUID
					if k.code != "" {
						tmpl = uuid.NullUUID{UUID: tc.templates[k.code], Valid: true}
					}
					sh, err := q.InsertShift(ctx, store.InsertShiftParams{TenantID: tc.id, PlanID: plan.ID, TemplateID: tmpl, StartsAt: k.start, EndsAt: k.end, BreakMinutes: brk})
					if err != nil {
						return err
					}
					sd.sum.Shifts++
					for _, e := range es {
						as, err := q.InsertAssignment(ctx, store.InsertAssignmentParams{TenantID: tc.id, ShiftID: sh.ID, EmployeeID: e.ID})
						if err != nil {
							return err
						}
						if wk == monday(sd.today).AddDays(7) {
							nextAssign = append(nextAssign, as.ID)
						}
					}
				}
				if wk == monday(sd.today).AddDays(7) {
					// open shifts colleagues can pick up
					for i, code := range openShiftCodes(tc.spec) {
						d := wk.AddDays(2 + 2*i + li%2)
						t := tc.spec.Templates[0]
						for _, tt := range tc.spec.Templates {
							if tt.Code == code {
								t = tt
							}
						}
						s := tmplShift(d, t)
						if _, err := q.InsertShift(ctx, store.InsertShiftParams{TenantID: tc.id, PlanID: plan.ID, TemplateID: uuid.NullUUID{UUID: tc.templates[t.Code], Valid: true},
							StartsAt: s.Start, EndsAt: s.End, BreakMinutes: int32(s.Break), IsOpen: true, Note: "Vertretung gesucht – bitte melden"}); err != nil {
							return err
						}
						sd.sum.Shifts++
					}
					tc.nextAssignments = append(tc.nextAssignments, nextAssign...)
				}
				if wk != draftWeek {
					if _, err := q.PublishShiftPlan(ctx, store.PublishShiftPlanParams{ID: plan.ID, PublishedBy: uuid.NullUUID{UUID: lead.UserID, Valid: true}}); err != nil {
						return err
					}
				}
			}
		}
		return nil
	})
}

func openShiftCodes(spec *tenantSpec) []string {
	if spec.Slug == "sonnenkorn" {
		return []string{"S", "F"}
	}
	return []string{"KS", "HK", "SV"}
}

func (e *emp) planBreak(tc *tenantCtx, start time.Time) int {
	if s, ok := tc.plans[e.ID][types.DateOf(start)]; ok {
		return s.Break
	}
	return 0
}

// ---------------------------------------------------------------- calculation

func (sd *seeder) recompute(tc *tenantCtx) error {
	for m := sd.start; !m.After(sd.today); m = types.DateOf(m.AddDate(0, 1, 0).Add(12 * time.Hour)) {
		end := types.DateOf(m.AddDate(0, 1, -1).Add(12 * time.Hour))
		if err := sd.s.RecomputeRange(sd.ctx, tc.id, m, end); err != nil {
			return err
		}
	}
	return nil
}
