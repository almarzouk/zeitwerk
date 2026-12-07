// Package seed creates the deterministic demo data set: three German companies
// with 100 employees, six months of time records, shift plans, absences,
// corrections, month closings, payroll exports and projects.
package seed

import (
	"context"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/almarzouk/zeitwerk/api/internal/auth"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/domain/holidays"
	"github.com/almarzouk/zeitwerk/api/internal/service"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// Demo credentials. They are public on purpose: the demo is read-only.
const (
	DemoPassword = "ZeitWerk-Demo-2026"
	DemoPin      = "2468"
	DemoEmail    = "demo@zeitwerk.example"
	PayrollEmail = "lohnbuero@kanzlei-hartwig.example"
	// PlatformEmail is the read-only demo of the platform administration.
	PlatformEmail = "plattform@zeitwerk.example"
)

// TerminalKey is the public demo key of a location's terminal.
func TerminalKey(tenantSlug string, loc int) string {
	return fmt.Sprintf("zwt_demo_%s_%d", tenantSlug, loc+1)
}

// Summary reports what was created.
type Summary struct {
	Tenants, Users, Employees, Entries, Absences, Shifts, Corrections, Closings, Exports, Bookings int
}

// Reset removes all data except the role catalogue, the schema history and
// the operators' own (non-demo) platform admin accounts.
func Reset(ctx context.Context, d *db.DB) error {
	return d.Tx(ctx, db.Scope{Bypass: true}, func(q *store.Queries, tx pgx.Tx) error {
		keep, err := q.ListPrivatePlatformAdmins(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `TRUNCATE tenants, users, jobs, audit_events RESTART IDENTITY CASCADE`); err != nil {
			return err
		}
		for _, u := range keep {
			if _, err := q.CreatePlatformAdmin(ctx, store.CreatePlatformAdminParams{Email: u.Email, PasswordHash: u.PasswordHash, DisplayName: u.DisplayName, Locale: u.Locale}); err != nil {
				return err
			}
		}
		return nil
	})
}

type seeder struct {
	s       *service.Service
	ctx     context.Context
	now     time.Time
	today   types.Date
	start   types.Date // first day of recorded history
	pwHash  string
	pinHash string
	sum     Summary
	demoUID uuid.UUID
	payUID  uuid.UUID
}

// Run seeds an empty database. now is the reference time; all dates are relative to it.
func Run(ctx context.Context, s *service.Service, now time.Time) (Summary, error) {
	pw, err := auth.HashPassword(DemoPassword)
	if err != nil {
		return Summary{}, err
	}
	pin, err := auth.HashPassword(DemoPin)
	if err != nil {
		return Summary{}, err
	}
	today := types.DateOf(now)
	first := types.NewDate(today.Year(), today.Month(), 1)
	sd := &seeder{s: s, ctx: ctx, now: now, today: today, start: types.DateOf(first.AddDate(0, -6, 0).Add(12 * time.Hour)), pwHash: pw, pinHash: pin}
	orig := s.Now
	s.Now = func() time.Time { return now }
	defer func() { s.Now = orig }()

	if err := sd.globalUsers(); err != nil {
		return sd.sum, err
	}
	for i := range tenants {
		t0 := time.Now()
		if err := sd.tenant(&tenants[i]); err != nil {
			return sd.sum, fmt.Errorf("%s: %w", tenants[i].Slug, err)
		}
		slog.Info("seeded tenant", "tenant", tenants[i].Slug, "duration_ms", time.Since(t0).Milliseconds())
	}
	if _, err := s.ExpireCarryOver(ctx); err != nil {
		return sd.sum, err
	}
	// The expiry happened back in spring; its notices are not news in the demo.
	err = sd.bypass(func(_ *store.Queries, tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `DELETE FROM notifications WHERE kind = 'vacation.carry_over_expired'`)
		return err
	})
	return sd.sum, err
}

func (sd *seeder) bypass(fn func(q *store.Queries, tx pgx.Tx) error) error {
	return sd.s.DB.Tx(sd.ctx, db.Scope{Bypass: true}, fn)
}

