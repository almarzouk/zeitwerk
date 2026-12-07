package handler

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"io"
	"net/http"

	"github.com/jackc/pgx/v5"

	"github.com/almarzouk/zeitwerk/api/internal/apperr"
	"github.com/almarzouk/zeitwerk/api/internal/httpx"
)

// IdempotencyHeader lets clients retry a write safely (RFC draft
// "The Idempotency-Key HTTP Header Field"). The first response for a key is
// stored for 24 hours and replayed for the same user, method, path and body.
const IdempotencyHeader = "Idempotency-Key"

const maxIdempotentBody = 1 << 20

type recorder struct {
	http.ResponseWriter
	status int
	buf    bytes.Buffer
}

func (r *recorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (r *recorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	if r.buf.Len() < maxIdempotentBody {
		r.buf.Write(b)
	}
	return r.ResponseWriter.Write(b)
}

// idempotent must run after authentication so the actor is known.
func (h *Handler) idempotent(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get(IdempotencyHeader)
		if key == "" || h.S.DB == nil {
			next.ServeHTTP(w, r)
			return
		}
		if len(key) > 128 {
			httpx.WriteError(w, r, apperr.BadRequest("idempotency.invalid", "Der Idempotency-Key darf höchstens 128 Zeichen lang sein."))
			return
		}
		a := actorFrom(r)
		body, err := io.ReadAll(io.LimitReader(r.Body, maxIdempotentBody+1))
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		sum := sha256.Sum256(body)
		ctx := r.Context()
		pool := h.S.DB.Pool

		_, _ = pool.Exec(ctx, `DELETE FROM idempotency_keys WHERE user_id = $1 AND created_at < now() - interval '24 hours'`, a.UserID)
		tag, err := pool.Exec(ctx, `INSERT INTO idempotency_keys (user_id, key, method, path, body_hash)
			VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, a.UserID, key, r.Method, r.URL.Path, sum[:])
		if err != nil {
			httpx.WriteError(w, r, err)
			return
		}
		if tag.RowsAffected() == 0 {
			var method, path string
			var hash []byte
			var status *int
			var ctype *string
			var resp []byte
			err := pool.QueryRow(ctx, `SELECT method, path, body_hash, status, content_type, response
				FROM idempotency_keys WHERE user_id = $1 AND key = $2`, a.UserID, key).
				Scan(&method, &path, &hash, &status, &ctype, &resp)
			switch {
			case errors.Is(err, pgx.ErrNoRows):
				httpx.WriteError(w, r, apperr.Conflict("idempotency.in_progress", "Die Anfrage wird gerade verarbeitet. Bitte erneut versuchen."))
			case err != nil:
				httpx.WriteError(w, r, err)
			case method != r.Method || path != r.URL.Path || !bytes.Equal(hash, sum[:]):
				httpx.WriteError(w, r, apperr.Unprocessable("idempotency.mismatch", "Dieser Idempotency-Key wurde bereits für eine andere Anfrage verwendet."))
			case status == nil:
				httpx.WriteError(w, r, apperr.Conflict("idempotency.in_progress", "Die Anfrage wird gerade verarbeitet. Bitte erneut versuchen."))
			default:
				if ctype != nil {
					w.Header().Set("Content-Type", *ctype)
				}
				w.Header().Set("Idempotent-Replayed", "true")
				w.WriteHeader(*status)
				_, _ = w.Write(resp)
			}
			return
		}

		rec := &recorder{ResponseWriter: w}
		next.ServeHTTP(rec, r)
		if rec.status >= 500 || rec.status == 0 || rec.buf.Len() >= maxIdempotentBody {
			// Not worth replaying: let the client retry for real.
			_, _ = pool.Exec(ctx, `DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2`, a.UserID, key)
			return
		}
		_, _ = pool.Exec(ctx, `UPDATE idempotency_keys SET status = $3, content_type = $4, response = $5
			WHERE user_id = $1 AND key = $2`, a.UserID, key, rec.status, w.Header().Get("Content-Type"), rec.buf.Bytes())
	})
}
