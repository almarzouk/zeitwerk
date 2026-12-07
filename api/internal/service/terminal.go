package service

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/auth"
	"github.com/almarzouk/zeitwerk/api/internal/db"
	"github.com/almarzouk/zeitwerk/api/internal/store"
)

// TerminalCtx identifies an authenticated stamping device.
type TerminalCtx struct {
	ID           uuid.UUID `json:"id"`
	TenantID     uuid.UUID `json:"tenantId"`
	LocationID   uuid.UUID `json:"locationId"`
	Name         string    `json:"name"`
	TenantName   string    `json:"tenantName"`
	LocationName string    `json:"locationName"`
	Demo         bool      `json:"demo"`
}

// AuthenticateTerminal resolves a device key ("zwt_...") to its terminal.
func (s *Service) AuthenticateTerminal(ctx context.Context, key string) (TerminalCtx, error) {
	key = strings.TrimSpace(key)
	if !strings.HasPrefix(key, "zwt_") || len(key) > 100 {
		return TerminalCtx{}, apperr.Unauthorized("Unbekanntes Gerät.")
	}
	var out TerminalCtx
	err := s.DB.Tx(ctx, db.Scope{Bypass: true}, func(q *store.Queries, _ pgx.Tx) error {
		t, err := q.GetTerminalByKeyHash(ctx, auth.HashToken(key))
		if err != nil {
			return apperr.Unauthorized("Unbekanntes oder deaktiviertes Gerät.")
		}
		ten, err := q.GetTenant(ctx, t.TenantID)
		if err != nil {
			return err
		}
		loc, err := q.GetLocation(ctx, t.LocationID)
		if err != nil {
			return err
		}
		out = TerminalCtx{ID: t.ID, TenantID: t.TenantID, LocationID: t.LocationID, Name: t.Name, TenantName: ten.Name, LocationName: loc.Name, Demo: s.Cfg.DemoMode}
		if s.Cfg.DemoMode {
			return nil
		}
		return q.TouchTerminal(ctx, t.ID)
	})
	return out, err
}

// TerminalStampInput identifies the employee by personnel number + PIN, or by badge.
type TerminalStampInput struct {
	PersonnelNo string     `json:"personnelNo"`
	Pin         string     `json:"pin"`
	Badge       string     `json:"badge"`
	Kind        string     `json:"kind"` // toggle | break_start | break_end
	ClientUUID  *uuid.UUID `json:"clientUuid,omitempty"`
	At          *time.Time `json:"at,omitempty"` // offline stamps only
}

// errDemoRollback undoes a terminal stamp in the read-only demo.
var errDemoRollback = errors.New("demo rollback")

func (s *Service) terminalEmployee(ctx context.Context, q *store.Queries, t TerminalCtx, in TerminalStampInput) (store.Employee, error) {
	fail := apperr.Unauthorized("Personalnummer oder PIN ist falsch.")
	if in.Badge != "" {
		if !strings.HasPrefix(in.Badge, "zwb_") || len(in.Badge) > 80 {
			return store.Employee{}, apperr.Unauthorized("Unbekannter Ausweis.")
		}
		e, err := q.GetEmployeeByBadge(ctx, in.Badge)
		if err != nil {
			return store.Employee{}, apperr.Unauthorized("Unbekannter Ausweis.")
		}
		return e, nil
	}
	pn := strings.TrimSpace(in.PersonnelNo)
	if pn == "" || len(pn) > 20 || len(in.Pin) < 4 || len(in.Pin) > 6 {
		auth.BurnTime(in.Pin)
		return store.Employee{}, fail
	}
	e, err := q.GetEmployeeByPersonnelNo(ctx, pn)
	if err != nil || e.TerminalPinHash == "" {
		auth.BurnTime(in.Pin)
		return store.Employee{}, fail
	}
	if !auth.VerifyPassword(e.TerminalPinHash, in.Pin) {
		return store.Employee{}, fail
	}
	return e, nil
}

