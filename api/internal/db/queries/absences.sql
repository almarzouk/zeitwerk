-- name: ListAbsenceTypes :many
SELECT * FROM absence_types ORDER BY name;

-- name: GetAbsenceType :one
SELECT * FROM absence_types WHERE id = $1;

-- name: GetAbsenceTypeByCode :one
SELECT * FROM absence_types WHERE code = $1;

-- name: CreateAbsenceType :one
INSERT INTO absence_types (tenant_id, code, name, color, paid, needs_approval, deducts_vacation, counts_as_work)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *;

-- name: UpdateAbsenceType :one
UPDATE absence_types SET name = $2, color = $3, paid = $4, needs_approval = $5, deducts_vacation = $6, counts_as_work = $7
WHERE id = $1 RETURNING *;

-- name: GetEntitlement :one
SELECT * FROM absence_entitlements WHERE employee_id = $1 AND year = $2;

-- name: UpsertEntitlement :one
INSERT INTO absence_entitlements (tenant_id, employee_id, year, days_total, days_carried_over, carry_over_expires, days_expired)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (employee_id, year) DO UPDATE SET days_total = EXCLUDED.days_total, days_carried_over = EXCLUDED.days_carried_over,
  carry_over_expires = EXCLUDED.carry_over_expires, days_expired = EXCLUDED.days_expired
RETURNING *;

-- name: ListEntitlements :many
SELECT en.*, e.first_name, e.last_name, e.personnel_no FROM absence_entitlements en JOIN employees e ON e.id = en.employee_id
WHERE en.year = $1 AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
ORDER BY e.last_name;

-- name: ListExpiringCarryOvers :many
SELECT * FROM absence_entitlements WHERE carry_over_expires < $1 AND days_carried_over > days_expired;

-- name: VacationDaysUsed :one
SELECT coalesce(sum(a.days), 0)::float8 FROM absences a JOIN absence_types t ON t.id = a.type_id
WHERE a.employee_id = $1 AND t.deducts_vacation AND a.status = ANY(sqlc.arg(statuses)::text[])
  AND extract(year FROM a.start_date) = sqlc.arg(year)::int;

-- name: VacationDaysUsedBefore :one
SELECT coalesce(sum(a.days), 0)::float8 FROM absences a JOIN absence_types t ON t.id = a.type_id
WHERE a.employee_id = $1 AND t.deducts_vacation AND a.status = 'approved'
  AND extract(year FROM a.start_date) = sqlc.arg(year)::int AND a.start_date <= sqlc.arg(until_day)::date;

-- name: ListAbsences :many
SELECT a.*, t.name AS type_name, t.code AS type_code, t.color, e.first_name, e.last_name, e.team_id,
  coalesce(se.first_name || ' ' || se.last_name, '')::text AS substitute_name
FROM absences a JOIN absence_types t ON t.id = a.type_id JOIN employees e ON e.id = a.employee_id
LEFT JOIN employees se ON se.id = a.substitute_employee_id
WHERE a.end_date >= sqlc.arg(from_day) AND a.start_date <= sqlc.arg(to_day)
  AND (sqlc.narg(employee_id)::uuid IS NULL OR a.employee_id = sqlc.narg(employee_id))
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
  AND (sqlc.narg(status)::text IS NULL OR a.status = sqlc.narg(status))
ORDER BY a.start_date DESC, e.last_name LIMIT 1000;

-- name: ListAbsencesForEmployees :many
SELECT a.*, t.code AS type_code, t.counts_as_work, t.deducts_vacation, t.paid FROM absences a JOIN absence_types t ON t.id = a.type_id
WHERE a.employee_id = ANY(sqlc.arg(ids)::uuid[]) AND a.status = 'approved'
  AND a.end_date >= sqlc.arg(from_day) AND a.start_date <= sqlc.arg(to_day);

-- name: GetAbsence :one
SELECT * FROM absences WHERE id = $1;

-- name: OverlappingAbsences :one
SELECT count(*)::int FROM absences WHERE employee_id = $1 AND status IN ('pending','approved')
  AND end_date >= sqlc.arg(from_day) AND start_date <= sqlc.arg(to_day);

-- name: InsertAbsence :one
INSERT INTO absences (tenant_id, employee_id, type_id, start_date, end_date, half_day_start, half_day_end, days, status,
  substitute_employee_id, note, certificate_received, requested_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *;

-- name: SetAbsenceStatus :one
UPDATE absences SET status = $2 WHERE id = $1 RETURNING *;

-- name: InsertAbsenceApproval :exec
INSERT INTO absence_approvals (tenant_id, absence_id, decided_by, decision, note) VALUES ($1, $2, $3, $4, $5);

-- name: ListAbsenceApprovals :many
SELECT ap.*, u.display_name FROM absence_approvals ap JOIN users u ON u.id = ap.decided_by WHERE ap.absence_id = $1 ORDER BY ap.created_at;

-- name: SetDaysExpired :exec
UPDATE absence_entitlements SET days_expired = $2 WHERE id = $1;
