-- name: GetUserByEmail :one
SELECT * FROM users WHERE lower(email) = lower(sqlc.arg(email));

-- name: GetUser :one
SELECT * FROM users WHERE id = $1;

-- name: CreateUser :one
INSERT INTO users (email, password_hash, display_name, locale, is_demo, demo_featured)
VALUES ($1, $2, $3, $4, $5, $6) RETURNING *;

-- name: TouchLogin :exec
UPDATE users SET last_login_at = now() WHERE id = $1;

-- name: UpdateUserProfile :one
UPDATE users SET display_name = $2, locale = $3 WHERE id = $1 RETURNING *;

-- name: UpdateUserPassword :exec
UPDATE users SET password_hash = $2 WHERE id = $1;

-- name: SetUserDisabled :exec
UPDATE users SET disabled = $2 WHERE id = $1;

-- name: ListMembershipsForUser :many
SELECT m.*, t.name AS tenant_name, t.slug AS tenant_slug, t.suspended_at AS tenant_suspended_at
FROM memberships m JOIN tenants t ON t.id = m.tenant_id
WHERE m.user_id = $1 ORDER BY t.name;

-- name: GetMembership :one
SELECT m.*, t.name AS tenant_name, t.slug AS tenant_slug, t.suspended_at AS tenant_suspended_at
FROM memberships m JOIN tenants t ON t.id = m.tenant_id
WHERE m.user_id = $1 AND m.tenant_id = $2;

-- name: LedTeamIDs :many
SELECT id FROM teams WHERE lead_employee_id = $1;

-- name: InsertRefreshToken :one
INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, family_id, expires_at, user_agent)
VALUES ($1, $2, $3, $4, $5, $6) RETURNING *;

-- name: GetRefreshTokenByHash :one
SELECT * FROM refresh_tokens WHERE token_hash = $1;

-- name: RevokeRefreshToken :exec
UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL;

-- name: RevokeRefreshFamily :exec
UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL;

-- name: RevokeAllUserTokens :exec
UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL;

-- name: ListActiveSessions :many
SELECT DISTINCT ON (family_id) id, family_id, user_agent, created_at, expires_at
FROM refresh_tokens
WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
ORDER BY family_id, created_at DESC;

-- name: GetRefreshToken :one
SELECT * FROM refresh_tokens WHERE id = $1;

-- name: DeleteExpiredRefreshTokens :exec
DELETE FROM refresh_tokens WHERE expires_at < now() - interval '1 day';

-- name: ListDemoAccounts :many
SELECT DISTINCT ON (u.demo_featured) u.email, u.display_name,
  coalesce(m.role, 'platform')::text AS role, coalesce(t.name, 'ZeitWerk Plattform')::text AS tenant_name, u.demo_featured
FROM users u LEFT JOIN memberships m ON m.user_id = u.id LEFT JOIN tenants t ON t.id = m.tenant_id
WHERE u.is_demo AND u.demo_featured IS NOT NULL AND NOT u.disabled
ORDER BY u.demo_featured, t.name;
