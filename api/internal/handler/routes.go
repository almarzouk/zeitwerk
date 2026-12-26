package handler

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/httpx"
	"github.com/almarzouk/zeitwerk/api/internal/service"
	"github.com/almarzouk/zeitwerk/api/internal/store"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

const (
	emp   = service.RoleEmployee
	lead  = service.RoleTeamLead
	hr    = service.RoleHR
	admin = service.RoleAdmin
	pay   = service.RolePayroll
)

// Empty is an empty JSON object response.
type Empty struct{}

// Count reports how many records an action touched.
type Count struct {
	Count int `json:"count"`
}

// Token carries a generated secret that is shown once.
type Token struct {
	Token string `json:"token"`
}

// raw marks a route as returning a non-JSON body handled by fn.
func raw(contentType string, fn http.HandlerFunc) endpoint {
	return endpoint{status: http.StatusOK, raw: contentType, fn: fn}
}

func plain(fn http.HandlerFunc) endpoint { return endpoint{status: http.StatusOK, fn: fn} }

func today() types.Date { return types.DateOf(timeNow()) }

// withID adapts a function that takes the {id} path parameter.
func withID[O any](fn func(r *http.Request, a service.Actor, id uuid.UUID) (O, error)) func(*http.Request, service.Actor) (O, error) {
	return func(r *http.Request, a service.Actor) (O, error) {
		id, err := pid(r)
		if err != nil {
			var zero O
			return zero, err
		}
		return fn(r, a, id)
	}
}

func withIDBody[I, O any](fn func(r *http.Request, a service.Actor, id uuid.UUID, in I) (O, error)) func(*http.Request, service.Actor, I) (O, error) {
	return func(r *http.Request, a service.Actor, in I) (O, error) {
		id, err := pid(r)
		if err != nil {
			var zero O
			return zero, err
		}
		return fn(r, a, id, in)
	}
}

func withIDNoContent(fn func(r *http.Request, a service.Actor, id uuid.UUID) error) func(*http.Request, service.Actor) error {
	return func(r *http.Request, a service.Actor) error {
		id, err := pid(r)
		if err != nil {
			return err
		}
		return fn(r, a, id)
	}
}

func monthQuery(r *http.Request) (int, int, error) {
	q := httpx.NewQ(r)
	t := today()
	y := q.Int("year", t.Year(), 2000, 2100)
	m := q.Int("month", int(t.Month()), 1, 12)
	return y, m, q.Err()
}

func rangeQuery(r *http.Request, defDays int) (service.RangeInput, error) {
	q := httpx.NewQ(r)
	t := today()
	in := service.RangeInput{From: q.Date("from", t.AddDays(-defDays)), To: q.Date("to", t)}
	return in, q.Err()
}

