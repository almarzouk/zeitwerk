-- name: GetTenant :one
SELECT * FROM tenants WHERE id = $1;

-- name: UpdateTenant :one
UPDATE tenants SET
  name = $2, industry = $3, street = $4, zip = $5, city = $6, state_code = $7,
  max_daily_minutes = $8, regular_daily_minutes = $9, min_rest_minutes = $10,
  break_after_6h_minutes = $11, break_after_9h_minutes = $12, geo_capture_enabled = $13,
  auto_close_after_hours = $14, retention_months = $15
WHERE id = $1 RETURNING *;

-- name: ListTenants :many
SELECT * FROM tenants ORDER BY name;

-- name: CreateTenant :one
INSERT INTO tenants (name, slug, industry, street, zip, city, state_code)
VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *;

-- name: ListRoles :many
SELECT * FROM roles ORDER BY sort_order;

-- name: ListLocations :many
SELECT l.*, coalesce(hc.name, '')::text AS calendar_name,
  (SELECT count(*) FROM employees e WHERE e.location_id = l.id AND (e.exit_date IS NULL OR e.exit_date >= current_date))::int AS employee_count
FROM locations l LEFT JOIN holiday_calendars hc ON hc.id = l.calendar_id
ORDER BY l.active DESC, l.name;

-- name: GetLocation :one
SELECT * FROM locations WHERE id = $1;

-- name: CreateLocation :one
INSERT INTO locations (tenant_id, name, street, zip, city, state_code, calendar_id)
VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *;

-- name: UpdateLocation :one
UPDATE locations SET name = $2, street = $3, zip = $4, city = $5, state_code = $6, calendar_id = $7, active = $8
WHERE id = $1 RETURNING *;

-- name: ListDepartments :many
SELECT d.*, (SELECT count(*) FROM employees e WHERE e.department_id = d.id)::int AS employee_count
FROM departments d ORDER BY d.name;

-- name: CreateDepartment :one
INSERT INTO departments (tenant_id, name, cost_center) VALUES ($1, $2, $3) RETURNING *;

-- name: UpdateDepartment :one
UPDATE departments SET name = $2, cost_center = $3 WHERE id = $1 RETURNING *;

-- name: DeleteDepartment :execrows
DELETE FROM departments d WHERE d.id = $1 AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.department_id = d.id);

-- name: ListTeams :many
SELECT t.*, coalesce(l.name, '')::text AS location_name, coalesce(d.name, '')::text AS department_name,
  coalesce(le.first_name || ' ' || le.last_name, '')::text AS lead_name,
  (SELECT count(*) FROM employees e WHERE e.team_id = t.id AND (e.exit_date IS NULL OR e.exit_date >= current_date))::int AS member_count
FROM teams t
LEFT JOIN locations l ON l.id = t.location_id
LEFT JOIN departments d ON d.id = t.department_id
LEFT JOIN employees le ON le.id = t.lead_employee_id
ORDER BY t.name;

-- name: GetTeam :one
SELECT * FROM teams WHERE id = $1;

-- name: CreateTeam :one
INSERT INTO teams (tenant_id, name, department_id, location_id, lead_employee_id)
VALUES ($1, $2, $3, $4, $5) RETURNING *;

-- name: UpdateTeam :one
UPDATE teams SET name = $2, department_id = $3, location_id = $4, lead_employee_id = $5 WHERE id = $1 RETURNING *;

-- name: DeleteTeam :execrows
DELETE FROM teams t WHERE t.id = $1 AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.team_id = t.id);

-- name: ListEmployees :many
SELECT e.id, e.personnel_no, e.first_name, e.last_name, e.email, e.job_title, e.entry_date, e.exit_date,
  e.location_id, e.department_id, e.team_id,
  coalesce(l.name, '')::text AS location_name, coalesce(t.name, '')::text AS team_name,
  coalesce(c.kind, '')::text AS contract_kind, coalesce(c.weekly_minutes, 0)::int AS weekly_minutes
FROM employees e
LEFT JOIN locations l ON l.id = e.location_id
LEFT JOIN teams t ON t.id = e.team_id
LEFT JOIN LATERAL (
  SELECT kind, weekly_minutes FROM employment_contracts ec
  WHERE ec.employee_id = e.id AND ec.valid_from <= current_date AND (ec.valid_to IS NULL OR ec.valid_to >= current_date)
  ORDER BY valid_from DESC LIMIT 1) c ON true
WHERE (sqlc.narg(team_id)::uuid IS NULL OR e.team_id = sqlc.narg(team_id))
  AND (sqlc.narg(location_id)::uuid IS NULL OR e.location_id = sqlc.narg(location_id))
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
  AND (sqlc.arg(include_exited)::bool OR e.exit_date IS NULL OR e.exit_date >= current_date)
  AND (sqlc.arg(q)::text = '' OR (e.first_name || ' ' || e.last_name || ' ' || e.personnel_no) ILIKE '%' || sqlc.arg(q)::text || '%')
