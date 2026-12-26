-- name: ListShiftTemplates :many
SELECT * FROM shift_templates WHERE (sqlc.narg(location_id)::uuid IS NULL OR location_id IS NULL OR location_id = sqlc.narg(location_id))
ORDER BY start_time, name;

-- name: GetShiftTemplate :one
SELECT * FROM shift_templates WHERE id = $1;

-- name: CreateShiftTemplate :one
INSERT INTO shift_templates (tenant_id, location_id, name, code, start_time, end_time, break_minutes, color)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *;

-- name: UpdateShiftTemplate :one
UPDATE shift_templates SET location_id = $2, name = $3, code = $4, start_time = $5, end_time = $6, break_minutes = $7,
  color = $8, active = $9 WHERE id = $1 RETURNING *;

-- name: ListShiftRequirements :many
SELECT r.*, t.name AS template_name, t.code AS template_code, coalesce(q.name, '')::text AS qualification_name
FROM shift_requirements r JOIN shift_templates t ON t.id = r.template_id LEFT JOIN qualifications q ON q.id = r.qualification_id
WHERE r.location_id = $1 ORDER BY r.weekday, t.start_time;

-- name: CreateShiftRequirement :one
INSERT INTO shift_requirements (tenant_id, location_id, template_id, weekday, qualification_id, headcount)
VALUES ($1, $2, $3, $4, $5, $6) RETURNING *;

-- name: DeleteShiftRequirement :exec
DELETE FROM shift_requirements WHERE id = $1;

-- name: ListShiftPlans :many
SELECT p.*, l.name AS location_name,
  (SELECT count(*) FROM shifts s WHERE s.plan_id = p.id)::int AS shift_count,
  (SELECT count(*) FROM shifts s WHERE s.plan_id = p.id AND NOT EXISTS (SELECT 1 FROM shift_assignments a WHERE a.shift_id = s.id))::int AS open_count
FROM shift_plans p JOIN locations l ON l.id = p.location_id
WHERE (sqlc.narg(location_id)::uuid IS NULL OR p.location_id = sqlc.narg(location_id))
  AND p.week_start BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day)
ORDER BY p.week_start DESC, l.name;

-- name: GetShiftPlan :one
SELECT * FROM shift_plans WHERE id = $1;

-- name: GetShiftPlanByWeek :one
SELECT * FROM shift_plans WHERE location_id = $1 AND week_start = $2;

