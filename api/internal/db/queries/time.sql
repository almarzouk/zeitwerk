-- name: LockEmployee :exec
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg(employee_id)::uuid::text, 0));

-- name: GetOpenEntry :one
SELECT * FROM time_entries WHERE employee_id = $1 AND ended_at IS NULL AND NOT is_void;

-- name: GetEntry :one
SELECT * FROM time_entries WHERE id = $1;

-- name: GetEntryByClientUUID :one
SELECT * FROM time_entries WHERE client_uuid = $1;

-- name: InsertEntry :one
INSERT INTO time_entries (tenant_id, employee_id, started_at, ended_at, source, location_id, terminal_id, client_uuid,
  supersedes_id, is_void, geo_lat, geo_lng, note, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *;

-- name: CloseEntry :one
UPDATE time_entries SET ended_at = $2 WHERE id = $1 AND ended_at IS NULL RETURNING *;

-- name: IsSuperseded :one
SELECT EXISTS (SELECT 1 FROM time_entries WHERE supersedes_id = $1)::bool;

-- name: ListEffectiveEntries :many
-- Effective = not void and not superseded by a later correction.
SELECT t.* FROM time_entries t
WHERE t.employee_id = $1 AND NOT t.is_void
  AND t.started_at < sqlc.arg(until)::timestamptz AND coalesce(t.ended_at, now()) > sqlc.arg(since)::timestamptz
  AND NOT EXISTS (SELECT 1 FROM time_entries s WHERE s.supersedes_id = t.id)
ORDER BY t.started_at;

-- name: ListEffectiveEntriesForEmployees :many
SELECT t.* FROM time_entries t
WHERE t.employee_id = ANY(sqlc.arg(ids)::uuid[]) AND NOT t.is_void
  AND t.started_at < sqlc.arg(until)::timestamptz AND coalesce(t.ended_at, now()) > sqlc.arg(since)::timestamptz
  AND NOT EXISTS (SELECT 1 FROM time_entries s WHERE s.supersedes_id = t.id)
ORDER BY t.employee_id, t.started_at;

-- name: ListEntryChain :many
WITH RECURSIVE back AS (
  SELECT * FROM time_entries WHERE time_entries.id = $1
  UNION ALL
  SELECT t.* FROM time_entries t JOIN back b ON t.id = b.supersedes_id
)
SELECT * FROM back ORDER BY created_at;

-- name: ListBreaksForEntries :many
SELECT * FROM time_entry_breaks WHERE entry_id = ANY(sqlc.arg(ids)::uuid[]) ORDER BY started_at;

-- name: GetOpenBreak :one
SELECT * FROM time_entry_breaks WHERE entry_id = $1 AND ended_at IS NULL;

-- name: InsertBreak :one
INSERT INTO time_entry_breaks (tenant_id, entry_id, started_at, ended_at) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: CloseBreak :one
UPDATE time_entry_breaks SET ended_at = $2 WHERE id = $1 AND ended_at IS NULL RETURNING *;

-- name: ListOpenEntriesOlderThan :many
SELECT * FROM time_entries WHERE ended_at IS NULL AND NOT is_void AND started_at < $1;

-- name: ListPresence :many
SELECT e.id AS employee_id, e.first_name, e.last_name, e.job_title, e.team_id, coalesce(tm.name, '')::text AS team_name,
  coalesce(l.name, '')::text AS location_name,
  t.id AS entry_id, t.started_at, coalesce(t.source, '')::text AS source, br.started_at AS break_since
FROM employees e
LEFT JOIN time_entries t ON t.employee_id = e.id AND t.ended_at IS NULL AND NOT t.is_void
LEFT JOIN time_entry_breaks br ON br.entry_id = t.id AND br.ended_at IS NULL
LEFT JOIN teams tm ON tm.id = e.team_id
LEFT JOIN locations l ON l.id = e.location_id
WHERE (e.exit_date IS NULL OR e.exit_date >= current_date)
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
  AND (sqlc.narg(location_id)::uuid IS NULL OR e.location_id = sqlc.narg(location_id))
ORDER BY (t.id IS NULL), e.last_name;

-- name: ListCorrections :many
SELECT c.*, e.first_name, e.last_name, e.personnel_no FROM time_corrections c JOIN employees e ON e.id = c.employee_id
WHERE (sqlc.narg(status)::text IS NULL OR c.status = sqlc.narg(status))
  AND (sqlc.narg(employee_id)::uuid IS NULL OR c.employee_id = sqlc.narg(employee_id))
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
ORDER BY c.created_at DESC LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: GetCorrection :one
SELECT * FROM time_corrections WHERE id = $1;

-- name: InsertCorrection :one
INSERT INTO time_corrections (tenant_id, employee_id, kind, original_entry_id, work_date, started_at, ended_at, break_minutes, reason, requested_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *;

-- name: DecideCorrection :one
UPDATE time_corrections SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4, resulting_entry_id = $5
WHERE id = $1 AND status = 'pending' RETURNING *;

-- name: WithdrawCorrection :one
UPDATE time_corrections SET status = 'withdrawn' WHERE id = $1 AND status = 'pending' RETURNING *;

-- name: UpsertViolation :exec
INSERT INTO rule_violations (tenant_id, employee_id, work_date, rule, severity, detail)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (employee_id, work_date, rule) DO UPDATE SET severity = EXCLUDED.severity, detail = EXCLUDED.detail;

-- name: DeleteViolationsNotIn :exec
DELETE FROM rule_violations WHERE employee_id = $1 AND work_date = $2 AND NOT (rule = ANY(sqlc.arg(keep)::text[])) AND acknowledged_at IS NULL;

-- name: ListViolations :many
SELECT v.*, e.first_name, e.last_name, e.personnel_no, coalesce(t.name, '')::text AS team_name
FROM rule_violations v JOIN employees e ON e.id = v.employee_id LEFT JOIN teams t ON t.id = e.team_id
WHERE v.work_date BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day)
  AND (sqlc.narg(employee_id)::uuid IS NULL OR v.employee_id = sqlc.narg(employee_id))
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
  AND (sqlc.arg(open_only)::bool = false OR v.acknowledged_at IS NULL)
ORDER BY v.work_date DESC, e.last_name LIMIT 500;

-- name: GetViolation :one
SELECT * FROM rule_violations WHERE id = $1;

-- name: AcknowledgeViolation :one
UPDATE rule_violations SET acknowledged_by = $2, acknowledged_at = now(), ack_note = $3 WHERE id = $1 RETURNING *;

-- name: GetAccount :one
SELECT * FROM time_accounts WHERE employee_id = $1;

-- name: UpsertAccount :exec
INSERT INTO time_accounts (employee_id, tenant_id, balance_minutes, calculated_until, updated_at)
VALUES ($1, $2, $3, $4, now())
ON CONFLICT (employee_id) DO UPDATE SET balance_minutes = EXCLUDED.balance_minutes,
  calculated_until = EXCLUDED.calculated_until, updated_at = now();

-- name: UpsertDailyBooking :exec
INSERT INTO time_account_bookings (tenant_id, employee_id, day, kind, minutes, target_minutes, actual_minutes)
VALUES ($1, $2, $3, 'daily', $4, $5, $6)
ON CONFLICT (employee_id, day) WHERE kind = 'daily'
DO UPDATE SET minutes = EXCLUDED.minutes, target_minutes = EXCLUDED.target_minutes, actual_minutes = EXCLUDED.actual_minutes;

-- name: DeleteDailyBookingsFrom :exec
DELETE FROM time_account_bookings WHERE employee_id = $1 AND kind = 'daily' AND day >= $2;

-- name: InsertBooking :one
INSERT INTO time_account_bookings (tenant_id, employee_id, day, kind, minutes, note, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *;

-- name: SumBookings :one
SELECT coalesce(sum(minutes), 0)::int FROM time_account_bookings WHERE employee_id = $1;

-- name: ListBookings :many
SELECT * FROM time_account_bookings WHERE employee_id = $1 AND day BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day)
ORDER BY day DESC, created_at DESC;

-- name: ListAccounts :many
SELECT e.id AS employee_id, e.first_name, e.last_name, e.personnel_no, coalesce(t.name, '')::text AS team_name,
  coalesce(a.balance_minutes, 0)::int AS balance_minutes, a.calculated_until
FROM employees e LEFT JOIN time_accounts a ON a.employee_id = e.id LEFT JOIN teams t ON t.id = e.team_id
WHERE (e.exit_date IS NULL OR e.exit_date >= current_date)
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
ORDER BY e.last_name, e.first_name;

-- name: GetClosing :one
SELECT * FROM month_closings WHERE id = $1;

-- name: GetClosingFor :one
SELECT * FROM month_closings WHERE employee_id = $1 AND year = $2 AND month = $3;

-- name: EnsureClosing :one
INSERT INTO month_closings (tenant_id, employee_id, year, month) VALUES ($1, $2, $3, $4)
ON CONFLICT (employee_id, year, month) DO UPDATE SET year = EXCLUDED.year RETURNING *;

-- name: UpdateClosing :one
UPDATE month_closings SET status = $2, target_minutes = $3, actual_minutes = $4, confirmed_at = $5,
  approved_by = $6, approved_at = $7, locked_by = $8, locked_at = $9, reopen_count = $10
WHERE id = $1 RETURNING *;

-- name: ListClosings :many
SELECT e.id AS employee_id, e.first_name, e.last_name, e.personnel_no, e.team_id, coalesce(t.name, '')::text AS team_name,
  c.id AS closing_id, coalesce(c.status, 'open')::text AS status, coalesce(c.target_minutes, 0)::int AS target_minutes,
  coalesce(c.actual_minutes, 0)::int AS actual_minutes, c.confirmed_at, c.approved_at, c.locked_at
FROM employees e
LEFT JOIN month_closings c ON c.employee_id = e.id AND c.year = sqlc.arg(year) AND c.month = sqlc.arg(month)
LEFT JOIN teams t ON t.id = e.team_id
WHERE e.entry_date <= sqlc.arg(month_end)::date AND (e.exit_date IS NULL OR e.exit_date >= sqlc.arg(month_start)::date)
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
ORDER BY e.last_name, e.first_name;

-- name: IsMonthLocked :one
SELECT EXISTS (SELECT 1 FROM month_closings WHERE employee_id = $1 AND year = $2 AND month = $3 AND status = 'locked')::bool;

-- name: LockedPeriods :many
SELECT year, month, count(*)::int AS locked_count FROM month_closings WHERE status = 'locked'
GROUP BY year, month ORDER BY year DESC, month DESC;
