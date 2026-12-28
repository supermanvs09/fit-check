-- What people save in the console.
CREATE TABLE IF NOT EXISTS {{schema}}.user_settings (
    user_id                 text PRIMARY KEY,
    selected_connection_ids text[] NOT NULL DEFAULT '{}',
    selected_platforms      text[] NOT NULL DEFAULT '{}',
    updated_at              timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE {{schema}}.user_settings
    ADD COLUMN IF NOT EXISTS alerts_seen_at timestamptz,
    ADD COLUMN IF NOT EXISTS preferences    jsonb NOT NULL DEFAULT '{}'::jsonb;

-- An owner set by a person wins over the one read from tags, and the next
-- sync cannot overwrite it.
CREATE TABLE IF NOT EXISTS {{schema}}.owner_assignment (
    tenant_id     varchar(64) NOT NULL,
    object_type   varchar(16) NOT NULL CHECK (object_type IN ('principal','credential','access_role','resource')),
    object_id     varchar(64) NOT NULL,
    owner_team    varchar(128) NOT NULL,
    owner_contact varchar(128),
    set_by        varchar(255) NOT NULL,
    set_at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, object_type, object_id)
);

-- One list of things that need a look, whatever raised them.
CREATE TABLE IF NOT EXISTS {{schema}}.alert (
    id            varchar(64) PRIMARY KEY,
    tenant_id     varchar(64) NOT NULL,
    kind          varchar(32) NOT NULL CHECK (kind IN ('score_drop','critical_finding','exposed_secret','anomaly','expiring','sync_failed')),
    severity      varchar(16) NOT NULL,
    platform      varchar(32) NOT NULL DEFAULT '',
    connection_id varchar(64),
    subject_type  varchar(32) NOT NULL DEFAULT '',
    subject_id    varchar(64) NOT NULL DEFAULT '',
    subject_name  varchar(512) NOT NULL DEFAULT '',
    title         text NOT NULL,
    detail        text NOT NULL DEFAULT '',
    ref_type      varchar(32) NOT NULL DEFAULT '',
    ref_id        varchar(64) NOT NULL DEFAULT '',
    dedupe_key    varchar(128) NOT NULL,
    status        varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','closed')),
    assigned_to   varchar(255),
    created_at    timestamptz NOT NULL,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    closed_by     varchar(255),
    closed_at     timestamptz,
    UNIQUE (tenant_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_alert_list ON {{schema}}.alert (tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS {{schema}}.investigation (
    id           varchar(64) PRIMARY KEY,
    number       bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id    varchar(64) NOT NULL,
    title        varchar(255) NOT NULL,
    summary      text NOT NULL DEFAULT '',
    severity     varchar(16) NOT NULL DEFAULT 'high',
    status       varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','contained','closed')),
    verdict      varchar(16) CHECK (verdict IN ('compromised','misuse','harmless')),
    lead         varchar(255),
    window_from  timestamptz NOT NULL,
    window_to    timestamptz NOT NULL,
    created_by   varchar(255) NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    closed_at    timestamptz
);
CREATE TABLE IF NOT EXISTS {{schema}}.investigation_subject (
    investigation_id varchar(64) NOT NULL REFERENCES {{schema}}.investigation (id) ON DELETE CASCADE,
    tenant_id        varchar(64) NOT NULL,
    principal_id     varchar(64) NOT NULL REFERENCES {{schema}}.principal (id) ON DELETE CASCADE,
    added_by         varchar(255) NOT NULL,
    added_at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (investigation_id, principal_id)
);
CREATE TABLE IF NOT EXISTS {{schema}}.investigation_note (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    investigation_id varchar(64) NOT NULL REFERENCES {{schema}}.investigation (id) ON DELETE CASCADE,
    tenant_id        varchar(64) NOT NULL,
    kind             varchar(16) NOT NULL DEFAULT 'note' CHECK (kind IN ('note','evidence','status')),
    body             text NOT NULL,
    event_id         varchar(64),
    author           varchar(255) NOT NULL,
    at               timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS {{schema}}.report (
    id         varchar(64) PRIMARY KEY,
    tenant_id  varchar(64) NOT NULL,
    kind       varchar(32) NOT NULL,
    title      varchar(255) NOT NULL,
    platform   varchar(32) NOT NULL DEFAULT 'all',
    format     varchar(8) NOT NULL CHECK (format IN ('pdf','xlsx','csv')),
    row_count  integer NOT NULL DEFAULT 0,
    file       bytea NOT NULL,
    created_by varchar(255) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_report_time ON {{schema}}.report (tenant_id, created_at DESC);

-- Everything that has a page of its own under one roof: search, the graph and
-- the change history look names up here.
CREATE OR REPLACE VIEW {{schema}}.object_index AS
    SELECT id, tenant_id, connection_id, platform, 'principal'::text AS kind, principal_type AS type, identity_class,
           display_name::text AS name, native_id::text AS native_id, owner_team, owner_contact, deleted_at FROM {{schema}}.principal
    UNION ALL
    SELECT id, tenant_id, connection_id, platform, 'credential', credential_type, 'non_human',
           coalesce(display_name, native_id, id)::text, native_id::text, owner_team, owner_contact, deleted_at FROM {{schema}}.credential
    UNION ALL
    SELECT id, tenant_id, connection_id, platform, 'access_role', role_type, 'non_human',
           display_name::text, native_id::text, owner_team, NULL, deleted_at FROM {{schema}}.access_role
    UNION ALL
    SELECT id, tenant_id, connection_id, platform, 'group', 'group', 'non_human',
           display_name::text, native_id::text, NULL, NULL, deleted_at FROM {{schema}}.directory_group
    UNION ALL
    SELECT id, tenant_id, connection_id, platform, 'resource', resource_type, 'non_human',
           display_name::text, native_id::text, owner_team, NULL, deleted_at FROM {{schema}}.resource;
