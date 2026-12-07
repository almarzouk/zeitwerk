-- Platform administration: operators of the service manage companies (plans,
-- suspension) across tenants. Platform admins have no company membership.
ALTER TABLE users ADD COLUMN is_platform_admin boolean NOT NULL DEFAULT false;

ALTER TABLE tenants ADD COLUMN plan text NOT NULL DEFAULT 'business'
    CHECK (plan IN ('starter', 'business', 'enterprise'));
ALTER TABLE tenants ADD COLUMN suspended_at timestamptz;
ALTER TABLE tenants ADD COLUMN suspended_reason text NOT NULL DEFAULT '';

-- Platform sessions belong to no company.
ALTER TABLE refresh_tokens ALTER COLUMN tenant_id DROP NOT NULL;