func (sd *seeder) scoped(tenant uuid.UUID, fn func(q *store.Queries, tx pgx.Tx) error) error {
	return sd.s.DB.Tx(sd.ctx, db.Scope{TenantID: tenant}, fn)
}

func featuredNo(n int16) pgtype.Int2 { return pgtype.Int2{Int16: n, Valid: true} }

func (sd *seeder) globalUsers() error {
	return sd.bypass(func(q *store.Queries, _ pgx.Tx) error {
		u, err := q.CreateUser(sd.ctx, store.CreateUserParams{Email: DemoEmail, PasswordHash: sd.pwHash, DisplayName: "Demo Arbeitgeber", Locale: "de", IsDemo: true, DemoFeatured: featuredNo(1)})
		if err != nil {
			return err
		}
		sd.demoUID = u.ID
		p, err := q.CreateUser(sd.ctx, store.CreateUserParams{Email: PayrollEmail, PasswordHash: sd.pwHash, DisplayName: "Steuerkanzlei Hartwig (Lohnbüro)", Locale: "de", IsDemo: true, DemoFeatured: featuredNo(6)})
		if err != nil {
			return err
		}
		sd.payUID = p.ID
		if _, err := q.CreatePlatformAdmin(sd.ctx, store.CreatePlatformAdminParams{Email: PlatformEmail, PasswordHash: sd.pwHash,
			DisplayName: "Plattform Demo", Locale: "de", IsDemo: true, DemoFeatured: featuredNo(8)}); err != nil {
			return err
		}
		sd.sum.Users += 3
		return nil
	})
}

// tenantCtx holds the ids created for one company.
type tenantCtx struct {
	spec      *tenantSpec
	id        uuid.UUID
	admin     service.Actor
	hr        service.Actor
	locations []uuid.UUID
	depts     map[string]uuid.UUID
	teams     map[string]uuid.UUID
	quals     map[string]uuid.UUID
	models    map[string]uuid.UUID
	absTypes  map[string]uuid.UUID
	templates map[string]uuid.UUID
	emps      []*emp
	byTeam    map[string][]*emp
	plans     map[uuid.UUID]map[types.Date]shift // employee → day → planned shift
	absent    map[uuid.UUID]map[types.Date]string
	holidays  map[types.Date]string
	exited    *emp
	userOf    map[uuid.UUID]uuid.UUID // employee → user

	projectList     []seedProject
	nextAssignments []uuid.UUID
}

func (sd *seeder) tenant(spec *tenantSpec) error {
	tc := &tenantCtx{spec: spec, depts: map[string]uuid.UUID{}, teams: map[string]uuid.UUID{}, quals: map[string]uuid.UUID{}, models: map[string]uuid.UUID{},
		absTypes: map[string]uuid.UUID{}, templates: map[string]uuid.UUID{}, byTeam: map[string][]*emp{}, plans: map[uuid.UUID]map[types.Date]shift{},
		absent: map[uuid.UUID]map[types.Date]string{}, holidays: map[types.Date]string{}, userOf: map[uuid.UUID]uuid.UUID{}}
	steps := []struct {
		name string
		fn   func(*tenantCtx) error
	}{
		{"organisation", sd.organisation},
		{"employees", sd.employees},
		{"users", sd.users},
		{"schedules", sd.schedules},
		{"absences", sd.absences},
		{"projects", sd.projects},
		{"entries", sd.entries},
		{"shift plans", sd.shiftPlans},
		{"recompute", sd.recompute},
		{"closings", sd.closings},
		{"payroll", sd.payroll},
		{"activity", sd.activity},
	}
	for _, st := range steps {
		if err := st.fn(tc); err != nil {
			return fmt.Errorf("%s: %w", st.name, err)
		}
	}
	sd.sum.Tenants++
	return nil
}

func clock(min int) *types.Clock { c := types.Clock{Minutes: min % (24 * 60)}; return &c }

