package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/auth"
	"github.com/almarzouk/zeitwerk/api/internal/config"
	"github.com/almarzouk/zeitwerk/api/internal/httpx"
	"github.com/almarzouk/zeitwerk/api/internal/service"
)

// Cookie names.
const (
	accessCookie  = "zw_access"
	refreshCookie = "zw_refresh"
	hintCookie    = "zw_auth"
	refreshPath   = "/api/v1/auth"
)

// CSRFHeader must accompany every state-changing request. Browsers cannot send a
// custom header cross-site without a CORS preflight, which this API never allows.
const CSRFHeader = "X-ZeitWerk-Client"

// Handler holds the dependencies of all HTTP handlers.
type Handler struct {
	S   *service.Service
	Cfg config.Config

	loginIP, loginEmail *httpx.RateLimiter
	terminal, pin       *httpx.RateLimiter
	exports             *httpx.RateLimiter
	origin              string
}

// New builds the handler.
func New(s *service.Service, cfg config.Config) *Handler {
	origin := ""
	if u, err := url.Parse(cfg.PublicURL); err == nil {
		origin = u.Scheme + "://" + u.Host
	}
	return &Handler{S: s, Cfg: cfg, origin: origin,
		loginIP:    httpx.NewRateLimiter(20, time.Minute),
		loginEmail: httpx.NewRateLimiter(8, 15*time.Minute),
		terminal:   httpx.NewRateLimiter(240, time.Minute),
		pin:        httpx.NewRateLimiter(10, 5*time.Minute),
		exports:    httpx.NewRateLimiter(30, time.Minute),
	}
}

// Router returns the complete HTTP handler.
func (h *Handler) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(httpx.RequestID, httpx.ClientIPMiddleware, httpx.Logger, middleware.Recoverer, httpx.SecurityHeaders)
	r.Get("/api/health", h.health)
	r.Get("/api/v1/openapi.json", h.ServeOpenAPI(Version))
	r.Route("/api/v1", func(r chi.Router) {
		h.mount(r, h.Routes())
		r.With(h.userMW(false, ScopeCompany)).Get("/team/live/stream", h.liveStream)
	})
	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteError(w, r, apperr.NotFound("Die Adresse"))
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteError(w, r, &apperr.Error{Status: http.StatusMethodNotAllowed, Code: "method_not_allowed", Detail: "Methode nicht erlaubt."})
	})
	return r
}

func (h *Handler) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := h.S.DB.Pool.Ping(ctx); err != nil {
		httpx.JSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"status": "ok", "demo": h.Cfg.DemoMode})
}

// tokenFrom reads the access token from the cookie or an Authorization bearer header.
func tokenFrom(r *http.Request) string {
	if c, err := r.Cookie(accessCookie); err == nil && c.Value != "" {
		return c.Value
	}
	if v := r.Header.Get("Authorization"); strings.HasPrefix(v, "Bearer ") {
		return strings.TrimPrefix(v, "Bearer ")
	}
	return ""
}

// authenticate resolves the caller or fails with 401.
func (h *Handler) authenticate(r *http.Request) (service.Actor, error) {
	tok := tokenFrom(r)
	if tok == "" {
		return service.Actor{}, apperr.Unauthorized("Bitte melden Sie sich an.")
	}
	return h.S.ActorFromToken(r.Context(), tok, httpx.ClientIP(r.Context()))
}

// userMW authenticates the caller and blocks writes in the read-only demo.
func (h *Handler) userMW(demoOK bool, scope Scope) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			a, err := h.authenticate(r)
			if err != nil {
				httpx.WriteError(w, r, err)
				return
			}
			// platform admins and company users never share routes, except the own profile
			if platform := a.Role == service.RolePlatform; scope != ScopeAny && platform != (scope == ScopePlatform) {
				httpx.WriteError(w, r, apperr.Forbidden("Für diese Aktion fehlt Ihnen die Berechtigung."))
				return
			}
			if a.Demo && h.Cfg.DemoMode && isWrite(r.Method) && !demoOK {
				httpx.WriteError(w, r, demoBlocked())
				return
			}
			next.ServeHTTP(w, r.WithContext(withActor(r.Context(), a)))
		})
	}
}

// requireTerminal authenticates a stamping device by its key.
func (h *Handler) requireTerminal(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimPrefix(r.Header.Get("Authorization"), "Terminal ")
		if ok, _ := h.terminal.Allow("t:" + httpx.ClientIP(r.Context())); !ok {
			httpx.WriteError(w, r, apperr.TooMany("Zu viele Anfragen. Bitte kurz warten."))
			return
		}
		t, err := h.S.AuthenticateTerminal(r.Context(), key)
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), terminalKey, t)))
	})
}