// Routes returns the full API table.
func (h *Handler) Routes() []Route {
	s := h.S
	t := &table{}

	// ------------------------------------------------------------ auth & profile
	t.add("POST", "/auth/login", "Auth", "Anmelden (setzt httpOnly-Cookies)", endpoint{in: typeOf[service.LoginInput](), out: typeOf[SessionInfoOut](), status: 200, fn: h.login}, public)
	t.add("POST", "/auth/refresh", "Auth", "Sitzung verlängern (Refresh-Token-Rotation)", endpoint{out: typeOf[SessionInfoOut](), status: 200, fn: h.refresh}, public)
	t.add("POST", "/auth/logout", "Auth", "Abmelden", endpoint{status: 204, fn: h.logout}, public)
	t.add("POST", "/auth/switch", "Auth", "Mandant wechseln", endpoint{in: typeOf[SwitchInput](), out: typeOf[SessionInfoOut](), status: 200, fn: h.switchTenant}, demoOK)
	t.add("GET", "/auth/demo-accounts", "Auth", "Demo-Zugänge für die Anmeldeseite", plainList(s.DemoAccounts), public)
	t.add("GET", "/me", "Profil", "Eigenes Profil, Rolle und Mandanten", get(func(r *http.Request, a service.Actor) (service.Me, error) { return s.GetMe(r.Context(), a) }), anyScope)
	t.add("PATCH", "/me", "Profil", "Profil ändern", body(200, func(r *http.Request, a service.Actor, in service.ProfileInput) (store.User, error) {
		return s.UpdateProfile(r.Context(), a, in)
	}), anyScope)
	t.add("POST", "/me/password", "Profil", "Passwort ändern", bodyNoContent(func(r *http.Request, a service.Actor, in service.PasswordInput) error {
		return s.ChangePassword(r.Context(), a, in)
	}), anyScope)
	t.add("GET", "/me/sessions", "Profil", "Aktive Sitzungen", get(func(r *http.Request, a service.Actor) ([]service.SessionInfo, error) {
		return s.ListSessions(r.Context(), a)
	}), anyScope)
	t.add("DELETE", "/me/sessions/{id}", "Profil", "Sitzung beenden", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.RevokeSession(r.Context(), a, id)
	})), anyScope)
	t.add("GET", "/me/badge", "Profil", "Eigener Terminal-Ausweis (QR-Code-Inhalt)", get(func(r *http.Request, a service.Actor) (Token, error) {
		b, err := s.MyBadge(r.Context(), a)
		return Token{b}, err
	}))
	t.add("POST", "/me/pin", "Profil", "Eigene Terminal-PIN setzen", bodyNoContent(func(r *http.Request, a service.Actor, in service.PinInput) error {
		self, err := a.Self()
		if err != nil {
			return err
		}
		return s.SetTerminalPin(r.Context(), a, self, in)
	}))
	t.add("GET", "/me/ical-token", "Profil", "Signierter Link für den Schichtkalender", get(func(r *http.Request, a service.Actor) (Token, error) {
		tok, err := s.ICalToken(a)
		return Token{tok}, err
	}))
	t.add("GET", "/me/data-export", "Datenschutz", "Eigene Daten herunterladen (Art. 15 DSGVO)", raw("application/json", h.downloadPersonalData))
	t.add("GET", "/ical/{token}", "Schichten", "Schichtkalender als iCal (öffentlich, signiert)", raw("text/calendar", h.icalFeed), public)
	t.add("GET", "/dashboard", "Übersicht", "Startseite je Rolle", get(func(r *http.Request, a service.Actor) (service.Dashboard, error) {
		return s.GetDashboard(r.Context(), a)
	}))
	t.add("GET", "/notifications", "Übersicht", "Benachrichtigungen", get(func(r *http.Request, a service.Actor) (service.NotificationList, error) {
		return s.ListNotifications(r.Context(), a)
	}))
	t.add("POST", "/notifications/{id}/read", "Übersicht", "Benachrichtigung gelesen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.MarkNotificationRead(r.Context(), a, id)
	})), demoOK)
	t.add("POST", "/notifications/read-all", "Übersicht", "Alle Benachrichtigungen gelesen", noContent(func(r *http.Request, a service.Actor) error {
		return s.MarkNotificationRead(r.Context(), a, uuid.Nil)
	}), demoOK)

	// ------------------------------------------------------------ time
	for _, k := range []struct{ path, kind, summary string }{
		{"/time/clock-in", service.StampIn, "Kommen"}, {"/time/clock-out", service.StampOut, "Gehen"},
		{"/time/break-start", service.StampBreakStart, "Pause beginnen"}, {"/time/break-end", service.StampBreakEnd, "Pause beenden"},
	} {
		k := k
		t.add("POST", k.path, "Zeiterfassung", k.summary, body(200, func(r *http.Request, a service.Actor, in service.StampInput) (service.StampResult, error) {
			src := "web"
			if r.Header.Get("X-ZeitWerk-Client") == "mobile" {
				src = "mobile"
			}
			return s.ClockAction(r.Context(), a, k.kind, src, in)
		}), roles(emp))
	}
	t.add("POST", "/time/sync", "Zeiterfassung", "Offline-Buchungen übertragen", body(200, func(r *http.Request, a service.Actor, in service.SyncInput) ([]service.SyncResult, error) {
		return s.SyncOffline(r.Context(), a, in)
	}))
	t.add("GET", "/time/today", "Zeiterfassung", "Status heute und diese Woche", get(func(r *http.Request, a service.Actor) (service.TodayStatus, error) { return s.Today(r.Context(), a) }))
	t.add("GET", "/time/days", "Zeiterfassung", "Tagesübersicht für einen Zeitraum", get(func(r *http.Request, a service.Actor) ([]service.DaySummary, error) {
		q := httpx.NewQ(r)
		td := today()
		in := service.DaysInput{EmployeeID: q.UUID("employeeId"), From: q.Date("from", td.AddDays(-13)), To: q.Date("to", td)}
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.Days(r.Context(), a, in)
	}), query("employeeId:uuid", "from:date", "to:date"))
	t.add("GET", "/time/entries/{id}", "Zeiterfassung", "Buchung mit Änderungsverlauf", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.EntryDetail, error) {
		return s.GetEntry(r.Context(), a, id)
	})))
	t.add("GET", "/time/month", "Monatsabschluss", "Monatsübersicht", get(func(r *http.Request, a service.Actor) (service.MonthView, error) {
		y, m, err := monthQuery(r)
		if err != nil {
			return service.MonthView{}, err
		}
		return s.GetMonth(r.Context(), a, httpx.NewQ(r).UUID("employeeId"), y, m)
	}), query("employeeId:uuid", "year:integer", "month:integer"))
	t.add("POST", "/time/month/confirm", "Monatsabschluss", "Monat bestätigen (Mitarbeiter)", body(200, func(r *http.Request, a service.Actor, in service.MonthInput) (store.MonthClosing, error) {
		return s.ConfirmMonth(r.Context(), a, in)
	}))
	t.add("GET", "/team/presence", "Team", "Wer ist da", get(func(r *http.Request, a service.Actor) ([]store.ListPresenceRow, error) {
		return s.Presence(r.Context(), a, httpx.NewQ(r).UUID("locationId"))
	}), roles(lead, hr), query("locationId:uuid"))

	// corrections & violations
	t.add("GET", "/corrections", "Korrekturen", "Korrekturanträge", get(func(r *http.Request, a service.Actor) ([]store.ListCorrectionsRow, error) {
		q := httpx.NewQ(r)
		p := q.Paging()
		return s.ListCorrections(r.Context(), a, service.CorrectionFilter{Status: q.Str("status"), EmployeeID: q.UUID("employeeId"), Limit: p.Limit, Offset: p.Offset})
	}), query("status", "employeeId:uuid", "page:integer", "pageSize:integer"))
	t.add("POST", "/corrections", "Korrekturen", "Korrektur beantragen", body(201, func(r *http.Request, a service.Actor, in service.CorrectionInput) (store.TimeCorrection, error) {
		return s.CreateCorrection(r.Context(), a, in)
	}))
	t.add("GET", "/corrections/{id}", "Korrekturen", "Korrekturantrag", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.TimeCorrection, error) {
		return s.GetCorrection(r.Context(), a, id)
	})))
	t.add("POST", "/corrections/{id}/approve", "Korrekturen", "Korrektur genehmigen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.DecisionInput) (store.TimeCorrection, error) {
		return s.ApproveCorrection(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("POST", "/corrections/{id}/reject", "Korrekturen", "Korrektur ablehnen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.DecisionInput) (store.TimeCorrection, error) {
		return s.RejectCorrection(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("POST", "/corrections/{id}/withdraw", "Korrekturen", "Antrag zurückziehen", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.TimeCorrection, error) {
		return s.WithdrawCorrection(r.Context(), a, id)
	})))
	t.add("GET", "/violations", "Arbeitszeitgesetz", "Hinweise und Verstöße", get(func(r *http.Request, a service.Actor) ([]store.ListViolationsRow, error) {
		q := httpx.NewQ(r)
		td := today()
		f := service.ViolationFilter{From: q.Date("from", td.AddDays(-30)), To: q.Date("to", td), EmployeeID: q.UUID("employeeId"), OpenOnly: q.Bool("openOnly")}
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.ListViolations(r.Context(), a, f)
	}), query("from:date", "to:date", "employeeId:uuid", "openOnly:boolean"))
	t.add("POST", "/violations/{id}/acknowledge", "Arbeitszeitgesetz", "Verstoß zur Kenntnis nehmen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.DecisionInput) (store.RuleViolation, error) {
		return s.AcknowledgeViolation(r.Context(), a, id, in)
	})), roles(lead, hr))

	// accounts & closings
	t.add("GET", "/accounts", "Zeitkonten", "Zeitkonten im Überblick", get(func(r *http.Request, a service.Actor) ([]store.ListAccountsRow, error) {
		return s.ListAccounts(r.Context(), a)
	}), roles(lead, hr))
	t.add("GET", "/accounts/{id}", "Zeitkonten", "Zeitkonto eines Mitarbeiters (id = Mitarbeiter)", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.AccountDetail, error) {
		return s.GetAccount(r.Context(), a, id)
	})))
	t.add("POST", "/accounts/{id}/bookings", "Zeitkonten", "Manuelle Buchung (Personal)", body(201, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.BookingInput) (store.TimeAccountBooking, error) {
		return s.AddBooking(r.Context(), a, id, in)
	})), roles(hr))
	t.add("POST", "/accounts/recalculate", "Zeitkonten", "Monat neu berechnen", body(200, func(r *http.Request, a service.Actor, in service.RecalculateInput) (Count, error) {
		n, err := s.Recalculate(r.Context(), a, in)
		return Count{n}, err
	}), roles(hr))
	t.add("GET", "/closings", "Monatsabschluss", "Abschlussstatus aller Mitarbeiter", get(func(r *http.Request, a service.Actor) ([]store.ListClosingsRow, error) {
		y, m, err := monthQuery(r)
		if err != nil {
			return nil, err
		}
		return s.ListClosings(r.Context(), a, y, m)
	}), roles(lead, hr), query("year:integer", "month:integer"))
	t.add("GET", "/closings/{id}", "Monatsabschluss", "Abschluss im Detail", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.MonthView, error) {
		return s.GetClosing(r.Context(), a, id)
	})), roles(lead, hr))
	t.add("POST", "/closings/{id}/approve", "Monatsabschluss", "Abschluss freigeben (Teamleitung)", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.MonthClosing, error) {
		return s.ApproveClosing(r.Context(), a, id)
	})), roles(lead, hr))
	t.add("POST", "/closings/{id}/lock", "Monatsabschluss", "Abschluss sperren (Personal)", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.MonthClosing, error) {
		return s.LockClosing(r.Context(), a, id)
	})), roles(hr))
	t.add("POST", "/closings/{id}/reopen", "Monatsabschluss", "Abschluss wieder öffnen (Personal)", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.MonthClosing, error) {
		return s.ReopenClosing(r.Context(), a, id)
	})), roles(hr))
	t.add("POST", "/closings/lock-all", "Monatsabschluss", "Alle freigegebenen Abschlüsse sperren", body(200, func(r *http.Request, a service.Actor, in service.MonthInput) (Count, error) {
		n, err := s.LockAll(r.Context(), a, in)
		return Count{n}, err
	}), roles(hr))

	// ------------------------------------------------------------ absences
	t.add("GET", "/absence-types", "Abwesenheiten", "Abwesenheitsarten", get(func(r *http.Request, a service.Actor) ([]store.AbsenceType, error) {
		return s.ListAbsenceTypes(r.Context(), a)
	}))
	t.add("POST", "/absence-types", "Abwesenheiten", "Abwesenheitsart anlegen", body(201, func(r *http.Request, a service.Actor, in service.AbsenceTypeInput) (store.AbsenceType, error) {
		return s.SaveAbsenceType(r.Context(), a, uuid.Nil, in)
	}), roles(admin))
	t.add("PUT", "/absence-types/{id}", "Abwesenheiten", "Abwesenheitsart ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.AbsenceTypeInput) (store.AbsenceType, error) {
		return s.SaveAbsenceType(r.Context(), a, id, in)
	})), roles(admin))
	t.add("GET", "/absences", "Abwesenheiten", "Abwesenheiten", get(func(r *http.Request, a service.Actor) ([]store.ListAbsencesRow, error) {
		q := httpx.NewQ(r)
		td := today()
		f := service.AbsenceFilter{From: q.Date("from", td.AddDays(-90)), To: q.Date("to", td.AddDays(365)), EmployeeID: q.UUID("employeeId"), Status: q.Str("status"), TeamID: q.UUID("teamId")}
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.ListAbsences(r.Context(), a, f)
	}), query("from:date", "to:date", "employeeId:uuid", "status", "teamId:uuid"))
	t.add("POST", "/absences/preview", "Abwesenheiten", "Arbeitstage und Resturlaub vorab berechnen", body(200, func(r *http.Request, a service.Actor, in service.AbsenceInput) (service.AbsencePreview, error) {
		return s.PreviewAbsence(r.Context(), a, in)
	}), demoOK)
	t.add("POST", "/absences", "Abwesenheiten", "Abwesenheit beantragen", body(201, func(r *http.Request, a service.Actor, in service.AbsenceInput) (store.Absence, error) {
		return s.CreateAbsence(r.Context(), a, in)
	}))
	t.add("GET", "/absences/calendar", "Abwesenheiten", "Teamkalender", get(func(r *http.Request, a service.Actor) ([]service.CalendarEntry, error) {
		q := httpx.NewQ(r)
		td := today()
		from, to := q.Date("from", td.AddDays(-7)), q.Date("to", td.AddDays(56))
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.TeamCalendar(r.Context(), a, from, to)
	}), query("from:date", "to:date"))
	t.add("GET", "/absences/{id}", "Abwesenheiten", "Abwesenheit mit Verlauf", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.AbsenceDetail, error) {
		return s.GetAbsence(r.Context(), a, id)
	})))
	t.add("POST", "/absences/{id}/approve", "Abwesenheiten", "Genehmigen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.DecisionInput) (store.Absence, error) {
		return s.ApproveAbsence(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("POST", "/absences/{id}/reject", "Abwesenheiten", "Ablehnen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.DecisionInput) (store.Absence, error) {
		return s.RejectAbsence(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("POST", "/absences/{id}/cancel", "Abwesenheiten", "Stornieren", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.DecisionInput) (store.Absence, error) {
		return s.CancelAbsence(r.Context(), a, id, in)
	})))
	t.add("GET", "/entitlements", "Abwesenheiten", "Urlaubsansprüche", get(func(r *http.Request, a service.Actor) ([]service.EntitlementView, error) {
		q := httpx.NewQ(r)
		y := q.Int("year", today().Year(), 2000, 2100)
		e := q.UUID("employeeId")
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.ListEntitlements(r.Context(), a, y, e)
	}), query("year:integer", "employeeId:uuid"))
	t.add("PUT", "/entitlements/{id}", "Abwesenheiten", "Urlaubsanspruch setzen (id = Mitarbeiter)", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.EntitlementInput) (store.AbsenceEntitlement, error) {
		q := httpx.NewQ(r)
		y := q.Int("year", today().Year(), 2000, 2100)
		if err := q.Err(); err != nil {
			return store.AbsenceEntitlement{}, err
		}
		return s.SetEntitlement(r.Context(), a, id, y, in)
	})), roles(hr), query("year:integer"))

	// ------------------------------------------------------------ shifts
	t.add("GET", "/shift-templates", "Schichten", "Schichtvorlagen", get(func(r *http.Request, a service.Actor) ([]store.ShiftTemplate, error) {
		return s.ListTemplates(r.Context(), a, httpx.NewQ(r).UUID("locationId"))
	}), query("locationId:uuid"))
	t.add("POST", "/shift-templates", "Schichten", "Vorlage anlegen", body(201, func(r *http.Request, a service.Actor, in service.TemplateInput) (store.ShiftTemplate, error) {
		return s.SaveTemplate(r.Context(), a, uuid.Nil, in)
	}), roles(lead, hr))
	t.add("PUT", "/shift-templates/{id}", "Schichten", "Vorlage ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.TemplateInput) (store.ShiftTemplate, error) {
		return s.SaveTemplate(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("GET", "/shift-requirements", "Schichten", "Besetzungsbedarf eines Standorts", get(func(r *http.Request, a service.Actor) ([]store.ListShiftRequirementsRow, error) {
		q := httpx.NewQ(r)
		loc := q.UUID("locationId")
		return s.ListRequirements(r.Context(), a, loc.UUID)
	}), query("locationId:uuid"))
	t.add("POST", "/shift-requirements", "Schichten", "Bedarf anlegen", body(201, func(r *http.Request, a service.Actor, in service.RequirementInput) (store.ShiftRequirement, error) {
		return s.CreateRequirement(r.Context(), a, in)
	}), roles(lead, hr))
	t.add("DELETE", "/shift-requirements/{id}", "Schichten", "Bedarf löschen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.DeleteRequirement(r.Context(), a, id)
	})), roles(lead, hr))
	t.add("GET", "/shift-plans", "Schichten", "Wochenpläne", get(func(r *http.Request, a service.Actor) ([]store.ListShiftPlansRow, error) {
		q := httpx.NewQ(r)
		td := today()
		from, to := q.Date("from", td.AddDays(-35)), q.Date("to", td.AddDays(35))
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.ListPlans(r.Context(), a, q.UUID("locationId"), from, to)
	}), roles(lead, hr), query("locationId:uuid", "from:date", "to:date"))
	t.add("POST", "/shift-plans", "Schichten", "Wochenplan anlegen", body(201, func(r *http.Request, a service.Actor, in service.PlanInput) (store.ShiftPlan, error) {
		return s.CreatePlan(r.Context(), a, in)
	}), roles(lead, hr))
	t.add("GET", "/shift-plans/{id}", "Schichten", "Wochenplan mit Schichten und Prüfung", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.PlanDetail, error) {
		return s.GetPlan(r.Context(), a, id)
	})), roles(lead, hr))
	t.add("GET", "/shift-plans/{id}/validate", "Schichten", "Plan prüfen (ArbZG, Qualifikation, Abwesenheit)", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) ([]service.PlanIssue, error) {
		return s.ValidatePlan(r.Context(), a, id)
	})), roles(lead, hr))
	t.add("POST", "/shift-plans/{id}/publish", "Schichten", "Plan veröffentlichen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.PublishInput) (store.ShiftPlan, error) {
		return s.PublishPlan(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("POST", "/shift-plans/{id}/reopen", "Schichten", "Plan wieder bearbeiten", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.ShiftPlan, error) {
		return s.ReopenPlan(r.Context(), a, id)
	})), roles(lead, hr))
	t.add("POST", "/shift-plans/{id}/shifts", "Schichten", "Schicht hinzufügen", body(201, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.ShiftInput) (store.Shift, error) {
		return s.AddShift(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("PUT", "/shifts/{id}", "Schichten", "Schicht ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.ShiftInput) (store.Shift, error) {
		return s.UpdateShift(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("DELETE", "/shifts/{id}", "Schichten", "Schicht löschen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.DeleteShift(r.Context(), a, id)
	})), roles(lead, hr))
	t.add("POST", "/shifts/{id}/assignments", "Schichten", "Mitarbeiter einplanen", bodyNoContent(func(r *http.Request, a service.Actor, in service.AssignInput) error {
		id, err := pid(r)
		if err != nil {
			return err
		}
		return s.AssignShift(r.Context(), a, id, in)
	}), roles(lead, hr))
	t.add("DELETE", "/assignments/{id}", "Schichten", "Einplanung entfernen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.Unassign(r.Context(), a, id)
	})), roles(lead, hr))
	t.add("GET", "/my/shifts", "Schichten", "Meine Schichten", get(func(r *http.Request, a service.Actor) ([]store.ListMyShiftsRow, error) {
		q := httpx.NewQ(r)
		td := today()
		from, to := q.Date("from", td.AddDays(-7)), q.Date("to", td.AddDays(28))
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.MyShifts(r.Context(), a, from, to)
	}), roles(emp), query("from:date", "to:date"))
	t.add("GET", "/my/open-shifts", "Schichten", "Offene Schichten zum Übernehmen", get(func(r *http.Request, a service.Actor) ([]store.ListOpenShiftsRow, error) {
		return s.OpenShifts(r.Context(), a)
	}), roles(emp))
	t.add("GET", "/my/colleagues", "Schichten", "Kollegen im eigenen Team (nur Namen)", get(func(r *http.Request, a service.Actor) ([]service.Colleague, error) {
		return s.Colleagues(r.Context(), a)
	}), roles(emp))
	t.add("POST", "/shifts/{id}/claim", "Schichten", "Offene Schicht übernehmen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.ClaimShift(r.Context(), a, id)
	})), roles(emp))
	t.add("GET", "/swaps", "Schichten", "Tauschanfragen", get(func(r *http.Request, a service.Actor) ([]store.ListSwapsRow, error) {
		return s.ListSwaps(r.Context(), a)
	}))
	t.add("POST", "/swaps", "Schichten", "Tausch anfragen", body(201, func(r *http.Request, a service.Actor, in service.SwapInput) (store.ShiftSwapRequest, error) {
		return s.CreateSwap(r.Context(), a, in)
	}))
	t.add("POST", "/swaps/{id}/accept", "Schichten", "Tausch annehmen (Kollege)", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.ShiftSwapRequest, error) {
		return s.AcceptSwap(r.Context(), a, id)
	})))
	t.add("POST", "/swaps/{id}/approve", "Schichten", "Tausch genehmigen", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.ShiftSwapRequest, error) {
		return s.DecideSwap(r.Context(), a, id, true)
	})), roles(lead, hr))
	t.add("POST", "/swaps/{id}/reject", "Schichten", "Tausch ablehnen", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.ShiftSwapRequest, error) {
		return s.DecideSwap(r.Context(), a, id, false)
	})))
	t.add("GET", "/availability", "Schichten", "Verfügbarkeit", get(func(r *http.Request, a service.Actor) ([]store.Availability, error) {
		return s.GetAvailability(r.Context(), a, httpx.NewQ(r).UUID("employeeId"))
	}), query("employeeId:uuid"))
	t.add("PUT", "/availability", "Schichten", "Eigene Verfügbarkeit setzen", body(200, func(r *http.Request, a service.Actor, in service.AvailabilityInput) ([]store.Availability, error) {
		return s.SetAvailability(r.Context(), a, in)
	}), roles(emp))

	// ------------------------------------------------------------ projects
	t.add("GET", "/customers", "Projekte", "Kunden", get(func(r *http.Request, a service.Actor) ([]store.ListCustomersRow, error) {
		return s.ListCustomers(r.Context(), a)
	}), roles(lead, hr))
	t.add("POST", "/customers", "Projekte", "Kunde anlegen", body(201, func(r *http.Request, a service.Actor, in service.CustomerInput) (store.Customer, error) {
		return s.SaveCustomer(r.Context(), a, uuid.Nil, in)
	}), roles(lead, hr))
	t.add("PUT", "/customers/{id}", "Projekte", "Kunde ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.CustomerInput) (store.Customer, error) {
		return s.SaveCustomer(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("GET", "/projects", "Projekte", "Projekte", get(func(r *http.Request, a service.Actor) ([]store.ListProjectsRow, error) {
		return s.ListProjects(r.Context(), a, httpx.NewQ(r).Bool("activeOnly"))
	}), query("activeOnly:boolean"))
	t.add("POST", "/projects", "Projekte", "Projekt anlegen", body(201, func(r *http.Request, a service.Actor, in service.ProjectInput) (store.Project, error) {
		return s.SaveProject(r.Context(), a, uuid.Nil, in)
	}), roles(lead, hr))
	t.add("GET", "/projects/{id}", "Projekte", "Projekt mit Aufgaben und Auswertung", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.ProjectDetail, error) {
		return s.GetProject(r.Context(), a, id)
	})))
	t.add("PUT", "/projects/{id}", "Projekte", "Projekt ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.ProjectInput) (store.Project, error) {
		return s.SaveProject(r.Context(), a, id, in)
	})), roles(lead, hr))
	t.add("POST", "/projects/{id}/tasks", "Projekte", "Aufgabe anlegen", body(201, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.TaskInput) (store.ProjectTask, error) {
		return s.SaveTask(r.Context(), a, id, uuid.Nil, in)
	})), roles(lead, hr))
	t.add("PUT", "/projects/{id}/tasks/{taskId}", "Projekte", "Aufgabe ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.TaskInput) (store.ProjectTask, error) {
		task, err := httpx.PathUUID(r, "taskId")
		if err != nil {
			return store.ProjectTask{}, err
		}
		return s.SaveTask(r.Context(), a, id, task, in)
	})), roles(lead, hr))
	t.add("GET", "/project-bookings", "Projekte", "Projektzeiten", get(func(r *http.Request, a service.Actor) ([]store.ListProjectBookingsRow, error) {
		q := httpx.NewQ(r)
		td := today()
		f := service.BookingFilter{From: q.Date("from", td.AddDays(-30)), To: q.Date("to", td), EmployeeID: q.UUID("employeeId"), ProjectID: q.UUID("projectId")}
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.ListProjectBookings(r.Context(), a, f)
	}), query("from:date", "to:date", "employeeId:uuid", "projectId:uuid"))
	t.add("POST", "/project-bookings", "Projekte", "Projektzeit buchen", body(201, func(r *http.Request, a service.Actor, in service.ProjectBookingInput) (store.ProjectTimeBooking, error) {
		return s.CreateProjectBooking(r.Context(), a, in)
	}), roles(emp))
	t.add("DELETE", "/project-bookings/{id}", "Projekte", "Projektzeit löschen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.DeleteProjectBooking(r.Context(), a, id)
	})))

	// ------------------------------------------------------------ reports & payroll
	t.add("GET", "/reports/attendance", "Auswertungen", "Soll/Ist je Mitarbeiter", get(func(r *http.Request, a service.Actor) ([]service.AttendanceRow, error) {
		in, err := rangeQuery(r, 30)
		if err != nil {
			return nil, err
		}
		return s.ReportAttendance(r.Context(), a, in)
	}), roles(lead, hr), query("from:date", "to:date"))
	t.add("GET", "/reports/week", "Auswertungen", "Arbeit und Ruhezeiten einer Woche je Mitarbeiter", get(func(r *http.Request, a service.Actor) (service.WeekReport, error) {
		q := httpx.NewQ(r)
		day, f := q.Date("from", today()), service.ReportFilter{TeamID: q.UUID("teamId"), LocationID: q.UUID("locationId")}
		if err := q.Err(); err != nil {
			return service.WeekReport{}, err
		}
		return s.ReportWeek(r.Context(), a, day, f)
	}), roles(lead, hr), query("from:date", "teamId:uuid", "locationId:uuid"))
	t.add("GET", "/reports/daily", "Auswertungen", "Soll, Ist und Abwesenheit je Tag", get(func(r *http.Request, a service.Actor) ([]service.DailyRow, error) {
		in, err := rangeQuery(r, 30)
		if err != nil {
			return nil, err
		}
		q := httpx.NewQ(r)
		f := service.ReportFilter{TeamID: q.UUID("teamId"), LocationID: q.UUID("locationId")}
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.ReportDaily(r.Context(), a, in, f)
	}), roles(lead, hr), query("from:date", "to:date", "teamId:uuid", "locationId:uuid"))
	t.add("GET", "/reports/absence-rates", "Auswertungen", "Fehlzeitenquote je Team", get(func(r *http.Request, a service.Actor) ([]service.AbsenceRateRow, error) {
		in, err := rangeQuery(r, 90)
		if err != nil {
			return nil, err
		}
		return s.ReportAbsenceRates(r.Context(), a, in)
	}), roles(lead, hr), query("from:date", "to:date"))
	t.add("GET", "/reports/project-hours", "Auswertungen", "Projektstunden", get(func(r *http.Request, a service.Actor) ([]store.ReportProjectHoursRow, error) {
		in, err := rangeQuery(r, 90)
		if err != nil {
			return nil, err
		}
		return s.ReportProjectHours(r.Context(), a, in)
	}), roles(lead, hr), query("from:date", "to:date"))
	t.add("GET", "/reports/violations", "Auswertungen", "ArbZG-Auswertung", get(func(r *http.Request, a service.Actor) (service.ViolationReport, error) {
		in, err := rangeQuery(r, 90)
		if err != nil {
			return service.ViolationReport{}, err
		}
		return s.ReportViolations(r.Context(), a, in)
	}), roles(lead, hr), query("from:date", "to:date"))
	t.add("GET", "/reports/minimum-wage", "Auswertungen", "Aufzeichnung nach § 17 MiLoG", get(func(r *http.Request, a service.Actor) ([]service.MinimumWageRow, error) {
		y, m, err := monthQuery(r)
		if err != nil {
			return nil, err
		}
		return s.ReportMinimumWage(r.Context(), a, service.MonthInput{Year: y, Month: m})
	}), roles(hr), query("year:integer", "month:integer"))
	t.add("GET", "/wage-types", "Lohn", "Lohnarten", get(func(r *http.Request, a service.Actor) ([]store.WageType, error) {
		return s.ListWageTypes(r.Context(), a)
	}), roles(hr, pay))
	t.add("PUT", "/wage-types", "Lohn", "Lohnart zuordnen", body(200, func(r *http.Request, a service.Actor, in service.WageTypeInput) (store.WageType, error) {
		return s.SaveWageType(r.Context(), a, in)
	}), roles(hr))
	t.add("GET", "/payroll/periods", "Lohn", "Abgeschlossene Monate", get(func(r *http.Request, a service.Actor) ([]store.LockedPeriodsRow, error) {
		return s.LockedPeriods(r.Context(), a)
	}), roles(hr, pay))
	t.add("GET", "/payroll/exports", "Lohn", "Lohnexporte", get(func(r *http.Request, a service.Actor) ([]store.ListPayrollExportsRow, error) {
		return s.ListPayrollExports(r.Context(), a)
	}), roles(hr, pay))
	t.add("POST", "/payroll/exports", "Lohn", "Lohnexport erzeugen", body(201, func(r *http.Request, a service.Actor, in service.MonthInput) (store.InsertPayrollExportRow, error) {
		return s.CreatePayrollExport(r.Context(), a, in)
	}), roles(hr))
	t.add("GET", "/payroll/exports/{id}", "Lohn", "Lohnexport mit Zeilen", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.PayrollDetail, error) {
		return s.GetPayrollExport(r.Context(), a, id)
	})), roles(hr, pay))
	t.add("GET", "/payroll/exports/{id}/csv", "Lohn", "CSV herunterladen", raw("text/csv", h.downloadPayroll), roles(hr, pay))

	// ------------------------------------------------------------ organisation (admin / HR)
	t.add("GET", "/tenant", "Organisation", "Firmendaten und Regeln", get(func(r *http.Request, a service.Actor) (store.Tenant, error) { return s.GetTenant(r.Context(), a) }))
	t.add("PUT", "/tenant", "Organisation", "Firmendaten ändern", body(200, func(r *http.Request, a service.Actor, in service.TenantInput) (store.Tenant, error) {
		return s.UpdateTenant(r.Context(), a, in)
	}), roles(admin))
	t.add("GET", "/roles", "Organisation", "Rollen", get(func(r *http.Request, a service.Actor) ([]store.Role, error) { return s.ListRoles(r.Context(), a) }))
	t.add("GET", "/locations", "Organisation", "Standorte", get(func(r *http.Request, a service.Actor) ([]store.ListLocationsRow, error) {
		return s.ListLocations(r.Context(), a)
	}))
	t.add("POST", "/locations", "Organisation", "Standort anlegen", body(201, func(r *http.Request, a service.Actor, in service.LocationInput) (store.Location, error) {
		return s.CreateLocation(r.Context(), a, in)
	}), roles(admin))
	t.add("GET", "/locations/{id}", "Organisation", "Standort", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (store.Location, error) {
		return s.GetLocation(r.Context(), a, id)
	})))
	t.add("PUT", "/locations/{id}", "Organisation", "Standort ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.LocationInput) (store.Location, error) {
		return s.UpdateLocation(r.Context(), a, id, in)
	})), roles(admin))
	t.add("GET", "/departments", "Organisation", "Abteilungen", get(func(r *http.Request, a service.Actor) ([]store.ListDepartmentsRow, error) {
		return s.ListDepartments(r.Context(), a)
	}))
	t.add("POST", "/departments", "Organisation", "Abteilung anlegen", body(201, func(r *http.Request, a service.Actor, in service.DepartmentInput) (store.Department, error) {
		return s.SaveDepartment(r.Context(), a, uuid.Nil, in)
	}), roles(admin))
	t.add("PUT", "/departments/{id}", "Organisation", "Abteilung ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.DepartmentInput) (store.Department, error) {
		return s.SaveDepartment(r.Context(), a, id, in)
	})), roles(admin))
	t.add("DELETE", "/departments/{id}", "Organisation", "Abteilung löschen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.DeleteDepartment(r.Context(), a, id)
	})), roles(admin))
	t.add("GET", "/teams", "Organisation", "Teams", get(func(r *http.Request, a service.Actor) ([]store.ListTeamsRow, error) {
		return s.ListTeams(r.Context(), a)
	}))
	t.add("POST", "/teams", "Organisation", "Team anlegen", body(201, func(r *http.Request, a service.Actor, in service.TeamInput) (store.Team, error) {
		return s.SaveTeam(r.Context(), a, uuid.Nil, in)
	}), roles(admin, hr))
	t.add("GET", "/teams/{id}", "Organisation", "Team mit Mitgliedern", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.TeamDetail, error) {
		return s.GetTeam(r.Context(), a, id)
	})))
	t.add("PUT", "/teams/{id}", "Organisation", "Team ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.TeamInput) (store.Team, error) {
		return s.SaveTeam(r.Context(), a, id, in)
	})), roles(admin, hr))
	t.add("DELETE", "/teams/{id}", "Organisation", "Team löschen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.DeleteTeam(r.Context(), a, id)
	})), roles(admin, hr))
	t.add("GET", "/employees", "Mitarbeiter", "Mitarbeiterliste", get(func(r *http.Request, a service.Actor) (httpx.List[store.ListEmployeesRow], error) {
		q := httpx.NewQ(r)
		p := q.Paging()
		f := service.EmployeeFilter{TeamID: q.UUID("teamId"), LocationID: q.UUID("locationId"), Q: q.Str("q"), IncludeExited: q.Bool("includeExited"), Limit: p.Limit, Offset: p.Offset}
		if err := q.Err(); err != nil {
			return httpx.List[store.ListEmployeesRow]{}, err
		}
		rows, total, err := s.ListEmployees(r.Context(), a, f)
		return httpx.List[store.ListEmployeesRow]{Items: rows, Total: int(total), Page: p.Offset/p.Limit + 1, PageSize: p.Limit}, err
	}), roles(lead, hr), query("q", "teamId:uuid", "locationId:uuid", "includeExited:boolean", "page:integer", "pageSize:integer"))
	t.add("POST", "/employees", "Mitarbeiter", "Mitarbeiter anlegen", body(201, func(r *http.Request, a service.Actor, in service.EmployeeInput) (store.Employee, error) {
		return s.CreateEmployee(r.Context(), a, in)
	}), roles(hr))
	t.add("GET", "/employees/{id}", "Mitarbeiter", "Personalakte", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.EmployeeDetail, error) {
		return s.GetEmployee(r.Context(), a, id)
	})))
	t.add("PUT", "/employees/{id}", "Mitarbeiter", "Stammdaten ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.EmployeeInput) (store.Employee, error) {
		return s.UpdateEmployee(r.Context(), a, id, in)
	})), roles(hr))
	t.add("POST", "/employees/{id}/exit", "Mitarbeiter", "Austritt erfassen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.ExitInput) (store.Employee, error) {
		return s.SetEmployeeExit(r.Context(), a, id, in)
	})), roles(hr))
	t.add("POST", "/employees/{id}/pin", "Mitarbeiter", "Terminal-PIN setzen", bodyNoContent(func(r *http.Request, a service.Actor, in service.PinInput) error {
		id, err := pid(r)
		if err != nil {
			return err
		}
		return s.SetTerminalPin(r.Context(), a, id, in)
	}), roles(hr))
	t.add("POST", "/employees/{id}/badge", "Mitarbeiter", "Ausweis neu ausstellen", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (Token, error) {
		b, err := s.RotateBadge(r.Context(), a, id)
		return Token{b}, err
	})), roles(hr))
	t.add("PUT", "/employees/{id}/qualifications", "Mitarbeiter", "Qualifikationen setzen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.QualificationsInput) ([]store.ListEmployeeQualificationsRow, error) {
		return s.SetEmployeeQualifications(r.Context(), a, id, in)
	})), roles(hr))
	t.add("GET", "/employees/{id}/contracts", "Mitarbeiter", "Verträge", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) ([]store.ListContractsRow, error) {
		return s.ListContracts(r.Context(), a, id)
	})), roles(hr))
	t.add("POST", "/employees/{id}/contracts", "Mitarbeiter", "Vertrag anlegen", body(201, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.ContractInput) (store.EmploymentContract, error) {
		return s.CreateContract(r.Context(), a, id, in)
	})), roles(hr))
	t.add("POST", "/contracts/{id}/end", "Mitarbeiter", "Vertrag beenden", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.EndContractInput) (store.EmploymentContract, error) {
		return s.EndContract(r.Context(), a, id, in)
	})), roles(hr))
	t.add("GET", "/employees/{id}/data-export", "Datenschutz", "Datenauskunft für einen Mitarbeiter", raw("application/json", h.downloadPersonalData), roles(hr))
	t.add("GET", "/work-time-models", "Organisation", "Arbeitszeitmodelle", get(func(r *http.Request, a service.Actor) ([]store.ListWorkTimeModelsRow, error) {
		return s.ListModels(r.Context(), a)
	}))
	t.add("POST", "/work-time-models", "Organisation", "Modell anlegen", body(201, func(r *http.Request, a service.Actor, in service.ModelInput) (service.ModelDetail, error) {
		return s.SaveModel(r.Context(), a, uuid.Nil, in)
	}), roles(admin, hr))
	t.add("GET", "/work-time-models/{id}", "Organisation", "Modell", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) (service.ModelDetail, error) {
		return s.GetModel(r.Context(), a, id)
	})))
	t.add("PUT", "/work-time-models/{id}", "Organisation", "Modell ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.ModelInput) (service.ModelDetail, error) {
		return s.SaveModel(r.Context(), a, id, in)
	})), roles(admin, hr))
	t.add("GET", "/qualifications", "Organisation", "Qualifikationen", get(func(r *http.Request, a service.Actor) ([]store.ListQualificationsRow, error) {
		return s.ListQualifications(r.Context(), a)
	}))
	t.add("POST", "/qualifications", "Organisation", "Qualifikation anlegen", body(201, func(r *http.Request, a service.Actor, in service.QualificationInput) (store.Qualification, error) {
		return s.CreateQualification(r.Context(), a, in)
	}), roles(admin, hr))
	t.add("DELETE", "/qualifications/{id}", "Organisation", "Qualifikation löschen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.DeleteQualification(r.Context(), a, id)
	})), roles(admin, hr))
	t.add("GET", "/holiday-calendars", "Organisation", "Feiertagskalender", get(func(r *http.Request, a service.Actor) ([]store.ListHolidayCalendarsRow, error) {
		return s.ListCalendars(r.Context(), a)
	}))
	t.add("GET", "/holiday-calendars/{id}/holidays", "Organisation", "Feiertage eines Jahres", get(withID(func(r *http.Request, a service.Actor, id uuid.UUID) ([]store.PublicHoliday, error) {
		q := httpx.NewQ(r)
		y := q.Int("year", today().Year(), 2000, 2100)
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.ListHolidays(r.Context(), a, id, y)
	})), query("year:integer"))
	t.add("POST", "/holiday-calendars/{id}/holidays", "Organisation", "Feiertag hinzufügen", body(201, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.HolidayInput) (store.PublicHoliday, error) {
		return s.AddHoliday(r.Context(), a, id, in)
	})), roles(admin))
	t.add("POST", "/holiday-calendars/{id}/generate", "Organisation", "Gesetzliche Feiertage erzeugen", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) ([]store.PublicHoliday, error) {
		q := httpx.NewQ(r)
		y := q.Int("year", today().Year(), 2000, 2100)
		if err := q.Err(); err != nil {
			return nil, err
		}
		return s.GenerateHolidays(r.Context(), a, id, y)
	})), roles(admin), query("year:integer"))
	t.add("DELETE", "/holidays/{id}", "Organisation", "Feiertag löschen", noContent(withIDNoContent(func(r *http.Request, a service.Actor, id uuid.UUID) error {
		return s.DeleteHoliday(r.Context(), a, id)
	})), roles(admin))
	t.add("GET", "/terminals", "Organisation", "Terminals", get(func(r *http.Request, a service.Actor) ([]store.ListTerminalsRow, error) {
		return s.ListTerminals(r.Context(), a)
	}), roles(admin))
	t.add("POST", "/terminals", "Organisation", "Terminal anlegen (Schlüssel wird einmalig angezeigt)", body(201, func(r *http.Request, a service.Actor, in service.TerminalInput) (service.TerminalWithKey, error) {
		return s.CreateTerminal(r.Context(), a, in)
	}), roles(admin))
	t.add("PUT", "/terminals/{id}", "Organisation", "Terminal ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.TerminalInput) (store.UpdateTerminalRow, error) {
		return s.UpdateTerminal(r.Context(), a, id, in)
	})), roles(admin))
	t.add("POST", "/terminals/{id}/rotate-key", "Organisation", "Terminal-Schlüssel erneuern", action(200, withID(func(r *http.Request, a service.Actor, id uuid.UUID) (Token, error) {
		k, err := s.RotateTerminalKey(r.Context(), a, id)
		return Token{k}, err
	})), roles(admin))
	t.add("GET", "/members", "Benutzer", "Benutzerkonten", get(func(r *http.Request, a service.Actor) ([]store.ListMembersRow, error) {
		return s.ListMembers(r.Context(), a)
	}), roles(admin))
	t.add("POST", "/members", "Benutzer", "Benutzer anlegen", body(201, func(r *http.Request, a service.Actor, in service.MemberInput) (service.CreatedMember, error) {
		return s.CreateMember(r.Context(), a, in)
	}), roles(admin))
	t.add("PUT", "/members/{id}/role", "Benutzer", "Rolle ändern", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.RoleInput) (store.Membership, error) {
		return s.SetMemberRole(r.Context(), a, id, in)
	})), roles(admin))
	t.add("PUT", "/members/{id}/disabled", "Benutzer", "Benutzer sperren oder entsperren", bodyNoContent(func(r *http.Request, a service.Actor, in service.DisableInput) error {
		id, err := pid(r)
		if err != nil {
			return err
		}
		return s.SetMemberDisabled(r.Context(), a, id, in)
	}), roles(admin))
	t.add("GET", "/audit", "Benutzer", "Protokoll", get(func(r *http.Request, a service.Actor) ([]store.ListAuditRow, error) {
		q := httpx.NewQ(r)
		p := q.Paging()
		return s.ListAudit(r.Context(), a, service.AuditFilter{Entity: q.Str("entity"), Action: q.Str("action"), Limit: p.Limit, Offset: p.Offset})
	}), roles(admin, hr), query("entity", "action", "page:integer", "pageSize:integer"))
	t.add("GET", "/data-requests", "Datenschutz", "Datenschutzanfragen", get(func(r *http.Request, a service.Actor) ([]store.ListDataRequestsRow, error) {
		return s.ListDataRequests(r.Context(), a)
	}))
	t.add("POST", "/data-requests", "Datenschutz", "Auskunft oder Löschung beantragen", body(201, func(r *http.Request, a service.Actor, in service.DataRequestInput) (store.DataRequest, error) {
		return s.CreateDataRequest(r.Context(), a, in)
	}))
	t.add("POST", "/data-requests/{id}/decide", "Datenschutz", "Anfrage abschließen", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.DecideDataRequestInput) (store.DataRequest, error) {
		return s.DecideDataRequest(r.Context(), a, id, in)
	})), roles(hr))

	// ------------------------------------------------------------ platform administration
	t.add("GET", "/platform/stats", "Plattform", "Kennzahlen über alle Betriebe", get(func(r *http.Request, a service.Actor) (service.PlatformStats, error) {
		q := httpx.NewQ(r)
		days := q.Int("days", 14, 7, 90)
		if err := q.Err(); err != nil {
			return service.PlatformStats{}, err
		}
		return s.PlatformStats(r.Context(), a, Version, days)
	}), platformOnly, query("days:integer"))
	t.add("GET", "/platform/tenants", "Plattform", "Alle Betriebe mit Tarif und Nutzung", get(func(r *http.Request, a service.Actor) ([]service.PlatformTenant, error) {
		return s.PlatformTenants(r.Context(), a)
	}), platformOnly)
	t.add("PUT", "/platform/tenants/{id}", "Plattform", "Tarif ändern, Betrieb sperren oder entsperren", body(200, withIDBody(func(r *http.Request, a service.Actor, id uuid.UUID, in service.PlatformTenantInput) (store.Tenant, error) {
		return s.UpdatePlatformTenant(r.Context(), a, id, in)
	})), platformOnly)

	// ------------------------------------------------------------ terminal device
	t.add("GET", "/terminal/session", "Terminal", "Gerät prüfen", plain(func(w http.ResponseWriter, r *http.Request) {
		httpx.JSON(w, http.StatusOK, terminalFrom(r))
	}), terminalAuth, func(rt *Route) { rt.Out = typeOf[service.TerminalCtx]() })
	t.add("POST", "/terminal/stamp", "Terminal", "Stempeln mit Personalnummer und PIN oder Ausweis", endpoint{in: typeOf[service.TerminalStampInput](), out: typeOf[service.StampResult](), status: 200, fn: h.terminalStamp}, terminalAuth)
	t.add("POST", "/terminal/sync", "Terminal", "Offline-Buchungen des Terminals übertragen", plain(func(w http.ResponseWriter, r *http.Request) {
		in, err := httpx.Decode[service.TerminalSyncInput](r)
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		t := terminalFrom(r)
		out, err := s.TerminalSync(r.Context(), t, in, h.allowPin(t))
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		httpx.JSON(w, http.StatusOK, out)
	}), terminalAuth, func(rt *Route) {
		rt.In, rt.Out = typeOf[service.TerminalSyncInput](), typeOf[[]service.SyncResult]()
	})

	_ = chi.URLParam
	return t.routes
}

// plainList adapts a public list function.
func plainList[O any](fn func(ctx contextT) (O, error)) endpoint {
	return endpoint{out: typeOf[O](), status: http.StatusOK, fn: func(w http.ResponseWriter, r *http.Request) {
		out, err := fn(r.Context())
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		httpx.JSON(w, http.StatusOK, out)
	}}
}
