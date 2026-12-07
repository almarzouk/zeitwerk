package service

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/auth"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/store"
)

// Session is the result of a login or refresh: two tokens for cookies.
type Session struct {
	AccessToken  string
	RefreshToken string
	ExpiresAt    time.Time
}

// LoginInput is the login body.
type LoginInput struct {
	Email    string     `json:"email"`
	Password string     `json:"password"`
	TenantID *uuid.UUID `json:"tenantId,omitempty"`
}

var (
	errBadLogin  = apperr.Unauthorized("E-Mail-Adresse oder Passwort ist falsch.")
	errSuspended = &apperr.Error{Status: 403, Code: "tenant.suspended", Detail: "Der Zugang dieses Betriebs ist gesperrt. Bitte wenden Sie sich an den ZeitWerk-Support."}
)

// activeMemberships drops companies that the platform has suspended.
func activeMemberships(ms []store.ListMembershipsForUserRow) []store.ListMembershipsForUserRow {
	out := make([]store.ListMembershipsForUserRow, 0, len(ms))
	for _, m := range ms {
		if m.TenantSuspendedAt == nil {
			out = append(out, m)
		}
	}
	return out
}

// Login verifies credentials and opens a session in the requested or first tenant.
func (s *Service) Login(ctx context.Context, in LoginInput, userAgent, ip string) (Session, error) {
	email := strings.TrimSpace(strings.ToLower(in.Email))
	if email == "" || in.Password == "" || len(in.Password) > 256 {
		return Session{}, apperr.Validation(map[string]string{"email": "Bitte E-Mail und Passwort eingeben."})
	}
	var sess Session
	err := s.DB.Tx(ctx, db.Scope{}, func(q *store.Queries, tx pgx.Tx) error {
		u, err := q.GetUserByEmail(ctx, email)
		if err != nil {
			if db.IsNotFound(err) {
				auth.BurnTime(in.Password)
				return errBadLogin
			}
			return err
		}
		if !auth.VerifyPassword(u.PasswordHash, in.Password) {
			return errBadLogin
		}
		if u.Disabled {
			return apperr.Forbidden("Dieses Benutzerkonto ist gesperrt.")
		}
		if _, err := tx.Exec(ctx, `SELECT set_config('app.user_id', $1, true)`, u.ID.String()); err != nil {
			return err
		}
		all, err := q.ListMembershipsForUser(ctx, u.ID)
		if err != nil {
			return err
		}
		if len(all) == 0 && u.IsPlatformAdmin {
			if err := q.TouchLogin(ctx, u.ID); err != nil {
				return err
			}
			sess, err = s.issue(ctx, q, tx, u, uuid.Nil, RolePlatform, uuid.NullUUID{}, uuid.New(), userAgent)
			if err != nil {
				return err
			}
			return audit(ctx, q, Actor{UserID: u.ID, IP: ip}, "auth.login", "user", u.ID, nil)
		}
		ms := activeMemberships(all)
		if len(all) == 0 {
			return apperr.Forbidden("Ihr Konto ist keinem Betrieb zugeordnet.")
		}
		if len(ms) == 0 {
			return errSuspended
		}
		m := ms[0]
		if in.TenantID != nil {
			found := false
			for _, x := range ms {
				if x.TenantID == *in.TenantID {
					m, found = x, true
				}
			}
			if !found {
				return apperr.Forbidden("Kein Zugang zu diesem Betrieb.")
			}
		}
		if err := q.TouchLogin(ctx, u.ID); err != nil {
			return err
		}
		sess, err = s.issue(ctx, q, tx, u, m.TenantID, m.Role, m.EmployeeID, uuid.New(), userAgent)
		if err != nil {
			return err
		}
		return audit(ctx, q, Actor{UserID: u.ID, TenantID: m.TenantID, IP: ip}, "auth.login", "user", u.ID, nil)
	})
	return sess, err
}