// TerminalStamp books a stamp on a terminal. In the demo the stamp is computed and rolled back.
func (s *Service) TerminalStamp(ctx context.Context, t TerminalCtx, in TerminalStampInput) (StampResult, error) {
	switch in.Kind {
	case "", StampToggle:
		in.Kind = StampToggle
	case StampBreakStart, StampBreakEnd:
	default:
		return StampResult{}, apperr.BadRequest("time.kind", "Unbekannte Buchungsart.")
	}
	now := s.Now().Truncate(time.Second)
	at, offline := now, false
	if in.At != nil {
		switch {
		case in.At.After(now.Add(2 * time.Minute)):
			return StampResult{}, apperr.Unprocessable("time.future", "Der Zeitpunkt liegt in der Zukunft.")
		case now.Sub(*in.At) > maxOfflineAge:
			return StampResult{}, apperr.Unprocessable("time.too_old", "Zu alt für die Offline-Übertragung.")
		case now.Sub(*in.At) > time.Minute:
			at, offline = in.At.Truncate(time.Second), true
		}
	}
	var res StampResult
	err := s.DB.Tx(ctx, db.Scope{TenantID: t.TenantID}, func(q *store.Queries, _ pgx.Tx) error {
		e, err := s.terminalEmployee(ctx, q, t, in)
		if err != nil {
			return err
		}
		c := stampCtx{tenant: t.TenantID, employee: e, kind: in.Kind, at: at, source: "terminal",
			terminalID: nullUUID(t.ID), locationID: nullUUID(t.LocationID), offline: offline}
		if in.ClientUUID != nil {
			c.clientUUID = nullUUID(*in.ClientUUID)
		}
		res, err = s.stamp(ctx, q, c)
		if err != nil {
			return err
		}
		if t.Demo {
			return errDemoRollback
		}
		return nil
	})
	if errors.Is(err, errDemoRollback) {
		err = nil
	}
	return res, err
}

// TerminalSyncInput is a batch of stamps a terminal recorded while offline.
type TerminalSyncInput struct {
	Stamps []TerminalStampInput `json:"stamps"`
}

// TerminalSync applies offline terminal stamps one by one.
// allow, when set, is asked before each stamp so that the PIN attempt limit of
// single stamps also holds for batches.
func (s *Service) TerminalSync(ctx context.Context, t TerminalCtx, in TerminalSyncInput, allow func(TerminalStampInput) bool) ([]SyncResult, error) {
	if len(in.Stamps) > 500 {
		return nil, apperr.BadRequest("sync.too_many", "Höchstens 500 Buchungen pro Übertragung.")
	}
	out := make([]SyncResult, 0, len(in.Stamps))
	for _, st := range in.Stamps {
		r := SyncResult{}
		if st.ClientUUID == nil || st.At == nil {
			r.Result, r.Reason = "rejected", "Kennung und Zeitpunkt fehlen."
			out = append(out, r)
			continue
		}
		r.ClientUUID = *st.ClientUUID
		if allow != nil && !allow(st) {
			r.Result, r.Reason = "rejected", "Zu viele Versuche für diese Personalnummer."
			out = append(out, r)
			continue
		}
		res, err := s.TerminalStamp(ctx, t, st)
		switch {
		case err == nil && res.Duplicate:
			r.Result = "duplicate"
		case err == nil:
			r.Result = "applied"
		default:
			r.Result = "rejected"
			if ae, ok := apperr.As(err); ok {
				r.Reason = ae.Detail
			} else {
				r.Reason = "Interner Fehler."
			}
		}
		out = append(out, r)
	}
	return out, nil
}

// MyBadge returns the caller's terminal badge code (for the QR code), creating it on first use.
func (s *Service) MyBadge(ctx context.Context, a Actor) (string, error) {
	self, err := a.Self()
	if err != nil {
		return "", err
	}
	var badge string
	err = s.tx(ctx, a, func(q *store.Queries) error {
		e, err := q.GetEmployee(ctx, self)
		if err != nil {
			return err
		}
		if e.TerminalBadge != "" {
			badge = e.TerminalBadge
			return nil
		}
		if a.Demo && s.Cfg.DemoMode {
			return apperr.Forbidden("In der Demo können keine Ausweise erzeugt werden.")
		}
		badge, err = newBadge()
		if err != nil {
			return err
		}
		return q.SetEmployeeBadge(ctx, store.SetEmployeeBadgeParams{ID: self, TerminalBadge: badge})
	})
	return badge, err
}

// RotateBadge replaces an employee's badge, e.g. after loss (self or HR).
func (s *Service) RotateBadge(ctx context.Context, a Actor, emp uuid.UUID) (string, error) {
	isSelf := a.EmployeeID.Valid && a.EmployeeID.UUID == emp
	if !isSelf && !a.Is(RoleHR) {
		return "", apperr.Forbidden("Nur die Personalabteilung oder der Mitarbeiter selbst kann den Ausweis erneuern.")
	}
	badge, err := newBadge()
	if err != nil {
		return "", err
	}
	err = s.tx(ctx, a, func(q *store.Queries) error {
		if _, err := q.GetEmployee(ctx, emp); err != nil {
			return apperr.NotFound("Der Mitarbeiter")
		}
		if err := q.SetEmployeeBadge(ctx, store.SetEmployeeBadgeParams{ID: emp, TerminalBadge: badge}); err != nil {
			return err
		}
		return audit(ctx, q, a, "employee.badge_rotated", "employee", emp, nil)
	})
	return badge, err
}

func newBadge() (string, error) {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "zwb_" + base64.RawURLEncoding.EncodeToString(b), nil
}