-- name: CreateShiftPlan :one
INSERT INTO shift_plans (tenant_id, location_id, team_id, week_start, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *;

-- name: PublishShiftPlan :one
UPDATE shift_plans SET status = 'published', published_at = now(), published_by = $2, override_reason = $3 WHERE id = $1 RETURNING *;

-- name: ReopenShiftPlan :one
UPDATE shift_plans SET status = 'draft' WHERE id = $1 RETURNING *;

-- name: ListShiftsForPlan :many
SELECT s.*, coalesce(t.name, '')::text AS template_name, coalesce(t.code, '')::text AS template_code,
  coalesce(t.color, '#64748b')::text AS color, coalesce(q.name, '')::text AS qualification_name
FROM shifts s LEFT JOIN shift_templates t ON t.id = s.template_id LEFT JOIN qualifications q ON q.id = s.qualification_id
WHERE s.plan_id = $1 ORDER BY s.starts_at;

-- name: ListAssignmentsForPlan :many
SELECT a.*, e.first_name, e.last_name FROM shift_assignments a JOIN shifts s ON s.id = a.shift_id JOIN employees e ON e.id = a.employee_id
WHERE s.plan_id = $1;

-- name: GetShift :one
SELECT * FROM shifts WHERE id = $1;

-- name: InsertShift :one
INSERT INTO shifts (tenant_id, plan_id, template_id, starts_at, ends_at, break_minutes, qualification_id, is_open, note)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *;

-- name: UpdateShift :one
UPDATE shifts SET starts_at = $2, ends_at = $3, break_minutes = $4, qualification_id = $5, is_open = $6, note = $7
WHERE id = $1 RETURNING *;

-- name: DeleteShift :exec
DELETE FROM shifts WHERE id = $1;

-- name: GetAssignment :one
SELECT * FROM shift_assignments WHERE id = $1;

-- name: InsertAssignment :one
INSERT INTO shift_assignments (tenant_id, shift_id, employee_id) VALUES ($1, $2, $3) RETURNING *;

-- name: DeleteAssignment :exec
DELETE FROM shift_assignments WHERE id = $1;

-- name: ReassignAssignment :one
UPDATE shift_assignments SET employee_id = $2 WHERE id = $1 RETURNING *;

-- name: CountAssignmentsForShift :one
SELECT count(*)::int FROM shift_assignments WHERE shift_id = $1;

-- name: ListShiftsForEmployees :many
-- Shifts of the given employees in a period (any plan status), for rule checks.
SELECT s.id, s.plan_id, s.starts_at, s.ends_at, s.break_minutes, s.qualification_id, a.employee_id, a.id AS assignment_id, p.status AS plan_status
FROM shift_assignments a JOIN shifts s ON s.id = a.shift_id JOIN shift_plans p ON p.id = s.plan_id
WHERE a.employee_id = ANY(sqlc.arg(ids)::uuid[]) AND s.starts_at < sqlc.arg(until)::timestamptz AND s.ends_at > sqlc.arg(since)::timestamptz
ORDER BY a.employee_id, s.starts_at;

-- name: ListPlannedShifts :many
-- Assigned shifts with plan status and template, for the week picture.
SELECT s.id, s.plan_id, s.starts_at, s.ends_at, s.break_minutes, a.employee_id, p.status AS plan_status, coalesce(t.name, '')::text AS template_name
FROM shift_assignments a JOIN shifts s ON s.id = a.shift_id JOIN shift_plans p ON p.id = s.plan_id
LEFT JOIN shift_templates t ON t.id = s.template_id
WHERE a.employee_id = ANY(sqlc.arg(ids)::uuid[]) AND s.starts_at < sqlc.arg(until)::timestamptz AND s.ends_at > sqlc.arg(since)::timestamptz
ORDER BY a.employee_id, s.starts_at;

-- name: ListMyShifts :many
SELECT s.id, s.starts_at, s.ends_at, s.break_minutes, s.note, a.id AS assignment_id, p.location_id, l.name AS location_name,
  coalesce(t.name, '')::text AS template_name, coalesce(t.color, '#64748b')::text AS color
FROM shift_assignments a JOIN shifts s ON s.id = a.shift_id JOIN shift_plans p ON p.id = s.plan_id
JOIN locations l ON l.id = p.location_id LEFT JOIN shift_templates t ON t.id = s.template_id
WHERE a.employee_id = $1 AND p.status = 'published' AND s.starts_at < sqlc.arg(until)::timestamptz AND s.ends_at > sqlc.arg(since)::timestamptz
ORDER BY s.starts_at;

-- name: ListOpenShifts :many
SELECT s.id, s.starts_at, s.ends_at, s.break_minutes, s.note, p.location_id, l.name AS location_name,
  coalesce(t.name, '')::text AS template_name, coalesce(q.name, '')::text AS qualification_name, s.qualification_id
FROM shifts s JOIN shift_plans p ON p.id = s.plan_id JOIN locations l ON l.id = p.location_id
LEFT JOIN shift_templates t ON t.id = s.template_id LEFT JOIN qualifications q ON q.id = s.qualification_id
WHERE s.is_open AND p.status = 'published' AND s.starts_at > now()
  AND (sqlc.narg(location_id)::uuid IS NULL OR p.location_id = sqlc.narg(location_id))
  AND NOT EXISTS (SELECT 1 FROM shift_assignments a WHERE a.shift_id = s.id)
ORDER BY s.starts_at LIMIT 100;

-- name: ListSwaps :many
SELECT w.*, s.starts_at, s.ends_at, (fe.first_name || ' ' || fe.last_name)::text AS from_name, (te.first_name || ' ' || te.last_name)::text AS to_name,
  fe.team_id AS from_team_id
FROM shift_swap_requests w JOIN shift_assignments a ON a.id = w.assignment_id JOIN shifts s ON s.id = a.shift_id
JOIN employees fe ON fe.id = w.from_employee_id JOIN employees te ON te.id = w.to_employee_id
WHERE (sqlc.narg(employee_id)::uuid IS NULL OR w.from_employee_id = sqlc.narg(employee_id) OR w.to_employee_id = sqlc.narg(employee_id))
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR fe.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
ORDER BY w.created_at DESC LIMIT 200;

-- name: GetSwap :one
SELECT * FROM shift_swap_requests WHERE id = $1;

-- name: InsertSwap :one
INSERT INTO shift_swap_requests (tenant_id, assignment_id, from_employee_id, to_employee_id, message)
VALUES ($1, $2, $3, $4, $5) RETURNING *;

-- name: SetSwapStatus :one
UPDATE shift_swap_requests SET status = $2, decided_by = $3, decided_at = CASE WHEN $3::uuid IS NULL THEN decided_at ELSE now() END
WHERE id = $1 RETURNING *;

-- name: ListAvailabilities :many
SELECT * FROM availabilities WHERE employee_id = $1 ORDER BY weekday, from_time;

-- name: ListAvailabilitiesForEmployees :many
SELECT * FROM availabilities WHERE employee_id = ANY(sqlc.arg(ids)::uuid[]);

-- name: DeleteAvailabilities :exec
DELETE FROM availabilities WHERE employee_id = $1;

-- name: InsertAvailability :exec
INSERT INTO availabilities (tenant_id, employee_id, weekday, from_time, to_time, kind, note) VALUES ($1, $2, $3, $4, $5, $6, $7);