func (sd *seeder) organisation(tc *tenantCtx) error {
	spec := tc.spec
	ctx := sd.ctx
	var adminUser store.User
	err := sd.bypass(func(q *store.Queries, _ pgx.Tx) error {
		t, err := q.CreateTenant(ctx, store.CreateTenantParams{Name: spec.Name, Slug: spec.Slug, Industry: spec.Industry, Street: spec.Street, Zip: spec.Zip, City: spec.City, StateCode: spec.State})
		if err != nil {
			return err
		}
		tc.id = t.ID
		if _, err := q.UpdateTenantPlatform(ctx, store.UpdateTenantPlatformParams{ID: t.ID, Plan: spec.Plan}); err != nil {
			return err
		}
		email := emailFor(spec.Admin.First, spec.Admin.Last, spec.Domain)
		adminUser, err = q.CreateUser(ctx, store.CreateUserParams{Email: email, PasswordHash: sd.pwHash, DisplayName: spec.Admin.First + " " + spec.Admin.Last, Locale: "de", IsDemo: true})
		if err != nil {
			return err
		}
		for _, uid := range []uuid.UUID{sd.demoUID, sd.payUID} {
			role := service.RoleAdmin
			if uid == sd.payUID {
				role = service.RolePayroll
			}
			if _, err := q.CreateMembership(ctx, store.CreateMembershipParams{TenantID: t.ID, UserID: uid, Role: role}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	sd.sum.Users++
	a := service.Actor{UserID: adminUser.ID, TenantID: tc.id, Role: service.RoleAdmin}
	tc.admin = a
	s := sd.s
	// Locations with the state's holiday calendar.
	for i, l := range spec.Locations {
		loc, err := s.CreateLocation(ctx, a, service.LocationInput{Name: l.Name, Street: l.Street, Zip: l.Zip, City: l.City, StateCode: l.State})
		if err != nil {
			return err
		}
		tc.locations = append(tc.locations, loc.ID)
		key := TerminalKey(spec.Slug, i)
		err = sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
			_, err := q.CreateTerminal(ctx, store.CreateTerminalParams{TenantID: tc.id, LocationID: loc.ID, Name: "Terminal " + l.Name, KeyPrefix: key[:10], KeyHash: auth.HashToken(key)})
			return err
		})
		if err != nil {
			return err
		}
	}
	for y := sd.start.Year() - 1; y <= sd.today.Year()+1; y++ {
		for _, h := range holidays.ForState(spec.State, y) {
			tc.holidays[h.Day] = h.Name
		}
	}
	for _, d := range spec.Departments {
		dep, err := s.SaveDepartment(ctx, a, uuid.Nil, service.DepartmentInput{Name: d.Name, CostCenter: d.CostCenter})
		if err != nil {
			return err
		}
		tc.depts[d.Name] = dep.ID
	}
	for _, name := range spec.Qualifications {
		qu, err := s.CreateQualification(ctx, a, service.QualificationInput{Name: name})
		if err != nil {
			return err
		}
		tc.quals[name] = qu.ID
	}
	m := spec.Model
	models := []struct {
		name string
		days [7]int32
	}{{m.Name, m.Days}, {m.PartTimeName, m.PartTimeDays}, {m.MinijobName, m.MinijobDays}}
	for _, md := range models {
		in := service.ModelInput{Name: md.name, Kind: m.Kind, Days: md.days, OvertimeCapMinutes: m.OvertimeCap, UndertimeCapMinutes: m.UndertimeCap, CarryOver: true}
		if m.Kind == "flex" {
			in.CoreStart, in.CoreEnd = clock(m.CoreStart), clock(m.CoreEnd)
		}
		if m.OvertimeCap == 0 {
			in.OvertimeCapMinutes, in.UndertimeCapMinutes = 60*60, 20*60
		}
		md2, err := s.SaveModel(ctx, a, uuid.Nil, in)
		if err != nil {
			return err
		}
		tc.models[md.name] = md2.Model.ID
	}
	types_ := []service.AbsenceTypeInput{
		{Code: "URL", Name: "Urlaub", Color: "#16a34a", Paid: true, NeedsApproval: true, DeductsVacation: true, CountsAsWork: true},
		{Code: "KRK", Name: "Krankheit", Color: "#dc2626", Paid: true, NeedsApproval: false, CountsAsWork: true},
		{Code: "KKK", Name: "Kind krank", Color: "#f97316", Paid: false, NeedsApproval: false, CountsAsWork: false},
		{Code: "FBW", Name: "Fortbildung", Color: "#2563eb", Paid: true, NeedsApproval: true, CountsAsWork: true},
		{Code: "SUR", Name: "Sonderurlaub", Color: "#9333ea", Paid: true, NeedsApproval: true, CountsAsWork: true},
		{Code: "UAB", Name: "Überstundenabbau", Color: "#0891b2", Paid: true, NeedsApproval: true, CountsAsWork: false},
		{Code: "UBU", Name: "Unbezahlter Urlaub", Color: "#64748b", Paid: false, NeedsApproval: true, CountsAsWork: false},
	}
	for _, t := range types_ {
		at, err := s.SaveAbsenceType(ctx, a, uuid.Nil, t)
		if err != nil {
			return err
		}
		tc.absTypes[t.Code] = at.ID
	}
	wages := []service.WageTypeInput{
		{Kind: "regular", Code: "1000", Name: "Grundlohn Stunden"}, {Kind: "overtime", Code: "1100", Name: "Mehrarbeit"},
		{Kind: "night", Code: "1200", Name: "Nachtzuschlag (steuerfrei § 3b EStG)"}, {Kind: "sunday", Code: "1210", Name: "Sonntagszuschlag (steuerfrei § 3b EStG)"},
		{Kind: "holiday", Code: "1220", Name: "Feiertagszuschlag (steuerfrei § 3b EStG)"}, {Kind: "vacation", Code: "1300", Name: "Urlaubsentgelt"},
		{Kind: "sick", Code: "1400", Name: "Entgeltfortzahlung Krankheit"}, {Kind: "other_absence", Code: "1500", Name: "Sonstige bezahlte Abwesenheit"},
	}
	for _, w := range wages {
		if _, err := s.SaveWageType(ctx, a, w); err != nil {
			return err
		}
	}
	for _, t := range spec.Templates {
		brk := int32(t.Break)
		tp, err := s.SaveTemplate(ctx, a, uuid.Nil, service.TemplateInput{Name: t.Name, Code: t.Code, StartTime: *clock(t.Start), EndTime: *clock(t.End), BreakMinutes: brk, Color: t.Color})
		if err != nil {
			return err
		}
		tc.templates[t.Code] = tp.ID
	}
	return nil
}

func emailFor(first, last, domain string) string {
	r := strings.NewReplacer("ä", "ae", "ö", "oe", "ü", "ue", "ß", "ss", "Ä", "Ae", "Ö", "Oe", "Ü", "Ue", "ş", "s", "Ş", "S", "ı", "i", "ğ", "g", "ç", "c", " ", "")
	return strings.ToLower(r.Replace(first) + "." + r.Replace(last) + "@" + domain)
}

func (sd *seeder) employees(tc *tenantCtx) error {
	spec := tc.spec
	ctx := sd.ctx
	r := rand.New(rand.NewPCG(seedOf(spec.Slug, "people"), 7))
	usedNames := map[string]bool{}
	idx := 0
	locByName := map[string]uuid.UUID{}
	for i, l := range spec.Locations {
		locByName[l.Name] = tc.locations[i]
	}
	// teams first, leads are linked afterwards
	for ti := range spec.Teams {
		t := &spec.Teams[ti]
		team, err := sd.s.SaveTeam(ctx, tc.admin, uuid.Nil, service.TeamInput{Name: t.Name, DepartmentID: uuid.NullUUID{UUID: tc.depts[t.Department], Valid: true},
			LocationID: uuid.NullUUID{UUID: locByName[t.Location], Valid: true}})
		if err != nil {
			return err
		}
		tc.teams[t.Name] = team.ID
	}
	for ti := range spec.Teams {
		t := &spec.Teams[ti]
		for k := 0; k < t.Size; k++ {
			idx++
			e := &emp{Index: idx, TeamIndex: k, Team: t, TeamID: tc.teams[t.Name], LocationID: locByName[t.Location], Role: service.RoleEmployee}
			switch {
			case k == 0:
				e.First, e.Last, e.Job, e.Female = t.Lead.First, t.Lead.Last, t.Lead.Title, t.Lead.Female
				e.Role = service.RoleTeamLead
				if t.Name == spec.AdminTeam {
					e.Role = service.RoleAdmin
				}
			case k == 1 && t.Name == spec.AdminTeam:
				e.First, e.Last, e.Job, e.Female = spec.HR.First, spec.HR.Last, spec.HR.Title, spec.HR.Female
				e.Role = service.RoleHR
			default:
				e.Job = t.Jobs[(k-1)%len(t.Jobs)]
				e.Female = strings.HasSuffix(e.Job, "in") || strings.Contains(e.Job, "frau") || strings.HasSuffix(e.Job, "erin")
				if strings.HasPrefix(e.Job, "Aushilfe") || strings.HasPrefix(e.Job, "Auszubildend") || strings.HasPrefix(e.Job, "Produktionshelfer") ||
					strings.HasPrefix(e.Job, "Bäcker") || strings.HasPrefix(e.Job, "Fahrer") || strings.HasPrefix(e.Job, "Buchhaltung") {
					e.Female = r.IntN(2) == 0
				}
				for {
					if e.Female {
						e.First = firstNamesF[r.IntN(len(firstNamesF))]
					} else {
						e.First = firstNamesM[r.IntN(len(firstNamesM))]
					}
					e.Last = lastNames[r.IntN(len(lastNames))]
					if !usedNames[e.First+e.Last] {
						break
					}
				}
			}
			usedNames[e.First+e.Last] = true
			e.PersonnelNo = fmt.Sprintf("%s%04d", spec.PersonnelPrefix, 1000+idx)
			e.Email = emailFor(e.First, e.Last, spec.Domain)
			// contract
			e.Kind, e.Weekly, e.Days = kFull, 40*60, 5
			switch {
			case strings.HasPrefix(e.Job, "Aushilfe"):
				e.Kind, e.Weekly = kMini, 600
				e.Days = int16(countDays(spec.Model.MinijobDays))
			case strings.HasPrefix(e.Job, "Werkstudent"):
				e.Kind, e.Weekly = kStudent, 1200
				e.Days = int16(countDays(spec.Model.MinijobDays))
			case strings.HasPrefix(e.Job, "Auszubildend"):
				e.Kind = kTrainee
			case k > 1 && k%4 == 3:
				e.Kind, e.Weekly, e.Days = kPart, int32(25+5*r.IntN(2))*60, 4
			}
			if t.Pattern == "flex" && e.Kind != kStudent {
				e.FlexStart = 7*60 + r.IntN(6)*20
				e.FlexBias = r.IntN(31) - 12
			}
			// entry dates: most long-standing, a few joined during the history
			years := 1 + r.IntN(14)
			e.Entry = types.NewDate(sd.today.Year()-years, time.Month(1+r.IntN(12)), 1)
			if k > 1 && idx%17 == 5 {
				e.Entry = types.DateOf(sd.start.AddDate(0, 2+idx%3, 0).Add(12 * time.Hour))
			}
			e.Wage = spec.BaseWageCents + int32(r.IntN(9))*50
			switch {
			case e.Role == service.RoleAdmin:
				e.Wage = 0
			case k == 0 || e.Role == service.RoleHR:
				e.Wage += 600
			case e.Kind == kMini:
				e.Wage = 1390
			case e.Kind == kTrainee:
				e.Wage = 0
			}
			tc.emps = append(tc.emps, e)
			tc.byTeam[t.Name] = append(tc.byTeam[t.Name], e)
		}
	}
	// one former employee who left on the last day of the third month of the history
	tc.exited = tc.byTeam[spec.Teams[0].Name][len(tc.byTeam[spec.Teams[0].Name])-1]

	for _, e := range tc.emps {
		birth := types.NewDate(sd.today.Year()-19-r.IntN(42), time.Month(1+r.IntN(12)), 1+r.IntN(28))
		if e.Kind == kTrainee || e.Kind == kStudent {
			birth = types.NewDate(sd.today.Year()-18-r.IntN(6), time.Month(1+r.IntN(12)), 1+r.IntN(28))
		}
		city := spec.Locations[0].City
		if loc := locationCity(spec, e.Team.Location); loc != "" {
			city = loc
		}
		sts, zs := streets[city], zips[city]
		created, err := sd.s.CreateEmployee(ctx, tc.admin, service.EmployeeInput{
			PersonnelNo: e.PersonnelNo, FirstName: e.First, LastName: e.Last, Email: e.Email,
			Phone:     fmt.Sprintf("+49 %d %07d", []int{151, 160, 170, 176, 157}[r.IntN(5)], r.IntN(9999999)),
			BirthDate: &birth, Street: fmt.Sprintf("%s %d", sts[r.IntN(len(sts))], 1+r.IntN(120)), Zip: zs[r.IntN(len(zs))], City: city,
			LocationID: uuid.NullUUID{UUID: e.LocationID, Valid: true}, DepartmentID: uuid.NullUUID{UUID: tc.depts[e.Team.Department], Valid: true},
			TeamID: uuid.NullUUID{UUID: e.TeamID, Valid: true}, JobTitle: e.Job, EntryDate: e.Entry,
		})
		if err != nil {
			return err
		}
		e.ID = created.ID
		model := tc.models[spec.Model.Name]
		vac := 30.0
		if e.Days < 5 {
			vac = float64(6 * int(e.Days))
		}
		switch e.Kind {
		case kPart:
			model = tc.models[spec.Model.PartTimeName]
		case kMini, kStudent:
			model = tc.models[spec.Model.MinijobName]
		case kTrainee:
			vac = 28
		}
		if _, err := sd.s.CreateContract(ctx, tc.admin, e.ID, service.ContractInput{Kind: e.Kind, ValidFrom: e.Entry, WeeklyMinutes: e.Weekly, WorkDaysPerWeek: e.Days,
			VacationDaysPerYear: vac, HourlyWageCents: e.Wage, WorkTimeModelID: model, MinimumWageRelevant: e.Kind == kMini || e.Kind == kStudent || e.Wage > 0 && e.Wage < 1500}); err != nil {
			return err
		}
		var qin service.QualificationsInput
		for qi, qn := range e.Team.Quals {
			if id, ok := tc.quals[qn]; ok && (e.TeamIndex+qi)%3 != 2 {
				until := types.NewDate(sd.today.Year()+1+r.IntN(2), time.Month(1+r.IntN(12)), 1)
				if r.IntN(9) == 0 {
					until = sd.today.AddDays(10 + r.IntN(40)) // expires soon
				}
				qin.Items = append(qin.Items, struct {
					QualificationID uuid.UUID   `json:"qualificationId"`
					ValidUntil      *types.Date `json:"validUntil"`
				}{id, &until})
			}
		}
		if e.TeamIndex == 0 && e.Team.Pattern == "bakery" {
			qin.Items = append(qin.Items, struct {
				QualificationID uuid.UUID   `json:"qualificationId"`
				ValidUntil      *types.Date `json:"validUntil"`
			}{tc.quals["Meisterbrief Bäckerhandwerk"], nil})
		}
		if len(qin.Items) > 0 {
			if _, err := sd.s.SetEmployeeQualifications(ctx, tc.admin, e.ID, qin); err != nil {
				return err
			}
		}
	}
	sd.sum.Employees += len(tc.emps)
	// leads, PINs and badges
	return sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
		for _, t := range spec.Teams {
			lead := tc.byTeam[t.Name][0]
			if _, err := q.UpdateTeam(ctx, store.UpdateTeamParams{ID: tc.teams[t.Name], Name: t.Name, DepartmentID: uuid.NullUUID{UUID: tc.depts[t.Department], Valid: true},
				LocationID: uuid.NullUUID{UUID: lead.LocationID, Valid: true}, LeadEmployeeID: uuid.NullUUID{UUID: lead.ID, Valid: true}}); err != nil {
				return err
			}
		}
		for _, e := range tc.emps {
			if err := q.SetEmployeePin(ctx, store.SetEmployeePinParams{ID: e.ID, TerminalPinHash: sd.pinHash}); err != nil {
				return err
			}
			if err := q.SetEmployeeBadge(ctx, store.SetEmployeeBadgeParams{ID: e.ID, TerminalBadge: "zwb_demo_" + strings.ToLower(e.PersonnelNo)}); err != nil {
				return err
			}
		}
		exit := sd.exitDay()
		if _, err := q.SetEmployeeExit(ctx, store.SetEmployeeExitParams{ID: tc.exited.ID, ExitDate: &exit}); err != nil {
			return err
		}
		return nil
	})
}

