-- ZeitWerk schema. Every tenant-owned table carries tenant_id and is protected
-- by Row Level Security as a second line of defence behind the service layer.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE OR REPLACE FUNCTION app_tenant() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app_bypass() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT coalesce(current_setting('app.bypass_rls', true), '') = 'on' $$;

-- ---------------------------------------------------------------- platform
CREATE TABLE roles (
    key          text PRIMARY KEY,
    name_de      text NOT NULL,
    name_en      text NOT NULL,
    description  text NOT NULL,
    sort_order   int  NOT NULL
);

CREATE TABLE tenants (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name              text NOT NULL,
    slug              text NOT NULL UNIQUE,
    industry          text NOT NULL DEFAULT '',
    street            text NOT NULL DEFAULT '',
    zip               text NOT NULL DEFAULT '',
    city              text NOT NULL DEFAULT '',
    state_code        text NOT NULL DEFAULT 'NW',
    -- ArbZG and closing rules, editable by the admin.
    max_daily_minutes       int  NOT NULL DEFAULT 600,
    regular_daily_minutes   int  NOT NULL DEFAULT 480,
    min_rest_minutes        int  NOT NULL DEFAULT 660,
    break_after_6h_minutes  int  NOT NULL DEFAULT 30,
    break_after_9h_minutes  int  NOT NULL DEFAULT 45,
    geo_capture_enabled     boolean NOT NULL DEFAULT false,
    auto_close_after_hours  int  NOT NULL DEFAULT 12,
    retention_months        int  NOT NULL DEFAULT 24,
    created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email          text NOT NULL,
    password_hash  text NOT NULL,
    display_name   text NOT NULL,
    locale         text NOT NULL DEFAULT 'de' CHECK (locale IN ('de','en')),
    is_demo        boolean NOT NULL DEFAULT false,
    demo_featured  smallint,            -- order on the login page; NULL = not listed
    disabled       boolean NOT NULL DEFAULT false,
    last_login_at  timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));

