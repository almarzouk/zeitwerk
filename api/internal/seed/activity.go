package seed

import (
	"fmt"
	"log/slog"
	"math/rand/v2"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/service"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

type ym struct{ y, m int }

// closedMonths are the months before the current one inside the history.
func (sd *seeder) closedMonths() []ym {
	var out []ym
	for d := sd.start; ; d = types.DateOf(d.AddDate(0, 1, 0).Add(12 * time.Hour)) {
		if d.Year() == sd.today.Year() && d.Month() == sd.today.Month() {
			return out
		}
		out = append(out, ym{d.Year(), int(d.Month())})
	}
}

// closings: all months but the last are locked; the last one is in progress.
func (sd *seeder) closings(tc *tenantCtx) error {
	ctx := sd.ctx
	months := sd.closedMonths()
	for i, mo := range months {
		lastMonth := i == len(months)-1
		next := types.NewDate(mo.y, time.Month(mo.m), 1).AddDate(0, 1, 0)
		for _, e := range tc.emps {
			view, err := sd.s.GetMonth(ctx, tc.hr, uuid.NullUUID{UUID: e.ID, Valid: true}, mo.y, mo.m)
			if err != nil {
				return fmt.Errorf("month %d/%d %s: %w", mo.m, mo.y, e.PersonnelNo, err)
			}
			if view.Totals.TargetMinutes == 0 && view.Totals.ActualMinutes == 0 {
				continue
			}
			r := rand.New(rand.NewPCG(seedOf(e.PersonnelNo, "closing", fmt.Sprint(mo)), 11))
			status := "locked"
			if lastMonth {
				switch x := r.IntN(10); {
				case x < 2:
					status = "open"
				case x < 7:
					status = "confirmed"
				default:
					status = "approved"
				}
			}
			if status == "open" {
				continue
			}
			confirmed := next.Add(time.Duration(1+r.IntN(2))*24*time.Hour + time.Duration(8+r.IntN(9))*time.Hour).In(types.Berlin)
			approved := confirmed.Add(time.Duration(20+r.IntN(30)) * time.Hour)
			locked := approved.Add(time.Duration(20+r.IntN(30)) * time.Hour)
			lead := uuid.NullUUID{UUID: tc.approverFor(e), Valid: true}
			p := store.UpdateClosingParams{Status: status, TargetMinutes: int32(view.Totals.TargetMinutes), ActualMinutes: int32(view.Totals.ActualMinutes), ConfirmedAt: &confirmed}
			if status == "approved" || status == "locked" {
				p.ApprovedBy, p.ApprovedAt = lead, &approved
			}
			if status == "locked" {
				p.LockedBy, p.LockedAt = uuid.NullUUID{UUID: tc.hr.UserID, Valid: true}, &locked
			}
			err = sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
				c, err := q.EnsureClosing(ctx, store.EnsureClosingParams{TenantID: tc.id, EmployeeID: e.ID, Year: int16(mo.y), Month: int16(mo.m)})
				if err != nil {
					return err
				}
				p.ID = c.ID
				_, err = q.UpdateClosing(ctx, p)
				return err
			})
			if err != nil {
				return err
			}
			sd.sum.Closings++
		}
	}
	return nil
}

// payroll creates the exports of all locked months as if done on the 8th of the following month.
func (sd *seeder) payroll(tc *tenantCtx) error {
	months := sd.closedMonths()
	if len(months) > 0 {
		months = months[:len(months)-1]
	}
	orig := sd.s.Now
	defer func() { sd.s.Now = orig }()
	for _, mo := range months {
		at := time.Date(mo.y, time.Month(mo.m)+1, 8, 10, 15, 0, 0, types.Berlin)
		sd.s.Now = func() time.Time { return at }
		exp, err := sd.s.CreatePayrollExport(sd.ctx, tc.hr, service.MonthInput{Year: mo.y, Month: mo.m})
		if err != nil {
			return fmt.Errorf("export %d/%d: %w", mo.m, mo.y, err)
		}
		err = sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
			if err := q.CountDownload(sd.ctx, exp.ID); err != nil {
				return err
			}
			return q.MarkAllNotificationsRead(sd.ctx, sd.payUID)
		})
		if err != nil {
			return err
		}
		sd.sum.Exports++
	}
	return nil
}