func countDays(d [7]int32) int {
	n := 0
	for _, m := range d {
		if m > 0 {
			n++
		}
	}
	return n
}

func locationCity(spec *tenantSpec, name string) string {
	for _, l := range spec.Locations {
		if l.Name == name {
			return l.City
		}
	}
	return ""
}

// featuredLogins marks the quick-login accounts of the login page.
var featuredLogins = map[string]int16{
	"sonnenkorn:Verkauf Kreuzviertel:2":  2, // employee
	"sonnenkorn:Verkauf Kreuzviertel:0":  3, // team lead
	"sonnenkorn:Verwaltung & Logistik:1": 4, // HR
	"albrecht:Tragwerksplanung:2":        5, // engineer with projects
	"altepost:Rezeption:0":               7, // hotel team lead
}

func (sd *seeder) users(tc *tenantCtx) error {
	ctx := sd.ctx
	return sd.bypass(func(q *store.Queries, _ pgx.Tx) error {
		for _, e := range tc.emps {
			var uid uuid.UUID
			if e.Role == service.RoleAdmin {
				uid = tc.admin.UserID
			} else {
				feat := pgtype.Int2{}
				if n, ok := featuredLogins[fmt.Sprintf("%s:%s:%d", tc.spec.Slug, e.Team.Name, e.TeamIndex)]; ok {
					feat = featuredNo(n)
				}
				u, err := q.CreateUser(ctx, store.CreateUserParams{Email: e.Email, PasswordHash: sd.pwHash, DisplayName: e.First + " " + e.Last, Locale: "de", IsDemo: true, DemoFeatured: feat})
				if err != nil {
					return err
				}
				uid = u.ID
				sd.sum.Users++
			}
			e.UserID = uid
			tc.userOf[e.ID] = uid
			if _, err := q.CreateMembership(ctx, store.CreateMembershipParams{TenantID: tc.id, UserID: uid, Role: e.Role, EmployeeID: uuid.NullUUID{UUID: e.ID, Valid: true}}); err != nil {
				return err
			}
			if e.Role == service.RoleHR {
				tc.hr = service.Actor{UserID: uid, TenantID: tc.id, Role: service.RoleHR, EmployeeID: uuid.NullUUID{UUID: e.ID, Valid: true}}
			}
			if e == tc.exited {
				if err := q.SetUserDisabled(ctx, store.SetUserDisabledParams{ID: uid, Disabled: true}); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// schedules computes every employee's planned shifts from the start of the history
// until three weeks ahead, in date order so rest periods are respected.
func (sd *seeder) schedules(tc *tenantCtx) error {
	p := newPlanner(tc.spec)
	end := sd.today.AddDays(21)
	for _, e := range tc.emps {
		tc.plans[e.ID] = map[types.Date]shift{}
		from := sd.start
		if e.Entry.After(from) {
			from = e.Entry
		}
		for d := from; !d.After(end); d = d.AddDays(1) {
			if e == tc.exited && d.After(sd.exitDay()) {
				break
			}
			_, hol := tc.holidays[d]
			if s, ok := p.plan(e, d, hol); ok {
				tc.plans[e.ID][d] = s
			}
		}
	}
	return nil
}