ORDER BY e.last_name, e.first_name
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountEmployees :one
SELECT count(*)::int FROM employees e
WHERE (sqlc.narg(team_id)::uuid IS NULL OR e.team_id = sqlc.narg(team_id))
  AND (sqlc.narg(location_id)::uuid IS NULL OR e.location_id = sqlc.narg(location_id))
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
  AND (sqlc.arg(include_exited)::bool OR e.exit_date IS NULL OR e.exit_date >= current_date)
  AND (sqlc.arg(q)::text = '' OR (e.first_name || ' ' || e.last_name || ' ' || e.personnel_no) ILIKE '%' || sqlc.arg(q)::text || '%');

-- name: GetEmployee :one
SELECT * FROM employees WHERE id = $1;

-- name: GetEmployeeByPersonnelNo :one
SELECT * FROM employees WHERE personnel_no = $1;

-- name: ListActiveEmployeesAll :many
SELECT * FROM employees WHERE exit_date IS NULL OR exit_date >= sqlc.arg(on_day)::date ORDER BY last_name;

-- name: CreateEmployee :one
INSERT INTO employees (tenant_id, personnel_no, first_name, last_name, email, phone, birth_date, street, zip, city,
  location_id, department_id, team_id, job_title, entry_date)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *;

-- name: UpdateEmployee :one
UPDATE employees SET first_name = $2, last_name = $3, email = $4, phone = $5, birth_date = $6, street = $7,
  zip = $8, city = $9, location_id = $10, department_id = $11, team_id = $12, job_title = $13, entry_date = $14
WHERE id = $1 RETURNING *;

-- name: SetEmployeeExit :one
UPDATE employees SET exit_date = $2 WHERE id = $1 RETURNING *;

-- name: SetEmployeePin :exec
UPDATE employees SET terminal_pin_hash = $2 WHERE id = $1;

-- name: ListEmployeesWithPin :many
SELECT id, first_name, last_name, personnel_no, terminal_pin_hash FROM employees
WHERE location_id = $1 AND terminal_pin_hash <> '' AND (exit_date IS NULL OR exit_date >= current_date);

-- name: ListContracts :many
SELECT c.*, m.name AS model_name FROM employment_contracts c JOIN work_time_models m ON m.id = c.work_time_model_id
WHERE c.employee_id = $1 ORDER BY c.valid_from DESC;

-- name: ListContractsForEmployees :many
SELECT * FROM employment_contracts WHERE employee_id = ANY(sqlc.arg(ids)::uuid[]) ORDER BY employee_id, valid_from;

-- name: GetContract :one
SELECT * FROM employment_contracts WHERE id = $1;

-- name: CreateContract :one
INSERT INTO employment_contracts (tenant_id, employee_id, kind, valid_from, valid_to, weekly_minutes, work_days_per_week,
  vacation_days_per_year, hourly_wage_cents, work_time_model_id, minimum_wage_relevant)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *;

-- name: EndContract :one
UPDATE employment_contracts SET valid_to = $2 WHERE id = $1 RETURNING *;

-- name: ListWorkTimeModels :many
SELECT m.*, (SELECT count(*) FROM employment_contracts c WHERE c.work_time_model_id = m.id AND (c.valid_to IS NULL OR c.valid_to >= current_date))::int AS contract_count
FROM work_time_models m ORDER BY m.name;

-- name: GetWorkTimeModel :one
SELECT * FROM work_time_models WHERE id = $1;

-- name: CreateWorkTimeModel :one
INSERT INTO work_time_models (tenant_id, name, kind, core_start, core_end, overtime_cap_minutes, undertime_cap_minutes, carry_over)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *;

-- name: UpdateWorkTimeModel :one
UPDATE work_time_models SET name = $2, kind = $3, core_start = $4, core_end = $5, overtime_cap_minutes = $6,
  undertime_cap_minutes = $7, carry_over = $8 WHERE id = $1 RETURNING *;

-- name: ListModelDays :many
SELECT * FROM work_time_model_days WHERE model_id = $1 ORDER BY weekday;

-- name: ListAllModelDays :many
SELECT * FROM work_time_model_days ORDER BY model_id, weekday;

-- name: DeleteModelDays :exec
DELETE FROM work_time_model_days WHERE model_id = $1;

-- name: InsertModelDay :exec
INSERT INTO work_time_model_days (model_id, tenant_id, weekday, target_minutes) VALUES ($1, $2, $3, $4);

-- name: ListQualifications :many
SELECT q.*, (SELECT count(*) FROM employee_qualifications eq WHERE eq.qualification_id = q.id)::int AS holder_count
FROM qualifications q ORDER BY q.name;

