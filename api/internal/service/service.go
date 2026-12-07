// Package service holds the business rules and permission checks. Handlers only
// translate HTTP to these calls; nothing here knows about HTTP.
package service

import (
	"context"
	"encoding/json"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/auth"
	"github.com/almarzouk/zeitwerk/api/internal/config"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/store"
)

// Roles.
const (
	RoleEmployee = "employee"
	RoleTeamLead = "team_lead"
	RoleHR       = "hr"
	RoleAdmin    = "admin"
	RolePayroll  = "payroll"
	// RolePlatform operates the service across companies; it has no company.
	RolePlatform = "platform"
)

// Service bundles dependencies.
type Service struct {
	DB     *db.DB
	Signer *auth.Signer
	Cfg    config.Config
	Live   *Broker
	Now    func() time.Time
}

// New builds a service.
func New(d *db.DB, cfg config.Config) *Service {
	return &Service{DB: d, Signer: auth.NewSigner(cfg.JWTSecret), Cfg: cfg, Live: NewBroker(), Now: time.Now}
}

// Actor is the authenticated caller.
type Actor struct {
	UserID     uuid.UUID
	TenantID   uuid.UUID
	Role       string
	EmployeeID uuid.NullUUID
	LedTeams   []uuid.UUID
	Demo       bool
	IP         string
}

// Is reports whether the actor has one of the roles. Admin includes HR rights.
func (a Actor) Is(roles ...string) bool {
	for _, r := range roles {
		if a.Role == r || (r == RoleHR && a.Role == RoleAdmin) {
			return true
		}
	}
	return false
}

// Require fails unless the actor has one of the roles.
func (a Actor) Require(roles ...string) error {
	if !a.Is(roles...) {
		return apperr.Forbidden("Für diese Aktion fehlt Ihnen die Berechtigung.")
	}
	return nil
}

// TeamScope returns the team filter for list queries: nil means all teams.
// Employees and payroll get an empty, non-nil slice (no team rows).
func (a Actor) TeamScope() []uuid.UUID {
	switch {
	case a.Is(RoleHR):
		return nil
	case a.Role == RoleTeamLead:
		if len(a.LedTeams) == 0 {
			return []uuid.UUID{uuid.Nil}
		}
		return a.LedTeams
	default:
		return []uuid.UUID{uuid.Nil}
	}
}

// Self returns the actor's employee id or an error when the user is not an employee.
func (a Actor) Self() (uuid.UUID, error) {
	if !a.EmployeeID.Valid {
		return uuid.Nil, apperr.Forbidden("Ihr Benutzer ist keinem Mitarbeiter zugeordnet.")
	}
	return a.EmployeeID.UUID, nil
}

// tx runs fn inside a transaction scoped to the actor's tenant.
func (s *Service) tx(ctx context.Context, a Actor, fn func(q *store.Queries) error) error {
	return s.DB.Tx(ctx, db.Scope{TenantID: a.TenantID, UserID: a.UserID}, func(q *store.Queries, _ pgx.Tx) error { return fn(q) })
}

// canSeeEmployee checks record ownership: self, own team for leads, all for HR/admin.
func (s *Service) canSeeEmployee(ctx context.Context, q *store.Queries, a Actor, empID uuid.UUID) (store.Employee, error) {
	emp, err := q.GetEmployee(ctx, empID)
	if err != nil {
		if db.IsNotFound(err) {
			return emp, apperr.NotFound("Der Mitarbeiter")
		}
		return emp, err
	}
	if a.Is(RoleHR) {
		return emp, nil
	}
	if a.EmployeeID.Valid && a.EmployeeID.UUID == empID {
		return emp, nil
	}
	if a.Role == RoleTeamLead && emp.TeamID.Valid && slices.Contains(a.LedTeams, emp.TeamID.UUID) {
		return emp, nil
	}
	// Same answer as for unknown ids, so ids of other people cannot be probed.
	return emp, apperr.Forbidden("Kein Zugriff auf die Daten dieses Mitarbeiters.")
}

