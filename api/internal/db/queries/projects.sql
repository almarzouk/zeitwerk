-- name: ListCustomers :many
SELECT c.*, (SELECT count(*) FROM projects p WHERE p.customer_id = c.id)::int AS project_count
FROM customers c ORDER BY c.active DESC, c.name;

-- name: GetCustomer :one
SELECT * FROM customers WHERE id = $1;

-- name: CreateCustomer :one
INSERT INTO customers (tenant_id, name, contact, email, city) VALUES ($1, $2, $3, $4, $5) RETURNING *;

-- name: UpdateCustomer :one
UPDATE customers SET name = $2, contact = $3, email = $4, city = $5, active = $6 WHERE id = $1 RETURNING *;

-- name: ListProjects :many
SELECT p.*, coalesce(c.name, '')::text AS customer_name,
  coalesce((SELECT sum(b.minutes) FROM project_time_bookings b WHERE b.project_id = p.id), 0)::int AS booked_minutes
FROM projects p LEFT JOIN customers c ON c.id = p.customer_id
WHERE (sqlc.arg(active_only)::bool = false OR p.active)
ORDER BY p.active DESC, p.code;

-- name: GetProject :one
SELECT p.*, coalesce(c.name, '')::text AS customer_name FROM projects p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.id = $1;

-- name: CreateProject :one
INSERT INTO projects (tenant_id, customer_id, code, name, billable, budget_minutes, hourly_rate_cents, starts_on, ends_on)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *;

-- name: UpdateProject :one
UPDATE projects SET customer_id = $2, code = $3, name = $4, billable = $5, budget_minutes = $6, hourly_rate_cents = $7,
  starts_on = $8, ends_on = $9, active = $10 WHERE id = $1 RETURNING *;

-- name: ListProjectTasks :many
SELECT pt.*, coalesce((SELECT sum(b.minutes) FROM project_time_bookings b WHERE b.task_id = pt.id), 0)::int AS booked_minutes
FROM project_tasks pt WHERE pt.project_id = $1 ORDER BY pt.name;

-- name: GetProjectTask :one
SELECT * FROM project_tasks WHERE id = $1;

-- name: CreateProjectTask :one
INSERT INTO project_tasks (tenant_id, project_id, name, budget_minutes) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: UpdateProjectTask :one
UPDATE project_tasks SET name = $2, budget_minutes = $3, active = $4 WHERE id = $1 RETURNING *;

-- name: ListProjectBookings :many
SELECT b.*, p.code AS project_code, p.name AS project_name, coalesce(t.name, '')::text AS task_name,
  e.first_name, e.last_name
FROM project_time_bookings b JOIN projects p ON p.id = b.project_id LEFT JOIN project_tasks t ON t.id = b.task_id
JOIN employees e ON e.id = b.employee_id
WHERE b.day BETWEEN sqlc.arg(from_day) AND sqlc.arg(to_day)
  AND (sqlc.narg(employee_id)::uuid IS NULL OR b.employee_id = sqlc.narg(employee_id))
  AND (sqlc.narg(project_id)::uuid IS NULL OR b.project_id = sqlc.narg(project_id))
  AND (sqlc.narg(team_ids)::uuid[] IS NULL OR e.team_id = ANY(sqlc.narg(team_ids)::uuid[]))
ORDER BY b.day DESC, b.created_at DESC LIMIT 500;

-- name: GetProjectBooking :one
SELECT * FROM project_time_bookings WHERE id = $1;

-- name: InsertProjectBooking :one
INSERT INTO project_time_bookings (tenant_id, employee_id, project_id, task_id, day, minutes, billable, note)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *;

-- name: DeleteProjectBooking :exec
DELETE FROM project_time_bookings WHERE id = $1;

-- name: ProjectBookedByEmployee :many
SELECT (e.first_name || ' ' || e.last_name)::text AS name, sum(b.minutes)::int AS minutes
FROM project_time_bookings b JOIN employees e ON e.id = b.employee_id WHERE b.project_id = $1
GROUP BY e.id, e.first_name, e.last_name ORDER BY minutes DESC;

-- name: ProjectBookedByMonth :many
SELECT to_char(date_trunc('month', b.day), 'YYYY-MM')::text AS month, sum(b.minutes)::int AS minutes
FROM project_time_bookings b WHERE b.project_id = $1 GROUP BY 1 ORDER BY 1;