// csrf requires the client header and, when present, a same-origin Origin header.
func (h *Handler) csrf(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get(CSRFHeader) == "" {
			httpx.WriteError(w, r, apperr.Forbidden("Anfrage ohne Client-Kennung abgelehnt."))
			return
		}
		if o := r.Header.Get("Origin"); o != "" && h.origin != "" && o != h.origin && h.Cfg.Env == "production" {
			httpx.WriteError(w, r, apperr.Forbidden("Fremde Herkunft abgelehnt."))
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ---------------------------------------------------------------- session cookies

// Secure follows PUBLIC_URL; production refuses to start without https.
//
//nolint:gosec // G124: Secure is set from the configuration
func (h *Handler) setSession(w http.ResponseWriter, s service.Session) {
	http.SetCookie(w, &http.Cookie{Name: accessCookie, Value: s.AccessToken, Path: "/", HttpOnly: true, Secure: h.Cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode, MaxAge: int(auth.AccessTTL.Seconds())})
	http.SetCookie(w, &http.Cookie{Name: refreshCookie, Value: s.RefreshToken, Path: refreshPath, HttpOnly: true, Secure: h.Cfg.CookieSecure,
		SameSite: http.SameSiteStrictMode, MaxAge: int(auth.RefreshTTL.Seconds())})
	http.SetCookie(w, &http.Cookie{Name: hintCookie, Value: "1", Path: "/", Secure: h.Cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode, MaxAge: int(auth.RefreshTTL.Seconds())})
}

//nolint:gosec // G124: Secure is set from the configuration
func (h *Handler) clearSession(w http.ResponseWriter) {
	for _, c := range []struct{ name, path string }{{accessCookie, "/"}, {refreshCookie, refreshPath}, {hintCookie, "/"}} {
		http.SetCookie(w, &http.Cookie{Name: c.name, Value: "", Path: c.path, HttpOnly: c.name != hintCookie, Secure: h.Cfg.CookieSecure,
			SameSite: http.SameSiteLaxMode, MaxAge: -1})
	}
}

// SessionInfoOut is returned after login, refresh and tenant switch.
type SessionInfoOut struct {
	ExpiresAt time.Time  `json:"expiresAt"`
	Me        service.Me `json:"me"`
}

func (h *Handler) sessionOut(r *http.Request, s service.Session) (SessionInfoOut, error) {
	a, err := h.S.ActorFromToken(r.Context(), s.AccessToken, httpx.ClientIP(r.Context()))
	if err != nil {
		return SessionInfoOut{}, err
	}
	me, err := h.S.GetMe(r.Context(), a)
	return SessionInfoOut{ExpiresAt: s.ExpiresAt, Me: me}, err
}

// login is POST /auth/login.
func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	in, err := httpx.Decode[service.LoginInput](r)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	ip := httpx.ClientIP(r.Context())
	ipKey, mailKey := "ip:"+ip, "mail:"+strings.ToLower(strings.TrimSpace(in.Email))
	okIP, retry := h.loginIP.Allow(ipKey)
	okMail, retry2 := h.loginEmail.Allow(mailKey)
	if !okIP || !okMail {
		w.Header().Set("Retry-After", fmt.Sprint(int(max(retry, retry2).Seconds())+1))
		httpx.WriteError(w, r, apperr.TooMany("Zu viele Anmeldeversuche. Bitte später erneut versuchen."))
		return
	}
	s, err := h.S.Login(r.Context(), in, r.UserAgent(), ip)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	// only failed attempts count towards the limits: the public demo
	// accounts are signed in to many times a day
	h.loginIP.Forgive(ipKey)
	h.loginEmail.Forgive(mailKey)
	out, err := h.sessionOut(r, s)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	h.setSession(w, s)
	httpx.JSON(w, http.StatusOK, out)
}

// refresh is POST /auth/refresh.
func (h *Handler) refresh(w http.ResponseWriter, r *http.Request) {
	c, err := r.Cookie(refreshCookie)
	if err != nil || c.Value == "" {
		h.clearSession(w)
		httpx.WriteError(w, r, apperr.Unauthorized("Sitzung abgelaufen. Bitte erneut anmelden."))
		return
	}
	s, err := h.S.Refresh(r.Context(), c.Value, r.UserAgent())
	if err != nil {
		h.clearSession(w)
		httpx.WriteError(w, r, err)
		return
	}
	out, err := h.sessionOut(r, s)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	h.setSession(w, s)
	httpx.JSON(w, http.StatusOK, out)
}

// logout is POST /auth/logout.
func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(refreshCookie); err == nil && c.Value != "" {
		_ = h.S.Logout(r.Context(), c.Value)
	}
	h.clearSession(w)
	w.WriteHeader(http.StatusNoContent)
}

// SwitchInput selects another tenant of the same user.
type SwitchInput struct {
	TenantID uuid.UUID `json:"tenantId"`
}

// switchTenant is POST /auth/switch.
func (h *Handler) switchTenant(w http.ResponseWriter, r *http.Request) {
	in, err := httpx.Decode[SwitchInput](r)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	old := ""
	if c, err := r.Cookie(refreshCookie); err == nil {
		old = c.Value
	}
	s, err := h.S.SwitchTenant(r.Context(), actorFrom(r), in.TenantID, old, r.UserAgent())
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	out, err := h.sessionOut(r, s)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	h.setSession(w, s)
	httpx.JSON(w, http.StatusOK, out)
}

// ---------------------------------------------------------------- files and streams

