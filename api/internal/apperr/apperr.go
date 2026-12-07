// Package apperr defines errors that know their HTTP meaning. They are turned
// into RFC 9457 problem details in exactly one place (httpx.WriteError).
package apperr

import (
	"errors"
	"fmt"
	"net/http"
)

// Error is a client-facing error.
type Error struct {
	Status int               // HTTP status
	Code   string            // stable machine-readable code, e.g. "time.already_clocked_in"
	Detail string            // human-readable German message
	Fields map[string]string // per-field validation messages
	Extra  map[string]any    // additional problem members
}

func (e *Error) Error() string { return fmt.Sprintf("%d %s: %s", e.Status, e.Code, e.Detail) }

func newErr(status int, code, detail string) *Error {
	return &Error{Status: status, Code: code, Detail: detail}
}

// Constructors for the common cases.
func BadRequest(code, detail string) *Error { return newErr(http.StatusBadRequest, code, detail) }
func Unauthorized(detail string) *Error {
	return newErr(http.StatusUnauthorized, "auth.unauthorized", detail)
}
func Forbidden(detail string) *Error { return newErr(http.StatusForbidden, "auth.forbidden", detail) }
func NotFound(what string) *Error {
	return newErr(http.StatusNotFound, "not_found", what+" wurde nicht gefunden.")
}
func Conflict(code, detail string) *Error { return newErr(http.StatusConflict, code, detail) }
func Unprocessable(code, detail string) *Error {
	return newErr(http.StatusUnprocessableEntity, code, detail)
}
func TooMany(detail string) *Error { return newErr(http.StatusTooManyRequests, "rate_limited", detail) }

// Validation returns a 422 with field messages.
func Validation(fields map[string]string) *Error {
	return &Error{Status: http.StatusUnprocessableEntity, Code: "validation", Detail: "Bitte prüfen Sie die markierten Felder.", Fields: fields}
}

// With attaches extra problem members.
func (e *Error) With(key string, v any) *Error {
	if e.Extra == nil {
		e.Extra = map[string]any{}
	}
	e.Extra[key] = v
	return e
}

// As extracts an *Error.
func As(err error) (*Error, bool) {
	var e *Error
	ok := errors.As(err, &e)
	return e, ok
}

// V collects validation messages.
type V map[string]string

// Check records msg for field when bad is true.
func (v V) Check(bad bool, field, msg string) {
	if bad {
		if _, exists := v[field]; !exists {
			v[field] = msg
		}
	}
}

// Err returns a validation error when messages were collected.
func (v V) Err() error {
	if len(v) == 0 {
		return nil
	}
	return Validation(v)
}
