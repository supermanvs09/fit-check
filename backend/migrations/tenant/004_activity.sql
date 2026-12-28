-- What identities did. One shape for every platform's log.
CREATE TABLE IF NOT EXISTS {{schema}}.activity_event (
    id            varchar(64) NOT NULL,
    tenant_id     varchar(64) NOT NULL,
    connection_id varchar(64) NOT NULL,
    platform      varchar(32) NOT NULL,
    at            timestamptz NOT NULL,
    principal_id  varchar(64),            -- NULL when the caller is not in discovery
    actor         varchar(512) NOT NULL,
    credential_id varchar(64),
    service       varchar(96) NOT NULL,
    action        varchar(160) NOT NULL,
    resource      varchar(1024),
    resource_id   varchar(64),
    result        varchar(16) NOT NULL DEFAULT 'success' CHECK (result IN ('success','denied','error')),
    error_code    varchar(128),
    is_write      boolean NOT NULL DEFAULT false,
    source_ip     inet,
    country       varchar(2),
    user_agent    varchar(400),
    raw_payload   jsonb,
    PRIMARY KEY (tenant_id, at, id)
) PARTITION BY RANGE (at);
CREATE TABLE IF NOT EXISTS {{schema}}.activity_event_default PARTITION OF {{schema}}.activity_event DEFAULT;
CREATE INDEX IF NOT EXISTS idx_activity_principal ON {{schema}}.activity_event (tenant_id, principal_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_action    ON {{schema}}.activity_event (tenant_id, action, at DESC);

-- What is normal for one identity, learned from its own history.
CREATE TABLE IF NOT EXISTS {{schema}}.behaviour_baseline (
    tenant_id     varchar(64) NOT NULL,
    principal_id  varchar(64) NOT NULL REFERENCES {{schema}}.principal (id) ON DELETE CASCADE,
    platform      varchar(32) NOT NULL,
    status        varchar(16) NOT NULL CHECK (status IN ('learning','ready','stale')),
    version       integer NOT NULL DEFAULT 1,
    learned_from  timestamptz,
    learned_to    timestamptz,
    days_seen     integer NOT NULL DEFAULT 0,
    days_needed   integer NOT NULL DEFAULT 14,
    events        bigint NOT NULL DEFAULT 0,
    daily_mean    numeric(12,2) NOT NULL DEFAULT 0,
    daily_stddev  numeric(12,2) NOT NULL DEFAULT 0,
    error_rate    numeric(6,4) NOT NULL DEFAULT 0,
    actions       jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{name, count, share}]
    resources     jsonb NOT NULL DEFAULT '[]'::jsonb,
    networks      jsonb NOT NULL DEFAULT '[]'::jsonb,
    countries     jsonb NOT NULL DEFAULT '[]'::jsonb,
    hours         jsonb NOT NULL DEFAULT '[]'::jsonb,   -- 168 counts, Monday 00:00 UTC first
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, principal_id)
);

CREATE TABLE IF NOT EXISTS {{schema}}.behaviour_anomaly (
    id           varchar(64) PRIMARY KEY,
    tenant_id    varchar(64) NOT NULL,
    principal_id varchar(64) NOT NULL REFERENCES {{schema}}.principal (id) ON DELETE CASCADE,
    platform     varchar(32) NOT NULL,
    kind         varchar(32) NOT NULL CHECK (kind IN ('new_action','new_resource','new_network','new_country','unusual_hour','volume','errors')),
    severity     varchar(16) NOT NULL,
    title        text NOT NULL,
    observed     text NOT NULL,
    expected     text NOT NULL,
    score        numeric(5,2) NOT NULL DEFAULT 0,
    first_at     timestamptz NOT NULL,
    last_at      timestamptz NOT NULL,
    event_count  integer NOT NULL DEFAULT 1,
    event_ids    text[] NOT NULL DEFAULT '{}',
    dedupe_key   varchar(64) NOT NULL,
    status       varchar(16) NOT NULL DEFAULT 'new' CHECK (status IN ('new','expected','suspicious')),
    decided_by   varchar(255),
    decided_at   timestamptz,
    note         text NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_anomaly_time ON {{schema}}.behaviour_anomaly (tenant_id, status, last_at DESC);
CREATE INDEX IF NOT EXISTS idx_anomaly_principal ON {{schema}}.behaviour_anomaly (principal_id, last_at DESC);
