-- name: ReportAbsenceDays :many
SELECT e.id AS employee_id, e.first_name, e.last_name, coalesce(tm.name, '')::text AS team_name, t.code, t.name AS type_name,
  sum(a.days)::float8 AS days
FROM absences a JOIN absence_types t ON t.id = a.type_id JOIN employees e ON e.id = a.employee_id LEFT JOIN teams tm ON tm.id = e.team_id
WHERE a.status = 'approved' AND a.start_date BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day)
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
GROUP BY e.id, e.first_name, e.last_name, tm.name, t.code, t.name ORDER BY e.last_name;

-- name: ReportProjectHours :many
SELECT p.id, p.code, p.name, coalesce(c.name, '')::text AS customer_name, p.budget_minutes, p.billable,
  coalesce(sum(b.minutes), 0)::int AS minutes,
  coalesce(sum(b.minutes) FILTER (WHERE b.billable), 0)::int AS billable_minutes,
  p.hourly_rate_cents
FROM projects p LEFT JOIN customers c ON c.id = p.customer_id
LEFT JOIN project_time_bookings b ON b.project_id = p.id AND b.day BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day)
GROUP BY p.id, c.name ORDER BY minutes DESC;

-- name: ReportViolationCounts :many
SELECT rule, severity, count(*)::int AS count, count(*) FILTER (WHERE acknowledged_at IS NULL)::int AS open_count
FROM rule_violations v JOIN employees e ON e.id = v.employee_id
WHERE v.work_date BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day)
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
GROUP BY rule, severity ORDER BY count DESC;

-- name: CountViolationsPerDay :many
SELECT work_date AS day, count(*)::int AS count FROM rule_violations
WHERE employee_id = ANY(sqlc.arg(ids)::uuid[]) AND work_date BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day)
GROUP BY work_date ORDER BY work_date;

-- name: DashboardCounts :one
SELECT
  (SELECT count(*) FROM employees e WHERE (e.exit_date IS NULL OR e.exit_date >= current_date)
     AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[])))::int AS employees,
  (SELECT count(*) FROM time_entries t JOIN employees e ON e.id = t.employee_id WHERE t.ended_at IS NULL AND NOT t.is_void
     AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[])))::int AS present,
  (SELECT count(*) FROM time_corrections c JOIN employees e ON e.id = c.employee_id WHERE c.status = 'pending'
     AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[])))::int AS pending_corrections,
  (SELECT count(*) FROM absences a JOIN employees e ON e.id = a.employee_id WHERE a.status = 'pending'
     AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[])))::int AS pending_absences,
  (SELECT count(*) FROM shift_swap_requests w JOIN employees e ON e.id = w.from_employee_id WHERE w.status = 'pending_lead'
     AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[])))::int AS pending_swaps,
  (SELECT count(*) FROM rule_violations v JOIN employees e ON e.id = v.employee_id WHERE v.acknowledged_at IS NULL
     AND v.work_date >= current_date - 30
     AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[])))::int AS open_violations,
  (SELECT count(*) FROM absences a JOIN employees e ON e.id = a.employee_id WHERE a.status = 'approved'
     AND current_date BETWEEN a.start_date AND a.end_date
     AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[])))::int AS absent_today;
