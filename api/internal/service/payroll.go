package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/domain/accounts"
	"github.com/almarzouk/zeitwerk/api/internal/store"
)

// WageKinds are the time categories that map to payroll wage types, in export order.
var WageKinds = []string{"regular", "overtime", "night", "sunday", "holiday", "vacation", "sick", "other_absence"}

// ListWageTypes lists the wage type mapping.
func (s *Service) ListWageTypes(ctx context.Context, a Actor) ([]store.WageType, error) {
	if err := a.Require(RoleHR, RolePayroll); err != nil {
		return nil, err
	}
	var out []store.WageType
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListWageTypes(ctx)
		return err
	})
	return out, err
}

// WageTypeInput maps a time category to a payroll wage type code.
type WageTypeInput struct {
	Kind string `json:"kind"`
	Code string `json:"code"`
	Name string `json:"name"`
}

// SaveWageType sets the wage type for a category (HR).
func (s *Service) SaveWageType(ctx context.Context, a Actor, in WageTypeInput) (store.WageType, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.WageType{}, err
	}
	known := false
	for _, k := range WageKinds {
		known = known || k == in.Kind
	}
	v := apperr.V{}
	v.Check(!known, "kind", "Unbekannte Kategorie.")
	v.Check(len(clean(in.Code)) < 1 || len(in.Code) > 10, "code", "Lohnartennummer mit 1 bis 10 Zeichen.")
	v.Check(len(clean(in.Name)) < 2 || len(in.Name) > 80, "name", "Bezeichnung mit 2 bis 80 Zeichen.")
	if err := v.Err(); err != nil {
		return store.WageType{}, err
	}
	var out store.WageType
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.UpsertWageType(ctx, store.UpsertWageTypeParams{TenantID: a.TenantID, Code: clean(in.Code), Name: clean(in.Name), Kind: in.Kind})
		if err != nil {
			return err
		}
		return audit(ctx, q, a, "wage_type.saved", "wage_type", out.ID, map[string]any{"kind": in.Kind, "code": out.Code})
	})
	return out, err
}

// ListPayrollExports lists exports, newest first.
func (s *Service) ListPayrollExports(ctx context.Context, a Actor) ([]store.ListPayrollExportsRow, error) {
	if err := a.Require(RoleHR, RolePayroll); err != nil {
		return nil, err
	}
	var out []store.ListPayrollExportsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListPayrollExports(ctx)
		return err
	})
	return out, err
}

// LockedPeriods lists months that have locked closings.
func (s *Service) LockedPeriods(ctx context.Context, a Actor) ([]store.LockedPeriodsRow, error) {
	if err := a.Require(RoleHR, RolePayroll); err != nil {
		return nil, err
	}
	var out []store.LockedPeriodsRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.LockedPeriods(ctx)
		return err
	})
	return out, err
}

// deHours formats minutes as hours with a German decimal comma.
func deHours(min int) string {
	return strings.Replace(fmt.Sprintf("%.2f", float64(min)/60), ".", ",", 1)
}

// csvSafe neutralises spreadsheet formula injection.
func csvSafe(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		return "'" + s
	}
	return s
}

// payLine is one employee x wage type quantity.
type payLine struct {
	emp     store.Employee
	kind    string
	minutes int
}

// payLines splits a month into wage categories. Regular time is worked time up to
// the target; the positive remainder is overtime. Night, Sunday and holiday are
// surcharge quantities on top. Absences are paid with their credited minutes.
func payLines(e store.Employee, days []DaySummary) []payLine {
	m := map[string]int{}
	t := totals(days)
	m["regular"] = t.WorkedMinutes
	if t.DeltaMinutes > 0 {
		over := min(t.DeltaMinutes, t.WorkedMinutes)
		m["overtime"] = over
		m["regular"] -= over
	}
	m["night"], m["sunday"], m["holiday"] = t.NightMinutes, t.SundayMinutes, t.HolidayMinutes
	for _, d := range days {
		switch d.AbsenceCode {
		case "":
		case "URL":
			m["vacation"] += d.CreditMinutes
		case "KRK", "KKK":
			m["sick"] += d.CreditMinutes
		default:
			m["other_absence"] += d.CreditMinutes
		}
	}
	var out []payLine
	for _, k := range WageKinds {
		if m[k] > 0 {
			out = append(out, payLine{e, k, m[k]})
		}
	}
	return out
}