var vacationNotes = []string{"", "Familienbesuch", "Skiurlaub", "Hochzeit einer Freundin", "Umzug", "Städtereise"}

var correctionReasons = []string{
	"Habe 15 Minuten früher angefangen (Warenannahme), aber erst später eingestempelt.",
	"Pause wurde automatisch zu lang erfasst, tatsächlich nur 30 Minuten.",
	"Nach Feierabend noch Kassenabrechnung gemacht, vergessen auszustempeln.",
	"Terminal hat meine Karte nicht erkannt, Beginn war früher.",
}

// activity creates the open work items a demo visitor sees today: pending leave
// requests, pending and rejected corrections, shift swaps, acknowledged findings
// and data protection requests. It goes through the services so notifications
// and the audit trail are realistic.
func (sd *seeder) activity(tc *tenantCtx) error {
	ctx := sd.ctx
	s := sd.s
	for _, t := range tc.spec.Teams {
		members := tc.byTeam[t.Name]
		lead := members[0]
		var pendingCorr []uuid.UUID
		for k, e := range members[1:] {
			if e == tc.exited || e.Role == service.RoleHR {
				continue
			}
			r := rand.New(rand.NewPCG(seedOf(e.PersonnelNo, "activity"), 13))
			a := tc.actorFor(e)
			if k%4 == 1 && e.Kind != kMini {
				start := sd.today.AddDays(21 + r.IntN(50))
				if start.Year() != sd.today.Year() {
					start = types.NewDate(start.Year(), start.Month(), start.Day())
				}
				end := start.AddDays(2 + r.IntN(8))
				if end.Year() != start.Year() {
					end = types.NewDate(start.Year(), 12, 31)
				}
				if _, err := s.CreateAbsence(ctx, a, service.AbsenceInput{TypeID: tc.absTypes["URL"], StartDate: start, EndDate: end, Note: vacationNotes[r.IntN(len(vacationNotes))]}); err != nil {
					slog.Warn("seed: leave request skipped", "employee", e.PersonnelNo, "err", err)
				}
			}
			if k%5 == 2 {
				id, err := sd.correctionRequest(tc, e, r)
				if err != nil {
					slog.Warn("seed: correction skipped", "employee", e.PersonnelNo, "err", err)
				} else if id != uuid.Nil {
					pendingCorr = append(pendingCorr, id)
				}
			}
		}
		if len(pendingCorr) > 1 {
			if _, err := s.RejectCorrection(ctx, tc.actorFor(lead), pendingCorr[0], service.DecisionInput{Note: "Laut Dienstplan und Kassenabschluss war der Feierabend wie gebucht. Bitte persönlich klären."}); err != nil {
				return err
			}
		}
	}
	// shift swaps in the coming week
	if len(tc.nextAssignments) > 6 {
		err := sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
			for i, asID := range []uuid.UUID{tc.nextAssignments[2], tc.nextAssignments[len(tc.nextAssignments)/2]} {
				as, err := q.GetAssignment(ctx, asID)
				if err != nil {
					return err
				}
				from := tc.empByID(as.EmployeeID)
				var to *emp
				for _, c := range tc.byTeam[from.Team.Name][1:] {
					if c != from && c.Kind == from.Kind && c != tc.exited {
						to = c
						break
					}
				}
				if to == nil {
					continue
				}
				sw, err := q.InsertSwap(ctx, store.InsertSwapParams{TenantID: tc.id, AssignmentID: asID, FromEmployeeID: from.ID, ToEmployeeID: to.ID,
					Message: []string{"Ich habe an dem Tag einen Arzttermin, kannst du übernehmen?", "Familienfeier – tausche gern gegen eine Schicht nächste Woche."}[i]})
				if err != nil {
					return err
				}
				if i == 1 {
					if _, err := q.SetSwapStatus(ctx, store.SetSwapStatusParams{ID: sw.ID, Status: "pending_lead"}); err != nil {
						return err
					}
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	// leads have acknowledged older findings, HR handles data requests
	return sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
		vs, err := q.ListViolations(ctx, store.ListViolationsParams{FromDay: sd.start, ToDay: sd.today.AddDays(-21)})
		if err != nil {
			return err
		}
		for i, v := range vs {
			if i%3 == 2 {
				continue
			}
			e := tc.empByID(v.EmployeeID)
			if e == nil {
				continue
			}
			note := map[string]string{"break_6h": "Mit Mitarbeiter besprochen, Pause wird künftig eingehalten.", "daily_max": "Ausnahme wegen Personalausfall, Ausgleich innerhalb von 6 Monaten.",
				"rest_11h": "Dienstplan angepasst."}[v.Rule]
			if note == "" {
				note = "Zur Kenntnis genommen."
			}
			if _, err := q.AcknowledgeViolation(ctx, store.AcknowledgeViolationParams{ID: v.ID, AcknowledgedBy: uuid.NullUUID{UUID: tc.approverFor(e), Valid: true}, AckNote: note}); err != nil {
				return err
			}
		}
		if _, err := q.InsertDataRequest(ctx, store.InsertDataRequestParams{TenantID: tc.id, EmployeeID: tc.exited.ID, Kind: "erasure",
			Note: "Ehemaliger Mitarbeiter bittet per E-Mail um Löschung seiner Daten.", RequestedBy: uuid.NullUUID{UUID: tc.hr.UserID, Valid: true}}); err != nil {
			return err
		}
		other := tc.emps[len(tc.emps)/2]
		dr, err := q.InsertDataRequest(ctx, store.InsertDataRequestParams{TenantID: tc.id, EmployeeID: other.ID, Kind: "export",
			Note: "Auskunft über gespeicherte Arbeitszeiten", RequestedBy: uuid.NullUUID{UUID: other.UserID, Valid: true}})
		if err != nil {
			return err
		}
		_, err = q.CompleteDataRequest(ctx, store.CompleteDataRequestParams{ID: dr.ID, Status: "done", HandledBy: uuid.NullUUID{UUID: tc.hr.UserID, Valid: true},
			Note: "Datenauskunft als JSON-Datei übergeben."})
		return err
	})
}

func (tc *tenantCtx) empByID(id uuid.UUID) *emp {
	for _, e := range tc.emps {
		if e.ID == id {
			return e
		}
	}
	return nil
}

// correctionRequest files a pending correction for one of the employee's recent entries.
func (sd *seeder) correctionRequest(tc *tenantCtx, e *emp, r *rand.Rand) (uuid.UUID, error) {
	var entry store.TimeEntry
	found := false
	err := sd.scoped(tc.id, func(q *store.Queries, _ pgx.Tx) error {
		since := sd.today.AddDays(-6).StartIn(types.Berlin)
		es, err := q.ListEffectiveEntries(sd.ctx, store.ListEffectiveEntriesParams{EmployeeID: e.ID, Since: since, Until: sd.today.StartIn(types.Berlin)})
		if err != nil {
			return err
		}
		for _, x := range es {
			if x.EndedAt != nil {
				entry, found = x, true
			}
		}
		return nil
	})
	if err != nil || !found {
		return uuid.Nil, err
	}
	start := entry.StartedAt.Add(-time.Duration(10+r.IntN(4)*5) * time.Minute)
	end := *entry.EndedAt
	if r.IntN(2) == 0 {
		end = end.Add(time.Duration(15+r.IntN(4)*10) * time.Minute)
	}
	c, err := sd.s.CreateCorrection(sd.ctx, tc.actorFor(e), service.CorrectionInput{Kind: "change", OriginalEntryID: uuid.NullUUID{UUID: entry.ID, Valid: true},
		StartedAt: &start, EndedAt: &end, BreakMinutes: 30, Reason: correctionReasons[r.IntN(len(correctionReasons))]})
	if err != nil {
		return uuid.Nil, err
	}
	sd.sum.Corrections++
	return c.ID, nil
}