func attachment(w http.ResponseWriter, name, contentType string, data []byte) {
	// file names contain stored values (personnel numbers): keep a safe subset
	name = strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '.' || r == '-' || r == '_' {
			return r
		}
		return '_'
	}, name)
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, name))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data) //nolint:gosec // G705: download with Content-Disposition and nosniff
}

// downloadPayroll is GET /payroll/exports/{id}/csv.
func (h *Handler) downloadPayroll(w http.ResponseWriter, r *http.Request) {
	a := actorFrom(r)
	if ok, _ := h.exports.Allow("u:" + a.UserID.String()); !ok {
		httpx.WriteError(w, r, apperr.TooMany("Zu viele Downloads. Bitte kurz warten."))
		return
	}
	id, err := pid(r)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	name, body, err := h.S.DownloadPayrollExport(r.Context(), a, id)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	attachment(w, name, "text/csv; charset=utf-8", []byte(body))
}

// downloadPersonalData is GET /me/data-export (self) and /employees/{id}/data-export (HR).
func (h *Handler) downloadPersonalData(w http.ResponseWriter, r *http.Request) {
	a := actorFrom(r)
	if ok, _ := h.exports.Allow("u:" + a.UserID.String()); !ok {
		httpx.WriteError(w, r, apperr.TooMany("Zu viele Downloads. Bitte kurz warten."))
		return
	}
	emp := uuid.Nil
	if chi.URLParam(r, "id") != "" {
		var err error
		if emp, err = pid(r); err != nil {
			httpx.WriteError(w, r, err)
			return
		}
	}
	out, err := h.S.ExportPersonalData(r.Context(), a, emp)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	data, err := json.MarshalIndent(out, "", "  ")
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	attachment(w, "zeitwerk-datenauskunft-"+out.Employee.PersonnelNo+".json", "application/json", data)
}

// icalFeed is GET /ical/{token}.ics (public, token-signed).
func (h *Handler) icalFeed(w http.ResponseWriter, r *http.Request) {
	tok := strings.TrimSuffix(chi.URLParam(r, "token"), ".ics")
	body, err := h.S.ICalFeed(r.Context(), tok)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	_, _ = w.Write([]byte(body)) //nolint:gosec // G705: text/calendar with nosniff, not HTML
}

// liveStream is GET /team/live/stream: server-sent presence events for leads and HR.
func (h *Handler) liveStream(w http.ResponseWriter, r *http.Request) {
	a := actorFrom(r)
	if err := a.Require(service.RoleTeamLead, service.RoleHR); err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	allowed := map[uuid.UUID]bool{}
	scope := a.TeamScope()
	if scope != nil {
		rows, _, err := h.S.ListEmployees(r.Context(), a, service.EmployeeFilter{Limit: 5000})
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		for _, e := range rows {
			allowed[e.ID] = true
		}
	}
	fl, ok := w.(http.Flusher)
	if !ok {
		httpx.WriteError(w, r, apperr.BadRequest("sse.unsupported", "Streaming nicht unterstützt."))
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("retry: 5000\n\n"))
	fl.Flush()
	ch, cancel := h.S.Live.Subscribe(a.TenantID)
	defer cancel()
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-ping.C:
			_, _ = w.Write([]byte(": ping\n\n"))
			fl.Flush()
		case msg, ok := <-ch:
			if !ok {
				return
			}
			if scope != nil {
				var ev struct {
					EmployeeID uuid.UUID `json:"employeeId"`
				}
				if json.Unmarshal(msg, &ev) != nil || !allowed[ev.EmployeeID] {
					continue
				}
			}
			_, _ = fmt.Fprintf(w, "event: presence\ndata: %s\n\n", msg)
			fl.Flush()
		}
	}
}

// terminalStamp is POST /terminal/stamp, rate limited per personnel number.
// pinKey groups PIN attempts per terminal and personnel number.
func pinKey(t service.TerminalCtx, in service.TerminalStampInput) string {
	if in.Badge != "" {
		return t.ID.String() + ":badge"
	}
	return t.ID.String() + ":" + strings.TrimSpace(in.PersonnelNo)
}

// allowPin applies the PIN attempt limit to one stamp of a batch.
func (h *Handler) allowPin(t service.TerminalCtx) func(service.TerminalStampInput) bool {
	return func(in service.TerminalStampInput) bool {
		ok, _ := h.pin.Allow(pinKey(t, in))
		return ok || in.Badge != ""
	}
}

func (h *Handler) terminalStamp(w http.ResponseWriter, r *http.Request) {
	t := terminalFrom(r)
	in, err := httpx.Decode[service.TerminalStampInput](r)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	if ok, retry := h.pin.Allow(pinKey(t, in)); !ok && in.Badge == "" {
		w.Header().Set("Retry-After", fmt.Sprint(int(retry.Seconds())+1))
		httpx.WriteError(w, r, apperr.TooMany("Zu viele Versuche für diese Personalnummer. Bitte in einigen Minuten erneut versuchen."))
		return
	}
	res, err := h.S.TerminalStamp(r.Context(), t, in)
	if err != nil {
		httpx.WriteError(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, res)
}