// CreatePayrollExport builds the wage type CSV for all locked closings of a month (HR).
func (s *Service) CreatePayrollExport(ctx context.Context, a Actor, in MonthInput) (store.InsertPayrollExportRow, error) {
	if err := a.Require(RoleHR); err != nil {
		return store.InsertPayrollExportRow{}, err
	}
	if err := validMonth(in.Year, in.Month); err != nil {
		return store.InsertPayrollExportRow{}, err
	}
	from, to := accounts.MonthRange(in.Year, in.Month)
	var out store.InsertPayrollExportRow
	err := s.tx(ctx, a, func(q *store.Queries) error {
		closings, err := q.ListClosings(ctx, store.ListClosingsParams{Year: int16(in.Year), Month: int16(in.Month), MonthStart: from, MonthEnd: to})
		if err != nil {
			return err
		}
		var ids []uuid.UUID
		for _, c := range closings {
			if c.Status == "locked" {
				ids = append(ids, c.EmployeeID)
			}
		}
		if len(ids) == 0 {
			return apperr.Unprocessable("payroll.nothing_locked", "Für diesen Monat ist noch kein Monatsabschluss gesperrt.")
		}
		wts, err := q.ListWageTypes(ctx)
		if err != nil {
			return err
		}
		code := map[string]store.WageType{}
		for _, w := range wts {
			code[w.Kind] = w
		}
		for _, k := range WageKinds {
			if _, ok := code[k]; !ok {
				return apperr.Unprocessable("payroll.wage_types_missing", "Bitte zuerst allen Kategorien eine Lohnart zuordnen.")
			}
		}
		d, err := loadCalc(ctx, q, a.TenantID, ids, from, to)
		if err != nil {
			return err
		}
		var lines []payLine
		for _, id := range ids {
			e, err := q.GetEmployee(ctx, id)
			if err != nil {
				return err
			}
			lines = append(lines, payLines(e, d.days(e, from, to, s.Now()))...)
		}
		period := fmt.Sprintf("%02d/%d", in.Month, in.Year)
		var buf bytes.Buffer
		buf.WriteString("\ufeff")
		w := csv.NewWriter(&buf)
		w.Comma = ';'
		w.UseCRLF = true
		_ = w.Write([]string{"Personalnummer", "Nachname", "Vorname", "Lohnart", "Bezeichnung", "Stunden", "Abrechnungsmonat"})
		for _, l := range lines {
			wt := code[l.kind]
			_ = w.Write([]string{csvSafe(l.emp.PersonnelNo), csvSafe(l.emp.LastName), csvSafe(l.emp.FirstName), csvSafe(wt.Code), csvSafe(wt.Name), deHours(l.minutes), period})
		}
		w.Flush()
		sum := sha256.Sum256(buf.Bytes())
		out, err = q.InsertPayrollExport(ctx, store.InsertPayrollExportParams{TenantID: a.TenantID, Year: int16(in.Year), Month: int16(in.Month), CreatedBy: nullUUID(a.UserID),
			LineCount: int32(len(lines)), EmployeeCount: int32(len(ids)), Sha256: hex.EncodeToString(sum[:]), Csv: buf.String()})
		if err != nil {
			return err
		}
		for _, l := range lines {
			if err := q.InsertPayrollLine(ctx, store.InsertPayrollLineParams{TenantID: a.TenantID, ExportID: out.ID, EmployeeID: l.emp.ID, PersonnelNo: l.emp.PersonnelNo,
				WageTypeCode: code[l.kind].Code, QuantityHours: float64(l.minutes) / 60}); err != nil {
				return err
			}
		}
		if err := audit(ctx, q, a, "payroll.exported", "payroll_export", out.ID, map[string]any{"period": period, "employees": len(ids), "lines": len(lines)}); err != nil {
			return err
		}
		users, err := q.UserIDsByRoles(ctx, []string{RolePayroll})
		if err != nil {
			return err
		}
		for _, u := range users {
			if err := notify(ctx, q, a.TenantID, u, "payroll.ready", "Lohnexport bereit", "Der Lohnexport "+period+" steht zum Download bereit.", "/lohnexport"); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

// PayrollDetail is an export with its lines.
type PayrollDetail struct {
	Export store.ListPayrollExportsRow `json:"export"`
	Lines  []store.ListPayrollLinesRow `json:"lines"`
}

// GetPayrollExport returns an export with its lines.
func (s *Service) GetPayrollExport(ctx context.Context, a Actor, id uuid.UUID) (PayrollDetail, error) {
	if err := a.Require(RoleHR, RolePayroll); err != nil {
		return PayrollDetail{}, err
	}
	var out PayrollDetail
	err := s.tx(ctx, a, func(q *store.Queries) error {
		e, err := q.GetPayrollExport(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Export")
		}
		out.Export = store.ListPayrollExportsRow{ID: e.ID, TenantID: e.TenantID, Year: e.Year, Month: e.Month, CreatedBy: e.CreatedBy, LineCount: e.LineCount,
			EmployeeCount: e.EmployeeCount, Sha256: e.Sha256, DownloadedCount: e.DownloadedCount, CreatedAt: e.CreatedAt}
		out.Lines, err = q.ListPayrollLines(ctx, id)
		return err
	})
	return out, err
}

// DownloadPayrollExport returns the CSV file and counts the download.
// Counting is skipped for read-only demo sessions.
func (s *Service) DownloadPayrollExport(ctx context.Context, a Actor, id uuid.UUID) (name, body string, err error) {
	if err := a.Require(RoleHR, RolePayroll); err != nil {
		return "", "", err
	}
	err = s.tx(ctx, a, func(q *store.Queries) error {
		e, err := q.GetPayrollExport(ctx, id)
		if err != nil {
			return apperr.NotFound("Der Export")
		}
		name, body = fmt.Sprintf("lohnexport-%d-%02d.csv", e.Year, e.Month), e.Csv
		if a.Demo && s.Cfg.DemoMode {
			return nil
		}
		if err := q.CountDownload(ctx, id); err != nil {
			return err
		}
		return audit(ctx, q, a, "payroll.downloaded", "payroll_export", id, nil)
	})
	return name, body, err
}
