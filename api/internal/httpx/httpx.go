// Package httpx contains JSON encoding, problem details and middleware.
package httpx

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// JSON writes v with status.
func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

// Problem is an RFC 9457 problem document.
type Problem struct {
	Type      string            `json:"type"`
	Title     string            `json:"title"`
	Status    int               `json:"status"`
	Detail    string            `json:"detail,omitempty"`
	Instance  string            `json:"instance,omitempty"`
	Code      string            `json:"code"`
	Errors    map[string]string `json:"errors,omitempty"`
	RequestID string            `json:"requestId,omitempty"`
}

// WriteError maps any error to a problem response. Unknown errors become 500
// without leaking internals.
func WriteError(w http.ResponseWriter, r *http.Request, err error) {
	ae, ok := apperr.As(err)
	if !ok {
		ae = fromDB(err)
		if ae != nil && ae.Status == http.StatusForbidden {
			// A row-level-security refusal always means a bug or an attack: keep the cause.
			slog.WarnContext(r.Context(), "database refused access", "err", err, "path", r.URL.Path, "request_id", middleware.GetReqID(r.Context()))
		}
	}
	if ae == nil {
		slog.ErrorContext(r.Context(), "unhandled error", "err", err, "path", r.URL.Path, "request_id", middleware.GetReqID(r.Context()))
		ae = &apperr.Error{Status: 500, Code: "internal", Detail: "Ein unerwarteter Fehler ist aufgetreten."}
	}
	p := map[string]any{
		"type":      "https://zeitwerk.app/problems/" + strings.ReplaceAll(ae.Code, ".", "-"),
		"title":     http.StatusText(ae.Status),
		"status":    ae.Status,
		"detail":    ae.Detail,
		"instance":  r.URL.Path,
		"code":      ae.Code,
		"requestId": middleware.GetReqID(r.Context()),
	}
	if len(ae.Fields) > 0 {
		p["errors"] = ae.Fields
	}
	for k, v := range ae.Extra {
		p[k] = v
	}
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(ae.Status)
	_ = json.NewEncoder(w).Encode(p)
}

// fromDB maps well-known database errors.
func fromDB(err error) *apperr.Error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound("Der Datensatz")
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code {
		case "23505":
			return apperr.Conflict("conflict.duplicate", "Ein Eintrag mit diesen Daten existiert bereits.")
		case "23503":
			return apperr.Conflict("conflict.reference", "Der Eintrag wird noch verwendet oder verweist auf einen unbekannten Datensatz.")
		case "23P01":
			return apperr.Conflict("conflict.overlap", "Der Zeitraum überschneidet sich mit einem bestehenden Eintrag.")
		case "23514", "22P02", "22007", "22008":
			return apperr.BadRequest("invalid_value", "Ein Wert ist ungültig.")
		case "P0001":
			return apperr.Conflict("conflict.immutable", "Erfasste Zeiten können nicht geändert werden. Bitte stellen Sie einen Korrekturantrag.")
		case "42501":
			return apperr.Forbidden("Kein Zugriff auf diesen Datensatz.")
		}
	}
	return nil
}

// Decode reads a JSON body into T, rejecting unknown fields and oversized bodies.
func Decode[T any](r *http.Request) (T, error) {
	var v T
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&v); err != nil {
		if errors.Is(err, io.EOF) {
			return v, apperr.BadRequest("body.empty", "Der Anfrageinhalt fehlt.")
		}
		return v, apperr.BadRequest("body.invalid", "Der Anfrageinhalt ist kein gültiges JSON: "+err.Error())
	}
	return v, nil
}

// PathUUID parses a UUID path parameter.
func PathUUID(r *http.Request, name string) (uuid.UUID, error) {
	id, err := uuid.Parse(chi.URLParam(r, name))
	if err != nil {
		return uuid.Nil, apperr.NotFound("Der Datensatz")
	}
	return id, nil
}

// Query helpers ------------------------------------------------------------

// Q wraps url query access with validation.
type Q struct {
	r    *http.Request
	errs apperr.V
}

// NewQ starts query parsing.
func NewQ(r *http.Request) *Q { return &Q{r: r, errs: apperr.V{}} }

func (q *Q) Str(name string) string { return strings.TrimSpace(q.r.URL.Query().Get(name)) }

func (q *Q) UUID(name string) uuid.NullUUID {
	s := q.Str(name)
	if s == "" {
		return uuid.NullUUID{}
	}
	id, err := uuid.Parse(s)
	q.errs.Check(err != nil, name, "Ungültige ID.")
	return uuid.NullUUID{UUID: id, Valid: err == nil}
}

func (q *Q) Date(name string, def types.Date) types.Date {
	s := q.Str(name)
	if s == "" {
		return def
	}
	d, err := types.ParseDate(s)
	q.errs.Check(err != nil, name, "Ungültiges Datum (JJJJ-MM-TT).")
	if err != nil {
		return def
	}
	return d
}

func (q *Q) Int(name string, def, min, max int) int {
	s := q.Str(name)
	if s == "" {
		return def
	}
	n, err := strconv.Atoi(s)
	q.errs.Check(err != nil || n < min || n > max, name, "Ungültige Zahl.")
	if err != nil || n < min || n > max {
		return def
	}
	return n
}

func (q *Q) Bool(name string) bool { return q.Str(name) == "true" || q.Str(name) == "1" }

// Err returns validation errors.
func (q *Q) Err() error { return q.errs.Err() }

// Page holds pagination input.
type Page struct{ Limit, Offset int }

// Paging reads ?page=&pageSize= with the shared names of all projects.
func (q *Q) Paging() Page {
	size := q.Int("pageSize", 25, 1, 200)
	page := q.Int("page", 1, 1, 100000)
	return Page{Limit: size, Offset: (page - 1) * size}
}

// List is the paginated list envelope.
type List[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}

// ctx keys
type ctxKey int

const clientIPKey ctxKey = 1

// ClientIP returns the caller IP set by the RealIP middleware.
func ClientIP(ctx context.Context) string {
	if v, ok := ctx.Value(clientIPKey).(string); ok {
		return v
	}
	return ""
}

// WithClientIP stores the caller IP.
func WithClientIP(ctx context.Context, ip string) context.Context {
	return context.WithValue(ctx, clientIPKey, ip)
}