func (s *Service) issue(ctx context.Context, q *store.Queries, tx pgx.Tx, u store.User, tenant uuid.UUID, role string, emp uuid.NullUUID, family uuid.UUID, ua string) (Session, error) {
	// From here on the transaction acts inside the chosen tenant, so RLS
	// accepts the session's audit and notification rows.
	tenantStr := ""
	if tenant != uuid.Nil {
		tenantStr = tenant.String()
	}
	if _, err := tx.Exec(ctx, `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)`, tenantStr, u.ID.String()); err != nil {
		return Session{}, err
	}
	now := s.Now()
	claims := auth.Claims{TenantID: tenant, Role: role, Demo: u.IsDemo && s.Cfg.DemoMode}
	if emp.Valid {
		claims.EmployeeID = emp.UUID
	}
	access, err := s.Signer.Issue(u.ID, claims, now)
	if err != nil {
		return Session{}, err
	}
	tok, hash, err := auth.NewOpaqueToken()
	if err != nil {
		return Session{}, err
	}
	if len(ua) > 200 {
		ua = ua[:200]
	}
	if _, err := q.InsertRefreshToken(ctx, store.InsertRefreshTokenParams{
		UserID: u.ID, TenantID: uuid.NullUUID{UUID: tenant, Valid: tenant != uuid.Nil}, TokenHash: hash, FamilyID: family, ExpiresAt: now.Add(auth.RefreshTTL), UserAgent: ua,
	}); err != nil {
		return Session{}, err
	}
	return Session{AccessToken: access, RefreshToken: tok, ExpiresAt: now.Add(auth.AccessTTL)}, nil
}

// Refresh rotates a refresh token. Reusing a rotated token revokes the whole family.
func (s *Service) Refresh(ctx context.Context, token, userAgent string) (Session, error) {
	if token == "" {
		return Session{}, apperr.Unauthorized("Bitte melden Sie sich an.")
	}
	var sess Session
	var reuse bool
	err := s.DB.Tx(ctx, db.Scope{}, func(q *store.Queries, tx pgx.Tx) error {
		rt, err := q.GetRefreshTokenByHash(ctx, auth.HashToken(token))
		if err != nil {
			if db.IsNotFound(err) {
				return apperr.Unauthorized("Sitzung abgelaufen. Bitte melden Sie sich erneut an.")
			}
			return err
		}
		if rt.RevokedAt != nil {
			reuse = true
			return q.RevokeRefreshFamily(ctx, rt.FamilyID)
		}
		if rt.ExpiresAt.Before(s.Now()) {
			return apperr.Unauthorized("Sitzung abgelaufen. Bitte melden Sie sich erneut an.")
		}
		u, err := q.GetUser(ctx, rt.UserID)
		if err != nil {
			return err
		}
		if u.Disabled {
			return apperr.Forbidden("Dieses Benutzerkonto ist gesperrt.")
		}
		if _, err := tx.Exec(ctx, `SELECT set_config('app.user_id', $1, true)`, u.ID.String()); err != nil {
			return err
		}
		if !rt.TenantID.Valid {
			if !u.IsPlatformAdmin {
				return apperr.Unauthorized("Bitte melden Sie sich erneut an.")
			}
			if err := q.RevokeRefreshToken(ctx, rt.ID); err != nil {
				return err
			}
			sess, err = s.issue(ctx, q, tx, u, uuid.Nil, RolePlatform, uuid.NullUUID{}, rt.FamilyID, userAgent)
			return err
		}
		m, err := q.GetMembership(ctx, store.GetMembershipParams{UserID: u.ID, TenantID: rt.TenantID.UUID})
		if err != nil {
			return apperr.Unauthorized("Kein Zugang mehr zu diesem Betrieb.")
		}
		if m.TenantSuspendedAt != nil {
			return errSuspended
		}
		if err := q.RevokeRefreshToken(ctx, rt.ID); err != nil {
			return err
		}
		sess, err = s.issue(ctx, q, tx, u, m.TenantID, m.Role, m.EmployeeID, rt.FamilyID, userAgent)
		return err
	})
	if err == nil && reuse {
		return Session{}, apperr.Unauthorized("Sitzung ungültig. Bitte melden Sie sich erneut an.")
	}
	return sess, err
}

