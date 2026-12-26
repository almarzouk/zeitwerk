-- Platform queries run with RLS bypass and are only reachable by platform admins.

-- name: PlatformTenants :many
SELECT t.id, t.name, t.slug, t.industry, t.city, t.state_code, t.plan, t.suspended_at, t.suspended_reason, t.created_at,
  (SELECT count(*) FROM employees e WHERE e.tenant_id = t.id AND (e.exit_date IS NULL OR e.exit_date >= current_date))::int AS active_employees,
  (SELECT count(*) FROM memberships m WHERE m.tenant_id = t.id)::int AS users,
  (SELECT count(*) FROM time_entries te WHERE te.tenant_id = t.id AND te.started_at > now() - interval '30 days')::int AS entries_30d,
  coalesce((SELECT max(te.started_at) FROM time_entries te WHERE te.tenant_id = t.id), t.created_at)::timestamptz AS last_activity_at
FROM tenants t
ORDER BY t.name;

-- name: PlatformCounts :one
SELECT
  (SELECT count(*) FROM tenants)::int AS tenants,
  (SELECT count(*) FROM tenants WHERE suspended_at IS NOT NULL)::int AS suspended,
  (SELECT count(*) FROM employees WHERE exit_date IS NULL OR exit_date >= current_date)::int AS active_employees,
  (SELECT count(*) FROM users WHERE NOT is_platform_admin)::int AS users,
  (SELECT count(*) FROM users WHERE NOT is_platform_admin AND last_login_at > now() - interval '7 days')::int AS active_users_7d,
  (SELECT count(*) FROM time_entries WHERE started_at > now() - interval '30 days')::int AS entries_30d,
  (SELECT count(*) FROM absences WHERE created_at > now() - interval '30 days')::int AS absences_30d,
  (SELECT count(*) FROM payroll_exports WHERE created_at > now() - interval '30 days')::int AS exports_30d;

-- name: PlatformEntriesPerDay :many
SELECT (started_at AT TIME ZONE 'Europe/Berlin')::date AS day, count(*)::int AS entries
FROM time_entries
WHERE started_at > now() - make_interval(days => sqlc.arg(days)::int)
GROUP BY 1 ORDER BY 1;

-- name: UpdateTenantPlatform :one
UPDATE tenants SET plan = sqlc.arg(plan),
  suspended_at = CASE WHEN sqlc.arg(suspended)::boolean THEN coalesce(suspended_at, now()) ELSE NULL END,
  suspended_reason = CASE WHEN sqlc.arg(suspended)::boolean THEN sqlc.arg(reason)::text ELSE '' END
WHERE id = sqlc.arg(id) RETURNING *;

-- name: ListPrivatePlatformAdmins :many
SELECT email, password_hash, display_name, locale FROM users WHERE is_platform_admin AND NOT is_demo;

-- name: CreatePlatformAdmin :one
INSERT INTO users (email, password_hash, display_name, locale, is_demo, demo_featured, is_platform_admin)
VALUES (sqlc.arg(email), sqlc.arg(password_hash), sqlc.arg(display_name), sqlc.arg(locale), sqlc.arg(is_demo), sqlc.narg(demo_featured), true)
RETURNING *;

-- name: PromotePlatformAdmin :exec
UPDATE users SET is_platform_admin = true, password_hash = $2, disabled = false WHERE id = $1;