-- name: CreateQualification :one
INSERT INTO qualifications (tenant_id, name, description) VALUES ($1, $2, $3) RETURNING *;

-- name: DeleteQualification :exec
DELETE FROM qualifications WHERE id = $1;

-- name: ListEmployeeQualifications :many
SELECT eq.*, q.name FROM employee_qualifications eq JOIN qualifications q ON q.id = eq.qualification_id
WHERE eq.employee_id = $1 ORDER BY q.name;

-- name: ListAllEmployeeQualifications :many
SELECT * FROM employee_qualifications;

-- name: DeleteEmployeeQualifications :exec
DELETE FROM employee_qualifications WHERE employee_id = $1;

-- name: InsertEmployeeQualification :exec
INSERT INTO employee_qualifications (tenant_id, employee_id, qualification_id, valid_until) VALUES ($1, $2, $3, $4);

-- name: ListHolidayCalendars :many
SELECT hc.*, (SELECT count(*) FROM public_holidays h WHERE h.calendar_id = hc.id)::int AS holiday_count
FROM holiday_calendars hc ORDER BY hc.name;

-- name: GetHolidayCalendarByState :one
SELECT * FROM holiday_calendars WHERE state_code = $1;

-- name: CreateHolidayCalendar :one
INSERT INTO holiday_calendars (tenant_id, name, state_code) VALUES ($1, $2, $3)
ON CONFLICT (tenant_id, state_code) DO UPDATE SET name = EXCLUDED.name RETURNING *;

-- name: ListHolidays :many
SELECT * FROM public_holidays WHERE calendar_id = $1 AND day BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day) ORDER BY day;

-- name: ListHolidaysForLocation :many
SELECT h.* FROM public_holidays h JOIN locations l ON l.calendar_id = h.calendar_id
WHERE l.id = $1 AND h.day BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day) ORDER BY h.day;

-- name: ListAllHolidaysByLocation :many
SELECT l.id AS location_id, h.day, h.name, h.half_day FROM public_holidays h JOIN locations l ON l.calendar_id = h.calendar_id
WHERE h.day BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day);

-- name: UpsertHoliday :one
INSERT INTO public_holidays (tenant_id, calendar_id, day, name, half_day) VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (calendar_id, day) DO UPDATE SET name = EXCLUDED.name, half_day = EXCLUDED.half_day RETURNING *;

-- name: DeleteHoliday :exec
DELETE FROM public_holidays WHERE id = $1;

-- name: ListTerminals :many
SELECT t.id, t.tenant_id, t.location_id, t.name, t.key_prefix, t.active, t.last_seen_at, t.created_at, l.name AS location_name
FROM terminals t JOIN locations l ON l.id = t.location_id ORDER BY t.name;

-- name: GetTerminalByKeyHash :one
SELECT * FROM terminals WHERE key_hash = $1 AND active;

-- name: CreateTerminal :one
INSERT INTO terminals (tenant_id, location_id, name, key_prefix, key_hash) VALUES ($1, $2, $3, $4, $5)
RETURNING id, tenant_id, location_id, name, key_prefix, active, last_seen_at, created_at;

-- name: UpdateTerminal :one
UPDATE terminals SET name = $2, location_id = $3, active = $4 WHERE id = $1
RETURNING id, tenant_id, location_id, name, key_prefix, active, last_seen_at, created_at;

-- name: RotateTerminalKey :exec
UPDATE terminals SET key_prefix = $2, key_hash = $3 WHERE id = $1;

-- name: TouchTerminal :exec
UPDATE terminals SET last_seen_at = now() WHERE id = $1;

-- name: ListMembers :many
SELECT m.id, m.role, m.employee_id, m.created_at, u.id AS user_id, u.email, u.display_name, u.disabled, u.is_demo, u.last_login_at
FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = app_tenant() ORDER BY u.display_name;

-- name: GetMemberByID :one
SELECT * FROM memberships WHERE id = $1 AND tenant_id = app_tenant();

-- name: CreateMembership :one
INSERT INTO memberships (tenant_id, user_id, role, employee_id) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: UpdateMembershipRole :one
UPDATE memberships SET role = $2 WHERE id = $1 RETURNING *;

-- name: GetMembershipByEmployee :one
SELECT * FROM memberships WHERE employee_id = $1;

-- name: UserIDsByRoles :many
SELECT DISTINCT user_id FROM memberships WHERE role = ANY(sqlc.arg(roles)::text[]) AND tenant_id = app_tenant();

-- name: LeadUserIDForEmployee :many
SELECT m.user_id FROM employees e JOIN teams t ON t.id = e.team_id JOIN memberships m ON m.employee_id = t.lead_employee_id
WHERE e.id = $1;