// Logout revokes the refresh token family of the current session.
func (s *Service) Logout(ctx context.Context, token string) error {
	if token == "" {
		return nil
	}
	return s.DB.Tx(ctx, db.Scope{}, func(q *store.Queries, _ pgx.Tx) error {
		rt, err := q.GetRefreshTokenByHash(ctx, auth.HashToken(token))
		if err != nil {
			if db.IsNotFound(err) {
				return nil
			}
			return err
		}
		return q.RevokeRefreshFamily(ctx, rt.FamilyID)
	})
}

// ActorFromToken validates an access token and loads team scope.
func (s *Service) ActorFromToken(ctx context.Context, token, ip string) (Actor, error) {
	uid, c, err := s.Signer.Verify(token)
	if err != nil {
		return Actor{}, apperr.Unauthorized("Bitte melden Sie sich an.")
	}
	a := Actor{UserID: uid, TenantID: c.TenantID, Role: c.Role, Demo: c.Demo, IP: ip}
	if c.EmployeeID != uuid.Nil {
		a.EmployeeID = nullUUID(c.EmployeeID)
	}
	if a.Role == RoleTeamLead && a.EmployeeID.Valid {
		err = s.tx(ctx, a, func(q *store.Queries) error {
			a.LedTeams, err = q.LedTeamIDs(ctx, a.EmployeeID)
			return err
		})
		if err != nil {
			return Actor{}, err
		}
	}
	return a, nil
}

// Me describes the current user.
type Me struct {
	User        store.User                        `json:"user"`
	Tenant      store.Tenant                      `json:"tenant"`
	Role        string                            `json:"role"`
	Employee    *store.Employee                   `json:"employee"`
	LedTeams    []uuid.UUID                       `json:"ledTeamIds"`
	Memberships []store.ListMembershipsForUserRow `json:"memberships"`
	Demo        bool                              `json:"demo"`
	Unread      int32                             `json:"unreadNotifications"`
}

// GetMe returns the profile of the caller.
func (s *Service) GetMe(ctx context.Context, a Actor) (Me, error) {
	var me Me
	err := s.tx(ctx, a, func(q *store.Queries) error {
		u, err := q.GetUser(ctx, a.UserID)
		if err != nil {
			return err
		}
		u.PasswordHash = ""
		if a.Role == RolePlatform {
			me = Me{User: u, Tenant: store.Tenant{Name: "ZeitWerk Plattform", Slug: "plattform", Plan: "enterprise"}, Role: a.Role,
				Memberships: []store.ListMembershipsForUserRow{}, LedTeams: []uuid.UUID{}, Demo: a.Demo}
			return nil
		}
		t, err := q.GetTenant(ctx, a.TenantID)
		if err != nil {
			return err
		}
		ms, err := q.ListMembershipsForUser(ctx, a.UserID)
		if err != nil {
			return err
		}
		me = Me{User: u, Tenant: t, Role: a.Role, Memberships: activeMemberships(ms), LedTeams: a.LedTeams, Demo: a.Demo}
		if me.LedTeams == nil {
			me.LedTeams = []uuid.UUID{}
		}
		if a.EmployeeID.Valid {
			e, err := q.GetEmployee(ctx, a.EmployeeID.UUID)
			if err != nil {
				return err
			}
			e.TerminalPinHash = ""
			me.Employee = &e
		}
		me.Unread, err = q.CountUnreadNotifications(ctx, a.UserID)
		return err
	})
	return me, err
}

// SwitchTenant opens a new session in another tenant of the same user.
func (s *Service) SwitchTenant(ctx context.Context, a Actor, tenant uuid.UUID, oldRefresh, ua string) (Session, error) {
	var sess Session
	err := s.DB.Tx(ctx, db.Scope{UserID: a.UserID}, func(q *store.Queries, tx pgx.Tx) error {
		m, err := q.GetMembership(ctx, store.GetMembershipParams{UserID: a.UserID, TenantID: tenant})
		if err != nil {
			return apperr.Forbidden("Kein Zugang zu diesem Betrieb.")
		}
		if m.TenantSuspendedAt != nil {
			return errSuspended
		}
		u, err := q.GetUser(ctx, a.UserID)
		if err != nil {
			return err
		}
		if oldRefresh != "" {
			if rt, err := q.GetRefreshTokenByHash(ctx, auth.HashToken(oldRefresh)); err == nil {
				_ = q.RevokeRefreshFamily(ctx, rt.FamilyID)
			}
		}
		sess, err = s.issue(ctx, q, tx, u, tenant, m.Role, m.EmployeeID, uuid.New(), ua)
		return err
	})
	return sess, err
}

