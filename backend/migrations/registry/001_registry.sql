-- Control plane: which tenants exist and who may sign in.
-- {{registry}} is the registry schema (default on_prem_tenant_records).
-- Every statement is safe to run again.
CREATE SCHEMA IF NOT EXISTS {{registry}};

CREATE TABLE IF NOT EXISTS {{registry}}.schema_migration (
    scope      varchar(63) NOT NULL,          -- 'registry' or a tenant schema
    name       varchar(255) NOT NULL,
    checksum   varchar(64) NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, name)
);

CREATE TABLE IF NOT EXISTS {{registry}}.tenant (
    tenant_id  varchar(64) PRIMARY KEY,
    slug       varchar(63) NOT NULL,
    name       varchar(255) NOT NULL,
    status     varchar(32) NOT NULL DEFAULT 'active',
    settings   jsonb NOT NULL DEFAULT '{}'::jsonb,   -- mfa_required, sso {type, issuer, ...}
    db_name    varchar(63) NOT NULL,                 -- the tenant's data schema
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT tenant_status_chk CHECK (status IN ('active','suspended','decommissioned')),
    CONSTRAINT tenant_slug_chk   CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'),
    CONSTRAINT tenant_db_chk     CHECK (db_name ~ '^[a-z_][a-z0-9_]{0,62}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS tenant_slug_uq ON {{registry}}.tenant (slug);
-- two tenants must never share one data schema
CREATE UNIQUE INDEX IF NOT EXISTS tenant_db_uq   ON {{registry}}.tenant (db_name);

CREATE TABLE IF NOT EXISTS {{registry}}.dashboard_user (
    id                 varchar(64) PRIMARY KEY,
    tenant_id          varchar(64) NOT NULL REFERENCES {{registry}}.tenant (tenant_id) ON DELETE CASCADE,
    email              varchar(255) NOT NULL,
    password_hash      varchar(255),                 -- NULL for single sign-on users
    auth_method        varchar(32) NOT NULL DEFAULT 'local_password',
    role               varchar(32) NOT NULL DEFAULT 'viewer',
    is_active          boolean NOT NULL DEFAULT true,
    mfa_enabled        boolean NOT NULL DEFAULT false,
    mfa_secret         text,                         -- encrypted, never the plain seed
    failed_login_count integer NOT NULL DEFAULT 0,
    locked_until       timestamptz,
    last_login_at      timestamptz,
    last_login_ip      inet,
    updated_at         timestamptz NOT NULL DEFAULT now()
);
-- Columns the API contract returns or needs and the first draft lacked.
ALTER TABLE {{registry}}.dashboard_user
    ADD COLUMN IF NOT EXISTS full_name            varchar(255) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS created_at           timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS created_by           varchar(255),
    ADD COLUMN IF NOT EXISTS password_changed_at  timestamptz,
    ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS mfa_pending_secret   text,
    ADD COLUMN IF NOT EXISTS mfa_recovery_hashes  text[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS mfa_last_step        bigint NOT NULL DEFAULT 0;  -- a code works once
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_user_email_uq ON {{registry}}.dashboard_user (tenant_id, lower(email));
CREATE INDEX IF NOT EXISTS dashboard_user_email_ix ON {{registry}}.dashboard_user (lower(email));
DO $$ BEGIN
    ALTER TABLE {{registry}}.dashboard_user ADD CONSTRAINT dashboard_user_auth_chk
        CHECK (auth_method IN ('local_password','sso_saml','sso_oidc'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- One row per signed-in browser. The access token carries the session id.
CREATE TABLE IF NOT EXISTS {{registry}}.user_session (
    id           varchar(64) PRIMARY KEY,
    tenant_id    varchar(64) NOT NULL REFERENCES {{registry}}.tenant (tenant_id) ON DELETE CASCADE,
    user_id      varchar(64) NOT NULL REFERENCES {{registry}}.dashboard_user (id) ON DELETE CASCADE,
    ip           inet,
    user_agent   varchar(400) NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    revoked_why  varchar(64)
);
-- A session may look at the example company of its own workspace. Which one is
-- decided here, so a request cannot choose a workspace.
ALTER TABLE {{registry}}.user_session ADD COLUMN IF NOT EXISTS example_id varchar(64)
    REFERENCES {{registry}}.tenant (tenant_id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS user_session_user_ix ON {{registry}}.user_session (user_id) WHERE revoked_at IS NULL;

-- Refresh tokens are stored hashed and work once.
CREATE TABLE IF NOT EXISTS {{registry}}.refresh_token (
    token_hash varchar(64) PRIMARY KEY,
    session_id varchar(64) NOT NULL REFERENCES {{registry}}.user_session (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at    timestamptz
);
CREATE INDEX IF NOT EXISTS refresh_token_session_ix ON {{registry}}.refresh_token (session_id);

-- One row per started single sign-on, removed when it comes back.
CREATE TABLE IF NOT EXISTS {{registry}}.sso_state (
    state_hash    varchar(64) PRIMARY KEY,
    tenant_id     varchar(64) NOT NULL REFERENCES {{registry}}.tenant (tenant_id) ON DELETE CASCADE,
    nonce         varchar(64) NOT NULL,
    code_verifier varchar(128) NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz NOT NULL
);

-- Who did what. Rows can be added, never changed or removed.
CREATE TABLE IF NOT EXISTS {{registry}}.audit_log (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id   varchar(64),
    actor_id    varchar(64),
    actor_email varchar(255) NOT NULL DEFAULT '',
    action      varchar(96) NOT NULL,
    target_type varchar(64) NOT NULL DEFAULT '',
    target_id   varchar(512) NOT NULL DEFAULT '',
    target_name varchar(512) NOT NULL DEFAULT '',
    outcome     varchar(16) NOT NULL DEFAULT 'success',
    ip          inet,
    details     jsonb NOT NULL DEFAULT '{}'::jsonb,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_tenant_ix ON {{registry}}.audit_log (tenant_id, at DESC, id DESC);
CREATE OR REPLACE FUNCTION {{registry}}.audit_log_locked() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$;
DROP TRIGGER IF EXISTS audit_log_no_change ON {{registry}}.audit_log;
CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON {{registry}}.audit_log
    FOR EACH ROW EXECUTE FUNCTION {{registry}}.audit_log_locked();
