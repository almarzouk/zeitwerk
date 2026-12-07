// Package handler maps HTTP requests under /api/v1 to the service layer.
// Every route is declared once in a table that drives both the chi router and
// the generated OpenAPI document.
package handler

import (
	"context"
	"net/http"
	"reflect"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/httpx"
	"github.com/almarzouk/zeitwerk/api/internal/service"
)

// Auth says how a route is authenticated.
type Auth int

const (
	// AuthUser needs a signed-in user (access cookie or bearer token).
	AuthUser Auth = iota
	// AuthPublic needs nothing.
	AuthPublic
	// AuthTerminal needs a terminal device key.
	AuthTerminal
)

// QueryParam documents a query string parameter.
type QueryParam struct {
	Name, Type, Description string
}

// Route is one API operation.
type Route struct {
	Method  string
	Path    string // relative to /api/v1, chi syntax
	Tag     string
	Summary string
	Auth    Auth
	Roles   []string // documentation only; services enforce access
	DemoOK  bool     // allowed for read-only demo sessions despite being a write
	// Scope says who may call the route: company users (default), platform
	// admins only, or both (own profile and session).
	Scope   Scope
	Status  int
	In      reflect.Type
	Out     reflect.Type
	Query   []QueryParam
	Raw     string // content type of a non-JSON response
	handler http.HandlerFunc
}

// Scope separates company routes from platform routes.
type Scope int

// Route scopes.
const (
	ScopeCompany Scope = iota
	ScopePlatform
	ScopeAny
)

type ctxKey int

const (
	actorKey ctxKey = iota + 1
	terminalKey
)

func actorFrom(r *http.Request) service.Actor {
	a, _ := r.Context().Value(actorKey).(service.Actor)
	return a
}

func terminalFrom(r *http.Request) service.TerminalCtx {
	t, _ := r.Context().Value(terminalKey).(service.TerminalCtx)
	return t
}

func withActor(ctx context.Context, a service.Actor) context.Context {
	return context.WithValue(ctx, actorKey, a)
}

// endpoint is a handler with its documented types.
type endpoint struct {
	in, out reflect.Type
	status  int
	raw     string
	fn      http.HandlerFunc
}

func typeOf[T any]() reflect.Type { return reflect.TypeOf((*T)(nil)).Elem() }

// get wraps a read operation returning JSON.
func get[O any](fn func(r *http.Request, a service.Actor) (O, error)) endpoint {
	return endpoint{out: typeOf[O](), status: http.StatusOK, fn: func(w http.ResponseWriter, r *http.Request) {
		out, err := fn(r, actorFrom(r))
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		httpx.JSON(w, http.StatusOK, out)
	}}
}

// body wraps an operation with a JSON request body.
func body[I, O any](status int, fn func(r *http.Request, a service.Actor, in I) (O, error)) endpoint {
	return endpoint{in: typeOf[I](), out: typeOf[O](), status: status, fn: func(w http.ResponseWriter, r *http.Request) {
		in, err := httpx.Decode[I](r)
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		out, err := fn(r, actorFrom(r), in)
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		httpx.JSON(w, status, out)
	}}
}

// action wraps a write operation without a request body.
func action[O any](status int, fn func(r *http.Request, a service.Actor) (O, error)) endpoint {
	return endpoint{out: typeOf[O](), status: status, fn: func(w http.ResponseWriter, r *http.Request) {
		out, err := fn(r, actorFrom(r))
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		httpx.JSON(w, status, out)
	}}
}

// noContent wraps an operation that returns 204.
func noContent(fn func(r *http.Request, a service.Actor) error) endpoint {
	return endpoint{status: http.StatusNoContent, fn: func(w http.ResponseWriter, r *http.Request) {
		if err := fn(r, actorFrom(r)); err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}}
}

// bodyNoContent wraps an operation with a body that returns 204.
func bodyNoContent[I any](fn func(r *http.Request, a service.Actor, in I) error) endpoint {
	return endpoint{in: typeOf[I](), status: http.StatusNoContent, fn: func(w http.ResponseWriter, r *http.Request) {
		in, err := httpx.Decode[I](r)
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		if err := fn(r, actorFrom(r), in); err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}}
}

// pid reads the {id} path parameter.
func pid(r *http.Request) (uuid.UUID, error) { return httpx.PathUUID(r, "id") }

// table collects routes.
type table struct {
	routes []Route
}

func (t *table) add(method, path, tag, summary string, e endpoint, opts ...func(*Route)) {
	rt := Route{Method: method, Path: path, Tag: tag, Summary: summary, In: e.in, Out: e.out, Status: e.status, Raw: e.raw, handler: e.fn}
	for _, o := range opts {
		o(&rt)
	}
	t.routes = append(t.routes, rt)
}

func public(r *Route)       { r.Auth = AuthPublic }
func terminalAuth(r *Route) { r.Auth = AuthTerminal }
func demoOK(r *Route)       { r.DemoOK = true }
func platformOnly(r *Route) { r.Scope = ScopePlatform; r.Roles = []string{service.RolePlatform} }
func anyScope(r *Route)     { r.Scope = ScopeAny }

func roles(rs ...string) func(*Route) { return func(r *Route) { r.Roles = rs } }

func query(ps ...string) func(*Route) {
	return func(r *Route) {
		for _, p := range ps {
			name, typ, _ := strings.Cut(p, ":")
			if typ == "" {
				typ = "string"
			}
			r.Query = append(r.Query, QueryParam{Name: name, Type: typ})
		}
	}
}

// isWrite reports whether a method changes state.
func isWrite(method string) bool {
	return method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions
}

// mount registers the routes on a chi router with the right middleware per route.
func (h *Handler) mount(r chi.Router, routes []Route) {
	for _, rt := range routes {
		rt := rt
		var hf http.Handler = rt.handler
		switch rt.Auth {
		case AuthUser:
			if isWrite(rt.Method) {
				hf = h.idempotent(hf)
			}
			hf = h.userMW(rt.DemoOK, rt.Scope)(hf)
		case AuthTerminal:
			hf = h.requireTerminal(hf)
		}
		if isWrite(rt.Method) {
			hf = h.csrf(hf)
		}
		r.Method(rt.Method, rt.Path, hf)
	}
}

// demoBlocked is the error for writes in the read-only demo.
func demoBlocked() error {
	return &apperr.Error{Status: http.StatusForbidden, Code: "demo.read_only", Detail: "Die Demo ist schreibgeschützt. Änderungen werden nicht gespeichert."}
}