// ProfileInput updates name and language.
type ProfileInput struct {
	DisplayName string `json:"displayName"`
	Locale      string `json:"locale"`
}

// UpdateProfile changes the caller's display name and language.
func (s *Service) UpdateProfile(ctx context.Context, a Actor, in ProfileInput) (store.User, error) {
	v := apperr.V{}
	in.DisplayName = strings.TrimSpace(in.DisplayName)
	v.Check(len(in.DisplayName) < 2 || len(in.DisplayName) > 100, "displayName", "Name muss 2 bis 100 Zeichen haben.")
	v.Check(in.Locale != "de" && in.Locale != "en", "locale", "Sprache muss de oder en sein.")
	if err := v.Err(); err != nil {
		return store.User{}, err
	}
	var u store.User
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		u, err = q.UpdateUserProfile(ctx, store.UpdateUserProfileParams{ID: a.UserID, DisplayName: in.DisplayName, Locale: in.Locale})
		u.PasswordHash = ""
		return err
	})
	return u, err
}

// PasswordInput changes the password.
type PasswordInput struct {
	Current string `json:"currentPassword"`
	New     string `json:"newPassword"`
}

// ChangePassword verifies the current password and revokes other sessions.
func (s *Service) ChangePassword(ctx context.Context, a Actor, in PasswordInput) error {
	if err := ValidatePassword(in.New); err != nil {
		return err
	}
	return s.tx(ctx, a, func(q *store.Queries) error {
		u, err := q.GetUser(ctx, a.UserID)
		if err != nil {
			return err
		}
		if !auth.VerifyPassword(u.PasswordHash, in.Current) {
			return apperr.Validation(map[string]string{"currentPassword": "Das aktuelle Passwort ist falsch."})
		}
		h, err := auth.HashPassword(in.New)
		if err != nil {
			return err
		}
		if err := q.UpdateUserPassword(ctx, store.UpdateUserPasswordParams{ID: a.UserID, PasswordHash: h}); err != nil {
			return err
		}
		if err := q.RevokeAllUserTokens(ctx, a.UserID); err != nil {
			return err
		}
		return audit(ctx, q, a, "auth.password_changed", "user", a.UserID, nil)
	})
}

// ValidatePassword enforces a minimum strength.
func ValidatePassword(pw string) error {
	if len(pw) < 10 || len(pw) > 128 {
		return apperr.Validation(map[string]string{"newPassword": "Das Passwort muss 10 bis 128 Zeichen lang sein."})
	}
	return nil
}

// SessionInfo is one active login.
type SessionInfo = store.ListActiveSessionsRow

// ListSessions returns the caller's active sessions.
func (s *Service) ListSessions(ctx context.Context, a Actor) ([]SessionInfo, error) {
	var out []SessionInfo
	err := s.tx(ctx, a, func(q *store.Queries) error {
		var err error
		out, err = q.ListActiveSessions(ctx, a.UserID)
		return err
	})
	return out, err
}

// RevokeSession ends one of the caller's sessions.
func (s *Service) RevokeSession(ctx context.Context, a Actor, id uuid.UUID) error {
	return s.tx(ctx, a, func(q *store.Queries) error {
		rt, err := q.GetRefreshToken(ctx, id)
		if err != nil || rt.UserID != a.UserID {
			return apperr.NotFound("Die Sitzung")
		}
		return q.RevokeRefreshFamily(ctx, rt.FamilyID)
	})
}

// DemoAccounts lists the published demo logins for the login page.
func (s *Service) DemoAccounts(ctx context.Context) ([]store.ListDemoAccountsRow, error) {
	var out []store.ListDemoAccountsRow
	if !s.Cfg.DemoMode {
		return []store.ListDemoAccountsRow{}, nil
	}
	err := s.DB.Tx(ctx, db.Scope{Bypass: true}, func(q *store.Queries, _ pgx.Tx) error {
		var err error
		out, err = q.ListDemoAccounts(ctx)
		return err
	})
	return out, err
}