CREATE TABLE refresh_tokens (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    token_hash   bytea NOT NULL UNIQUE,
    family_id    uuid NOT NULL,
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    user_agent   text NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

-- ---------------------------------------------------------------- organisation
CREATE TABLE holiday_calendars (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        text NOT NULL,
    state_code  text NOT NULL,
    UNIQUE (tenant_id, state_code)
);

CREATE TABLE public_holidays (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    calendar_id  uuid NOT NULL REFERENCES holiday_calendars(id) ON DELETE CASCADE,
    day          date NOT NULL,
    name         text NOT NULL,
    half_day     boolean NOT NULL DEFAULT false,
    UNIQUE (calendar_id, day)
);

CREATE TABLE locations (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name         text NOT NULL,
    street       text NOT NULL DEFAULT '',
    zip          text NOT NULL DEFAULT '',
    city         text NOT NULL DEFAULT '',
    state_code   text NOT NULL,
    calendar_id  uuid REFERENCES holiday_calendars(id),
    active       boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE departments (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        text NOT NULL,
    cost_center text NOT NULL DEFAULT '',
    UNIQUE (tenant_id, name)
);

CREATE TABLE work_time_models (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                 text NOT NULL,
    kind                 text NOT NULL CHECK (kind IN ('fixed','flex','shift')),
    core_start           time,
    core_end             time,
    overtime_cap_minutes int  NOT NULL DEFAULT 3000,
    undertime_cap_minutes int NOT NULL DEFAULT 1200,
    carry_over           boolean NOT NULL DEFAULT true,
    created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE work_time_model_days (
    model_id        uuid NOT NULL REFERENCES work_time_models(id) ON DELETE CASCADE,
    tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    weekday         smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7), -- ISO, 1 = Monday
    target_minutes  int NOT NULL CHECK (target_minutes BETWEEN 0 AND 720),
    PRIMARY KEY (model_id, weekday)
);

CREATE TABLE employees (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    personnel_no    text NOT NULL,
    first_name      text NOT NULL,
    last_name       text NOT NULL,
    email           text NOT NULL DEFAULT '',
    phone           text NOT NULL DEFAULT '',
    birth_date      date,
    street          text NOT NULL DEFAULT '',
    zip             text NOT NULL DEFAULT '',
    city            text NOT NULL DEFAULT '',
    location_id     uuid REFERENCES locations(id),
    department_id   uuid REFERENCES departments(id),
    team_id         uuid,
    job_title       text NOT NULL DEFAULT '',
    entry_date      date NOT NULL,
    exit_date       date,
    terminal_pin_hash text NOT NULL DEFAULT '',
    terminal_badge  text NOT NULL DEFAULT '',
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, personnel_no)
);

CREATE TABLE teams (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name           text NOT NULL,
    department_id  uuid REFERENCES departments(id),
    location_id    uuid REFERENCES locations(id),
    lead_employee_id uuid REFERENCES employees(id),
    UNIQUE (tenant_id, name)
);
ALTER TABLE employees ADD CONSTRAINT employees_team_fk FOREIGN KEY (team_id) REFERENCES teams(id);

CREATE TABLE memberships (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role         text NOT NULL REFERENCES roles(key),
    employee_id  uuid REFERENCES employees(id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id)
);

CREATE TABLE terminals (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id   uuid NOT NULL REFERENCES locations(id),
    name          text NOT NULL,
    key_prefix    text NOT NULL,
    key_hash      bytea NOT NULL UNIQUE,
    active        boolean NOT NULL DEFAULT true,
    last_seen_at  timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE employment_contracts (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id              uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id            uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    kind                   text NOT NULL CHECK (kind IN ('vollzeit','teilzeit','minijob','werkstudent','azubi')),
    valid_from             date NOT NULL,
    valid_to               date,
    weekly_minutes         int  NOT NULL CHECK (weekly_minutes BETWEEN 0 AND 3600),
    work_days_per_week     smallint NOT NULL CHECK (work_days_per_week BETWEEN 1 AND 6),
    vacation_days_per_year numeric(4,1) NOT NULL CHECK (vacation_days_per_year >= 0),
    hourly_wage_cents      int  NOT NULL CHECK (hourly_wage_cents >= 0),
    work_time_model_id     uuid NOT NULL REFERENCES work_time_models(id),
    minimum_wage_relevant  boolean NOT NULL DEFAULT false,
    created_at             timestamptz NOT NULL DEFAULT now(),
    CHECK (valid_to IS NULL OR valid_to >= valid_from),
    EXCLUDE USING gist (employee_id WITH =, daterange(valid_from, coalesce(valid_to, 'infinity'::date), '[]') WITH &&)
);

CREATE TABLE qualifications (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    UNIQUE (tenant_id, name)
);

CREATE TABLE employee_qualifications (
    tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id       uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    qualification_id  uuid NOT NULL REFERENCES qualifications(id) ON DELETE CASCADE,
    valid_until       date,
    PRIMARY KEY (employee_id, qualification_id)
);

-- ---------------------------------------------------------------- time
CREATE TABLE time_entries (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id    uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    started_at     timestamptz NOT NULL,
    ended_at       timestamptz,
    source         text NOT NULL CHECK (source IN ('web','mobile','terminal','correction','auto_close','seed')),
    location_id    uuid REFERENCES locations(id),
    terminal_id    uuid REFERENCES terminals(id),
    client_uuid    uuid,
    supersedes_id  uuid REFERENCES time_entries(id),
    is_void        boolean NOT NULL DEFAULT false,
    geo_lat        numeric(8,5),
    geo_lng        numeric(8,5),
    note           text NOT NULL DEFAULT '',
    created_by     uuid REFERENCES users(id),
    created_at     timestamptz NOT NULL DEFAULT now(),
    CHECK (ended_at IS NULL OR ended_at > started_at),
    UNIQUE (tenant_id, client_uuid)
);
CREATE INDEX time_entries_emp_idx ON time_entries (employee_id, started_at);
CREATE UNIQUE INDEX time_entries_superseded_uq ON time_entries (supersedes_id) WHERE supersedes_id IS NOT NULL;
-- Only one open entry per employee.
CREATE UNIQUE INDEX time_entries_open_uq ON time_entries (employee_id) WHERE ended_at IS NULL AND NOT is_void;

-- Time entries are append-only: the start never changes, the end is written once.
CREATE OR REPLACE FUNCTION time_entries_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND NOT app_bypass() THEN
        RAISE EXCEPTION 'time entries are append-only' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.started_at <> OLD.started_at OR NEW.employee_id <> OLD.employee_id
           OR NEW.is_void <> OLD.is_void OR coalesce(NEW.supersedes_id::text,'') <> coalesce(OLD.supersedes_id::text,'')
           OR (OLD.ended_at IS NOT NULL AND NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN
            RAISE EXCEPTION 'time entries are append-only' USING ERRCODE = 'P0001';
        END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER time_entries_guard BEFORE UPDATE OR DELETE ON time_entries
    FOR EACH ROW EXECUTE FUNCTION time_entries_guard();

CREATE TABLE time_entry_breaks (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    entry_id    uuid NOT NULL REFERENCES time_entries(id) ON DELETE CASCADE,
    started_at  timestamptz NOT NULL,
    ended_at    timestamptz,
    CHECK (ended_at IS NULL OR ended_at > started_at)
);
CREATE INDEX time_entry_breaks_entry_idx ON time_entry_breaks (entry_id);

CREATE TABLE time_corrections (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id        uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    kind               text NOT NULL CHECK (kind IN ('add','change','delete')),
    original_entry_id  uuid REFERENCES time_entries(id),
    work_date          date NOT NULL,
    started_at         timestamptz,
    ended_at           timestamptz,
    break_minutes      int NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 600),
    reason             text NOT NULL CHECK (length(reason) BETWEEN 3 AND 1000),
    status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
    requested_by       uuid NOT NULL REFERENCES users(id),
    decided_by         uuid REFERENCES users(id),
    decided_at         timestamptz,
    decision_note      text NOT NULL DEFAULT '',
    resulting_entry_id uuid REFERENCES time_entries(id),
    created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX time_corrections_status_idx ON time_corrections (tenant_id, status);

CREATE TABLE rule_violations (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id   uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    work_date     date NOT NULL,
    rule          text NOT NULL,
    severity      text NOT NULL CHECK (severity IN ('warning','violation')),
    detail        jsonb NOT NULL DEFAULT '{}',
    acknowledged_by uuid REFERENCES users(id),
    acknowledged_at timestamptz,
    ack_note      text NOT NULL DEFAULT '',
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (employee_id, work_date, rule)
);

CREATE TABLE time_accounts (
    employee_id      uuid PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
    tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    balance_minutes  int NOT NULL DEFAULT 0,
    calculated_until date,
    updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE time_account_bookings (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id  uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    day          date NOT NULL,
    kind         text NOT NULL CHECK (kind IN ('daily','manual','carry_over','payout','cap')),
    minutes      int  NOT NULL,
    target_minutes int NOT NULL DEFAULT 0,
    actual_minutes int NOT NULL DEFAULT 0,
    note         text NOT NULL DEFAULT '',
    created_by   uuid REFERENCES users(id),
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX time_account_bookings_daily_uq ON time_account_bookings (employee_id, day) WHERE kind = 'daily';
CREATE INDEX time_account_bookings_emp_idx ON time_account_bookings (employee_id, day);

CREATE TABLE month_closings (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id   uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    year          smallint NOT NULL,
    month         smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
    status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','confirmed','approved','locked')),
    target_minutes int NOT NULL DEFAULT 0,
    actual_minutes int NOT NULL DEFAULT 0,
    confirmed_at  timestamptz,
    approved_by   uuid REFERENCES users(id),
    approved_at   timestamptz,
    locked_by     uuid REFERENCES users(id),
    locked_at     timestamptz,
    reopen_count  int NOT NULL DEFAULT 0,
    UNIQUE (employee_id, year, month)
);

-- ---------------------------------------------------------------- shifts
CREATE TABLE shift_templates (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id    uuid REFERENCES locations(id),
    name           text NOT NULL,
    code           text NOT NULL,
    start_time     time NOT NULL,
    end_time       time NOT NULL,
    break_minutes  int  NOT NULL DEFAULT 30,
    color          text NOT NULL DEFAULT '#2563eb',
    active         boolean NOT NULL DEFAULT true
);

CREATE TABLE shift_requirements (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id       uuid NOT NULL REFERENCES locations(id),
    template_id       uuid NOT NULL REFERENCES shift_templates(id) ON DELETE CASCADE,
    weekday           smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
    qualification_id  uuid REFERENCES qualifications(id),
    headcount         smallint NOT NULL CHECK (headcount BETWEEN 1 AND 50)
);

CREATE TABLE shift_plans (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     uuid NOT NULL REFERENCES locations(id),
    team_id         uuid REFERENCES teams(id),
    week_start      date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
    status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    published_at    timestamptz,
    published_by    uuid REFERENCES users(id),
    override_reason text NOT NULL DEFAULT '',
    created_by      uuid REFERENCES users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (location_id, week_start)
);

CREATE TABLE shifts (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    plan_id           uuid NOT NULL REFERENCES shift_plans(id) ON DELETE CASCADE,
    template_id       uuid REFERENCES shift_templates(id),
    starts_at         timestamptz NOT NULL,
    ends_at           timestamptz NOT NULL,
    break_minutes     int NOT NULL DEFAULT 0,
    qualification_id  uuid REFERENCES qualifications(id),
    is_open           boolean NOT NULL DEFAULT false,
    note              text NOT NULL DEFAULT '',
    CHECK (ends_at > starts_at)
);
CREATE INDEX shifts_plan_idx ON shifts (plan_id);

CREATE TABLE shift_assignments (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    shift_id     uuid NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    employee_id  uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (shift_id, employee_id)
);
CREATE INDEX shift_assignments_emp_idx ON shift_assignments (employee_id);

CREATE TABLE shift_swap_requests (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    assignment_id     uuid NOT NULL REFERENCES shift_assignments(id) ON DELETE CASCADE,
    from_employee_id  uuid NOT NULL REFERENCES employees(id),
    to_employee_id    uuid NOT NULL REFERENCES employees(id),
    status            text NOT NULL DEFAULT 'pending_colleague'
                      CHECK (status IN ('pending_colleague','pending_lead','approved','rejected','withdrawn')),
    message           text NOT NULL DEFAULT '',
    decided_by        uuid REFERENCES users(id),
    decided_at        timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE availabilities (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id  uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    weekday      smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
    from_time    time NOT NULL,
    to_time      time NOT NULL,
    kind         text NOT NULL CHECK (kind IN ('available','unavailable')),
    note         text NOT NULL DEFAULT ''
);

-- ---------------------------------------------------------------- absences
CREATE TABLE absence_types (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code              text NOT NULL,
    name              text NOT NULL,
    color             text NOT NULL DEFAULT '#16a34a',
    paid              boolean NOT NULL DEFAULT true,
    needs_approval    boolean NOT NULL DEFAULT true,
    deducts_vacation  boolean NOT NULL DEFAULT false,
    counts_as_work    boolean NOT NULL DEFAULT true,
    UNIQUE (tenant_id, code)
);

CREATE TABLE absence_entitlements (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id         uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    year                smallint NOT NULL,
    days_total          numeric(4,1) NOT NULL,
    days_carried_over   numeric(4,1) NOT NULL DEFAULT 0,
    carry_over_expires  date,
    days_expired        numeric(4,1) NOT NULL DEFAULT 0,
    UNIQUE (employee_id, year)
);

CREATE TABLE absences (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id             uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    type_id                 uuid NOT NULL REFERENCES absence_types(id),
    start_date              date NOT NULL,
    end_date                date NOT NULL,
    half_day_start          boolean NOT NULL DEFAULT false,
    half_day_end            boolean NOT NULL DEFAULT false,
    days                    numeric(4,1) NOT NULL,
    status                  text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
    substitute_employee_id  uuid REFERENCES employees(id),
    note                    text NOT NULL DEFAULT '',
    certificate_received    boolean NOT NULL DEFAULT false,
    requested_by            uuid REFERENCES users(id),
    created_at              timestamptz NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date)
);
CREATE INDEX absences_emp_idx ON absences (employee_id, start_date);

CREATE TABLE absence_approvals (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    absence_id  uuid NOT NULL REFERENCES absences(id) ON DELETE CASCADE,
    decided_by  uuid NOT NULL REFERENCES users(id),
    decision    text NOT NULL CHECK (decision IN ('approved','rejected','cancelled')),
    note        text NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- projects
CREATE TABLE customers (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        text NOT NULL,
    contact     text NOT NULL DEFAULT '',
    email       text NOT NULL DEFAULT '',
    city        text NOT NULL DEFAULT '',
    active      boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id     uuid REFERENCES customers(id),
    code            text NOT NULL,
    name            text NOT NULL,
    billable        boolean NOT NULL DEFAULT true,
    budget_minutes  int NOT NULL DEFAULT 0,
    hourly_rate_cents int NOT NULL DEFAULT 0,
    active          boolean NOT NULL DEFAULT true,
    starts_on       date,
    ends_on         date,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, code)
);

CREATE TABLE project_tasks (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name        text NOT NULL,
    budget_minutes int NOT NULL DEFAULT 0,
    active      boolean NOT NULL DEFAULT true
);

CREATE TABLE project_time_bookings (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id  uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    project_id   uuid NOT NULL REFERENCES projects(id),
    task_id      uuid REFERENCES project_tasks(id),
    day          date NOT NULL,
    minutes      int  NOT NULL CHECK (minutes BETWEEN 1 AND 720),
    billable     boolean NOT NULL DEFAULT true,
    note         text NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_time_bookings_proj_idx ON project_time_bookings (project_id, day);
CREATE INDEX project_time_bookings_emp_idx ON project_time_bookings (employee_id, day);

-- ---------------------------------------------------------------- payroll, audit, misc
CREATE TABLE wage_types (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code        text NOT NULL,
    name        text NOT NULL,
    kind        text NOT NULL CHECK (kind IN ('regular','overtime','night','sunday','holiday','vacation','sick','other_absence')),
    UNIQUE (tenant_id, code),
    UNIQUE (tenant_id, kind)
);

CREATE TABLE payroll_exports (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    year         smallint NOT NULL,
    month        smallint NOT NULL,
    created_by   uuid REFERENCES users(id),
    line_count   int  NOT NULL DEFAULT 0,
    employee_count int NOT NULL DEFAULT 0,
    sha256       text NOT NULL DEFAULT '',
    csv          text NOT NULL DEFAULT '',
    downloaded_count int NOT NULL DEFAULT 0,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payroll_export_lines (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    export_id     uuid NOT NULL REFERENCES payroll_exports(id) ON DELETE CASCADE,
    employee_id   uuid NOT NULL REFERENCES employees(id),
    personnel_no  text NOT NULL,
    wage_type_code text NOT NULL,
    quantity_hours numeric(8,2) NOT NULL
);

CREATE TABLE audit_events (
    id           bigserial PRIMARY KEY,
    tenant_id    uuid REFERENCES tenants(id) ON DELETE CASCADE,
    actor_id     uuid REFERENCES users(id) ON DELETE SET NULL,
    action       text NOT NULL,
    entity       text NOT NULL,
    entity_id    text NOT NULL DEFAULT '',
    detail       jsonb NOT NULL DEFAULT '{}',
    ip           text NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_tenant_idx ON audit_events (tenant_id, created_at DESC);

CREATE TABLE notifications (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        text NOT NULL,
    title       text NOT NULL,
    body        text NOT NULL DEFAULT '',
    link        text NOT NULL DEFAULT '',
    read_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE data_requests (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    employee_id  uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    kind         text NOT NULL CHECK (kind IN ('export','erasure')),
    status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','rejected')),
    note         text NOT NULL DEFAULT '',
    requested_by uuid REFERENCES users(id),
    handled_by   uuid REFERENCES users(id),
    handled_at   timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE jobs (
    id          bigserial PRIMARY KEY,
    kind        text NOT NULL,
    run_after   timestamptz NOT NULL DEFAULT now(),
    payload     jsonb NOT NULL DEFAULT '{}',
    attempts    int NOT NULL DEFAULT 0,
    last_error  text NOT NULL DEFAULT '',
    locked_at   timestamptz,
    done_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_pending_idx ON jobs (run_after) WHERE done_at IS NULL;

-- ---------------------------------------------------------------- row level security
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'holiday_calendars','public_holidays','locations','departments','work_time_models','work_time_model_days',
        'employees','teams','terminals','employment_contracts','qualifications','employee_qualifications',
        'time_entries','time_entry_breaks','time_corrections','rule_violations','time_accounts','time_account_bookings',
        'month_closings','shift_templates','shift_requirements','shift_plans','shifts','shift_assignments',
        'shift_swap_requests','availabilities','absence_types','absence_entitlements','absences','absence_approvals',
        'customers','projects','project_tasks','project_time_bookings','wage_types','payroll_exports',
        'payroll_export_lines','notifications','data_requests']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (app_bypass() OR tenant_id = app_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_tenant())', t);
    END LOOP;
END $$;

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON memberships
    USING (app_bypass() OR tenant_id = app_tenant()
           OR user_id = nullif(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (app_bypass() OR tenant_id = app_tenant());

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_events
    USING (app_bypass() OR tenant_id = app_tenant())
    WITH CHECK (app_bypass() OR tenant_id IS NULL OR tenant_id = app_tenant());

INSERT INTO roles (key, name_de, name_en, description, sort_order) VALUES
 ('employee',  'Mitarbeiter',  'Employee',  'Eigene Zeiten erfassen, Anträge stellen, Dienstplan und Konto einsehen', 1),
 ('team_lead', 'Teamleitung',  'Team lead', 'Anträge des eigenen Teams genehmigen, Schichten des Teams planen', 2),
 ('hr',        'Personal',     'HR',        'Verträge, Zeitkonten, Monatsabschluss, Export', 3),
 ('admin',     'Administrator','Admin',     'Betrieb, Standorte, Regeln, Rollen, Terminals', 4),
 ('payroll',   'Lohnbüro',     'Payroll office', 'Lohnexporte abgeschlossener Monate herunterladen', 5);
