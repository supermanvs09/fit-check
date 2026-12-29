-- Discovery layer: what exists on every connected platform. Written by the
-- collectors, read by the posture engine and the console.
-- {{schema}} is the tenant's schema. It can be a new schema or one that
-- already holds the first draft of these tables (acme_app): tables are created
-- when missing, and the columns the draft lacked are added.
CREATE SCHEMA IF NOT EXISTS {{schema}};

CREATE TABLE IF NOT EXISTS {{schema}}.platform_connection (
    id                  varchar(64) PRIMARY KEY,
    tenant_id           varchar(64) NOT NULL,
    platform            varchar(32) NOT NULL,
    scope_type          varchar(32) NOT NULL,
    scope_id            varchar(255) NOT NULL,
    display_name        varchar(255) NOT NULL,
    datacenter_location varchar(64),
    endpoint_url        varchar(512) NOT NULL,
    credential_ref      varchar(512) NOT NULL,   -- where the reader's sign-in is kept, never the secret
    capabilities        text[] NOT NULL,
    status              varchar(32) DEFAULT 'active',
    last_full_sync      timestamptz,
    last_delta_sync     timestamptz,
    sync_cursor         jsonb,
    created_at          timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE {{schema}}.platform_connection
    ALTER COLUMN datacenter_location DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS environment           varchar(32),              -- production, staging, development
    ADD COLUMN IF NOT EXISTS settings              jsonb NOT NULL DEFAULT '{}'::jsonb,  -- regions, namespaces, paths; no secrets
    ADD COLUMN IF NOT EXISTS sync_interval_minutes integer NOT NULL DEFAULT 360,
    ADD COLUMN IF NOT EXISTS last_error            text,
    ADD COLUMN IF NOT EXISTS last_checked_at       timestamptz,
    ADD COLUMN IF NOT EXISTS check_result          jsonb,                    -- the steps of the last connection check
    ADD COLUMN IF NOT EXISTS created_by            varchar(255),
    ADD COLUMN IF NOT EXISTS deleted_at            timestamptz;
-- One system is connected once.
CREATE UNIQUE INDEX IF NOT EXISTS platform_connection_scope_uq
    ON {{schema}}.platform_connection (tenant_id, platform, scope_type, scope_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS {{schema}}.sync_run (
    id              varchar(64) PRIMARY KEY,
    connection_id   varchar(64) NOT NULL REFERENCES {{schema}}.platform_connection (id) ON DELETE CASCADE,
    run_type        varchar(16) NOT NULL,
    object_classes  text[] NOT NULL,
    started_at      timestamptz NOT NULL,
    finished_at     timestamptz,
    status          varchar(32) NOT NULL,
    objects_seen    integer NOT NULL DEFAULT 0,
    objects_written integer NOT NULL DEFAULT 0,
    content_hash    bytea,
    error_detail    jsonb
);
ALTER TABLE {{schema}}.sync_run
    ADD COLUMN IF NOT EXISTS tenant_id       varchar(64),   -- every table can be filtered by tenant
    ADD COLUMN IF NOT EXISTS objects_deleted integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS requested_by    varchar(255),
    ADD COLUMN IF NOT EXISTS locked_until    timestamptz;   -- a collector holds a queued run until then
UPDATE {{schema}}.sync_run r SET tenant_id = c.tenant_id
    FROM {{schema}}.platform_connection c WHERE c.id = r.connection_id AND r.tenant_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_sync_run_connection ON {{schema}}.sync_run (connection_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_run_finished   ON {{schema}}.sync_run (tenant_id, finished_at DESC);
-- one run at a time for a connection
CREATE UNIQUE INDEX IF NOT EXISTS sync_run_open_uq ON {{schema}}.sync_run (connection_id) WHERE status IN ('queued','running');

CREATE TABLE IF NOT EXISTS {{schema}}.principal (
    id                varchar(64) PRIMARY KEY,
    tenant_id         varchar(64) NOT NULL,
    connection_id     varchar(64) NOT NULL REFERENCES {{schema}}.platform_connection (id) ON DELETE CASCADE,
    platform          varchar(32) NOT NULL,
    native_id         varchar(512) NOT NULL,
    resource_path     varchar(1024) NOT NULL,
    principal_type    varchar(64) NOT NULL,
    identity_class    varchar(32) NOT NULL DEFAULT 'non_human',
    class_confidence  numeric(3,2) NOT NULL,
    class_method      varchar(64) NOT NULL,
    nhi_subtype       varchar(64) NOT NULL,
    display_name      varchar(255) NOT NULL,
    directory_source  varchar(64) NOT NULL,
    owner_team        varchar(128),
    owner_contact     varchar(128),
    is_enabled        boolean NOT NULL DEFAULT true,
    is_privileged     boolean NOT NULL DEFAULT false,
    created_at_source timestamptz,
    first_seen        timestamptz NOT NULL,
    last_seen         timestamptz NOT NULL,
    last_active_at    timestamptz,
    last_sync_run_id  varchar(64) NOT NULL REFERENCES {{schema}}.sync_run (id),
    deleted_at        timestamptz,
    content_hash      bytea NOT NULL,
    raw_payload       jsonb NOT NULL
);
ALTER TABLE {{schema}}.principal
    ADD COLUMN IF NOT EXISTS environment varchar(32),
    ADD COLUMN IF NOT EXISTS region      varchar(64);
CREATE UNIQUE INDEX IF NOT EXISTS principal_native_uq ON {{schema}}.principal (connection_id, native_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_principal_list     ON {{schema}}.principal (tenant_id, last_seen DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_principal_platform ON {{schema}}.principal (tenant_id, platform, nhi_subtype) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_principal_native   ON {{schema}}.principal (tenant_id, native_id);

CREATE TABLE IF NOT EXISTS {{schema}}.principal_version (
    id           bigserial PRIMARY KEY,
    principal_id varchar(64) NOT NULL REFERENCES {{schema}}.principal (id) ON DELETE CASCADE,
    version_no   integer NOT NULL,
    valid_from   timestamptz NOT NULL,
    valid_to     timestamptz,
    content_hash bytea NOT NULL,
    changed_cols text[],
    snapshot     jsonb NOT NULL,
    sync_run_id  varchar(64) NOT NULL REFERENCES {{schema}}.sync_run (id)
);
CREATE UNIQUE INDEX IF NOT EXISTS principal_version_uq ON {{schema}}.principal_version (principal_id, version_no);

-- What each sync found new, changed or gone, for every kind of object.
-- principal_version keeps the history of principals only.
CREATE TABLE IF NOT EXISTS {{schema}}.object_change (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id     varchar(64) NOT NULL,
    connection_id varchar(64) NOT NULL REFERENCES {{schema}}.platform_connection (id) ON DELETE CASCADE,
    platform      varchar(32) NOT NULL,
    sync_run_id   varchar(64) NOT NULL REFERENCES {{schema}}.sync_run (id) ON DELETE CASCADE,
    object_class  varchar(32) NOT NULL,
    object_id     varchar(64) NOT NULL,
    principal_id  varchar(64),
    display_name  varchar(512) NOT NULL,
    change_type   varchar(16) NOT NULL CHECK (change_type IN ('created','modified','deleted')),
    fields        jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{field, before, after}]
    actor         varchar(512),                         -- who did it, when the platform's log says so
    detected_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_object_change_time ON {{schema}}.object_change (tenant_id, detected_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_object_change_run  ON {{schema}}.object_change (sync_run_id);
CREATE INDEX IF NOT EXISTS idx_object_change_obj  ON {{schema}}.object_change (object_id);

CREATE TABLE IF NOT EXISTS {{schema}}.credential (
    id                  varchar(64) PRIMARY KEY,
    tenant_id           varchar(64) NOT NULL,
    principal_id        varchar(64) REFERENCES {{schema}}.principal (id) ON DELETE CASCADE,
    credential_type     varchar(64) NOT NULL,
    native_id           varchar(512),
    fingerprint         varchar(128),            -- hash for leak matching, never a secret
    secret_store        varchar(128) NOT NULL,
    file_system_path    varchar(512),
    is_plaintext        boolean DEFAULT false,
    created_at_source   timestamptz,
    expires_at          timestamptz,
    last_used_at        timestamptz,
    last_used_source_ip inet,
    last_rotated_at     timestamptz,
    status              varchar(32) DEFAULT 'active',
    is_long_lived       boolean,
    is_exposed          boolean NOT NULL DEFAULT false,
    raw_payload         jsonb,
    connection_id       varchar(64) REFERENCES {{schema}}.platform_connection (id) ON DELETE CASCADE
);
ALTER TABLE {{schema}}.credential
    ALTER COLUMN principal_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS platform         varchar(32),   -- a credential without an owner still has a platform
    ADD COLUMN IF NOT EXISTS display_name     varchar(255),
    ADD COLUMN IF NOT EXISTS owner_team       varchar(128),
    ADD COLUMN IF NOT EXISTS owner_contact    varchar(128),
    ADD COLUMN IF NOT EXISTS region           varchar(64),
    ADD COLUMN IF NOT EXISTS first_seen       timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS last_seen        timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS last_sync_run_id varchar(64),
    ADD COLUMN IF NOT EXISTS deleted_at       timestamptz,   -- without it a removed key could not be told from a live one
    ADD COLUMN IF NOT EXISTS content_hash     bytea;
UPDATE {{schema}}.credential c SET connection_id = p.connection_id
    FROM {{schema}}.principal p WHERE p.id = c.principal_id AND c.connection_id IS NULL;
UPDATE {{schema}}.credential c SET platform = pc.platform
    FROM {{schema}}.platform_connection pc WHERE pc.id = c.connection_id AND c.platform IS NULL;
CREATE INDEX IF NOT EXISTS idx_credential_principal   ON {{schema}}.credential (principal_id);
CREATE INDEX IF NOT EXISTS idx_credential_connection  ON {{schema}}.credential (connection_id);
CREATE INDEX IF NOT EXISTS idx_credential_list        ON {{schema}}.credential (tenant_id, last_used_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_credential_expiry      ON {{schema}}.credential (tenant_id, expires_at) WHERE deleted_at IS NULL AND expires_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_credential_fingerprint ON {{schema}}.credential (tenant_id, fingerprint) WHERE fingerprint IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS credential_native_uq ON {{schema}}.credential (connection_id, credential_type, native_id)
    WHERE deleted_at IS NULL AND native_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS {{schema}}.access_role (
    id               varchar(64) PRIMARY KEY,
    tenant_id        varchar(64) NOT NULL,
    connection_id    varchar(64) NOT NULL REFERENCES {{schema}}.platform_connection (id) ON DELETE CASCADE,
    platform         varchar(32) NOT NULL,
    native_id        varchar(512) NOT NULL,
    role_type        varchar(64) NOT NULL,
    display_name     varchar(255) NOT NULL,
    scope            varchar(255),
    is_builtin       boolean NOT NULL DEFAULT false,
    is_admin         boolean NOT NULL DEFAULT false,
    owner_team       varchar(128),
    first_seen       timestamptz NOT NULL,
    last_seen        timestamptz NOT NULL,
    last_sync_run_id varchar(64) NOT NULL REFERENCES {{schema}}.sync_run (id),
    deleted_at       timestamptz,
    content_hash     bytea NOT NULL,
    raw_payload      jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS access_role_native_uq ON {{schema}}.access_role (connection_id, native_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_access_role_admin ON {{schema}}.access_role (tenant_id, platform) WHERE is_admin AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS {{schema}}.directory_group (
    id            varchar(64) PRIMARY KEY,
    tenant_id     varchar(64) NOT NULL,
    connection_id varchar(64) NOT NULL REFERENCES {{schema}}.platform_connection (id) ON DELETE CASCADE,
    platform      varchar(32) NOT NULL,
    native_id     varchar(512) NOT NULL,
    display_name  varchar(255) NOT NULL,
    deleted_at    timestamptz,
    raw_payload   jsonb
);
ALTER TABLE {{schema}}.directory_group
    ADD COLUMN IF NOT EXISTS first_seen       timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS last_seen        timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS last_sync_run_id varchar(64),
    ADD COLUMN IF NOT EXISTS content_hash     bytea;
CREATE UNIQUE INDEX IF NOT EXISTS directory_group_native_uq ON {{schema}}.directory_group (connection_id, native_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS {{schema}}.group_member (
    group_id     varchar(64) NOT NULL REFERENCES {{schema}}.directory_group (id) ON DELETE CASCADE,
    principal_id varchar(64) NOT NULL REFERENCES {{schema}}.principal (id) ON DELETE CASCADE,
    tenant_id    varchar(64) NOT NULL,
    deleted_at   timestamptz,
    PRIMARY KEY (group_id, principal_id)
);
ALTER TABLE {{schema}}.group_member ADD COLUMN IF NOT EXISTS last_sync_run_id varchar(64);
CREATE INDEX IF NOT EXISTS idx_group_member_principal ON {{schema}}.group_member (principal_id);

CREATE TABLE IF NOT EXISTS {{schema}}.role_assignment (
    id               varchar(64) PRIMARY KEY,
    tenant_id        varchar(64) NOT NULL,
    role_id          varchar(64) NOT NULL REFERENCES {{schema}}.access_role (id) ON DELETE CASCADE,
    assignee_type    varchar(16) NOT NULL,
    assignee_id      varchar(64) NOT NULL,
    native_id        varchar(512),
    scope            varchar(255),
    conditions       jsonb,
    is_eligible_only boolean NOT NULL DEFAULT false,
    deleted_at       timestamptz,
    raw_payload      jsonb
);
ALTER TABLE {{schema}}.role_assignment
    ADD COLUMN IF NOT EXISTS last_sync_run_id varchar(64),
    ADD COLUMN IF NOT EXISTS first_seen       timestamptz NOT NULL DEFAULT now();
DO $$ BEGIN
    ALTER TABLE {{schema}}.role_assignment ADD CONSTRAINT role_assignment_assignee_chk CHECK (assignee_type IN ('principal','group'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_role_assignment_role     ON {{schema}}.role_assignment (role_id);
CREATE INDEX IF NOT EXISTS idx_role_assignment_assignee ON {{schema}}.role_assignment (assignee_type, assignee_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS {{schema}}.entitlement (
    id               varchar(64) PRIMARY KEY,
    tenant_id        varchar(64) NOT NULL,
    principal_id     varchar(64) REFERENCES {{schema}}.principal (id) ON DELETE CASCADE,
    source_type      varchar(64) NOT NULL,
    source_ref       varchar(255) NOT NULL,
    effect           varchar(16) NOT NULL,
    actions          text[] NOT NULL,
    target_resources text[] NOT NULL,
    conditions       jsonb,
    is_admin_grant   boolean NOT NULL DEFAULT false,
    deleted_at       timestamptz,
    raw_payload      jsonb,
    role_id          varchar(64) REFERENCES {{schema}}.access_role (id) ON DELETE CASCADE
);
ALTER TABLE {{schema}}.entitlement
    ALTER COLUMN principal_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS last_sync_run_id varchar(64),
    ADD COLUMN IF NOT EXISTS last_used_at     timestamptz;   -- newest use of any of its actions, for unused-access advice
DO $$ BEGIN
    IF NOT {{foreign}} THEN  -- a rule on the tables of another service could stop it from writing
        ALTER TABLE {{schema}}.entitlement ADD CONSTRAINT entitlement_holder_chk CHECK (num_nonnulls(principal_id, role_id) = 1);
    END IF;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    IF NOT {{foreign}} THEN  -- a rule on the tables of another service could stop it from writing
        ALTER TABLE {{schema}}.entitlement ADD CONSTRAINT entitlement_effect_chk CHECK (effect IN ('allow','deny'));
    END IF;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_entitlement_principal ON {{schema}}.entitlement (principal_id);
CREATE INDEX IF NOT EXISTS idx_entitlement_role      ON {{schema}}.entitlement (role_id);

CREATE TABLE IF NOT EXISTS {{schema}}.binding (
    id                  varchar(64) PRIMARY KEY,
    tenant_id           varchar(64) NOT NULL,
    principal_id        varchar(64) NOT NULL REFERENCES {{schema}}.principal (id) ON DELETE CASCADE,
    binding_type        varchar(64) NOT NULL,
    workload_ref        varchar(512),
    workload_kind       varchar(64),
    bound_network_cidr  cidr,
    issuer_uri          varchar(512),
    subject_claim       varchar(512),
    trust_condition     jsonb,
    is_wildcard_subject boolean GENERATED ALWAYS AS (subject_claim LIKE '%*%') STORED,
    deleted_at          timestamptz,
    raw_payload         jsonb
);
ALTER TABLE {{schema}}.binding
    ADD COLUMN IF NOT EXISTS last_sync_run_id varchar(64),
    ADD COLUMN IF NOT EXISTS last_used_at     timestamptz,
    ADD COLUMN IF NOT EXISTS sessions         bigint NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_binding_principal ON {{schema}}.binding (principal_id);
CREATE INDEX IF NOT EXISTS idx_binding_workload  ON {{schema}}.binding (tenant_id, workload_ref) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS {{schema}}.resource (
    id            varchar(64) PRIMARY KEY,
    tenant_id     varchar(64) NOT NULL,
    connection_id varchar(64) NOT NULL REFERENCES {{schema}}.platform_connection (id) ON DELETE CASCADE,
    platform      varchar(32) NOT NULL,
    native_id     varchar(512) NOT NULL,
    resource_type varchar(64) NOT NULL,
    display_name  varchar(255) NOT NULL,
    sensitivity   varchar(32) DEFAULT 'internal',
    raw_payload   jsonb
);
ALTER TABLE {{schema}}.resource
    ADD COLUMN IF NOT EXISTS is_public        boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS owner_team       varchar(128),
    ADD COLUMN IF NOT EXISTS region           varchar(64),
    ADD COLUMN IF NOT EXISTS first_seen       timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS last_seen        timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS last_sync_run_id varchar(64),
    ADD COLUMN IF NOT EXISTS deleted_at       timestamptz,
    ADD COLUMN IF NOT EXISTS content_hash     bytea;
CREATE INDEX IF NOT EXISTS idx_resource_connection ON {{schema}}.resource (connection_id);
CREATE UNIQUE INDEX IF NOT EXISTS resource_native_uq ON {{schema}}.resource (connection_id, native_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS {{schema}}.secret_finding (
    id               varchar(64) PRIMARY KEY,
    tenant_id        varchar(64) NOT NULL,
    scanner_name     varchar(64) NOT NULL,
    fingerprint      varchar(128) NOT NULL,
    repository_path  varchar(512) NOT NULL,
    file_path        varchar(512) NOT NULL,
    line_number      integer,
    commit_hash      varchar(64) NOT NULL,
    committer_email  varchar(128),
    detection_status varchar(32) DEFAULT 'active',
    detected_at      timestamptz NOT NULL,
    remediated_at    timestamptz,
    raw_payload      jsonb
);
ALTER TABLE {{schema}}.secret_finding
    ADD COLUMN IF NOT EXISTS code_host     varchar(32),    -- github, gitlab, bitbucket, codecommit
    ADD COLUMN IF NOT EXISTS branch        varchar(255),
    ADD COLUMN IF NOT EXISTS secret_type   varchar(64),
    ADD COLUMN IF NOT EXISTS severity      varchar(16),
    ADD COLUMN IF NOT EXISTS redacted      varchar(128),   -- first and last characters only
    ADD COLUMN IF NOT EXISTS verification  varchar(16) NOT NULL DEFAULT 'unknown',  -- live, dead, unknown
    ADD COLUMN IF NOT EXISTS in_history    boolean NOT NULL DEFAULT false,          -- only in older commits
    ADD COLUMN IF NOT EXISTS confidence    numeric(3,2),
    ADD COLUMN IF NOT EXISTS decision      varchar(16),    -- real, false_alarm, accepted
    ADD COLUMN IF NOT EXISTS decision_note text,
    ADD COLUMN IF NOT EXISTS decided_by    varchar(255),
    ADD COLUMN IF NOT EXISTS decided_at    timestamptz;
CREATE INDEX IF NOT EXISTS idx_secret_finding_time        ON {{schema}}.secret_finding (tenant_id, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_secret_finding_fingerprint ON {{schema}}.secret_finding (tenant_id, fingerprint);

-- Which code was looked at, so "nothing found" can be told from "never scanned".
CREATE TABLE IF NOT EXISTS {{schema}}.code_repository (
    id              varchar(64) PRIMARY KEY,
    tenant_id       varchar(64) NOT NULL,
    code_host       varchar(32) NOT NULL,
    path            varchar(512) NOT NULL,
    default_branch  varchar(255) NOT NULL DEFAULT 'main',
    is_private      boolean NOT NULL DEFAULT true,
    last_scanned_at timestamptz,
    last_commit     varchar(64),
    history_status  varchar(16) NOT NULL DEFAULT 'none' CHECK (history_status IN ('none','queued','running','done','failed')),
    history_at      timestamptz,
    history_by      varchar(255),
    UNIQUE (tenant_id, code_host, path)
);
