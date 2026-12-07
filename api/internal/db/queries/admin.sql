-- name: ListWageTypes :many
SELECT * FROM wage_types ORDER BY code;

-- name: UpsertWageType :one
INSERT INTO wage_types (tenant_id, code, name, kind) VALUES ($1, $2, $3, $4)
ON CONFLICT (tenant_id, kind) DO UPDATE SET code = EXCLUDED.code, name = EXCLUDED.name RETURNING *;

-- name: ListPayrollExports :many
SELECT id, tenant_id, year, month, created_by, line_count, employee_count, sha256, downloaded_count, created_at
FROM payroll_exports ORDER BY year DESC, month DESC, created_at DESC;

-- name: GetPayrollExport :one
SELECT * FROM payroll_exports WHERE id = $1;

-- name: InsertPayrollExport :one
INSERT INTO payroll_exports (tenant_id, year, month, created_by, line_count, employee_count, sha256, csv)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, tenant_id, year, month, created_by, line_count, employee_count, sha256, downloaded_count, created_at;

-- name: InsertPayrollLine :exec
INSERT INTO payroll_export_lines (tenant_id, export_id, employee_id, personnel_no, wage_type_code, quantity_hours)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: ListPayrollLines :many
SELECT l.*, e.first_name, e.last_name FROM payroll_export_lines l JOIN employees e ON e.id = l.employee_id
WHERE l.export_id = $1 ORDER BY l.personnel_no, l.wage_type_code;

-- name: CountDownload :exec
UPDATE payroll_exports SET downloaded_count = downloaded_count + 1 WHERE id = $1;

-- name: InsertAudit :exec
INSERT INTO audit_events (tenant_id, actor_id, action, entity, entity_id, detail, ip) VALUES ($1, $2, $3, $4, $5, $6, $7);

-- name: ListAudit :many
SELECT a.*, coalesce(u.display_name, 'System')::text AS actor_name FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
WHERE (sqlc.arg(entity)::text = '' OR a.entity = sqlc.arg(entity))
  AND (sqlc.arg(action)::text = '' OR a.action ILIKE sqlc.arg(action) || '%')
ORDER BY a.created_at DESC LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: InsertNotification :exec
INSERT INTO notifications (tenant_id, user_id, kind, title, body, link) VALUES ($1, $2, $3, $4, $5, $6);

-- name: ListNotifications :many
SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50;

-- name: CountUnreadNotifications :one
SELECT count(*)::int FROM notifications WHERE user_id = $1 AND read_at IS NULL;

-- name: MarkNotificationRead :exec
UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 AND read_at IS NULL;

-- name: MarkAllNotificationsRead :exec
UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL;

-- name: ListDataRequests :many
SELECT d.*, e.first_name, e.last_name, e.personnel_no FROM data_requests d JOIN employees e ON e.id = d.employee_id
WHERE (sqlc.narg(employee_id)::uuid IS NULL OR d.employee_id = sqlc.narg(employee_id))
ORDER BY d.created_at DESC;

-- name: GetDataRequest :one
SELECT * FROM data_requests WHERE id = $1;

-- name: InsertDataRequest :one
INSERT INTO data_requests (tenant_id, employee_id, kind, note, requested_by) VALUES ($1, $2, $3, $4, $5) RETURNING *;

-- name: CompleteDataRequest :one
UPDATE data_requests SET status = $2, handled_by = $3, handled_at = now(), note = $4 WHERE id = $1 AND status = 'open' RETURNING *;

-- name: EnqueueJob :exec
INSERT INTO jobs (kind, run_after, payload) VALUES ($1, $2, $3);

-- name: ClaimJob :one
UPDATE jobs SET locked_at = now(), attempts = attempts + 1
WHERE id = (SELECT id FROM jobs WHERE done_at IS NULL AND run_after <= now() AND (locked_at IS NULL OR locked_at < now() - interval '10 minutes')
            ORDER BY run_after FOR UPDATE SKIP LOCKED LIMIT 1)
RETURNING *;

-- name: FinishJob :exec
UPDATE jobs SET done_at = now(), last_error = '' WHERE id = $1;

-- name: FailJob :exec
UPDATE jobs SET locked_at = NULL, last_error = $2, run_after = now() + (interval '1 minute' * attempts * attempts),
  done_at = CASE WHEN attempts >= 5 THEN now() ELSE NULL END WHERE id = $1;

-- name: HasPendingJob :one
SELECT EXISTS (SELECT 1 FROM jobs WHERE kind = $1 AND done_at IS NULL AND run_after::date = sqlc.arg(day)::date)::bool;

-- name: PurgeOldJobs :exec
DELETE FROM jobs WHERE done_at < now() - interval '14 days';

-- name: GetEmployeeByBadge :one
SELECT * FROM employees WHERE terminal_badge = $1 AND terminal_badge <> '';

-- name: SetEmployeeBadge :exec
UPDATE employees SET terminal_badge = $2 WHERE id = $1;

-- name: AnonymizeEmployee :exec
UPDATE employees SET first_name = 'Gelöscht', last_name = 'Person ' || personnel_no, email = '', phone = '',
  birth_date = NULL, street = '', zip = '', city = '', terminal_pin_hash = '', terminal_badge = ''
WHERE id = $1;

-- name: UsersForEmployee :many
SELECT user_id FROM memberships WHERE employee_id = $1;

-- name: AnonymizeUser :exec
UPDATE users SET email = 'geloescht-' || id::text || '@invalid.example', display_name = 'Gelöschte Person',
  password_hash = '!', disabled = true WHERE id = $1;

-- name: DeleteEmployeeAvailability :exec
DELETE FROM availabilities WHERE employee_id = $1;

-- name: ClearEntryGeo :exec
UPDATE time_entries SET geo_lat = NULL, geo_lng = NULL WHERE employee_id = $1 AND (geo_lat IS NOT NULL OR geo_lng IS NOT NULL);

-- name: DeleteOldNotifications :exec
DELETE FROM notifications WHERE created_at < now() - interval '180 days';
