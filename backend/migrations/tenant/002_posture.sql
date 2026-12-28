-- Posture layer (ispm_*): written by the engine from the discovery layer,
-- read by the console and by remediation.
CREATE TABLE IF NOT EXISTS {{schema}}.ispm_pillars (
    pillar_code   varchar(32) PRIMARY KEY,
    pillar_name   varchar(64) NOT NULL,
    description   text NOT NULL DEFAULT '',
    weight        numeric(5,2) NOT NULL DEFAULT 1,
    display_order smallint NOT NULL DEFAULT 0,
    enabled       boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_categories (
    category_code varchar(48) PRIMARY KEY,
    category_name varchar(96) NOT NULL,
    weight        numeric(5,2) NOT NULL DEFAULT 1,
    enabled       boolean NOT NULL DEFAULT true,
    description   text NOT NULL DEFAULT '',
    pillar_code   varchar(32) NOT NULL REFERENCES {{schema}}.ispm_pillars (pillar_code),
    platforms     text[],                       -- NULL = every platform
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_rule_weights (
    rule_id                 varchar(32) PRIMARY KEY,
    rule_name               varchar(255) NOT NULL,
    rule_weight             numeric(5,2) NOT NULL DEFAULT 1,
    severity                varchar(16) NOT NULL CHECK (severity IN ('critical','high','medium','low')),
    enabled                 boolean NOT NULL DEFAULT true,
    category_code           varchar(48) NOT NULL REFERENCES {{schema}}.ispm_categories (category_code),
    description             text NOT NULL DEFAULT '',
    penalty_points          integer NOT NULL,
    check_title             varchar(255) NOT NULL DEFAULT '',   -- how a passed check reads
    fix_label               varchar(255) NOT NULL DEFAULT '',
    remediation_action_type varchar(64),
    remediation_alt_actions text[] NOT NULL DEFAULT '{}',
    remediation_params      jsonb NOT NULL DEFAULT '{}'::jsonb,
    identity_class          varchar(16) NOT NULL DEFAULT 'NHI',
    platforms               text[],
    subject_types           text[] NOT NULL DEFAULT '{}',
    compliance_tags         text[] NOT NULL DEFAULT '{}',
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now(),
    updated_by              varchar(255)
);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_subject_types (
    platform      varchar(32) NOT NULL,
    subject_type  varchar(32) NOT NULL,
    is_nhi        boolean NOT NULL,
    display_name  varchar(64) NOT NULL,
    source_table  varchar(32) NOT NULL CHECK (source_table IN ('principal','access_role','credential','resource','platform_connection')),
    source_filter jsonb NOT NULL DEFAULT '{}'::jsonb,
    eval_order    smallint NOT NULL DEFAULT 1,
    enabled       boolean NOT NULL DEFAULT true,
    PRIMARY KEY (platform, subject_type)
);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_scan_history (
    scan_id             varchar(64) NOT NULL,
    tenant_id           varchar(64) NOT NULL,
    platform            varchar(32) NOT NULL,
    identity_class      varchar(16) NOT NULL DEFAULT 'NHI',
    started_at          timestamptz NOT NULL,
    completed_at        timestamptz,
    status              varchar(16) NOT NULL,
    connections_scanned integer NOT NULL DEFAULT 0,
    connections_failed  integer NOT NULL DEFAULT 0,
    batches_failed      integer NOT NULL DEFAULT 0,
    subjects_scanned    integer NOT NULL DEFAULT 0,
    subjects_by_type    jsonb NOT NULL DEFAULT '{}'::jsonb,
    rules_evaluated     integer NOT NULL DEFAULT 0,
    new_findings        integer NOT NULL DEFAULT 0,
    resolved_findings   integer NOT NULL DEFAULT 0,
    existing_findings   integer NOT NULL DEFAULT 0,
    total_open          integer NOT NULL DEFAULT 0,
    duration_seconds    numeric(10,2),
    sync_run_ids        jsonb NOT NULL DEFAULT '[]'::jsonb,
    requested_by        varchar(255),
    error_message       text,
    PRIMARY KEY (scan_id, platform, identity_class)
);
CREATE INDEX IF NOT EXISTS idx_ispm_scan_time ON {{schema}}.ispm_scan_history (tenant_id, started_at DESC);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_rule_evaluations (
    tenant_id      varchar(64) NOT NULL,
    identity_class varchar(16) NOT NULL,
    platform       varchar(32) NOT NULL,
    connection_id  varchar(64) NOT NULL,
    subject_type   varchar(32) NOT NULL,
    rule_id        varchar(32) NOT NULL,
    evaluated      integer NOT NULL,
    failed         integer NOT NULL DEFAULT 0,
    last_scan_id   varchar(64) NOT NULL,
    updated_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, identity_class, platform, connection_id, subject_type, rule_id)
);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_nhi_findings (
    finding_id        varchar(64) PRIMARY KEY,
    tenant_id         varchar(64) NOT NULL,
    platform          varchar(32) NOT NULL,
    connection_id     varchar(64) NOT NULL,
    scope_id          varchar(255) NOT NULL DEFAULT '',
    rule_id           varchar(32) NOT NULL,
    rule_name         varchar(255) NOT NULL,
    rule_category     varchar(48) NOT NULL,
    severity          varchar(16) NOT NULL,
    subject_type      varchar(32) NOT NULL,
    subject_id        varchar(64) NOT NULL,
    subject_name      varchar(512) NOT NULL,
    principal_type    varchar(64) NOT NULL DEFAULT '',
    native_id         varchar(1024) NOT NULL DEFAULT '',
    affected_subjects jsonb NOT NULL DEFAULT '[]'::jsonb,
    affected_count    integer NOT NULL DEFAULT 0,
    title             text NOT NULL,
    description       text NOT NULL DEFAULT '',
    evidence          jsonb NOT NULL DEFAULT '{}'::jsonb,
    risk_explanation  text NOT NULL DEFAULT '',
    remediation       text NOT NULL DEFAULT '',
    status            varchar(16) NOT NULL DEFAULT 'open'
                      CHECK (status IN ('open','accepted','suppressed','resolved')),
    first_seen        timestamptz NOT NULL,
    last_seen         timestamptz NOT NULL,
    resolved_at       timestamptz,
    scan_count        integer NOT NULL DEFAULT 1,
    last_scan_id      varchar(64) NOT NULL,
    assigned_to       varchar(255),
    notes             text,
    accepted_reason   text,
    suppressed_until  timestamptz,
    finding_key       varchar(64) NOT NULL,        -- sha256 of tenant, platform, rule, subject type, subject id
    related_findings  text[] NOT NULL DEFAULT '{}',
    compliance_tags   text[] NOT NULL DEFAULT '{}',
    risk_score        numeric(6,2) NOT NULL DEFAULT 0,
    identity_class    varchar(16) NOT NULL DEFAULT 'NHI',
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ispm_finding_key_uq    ON {{schema}}.ispm_nhi_findings (tenant_id, finding_key);
CREATE INDEX IF NOT EXISTS idx_ispm_findings_list    ON {{schema}}.ispm_nhi_findings (tenant_id, status, risk_score DESC, finding_id);
CREATE INDEX IF NOT EXISTS idx_ispm_findings_subject ON {{schema}}.ispm_nhi_findings (tenant_id, subject_type, subject_id);
CREATE INDEX IF NOT EXISTS idx_ispm_findings_rule    ON {{schema}}.ispm_nhi_findings (tenant_id, rule_id, status);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_finding_history (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id   varchar(64) NOT NULL,
    finding_id  varchar(64) NOT NULL REFERENCES {{schema}}.ispm_nhi_findings (finding_id) ON DELETE CASCADE,
    old_status  varchar(16),
    new_status  varchar(16) NOT NULL,
    changed_by  varchar(255) NOT NULL,
    reason      text NOT NULL DEFAULT '',
    scan_id     varchar(64),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ispm_history_finding ON {{schema}}.ispm_finding_history (finding_id, id);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_subject_checks (
    tenant_id           varchar(64) NOT NULL,
    platform            varchar(32) NOT NULL,
    connection_id       varchar(64) NOT NULL,
    subject_type        varchar(32) NOT NULL,
    subject_id          varchar(64) NOT NULL,
    rule_id             varchar(32) NOT NULL,
    status              varchar(16) NOT NULL CHECK (status IN ('pass','fail','accepted','no_data')),
    severity            varchar(16) NOT NULL,
    category_code       varchar(48) NOT NULL,
    pillar_code         varchar(32) NOT NULL,
    penalty_points      numeric(6,2) NOT NULL DEFAULT 0,
    points_lost         numeric(6,2) NOT NULL DEFAULT 0,
    finding_id          varchar(64),
    detail              text NOT NULL DEFAULT '',
    failing_since       timestamptz,
    last_evaluated_at   timestamptz NOT NULL,
    last_scan_id        varchar(64) NOT NULL,
    identity_class      varchar(16) NOT NULL DEFAULT 'NHI',
    inherited_from_type varchar(32),
    inherited_from_id   varchar(64),
    -- the source is part of the key: an application can use two roles that
    -- both fail the same rule, which (subject, rule) alone could not hold
    inherited_key       varchar(100) GENERATED ALWAYS AS (COALESCE(inherited_from_type || ':' || inherited_from_id, '')) STORED,
    PRIMARY KEY (tenant_id, subject_type, subject_id, rule_id, inherited_key)
);
CREATE INDEX IF NOT EXISTS idx_ispm_checks_rule ON {{schema}}.ispm_subject_checks (tenant_id, rule_id, status);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_subject_posture (
    tenant_id         varchar(64) NOT NULL,
    platform          varchar(32) NOT NULL,
    connection_id     varchar(64) NOT NULL,
    scope_id          varchar(255) NOT NULL DEFAULT '',
    scope_name        varchar(255) NOT NULL DEFAULT '',
    subject_type      varchar(32) NOT NULL,
    subject_id        varchar(64) NOT NULL,
    native_id         varchar(1024) NOT NULL DEFAULT '',
    display_name      varchar(512) NOT NULL,
    principal_type    varchar(64) NOT NULL DEFAULT '',
    functional_class  varchar(32) NOT NULL DEFAULT '',
    identity_class    varchar(16) NOT NULL DEFAULT 'NHI',
    owner_team        varchar(128),
    environment       varchar(32),
    is_enabled        boolean NOT NULL DEFAULT true,
    is_privileged     boolean NOT NULL DEFAULT false,
    created_at_source timestamptz,
    last_active_at    timestamptz,
    expires_at        timestamptz,
    linked_count      integer NOT NULL DEFAULT 0,
    attributes        jsonb NOT NULL DEFAULT '{}'::jsonb,
    score             numeric(5,1) NOT NULL,
    band              varchar(16) NOT NULL,
    grade             varchar(4) NOT NULL,
    points_lost       numeric(6,1) NOT NULL DEFAULT 0,
    checks_evaluated  integer NOT NULL DEFAULT 0,
    checks_failed     integer NOT NULL DEFAULT 0,
    failed_critical   integer NOT NULL DEFAULT 0,
    failed_high       integer NOT NULL DEFAULT 0,
    failed_medium     integer NOT NULL DEFAULT 0,
    failed_low        integer NOT NULL DEFAULT 0,
    weakest_pillar    varchar(32),
    pillar_scores     jsonb NOT NULL DEFAULT '{}'::jsonb,
    why_this_score    text NOT NULL DEFAULT '',
    previous_score    numeric(5,1),
    score_change      numeric(5,1),
    score_change_1d   numeric(5,1),
    score_change_3d   numeric(5,1),
    score_change_7d   numeric(5,1),
    score_change_30d  numeric(5,1),
    score_change_60d  numeric(5,1),
    score_change_90d  numeric(5,1),
    score_30d_ago     numeric(5,1),
    drop_alert        boolean NOT NULL DEFAULT false,
    drop_alert_at     timestamptz,
    drop_from_score   numeric(5,1),
    drop_to_score     numeric(5,1),
    drop_reasons      jsonb NOT NULL DEFAULT '[]'::jsonb,
    drop_ack_by       varchar(255),
    drop_ack_at       timestamptz,
    open_alerts       integer NOT NULL DEFAULT 0,
    last_scan_id      varchar(64) NOT NULL,
    computed_at       timestamptz NOT NULL,
    scored_scan_id    varchar(64),
    scored_at         timestamptz,
    PRIMARY KEY (tenant_id, subject_type, subject_id)
);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_score    ON {{schema}}.ispm_subject_posture (tenant_id, score, subject_id);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_platform ON {{schema}}.ispm_subject_posture (tenant_id, platform, subject_type, score);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_subject  ON {{schema}}.ispm_subject_posture (subject_id);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_subject_posture_daily (
    tenant_id      varchar(64) NOT NULL,
    platform       varchar(32) NOT NULL,
    subject_type   varchar(32) NOT NULL,
    subject_id     varchar(64) NOT NULL,
    snapshot_date  date NOT NULL,
    score          numeric(5,1) NOT NULL,
    band           varchar(16) NOT NULL,
    checks_failed  integer NOT NULL DEFAULT 0,
    points_lost    numeric(6,1) NOT NULL DEFAULT 0,
    pillar_scores  jsonb NOT NULL DEFAULT '{}'::jsonb,
    last_scan_id   varchar(64) NOT NULL,
    identity_class varchar(16) NOT NULL DEFAULT 'NHI',
    PRIMARY KEY (tenant_id, subject_type, subject_id, snapshot_date)
) PARTITION BY RANGE (snapshot_date);
-- Months get their own partition when the engine first writes to them; a row
-- for any other month still has somewhere to go.
CREATE TABLE IF NOT EXISTS {{schema}}.ispm_subject_posture_daily_default
    PARTITION OF {{schema}}.ispm_subject_posture_daily DEFAULT;

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_subject_posture_hourly (
    tenant_id      varchar(64) NOT NULL,
    platform       varchar(32) NOT NULL,
    subject_type   varchar(32) NOT NULL,
    subject_id     varchar(64) NOT NULL,
    captured_at    timestamptz NOT NULL,
    scan_id        varchar(64) NOT NULL,
    score          numeric(5,1) NOT NULL,
    band           varchar(16) NOT NULL,
    checks_failed  integer NOT NULL DEFAULT 0,
    points_lost    numeric(6,1) NOT NULL DEFAULT 0,
    pillar_scores  jsonb NOT NULL DEFAULT '{}'::jsonb,
    identity_class varchar(16) NOT NULL DEFAULT 'NHI',
    PRIMARY KEY (tenant_id, subject_type, subject_id, captured_at)
);
CREATE INDEX IF NOT EXISTS idx_ispm_hourly_time ON {{schema}}.ispm_subject_posture_hourly (captured_at);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_subject_links (
    tenant_id     varchar(64) NOT NULL,
    platform      varchar(32) NOT NULL,
    connection_id varchar(64) NOT NULL,
    from_type     varchar(32) NOT NULL,
    from_id       varchar(512) NOT NULL,
    relation      varchar(24) NOT NULL CHECK (relation IN ('uses_role','can_assume','holds_role','member_of',
                  'owns_credential','reads_secret','uses_certificate','federates_from','owned_by','can_reach')),
    to_type       varchar(32) NOT NULL,
    to_id         varchar(512) NOT NULL,       -- the native id again when the target is not in discovery
    to_native_id  text,
    scope         varchar(255),
    sessions      bigint NOT NULL DEFAULT 0,
    first_used_at timestamptz,
    last_used_at  timestamptz,
    attributes    jsonb NOT NULL DEFAULT '{}'::jsonb,
    last_scan_id  varchar(64) NOT NULL,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, from_type, from_id, relation, to_type, to_id)
);
CREATE INDEX IF NOT EXISTS idx_ispm_links_to ON {{schema}}.ispm_subject_links (tenant_id, to_id);
CREATE INDEX IF NOT EXISTS idx_ispm_links_from ON {{schema}}.ispm_subject_links (tenant_id, from_id);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_posture_snapshots (
    tenant_id       varchar(64) NOT NULL,
    platform        varchar(32) NOT NULL,
    identity_class  varchar(16) NOT NULL,
    captured_at     timestamptz NOT NULL,
    scan_id         varchar(64) NOT NULL,
    fleet_score     numeric(5,1),
    band_healthy    integer NOT NULL DEFAULT 0,
    band_fair       integer NOT NULL DEFAULT 0,
    band_poor       integer NOT NULL DEFAULT 0,
    band_critical   integer NOT NULL DEFAULT 0,
    open_findings   integer NOT NULL DEFAULT 0,
    pillar_summary  jsonb NOT NULL DEFAULT '[]'::jsonb,
    subjects_scored integer NOT NULL DEFAULT 0,
    by_subject_type jsonb NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (tenant_id, platform, identity_class, captured_at, scan_id)
);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_nhi_dashboard_cache (
    tenant_id           varchar(64) NOT NULL,
    snapshot_date       date NOT NULL,
    identity_class      varchar(16) NOT NULL,
    platform            varchar(32) NOT NULL,
    computed_at         timestamptz NOT NULL,
    last_scan_id        varchar(64) NOT NULL,
    total_subjects      integer NOT NULL DEFAULT 0,
    subjects_scored     integer NOT NULL DEFAULT 0,
    total_findings      integer NOT NULL DEFAULT 0,
    critical_count      integer NOT NULL DEFAULT 0,
    high_count          integer NOT NULL DEFAULT 0,
    medium_count        integer NOT NULL DEFAULT 0,
    low_count           integer NOT NULL DEFAULT 0,
    resolved_last_7d    integer NOT NULL DEFAULT 0,
    new_last_7d         integer NOT NULL DEFAULT 0,
    fleet_score         numeric(5,1),
    fleet_grade         varchar(4),
    fleet_band          varchar(16),
    band_healthy        integer NOT NULL DEFAULT 0,
    band_fair           integer NOT NULL DEFAULT 0,
    band_poor           integer NOT NULL DEFAULT 0,
    band_critical       integer NOT NULL DEFAULT 0,
    pillar_summary      jsonb NOT NULL DEFAULT '[]'::jsonb,
    -- one JSON object, not one column per category: new platforms then need no
    -- ALTER TABLE while the engine is running
    posture_by_category jsonb NOT NULL DEFAULT '{}'::jsonb,
    by_category         jsonb NOT NULL DEFAULT '[]'::jsonb,
    by_connection       jsonb NOT NULL DEFAULT '[]'::jsonb,
    by_principal_type   jsonb NOT NULL DEFAULT '[]'::jsonb,
    by_subject_type     jsonb NOT NULL DEFAULT '{}'::jsonb,
    top_failing_rules   jsonb NOT NULL DEFAULT '[]'::jsonb,
    compliance_scores   jsonb NOT NULL DEFAULT '[]'::jsonb,
    weakest_subjects    jsonb NOT NULL DEFAULT '[]'::jsonb,
    subjects_with       jsonb NOT NULL DEFAULT '{}'::jsonb,
    quick_wins          jsonb NOT NULL DEFAULT '[]'::jsonb,
    PRIMARY KEY (tenant_id, snapshot_date, identity_class, platform)
);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_scope_registry (
    platform   varchar(32) NOT NULL,
    scope_id   varchar(255) NOT NULL,
    scope_type varchar(16) NOT NULL CHECK (scope_type IN ('own','external','vendor','partner')),
    scope_name varchar(255) NOT NULL DEFAULT '',
    notes      text NOT NULL DEFAULT '',
    enabled    boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (platform, scope_id)     -- one outside account has one level of trust
);

CREATE TABLE IF NOT EXISTS {{schema}}.ispm_connection_settings (
    tenant_id                varchar(64) NOT NULL,
    connection_id            varchar(64) NOT NULL REFERENCES {{schema}}.platform_connection (id) ON DELETE CASCADE,
    platform                 varchar(32) NOT NULL,
    one_click_enabled        boolean NOT NULL DEFAULT false,
    auto_remediation_enabled boolean NOT NULL DEFAULT false,
    remediation_ref          varchar(512),
    allowed_actions          text[] NOT NULL DEFAULT '{}',
    required_approvals       jsonb NOT NULL DEFAULT '{"low":1,"medium":1,"high":1}'::jsonb,
    jira_project_key         varchar(32),
    updated_by               varchar(255),
    updated_at               timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, connection_id)
);