// canManageEmployee is like canSeeEmployee but excludes the employee's own access:
// approvals require a lead of the employee's team or HR, and nobody approves their own request.
func (s *Service) canManageEmployee(ctx context.Context, q *store.Queries, a Actor, empID uuid.UUID) (store.Employee, error) {
	emp, err := s.canSeeEmployee(ctx, q, a, empID)
	if err != nil {
		return emp, err
	}
	if a.EmployeeID.Valid && a.EmployeeID.UUID == empID && !a.Is(RoleAdmin) {
		return emp, apperr.Forbidden("Eigene Anträge können nicht selbst genehmigt werden.")
	}
	if !a.Is(RoleHR, RoleTeamLead) {
		return emp, apperr.Forbidden("Für diese Aktion fehlt Ihnen die Berechtigung.")
	}
	return emp, nil
}

// audit records a sensitive operation.
func audit(ctx context.Context, q *store.Queries, a Actor, action, entity string, id any, detail map[string]any) error {
	b, _ := json.Marshal(detail)
	if detail == nil {
		b = []byte("{}")
	}
	var idStr string
	switch v := id.(type) {
	case uuid.UUID:
		idStr = v.String()
	case string:
		idStr = v
	}
	actor := uuid.NullUUID{UUID: a.UserID, Valid: a.UserID != uuid.Nil}
	return q.InsertAudit(ctx, store.InsertAuditParams{
		TenantID: uuid.NullUUID{UUID: a.TenantID, Valid: a.TenantID != uuid.Nil}, ActorID: actor,
		Action: action, Entity: entity, EntityID: idStr, Detail: b, Ip: a.IP,
	})
}

// notify sends an in-app notification.
func notify(ctx context.Context, q *store.Queries, tenant, user uuid.UUID, kind, title, body, link string) error {
	return q.InsertNotification(ctx, store.InsertNotificationParams{TenantID: tenant, UserID: user, Kind: kind, Title: title, Body: body, Link: link})
}

// notifyEmployee notifies the user account of an employee, if there is one.
func notifyEmployee(ctx context.Context, q *store.Queries, tenant, emp uuid.UUID, kind, title, body, link string) error {
	m, err := q.GetMembershipByEmployee(ctx, uuid.NullUUID{UUID: emp, Valid: true})
	if err != nil {
		if db.IsNotFound(err) {
			return nil
		}
		return err
	}
	return notify(ctx, q, tenant, m.UserID, kind, title, body, link)
}

// notifyLeads notifies the team lead(s) of an employee, or HR when there is none.
func notifyLeads(ctx context.Context, q *store.Queries, tenant, emp uuid.UUID, kind, title, body, link string) error {
	users, err := q.LeadUserIDForEmployee(ctx, emp)
	if err != nil {
		return err
	}
	if len(users) == 0 {
		users, err = q.UserIDsByRoles(ctx, []string{RoleHR})
		if err != nil {
			return err
		}
	}
	for _, u := range users {
		if err := notify(ctx, q, tenant, u, kind, title, body, link); err != nil {
			return err
		}
	}
	return nil
}

// Broker fans out live presence events per tenant (Server-Sent Events).
type Broker struct {
	mu   sync.Mutex
	subs map[uuid.UUID]map[chan []byte]struct{}
}

// NewBroker returns an empty broker.
func NewBroker() *Broker { return &Broker{subs: map[uuid.UUID]map[chan []byte]struct{}{}} }

// Subscribe returns a channel of events for a tenant and a cancel func.
func (b *Broker) Subscribe(tenant uuid.UUID) (chan []byte, func()) {
	ch := make(chan []byte, 16)
	b.mu.Lock()
	if b.subs[tenant] == nil {
		b.subs[tenant] = map[chan []byte]struct{}{}
	}
	b.subs[tenant][ch] = struct{}{}
	b.mu.Unlock()
	return ch, func() {
		b.mu.Lock()
		delete(b.subs[tenant], ch)
		b.mu.Unlock()
	}
}

// Publish sends an event to all subscribers of a tenant without blocking.
func (b *Broker) Publish(tenant uuid.UUID, event any) {
	data, _ := json.Marshal(event)
	b.mu.Lock()
	defer b.mu.Unlock()
	for ch := range b.subs[tenant] {
		select {
		case ch <- data:
		default:
		}
	}
}

func ptr[T any](v T) *T { return &v }

func nullUUID(id uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: id, Valid: id != uuid.Nil} }
