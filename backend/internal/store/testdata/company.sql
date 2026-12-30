-- The schema of a company as its discovery service, NHI monitor and posture
-- scanner made it (December 2026).
CREATE TABLE IF NOT EXISTS acme_app.alert_events
(
    alert_id character varying(128) NOT NULL,
    event_id character varying(255) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    CONSTRAINT alert_events_pkey PRIMARY KEY (alert_id, event_id)
);

CREATE TABLE IF NOT EXISTS acme_app.alerts
(
    alert_id character varying(128) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    connection_id character varying(64) NOT NULL,
    rule_id character varying(32) NOT NULL,
    principal_id character varying(64),
    identity_class character varying(32) NOT NULL,
    severity character varying(16) NOT NULL,
    mode character varying(16) NOT NULL DEFAULT 'live'::character varying,
    title text NOT NULL,
    detail text,
    first_seen timestamp with time zone NOT NULL,
    last_seen timestamp with time zone NOT NULL,
    event_count integer NOT NULL DEFAULT 0,
    status character varying(32) NOT NULL DEFAULT 'open'::character varying,
    assigned_to character varying(64),
    resolved_by character varying(64),
    resolved_at timestamp with time zone,
    resolution_note text,
    evidence jsonb,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT alerts_pkey PRIMARY KEY (alert_id)
);

CREATE TABLE IF NOT EXISTS acme_app.baseline_decisions
(
    decision_id bigserial NOT NULL,
    tenant_id character varying(64) NOT NULL,
    principal_id character varying(64) NOT NULL,
    signal character varying(64) NOT NULL,
    value text NOT NULL,
    decision character varying(16) NOT NULL,
    reason text,
    decided_by character varying(64),
    decided_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamp with time zone,
    CONSTRAINT baseline_decisions_pkey PRIMARY KEY (decision_id)
);

CREATE TABLE IF NOT EXISTS acme_app.baseline_values
(
    principal_id character varying(64) NOT NULL,
    signal character varying(64) NOT NULL,
    value text NOT NULL,
    tenant_id character varying(64) NOT NULL,
    count integer NOT NULL DEFAULT 0,
    first_seen date,
    last_seen date,
    days jsonb NOT NULL DEFAULT '[]'::jsonb,
    status character varying(16),
    CONSTRAINT baseline_values_pkey PRIMARY KEY (principal_id, signal, value)
);

CREATE TABLE IF NOT EXISTS acme_app.baselines
(
    principal_id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    connection_id character varying(64) NOT NULL,
    identity_class character varying(32) NOT NULL,
    model character varying(64) NOT NULL,
    state character varying(32) NOT NULL,
    state_since timestamp with time zone,
    ready_at timestamp with time zone,
    events_learned integer NOT NULL DEFAULT 0,
    active_days integer NOT NULL DEFAULT 0,
    history_from timestamp with time zone,
    history_to timestamp with time zone,
    last_scored_at timestamp with time zone,
    stats jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT baselines_pkey PRIMARY KEY (principal_id)
);

CREATE TABLE IF NOT EXISTS acme_app.binding
(
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    principal_id character varying(64) NOT NULL,
    binding_type character varying(64) NOT NULL,
    workload_ref character varying(512),
    workload_kind character varying(64),
    bound_network_cidr cidr,
    issuer_uri character varying(512),
    subject_claim character varying(512),
    trust_condition jsonb,
    is_wildcard_subject boolean GENERATED ALWAYS AS (((subject_claim)::text ~~ '%*%'::text)) STORED,
    deleted_at timestamp with time zone,
    raw_payload jsonb,
    CONSTRAINT binding_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.credential
(
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    principal_id character varying(64) NOT NULL,
    credential_type character varying(64) NOT NULL,
    native_id character varying(512),
    fingerprint character varying(128),
    secret_store character varying(128) NOT NULL,
    file_system_path character varying(512),
    is_plaintext boolean DEFAULT false,
    created_at_source timestamp with time zone,
    expires_at timestamp with time zone,
    last_used_at timestamp with time zone,
    last_used_source_ip inet,
    last_rotated_at timestamp with time zone,
    status character varying(32) DEFAULT 'active'::character varying,
    is_long_lived boolean,
    is_exposed boolean NOT NULL DEFAULT false,
    raw_payload jsonb,
    CONSTRAINT credential_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.entitlement
(
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    principal_id character varying(64) NOT NULL,
    source_type character varying(64) NOT NULL,
    source_ref character varying(255) NOT NULL,
    effect character varying(16) NOT NULL,
    actions text[] NOT NULL,
    target_resources text[] NOT NULL,
    conditions jsonb,
    is_admin_grant boolean NOT NULL DEFAULT false,
    deleted_at timestamp with time zone,
    raw_payload jsonb,
    CONSTRAINT entitlement_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.events
(
    event_id character varying(255) NOT NULL,
    seq bigserial NOT NULL,
    native_event_id character varying(255) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    connection_id character varying(64) NOT NULL,
    log_type character varying(32) NOT NULL,
    "time" timestamp with time zone NOT NULL,
    ingested_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    correlation_id character varying(255),
    principal_id character varying(64),
    actor_native_id text,
    actor_name text,
    identity_class character varying(32) NOT NULL,
    on_behalf_of_principal_id character varying(64),
    category character varying(32) NOT NULL,
    action character varying(64),
    native_action text,
    outcome character varying(16),
    failure_code character varying(64),
    failure_reason text,
    ip character varying(64),
    country character varying(8),
    region text,
    city text,
    asn character varying(32),
    asn_org text,
    network_class character varying(32),
    geo_source character varying(16),
    client_app_id text,
    client_app_name text,
    client_type text,
    user_agent text,
    browser text,
    device_id text,
    device_os text,
    device_trust character varying(32),
    auth_method text,
    auth_strength character varying(32),
    auth_protocol text,
    credential_type character varying(64),
    credential_id text,
    interactive boolean,
    session_id text,
    policy_status character varying(32),
    target_type character varying(64),
    target_id text,
    target_name text,
    target_scope text,
    target_principal_id character varying(64),
    privilege text,
    risk_level character varying(32),
    flag character varying(16),
    flag_reason text,
    flagged_by character varying(64),
    flagged_at timestamp with time zone,
    ext jsonb,
    CONSTRAINT events_pkey PRIMARY KEY (event_id),
    CONSTRAINT events_seq_key UNIQUE (seq)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_auto_policies
(
    policy_id uuid NOT NULL DEFAULT gen_random_uuid(),
    tenant_id character varying(64) NOT NULL,
    name text NOT NULL,
    rule_ids text[] NOT NULL,
    action_type text NOT NULL,
    params jsonb NOT NULL DEFAULT '{}'::jsonb,
    filters jsonb NOT NULL DEFAULT '{}'::jsonb,
    min_open_days integer NOT NULL DEFAULT 3,
    min_scans integer NOT NULL DEFAULT 2,
    mode text NOT NULL DEFAULT 'DRY_RUN'::text,
    grace_hours integer NOT NULL DEFAULT 24,
    max_per_run integer NOT NULL DEFAULT 10,
    max_per_account_per_day integer NOT NULL DEFAULT 20,
    created_by text NOT NULL,
    approved_by text,
    approved_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    platforms text[],
    subject_types text[],
    CONSTRAINT ispm_auto_policies_pkey PRIMARY KEY (policy_id),
    CONSTRAINT ispm_auto_policies_tenant_id_name_key UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_categories
(
    category_code character varying(48) NOT NULL,
    category_name character varying(100) NOT NULL,
    weight numeric(8, 2) NOT NULL,
    enabled boolean NOT NULL,
    pillar_code character varying(48),
    description text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    platforms text[],
    CONSTRAINT ispm_categories_pkey PRIMARY KEY (category_code),
    CONSTRAINT ispm_categories_category_name_key UNIQUE (category_name)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_connection_settings
(
    tenant_id character varying(64) NOT NULL,
    connection_id character varying(255) NOT NULL,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    auto_remediation_enabled boolean NOT NULL DEFAULT false,
    remediation_ref text,
    jira_project_key character varying(64),
    updated_by character varying(128),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    remediation_enabled boolean NOT NULL DEFAULT false,
    remediation_config jsonb NOT NULL DEFAULT '{}'::jsonb,
    remediation_allowed_actions text[] NOT NULL DEFAULT '{}'::text[],
    remediation_scopes text[] NOT NULL DEFAULT '{}'::text[],
    remediation_approval_policy jsonb NOT NULL DEFAULT '{"low": 1, "high": 1, "medium": 1}'::jsonb,
    remediation_grace_days jsonb NOT NULL DEFAULT '{}'::jsonb,
    remediation_access_status text NOT NULL DEFAULT 'UNKNOWN'::text,
    remediation_access_detail text,
    remediation_access_checked_at timestamp with time zone,
    remediation_enabled_by text,
    remediation_enabled_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT ispm_connection_settings_pkey PRIMARY KEY (tenant_id, connection_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_email_sync
(
    tenant_id character varying(64) NOT NULL,
    cursor_at timestamp with time zone,
    cursor_id text,
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT ispm_email_sync_pkey PRIMARY KEY (tenant_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_finding_history
(
    id uuid NOT NULL,
    finding_id uuid NOT NULL,
    action character varying(32) NOT NULL,
    old_value character varying(255),
    new_value character varying(255),
    actor character varying(255) NOT NULL DEFAULT 'system'::character varying,
    reason text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT finding_history_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_jira_sync
(
    tenant_id character varying(64) NOT NULL,
    cursor_at timestamp with time zone,
    cursor_id text,
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT ispm_jira_sync_pkey PRIMARY KEY (tenant_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_jira_tickets
(
    finding_id uuid NOT NULL,
    tenant_id character varying(64) NOT NULL,
    issue_key text NOT NULL,
    issue_url text,
    state text NOT NULL,
    last_event text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    CONSTRAINT ispm_jira_tickets_pkey PRIMARY KEY (finding_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_nhi_dashboard_cache
(
    tenant_id character varying(64) NOT NULL,
    computed_at timestamp with time zone NOT NULL DEFAULT now(),
    total_subjects integer NOT NULL DEFAULT 0,
    total_findings integer NOT NULL DEFAULT 0,
    critical_count integer NOT NULL DEFAULT 0,
    high_count integer NOT NULL DEFAULT 0,
    medium_count integer NOT NULL DEFAULT 0,
    low_count integer NOT NULL DEFAULT 0,
    resolved_last_7d integer NOT NULL DEFAULT 0,
    new_last_7d integer NOT NULL DEFAULT 0,
    by_category jsonb NOT NULL DEFAULT '{}'::jsonb,
    by_connection jsonb NOT NULL DEFAULT '{}'::jsonb,
    by_principal_type jsonb NOT NULL DEFAULT '{}'::jsonb,
    severity_trend jsonb NOT NULL DEFAULT '[]'::jsonb,
    top_risky_subjects jsonb NOT NULL DEFAULT '[]'::jsonb,
    top_failing_rules jsonb NOT NULL DEFAULT '[]'::jsonb,
    compliance_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
    posture_score numeric(5, 1) NOT NULL DEFAULT 0,
    snapshot_date date NOT NULL DEFAULT CURRENT_DATE,
    last_scan_id uuid,
    posture_attack_path numeric(5, 1),
    posture_excessive_permissions numeric(5, 1),
    posture_trust_assume numeric(5, 1),
    posture_credential_hygiene numeric(5, 1),
    posture_data_exposure numeric(5, 1),
    posture_behavioral_anomaly numeric(5, 1),
    posture_cross_account numeric(5, 1),
    posture_workload_misconfig numeric(5, 1),
    posture_lifecycle numeric(5, 1),
    posture_governance numeric(5, 1),
    posture_by_category jsonb NOT NULL DEFAULT '{}'::jsonb,
    fleet_score numeric(5, 1),
    fleet_grade character(1),
    fleet_band character varying(10),
    subjects_scored integer,
    band_healthy integer,
    band_fair integer,
    band_poor integer,
    band_critical integer,
    subjects_with jsonb NOT NULL DEFAULT '{}'::jsonb,
    pillar_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    quick_wins jsonb NOT NULL DEFAULT '[]'::jsonb,
    weakest_subjects jsonb NOT NULL DEFAULT '[]'::jsonb,
    by_functional_class jsonb NOT NULL DEFAULT '{}'::jsonb,
    by_connection_mean jsonb NOT NULL DEFAULT '{}'::jsonb,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    by_subject_type jsonb NOT NULL DEFAULT '{}'::jsonb,
    posture_encryption numeric(5, 1),
    posture_federation numeric(5, 1),
    posture_workload numeric(5, 1),
    posture_trust numeric(5, 1),
    posture_k8s_rbac_privilege numeric(5, 1),
    posture_k8s_workload numeric(5, 1),
    posture_k8s_auth_trust numeric(5, 1),
    posture_k8s_lifecycle numeric(5, 1),
    posture_k8s_escalation numeric(5, 1),
    posture_k8s_credentials numeric(5, 1),
    posture_k8s_activity numeric(5, 1),
    CONSTRAINT ispm_nhi_dashboard_cache_pkey PRIMARY KEY (tenant_id, snapshot_date, identity_class, platform)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_nhi_findings
(
    finding_id uuid NOT NULL,
    tenant_id character varying(64) NOT NULL,
    connection_id character varying(255),
    rule_id character varying(32) NOT NULL,
    rule_name character varying(255),
    rule_category character varying(64),
    severity character varying(10) NOT NULL,
    subject_id text,
    subject_name character varying(512),
    principal_type character varying(64),
    native_id text,
    title text,
    description text,
    evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
    risk_explanation text,
    remediation text,
    status character varying(16) NOT NULL DEFAULT 'OPEN'::character varying,
    first_seen timestamp with time zone NOT NULL DEFAULT now(),
    last_seen timestamp with time zone NOT NULL DEFAULT now(),
    resolved_at timestamp with time zone,
    scan_count integer NOT NULL DEFAULT 1,
    last_scan_id uuid,
    assigned_to character varying(255),
    notes text,
    accepted_reason text,
    suppressed_until timestamp with time zone,
    finding_key character varying(64) NOT NULL,
    related_findings uuid[] NOT NULL DEFAULT '{}'::uuid[],
    compliance_tags text[] NOT NULL DEFAULT '{}'::text[],
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    risk_score numeric(5, 1) NOT NULL DEFAULT 0,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    subject_type character varying(32),
    scope_id character varying(255),
    affected_subjects jsonb,
    affected_count integer NOT NULL DEFAULT 0,
    CONSTRAINT findings_pkey PRIMARY KEY (finding_id),
    CONSTRAINT findings_finding_key_key UNIQUE (finding_key)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_okta_evidence
(
    source_tenant_id text NOT NULL,
    connection_id text NOT NULL,
    principal_id text NOT NULL,
    source_sync_run_id text NOT NULL,
    review jsonb NOT NULL,
    review_source text NOT NULL,
    reviewed_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT ispm_okta_evidence_pkey PRIMARY KEY (source_tenant_id, connection_id, principal_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_okta_scan_scope
(
    source_tenant_id text NOT NULL,
    connection_id text NOT NULL,
    finding_tenant_id uuid NOT NULL,
    legacy_labels boolean NOT NULL DEFAULT false,
    CONSTRAINT ispm_okta_scan_scope_pkey PRIMARY KEY (source_tenant_id, connection_id),
    CONSTRAINT ispm_okta_scan_scope_connection_id_key UNIQUE (connection_id),
    CONSTRAINT ispm_okta_scan_scope_finding_tenant_id_key UNIQUE (finding_tenant_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_pillars
(
    pillar_code character varying(48) NOT NULL,
    pillar_name character varying(100) NOT NULL,
    display_order integer NOT NULL DEFAULT 100,
    description text,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT ispm_pillars_pkey PRIMARY KEY (pillar_code),
    CONSTRAINT ispm_pillars_pillar_name_key UNIQUE (pillar_name)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_posture_snapshots
(
    tenant_id character varying(64) NOT NULL,
    captured_at timestamp with time zone NOT NULL,
    scan_id uuid NOT NULL,
    fleet_score numeric(5, 1),
    subjects_scored integer,
    band_healthy integer,
    band_fair integer,
    band_poor integer,
    band_critical integer,
    open_findings integer,
    pillar_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    by_subject_type jsonb,
    CONSTRAINT ispm_posture_snapshots_pkey PRIMARY KEY (tenant_id, platform, identity_class, captured_at, scan_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_rule_evaluations
(
    tenant_id character varying(64) NOT NULL,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    connection_id character varying(255) NOT NULL,
    rule_id character varying(32) NOT NULL,
    evaluated integer NOT NULL,
    last_scan_id uuid,
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    subject_type character varying(32) NOT NULL DEFAULT ''::character varying,
    CONSTRAINT ispm_rule_evaluations_pkey PRIMARY KEY (tenant_id, identity_class, platform, connection_id, subject_type, rule_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_rule_weights
(
    rule_id character varying(32) NOT NULL,
    rule_name character varying(255) NOT NULL,
    category_code character varying(48) NOT NULL,
    rule_weight numeric(8, 2) NOT NULL,
    severity character varying(10) NOT NULL,
    enabled boolean NOT NULL,
    penalty_points integer,
    check_title character varying(255),
    fix_label character varying(255),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    description text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    remediation_action_type text,
    remediation_alt_actions text[] NOT NULL DEFAULT '{}'::text[],
    remediation_params jsonb NOT NULL DEFAULT '{}'::jsonb,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platforms text[],
    subject_types text[],
    CONSTRAINT ispm_rule_weights_pkey PRIMARY KEY (rule_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_scan_history
(
    scan_id uuid NOT NULL,
    tenant_id character varying(64) NOT NULL,
    started_at timestamp with time zone NOT NULL,
    completed_at timestamp with time zone,
    status character varying(16) NOT NULL,
    connections_scanned integer NOT NULL DEFAULT 0,
    connections_failed integer NOT NULL DEFAULT 0,
    batches_failed integer NOT NULL DEFAULT 0,
    subjects_scanned integer NOT NULL DEFAULT 0,
    rules_evaluated integer NOT NULL DEFAULT 0,
    new_findings integer NOT NULL DEFAULT 0,
    resolved_findings integer NOT NULL DEFAULT 0,
    existing_findings integer NOT NULL DEFAULT 0,
    total_open integer NOT NULL DEFAULT 0,
    duration_seconds integer NOT NULL DEFAULT 0,
    error_message text,
    sync_run_ids jsonb NOT NULL DEFAULT '{}'::jsonb,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    subjects_by_type jsonb,
    identity_class character varying(16) NOT NULL DEFAULT 'NHI'::character varying,
    CONSTRAINT scan_history_pkey PRIMARY KEY (scan_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_schema_migrations
(
    version character varying(16) NOT NULL,
    file text NOT NULL,
    applied_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT ispm_schema_migrations_pkey PRIMARY KEY (version)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_scope_registry
(
    scope_id character varying(255) NOT NULL,
    scope_type character varying(16) NOT NULL,
    scope_name text NOT NULL DEFAULT ''::text,
    notes text NOT NULL DEFAULT ''::text,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    CONSTRAINT ispm_scope_registry_pkey PRIMARY KEY (platform, scope_id, scope_type)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_subject_checks
(
    tenant_id character varying(64) NOT NULL,
    subject_id text NOT NULL,
    rule_id character varying(32) NOT NULL,
    connection_id character varying(255),
    status character varying(16) NOT NULL,
    severity character varying(10) NOT NULL,
    category_code character varying(48),
    pillar_code character varying(48),
    penalty_points integer NOT NULL DEFAULT 0,
    points_lost integer NOT NULL DEFAULT 0,
    finding_id uuid,
    detail text,
    failing_since timestamp with time zone,
    last_evaluated_at timestamp with time zone NOT NULL DEFAULT now(),
    last_scan_id uuid,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    subject_type character varying(32) NOT NULL,
    inherited_from_type character varying(32),
    inherited_from_id text,
    CONSTRAINT ispm_subject_checks_pkey PRIMARY KEY (tenant_id, subject_type, subject_id, rule_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_subject_links
(
    tenant_id character varying(64) NOT NULL,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    connection_id character varying(255) NOT NULL,
    from_type character varying(32) NOT NULL,
    from_id text NOT NULL,
    relation character varying(24) NOT NULL,
    to_type character varying(32) NOT NULL,
    to_id text NOT NULL,
    to_native_id text,
    scope character varying(255),
    sessions bigint,
    first_used_at timestamp with time zone,
    last_used_at timestamp with time zone,
    attributes jsonb,
    last_scan_id uuid,
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT ispm_subject_links_pkey PRIMARY KEY (tenant_id, from_type, from_id, relation, to_type, to_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_subject_posture
(
    tenant_id character varying(64) NOT NULL,
    subject_id text NOT NULL,
    native_id text,
    display_name character varying(512),
    principal_type character varying(64),
    functional_class character varying(64),
    connection_id character varying(255),
    scope_name character varying(255),
    score smallint NOT NULL,
    band character varying(10) NOT NULL,
    grade character(1) NOT NULL,
    points_lost integer NOT NULL DEFAULT 0,
    checks_evaluated integer NOT NULL DEFAULT 0,
    checks_failed integer NOT NULL DEFAULT 0,
    failed_critical integer NOT NULL DEFAULT 0,
    failed_high integer NOT NULL DEFAULT 0,
    failed_medium integer NOT NULL DEFAULT 0,
    failed_low integer NOT NULL DEFAULT 0,
    weakest_pillar character varying(48),
    pillar_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
    why_this_score text,
    score_30d_ago smallint,
    score_change_30d smallint,
    open_alerts integer NOT NULL DEFAULT 0,
    last_scan_id uuid,
    computed_at timestamp with time zone NOT NULL DEFAULT now(),
    score_change_1d smallint,
    score_change_3d smallint,
    score_change_7d smallint,
    score_change_60d smallint,
    score_change_90d smallint,
    previous_score smallint,
    score_change smallint,
    drop_alert boolean NOT NULL DEFAULT false,
    drop_alert_at timestamp with time zone,
    drop_from_score smallint,
    drop_to_score smallint,
    drop_reasons text[],
    drop_ack_by text,
    drop_ack_at timestamp with time zone,
    scored_scan_id uuid,
    scored_at timestamp with time zone,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    subject_type character varying(32) NOT NULL,
    scope_id character varying(255),
    owner_team character varying(128),
    is_enabled boolean,
    is_privileged boolean,
    created_at_source timestamp with time zone,
    last_active_at timestamp with time zone,
    expires_at timestamp with time zone,
    linked_count integer NOT NULL DEFAULT 0,
    attributes jsonb,
    CONSTRAINT ispm_subject_posture_pkey PRIMARY KEY (tenant_id, subject_type, subject_id)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_subject_posture_daily
(
    tenant_id character varying(64) NOT NULL,
    subject_id text NOT NULL,
    snapshot_date date NOT NULL,
    score smallint NOT NULL,
    band character varying(10) NOT NULL,
    checks_failed integer NOT NULL DEFAULT 0,
    points_lost integer NOT NULL DEFAULT 0,
    pillar_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
    last_scan_id uuid,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    subject_type character varying(32) NOT NULL,
    CONSTRAINT ispm_subject_posture_daily_pkey PRIMARY KEY (tenant_id, subject_type, subject_id, snapshot_date)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_subject_posture_hourly
(
    tenant_id character varying(64) NOT NULL,
    subject_id text NOT NULL,
    captured_at timestamp with time zone NOT NULL,
    score smallint NOT NULL,
    band character varying(10) NOT NULL,
    checks_failed integer NOT NULL DEFAULT 0,
    points_lost integer NOT NULL DEFAULT 0,
    scan_id uuid,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platform character varying(32) NOT NULL DEFAULT 'aws'::character varying,
    subject_type character varying(32) NOT NULL,
    CONSTRAINT ispm_subject_posture_hourly_pkey PRIMARY KEY (tenant_id, subject_type, subject_id, captured_at)
);

CREATE TABLE IF NOT EXISTS acme_app.ispm_subject_types
(
    platform character varying(32) NOT NULL,
    subject_type character varying(32) NOT NULL,
    is_nhi boolean NOT NULL DEFAULT true,
    display_name character varying(64) NOT NULL,
    source_table character varying(32),
    source_filter jsonb,
    eval_order smallint NOT NULL DEFAULT 1,
    enabled boolean NOT NULL DEFAULT true,
    CONSTRAINT ispm_subject_types_pkey PRIMARY KEY (platform, subject_type)
);

CREATE TABLE IF NOT EXISTS acme_app.monitor_state
(
    connection_id character varying(64) NOT NULL,
    identity_class character varying(32) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    state jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT monitor_state_pkey PRIMARY KEY (connection_id, identity_class)
);

CREATE TABLE IF NOT EXISTS acme_app.platform_connection
(
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    platform character varying(32) NOT NULL,
    display_name character varying(255) NOT NULL,
    status character varying(32) NOT NULL DEFAULT 'active'::character varying,
    last_full_sync timestamp with time zone,
    last_delta_sync timestamp with time zone,
    sync_cursor jsonb,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    external_account_id character varying(128),
    connection_configs jsonb NOT NULL DEFAULT '{}'::jsonb,
    CONSTRAINT platform_connection_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.principal
(
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    connection_id character varying(64) NOT NULL,
    platform character varying(32) NOT NULL,
    native_id character varying(512) NOT NULL,
    resource_path character varying(1024) NOT NULL,
    principal_type character varying(64) NOT NULL,
    identity_class character varying(32) NOT NULL DEFAULT 'non_human'::character varying,
    class_confidence numeric(3, 2) NOT NULL,
    class_method character varying(64) NOT NULL,
    nhi_subtype character varying(64) NOT NULL,
    display_name character varying(255) NOT NULL,
    directory_source character varying(64) NOT NULL,
    owner_team character varying(128),
    owner_contact character varying(128),
    is_enabled boolean NOT NULL DEFAULT true,
    is_privileged boolean NOT NULL DEFAULT false,
    created_at_source timestamp with time zone,
    first_seen timestamp with time zone NOT NULL,
    last_seen timestamp with time zone NOT NULL,
    last_active_at timestamp with time zone,
    last_sync_run_id character varying(64),
    deleted_at timestamp with time zone,
    content_hash bytea NOT NULL,
    raw_payload jsonb NOT NULL,
    CONSTRAINT principal_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.principal_version
(
    id bigserial NOT NULL,
    principal_id character varying(64) NOT NULL,
    version_no integer NOT NULL,
    valid_from timestamp with time zone NOT NULL,
    valid_to timestamp with time zone,
    content_hash bytea NOT NULL,
    changed_cols text[],
    snapshot jsonb NOT NULL,
    sync_run_id character varying(64) NOT NULL,
    CONSTRAINT principal_version_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.resource
(
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    connection_id character varying(64) NOT NULL,
    platform character varying(32) NOT NULL,
    native_id character varying(512) NOT NULL,
    resource_type character varying(64) NOT NULL,
    display_name character varying(255) NOT NULL,
    sensitivity character varying(32) DEFAULT 'internal'::character varying,
    raw_payload jsonb,
    CONSTRAINT resource_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.rules
(
    rule_id character varying(32) NOT NULL,
    source character varying(32) NOT NULL,
    identity_class character varying(32) NOT NULL,
    kind character varying(16) NOT NULL,
    title text NOT NULL,
    description text,
    default_severity character varying(16),
    params jsonb,
    holds_learning boolean NOT NULL DEFAULT false,
    enabled boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 1,
    CONSTRAINT rules_pkey PRIMARY KEY (rule_id)
);

CREATE TABLE IF NOT EXISTS acme_app.secret_finding
(
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    scanner_name character varying(64) NOT NULL,
    fingerprint character varying(128) NOT NULL,
    repository_path character varying(512) NOT NULL,
    file_path character varying(512) NOT NULL,
    line_number integer,
    commit_hash character varying(64) NOT NULL,
    committer_email character varying(128),
    detection_status character varying(32) DEFAULT 'active'::character varying,
    detected_at timestamp with time zone NOT NULL,
    remediated_at timestamp with time zone,
    raw_payload jsonb,
    CONSTRAINT secret_finding_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.sync_run
(
    id character varying(64) NOT NULL,
    connection_id character varying(64) NOT NULL,
    run_type character varying(16) NOT NULL,
    object_classes text[] NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone,
    status character varying(32) NOT NULL,
    objects_seen integer NOT NULL DEFAULT 0,
    objects_written integer NOT NULL DEFAULT 0,
    content_hash bytea,
    error_detail jsonb,
    CONSTRAINT sync_run_pkey PRIMARY KEY (id)
);

ALTER TABLE IF EXISTS acme_app.alert_events
    ADD CONSTRAINT alert_events_alert_id_fkey FOREIGN KEY (alert_id)
    REFERENCES acme_app.alerts (alert_id) 
    ON DELETE CASCADE;

ALTER TABLE IF EXISTS acme_app.alert_events
    ADD CONSTRAINT alert_events_event_id_fkey FOREIGN KEY (event_id)
    REFERENCES acme_app.events (event_id) 
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_alert_events_event
    ON acme_app.alert_events(event_id);

ALTER TABLE IF EXISTS acme_app.alerts
    ADD CONSTRAINT alerts_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) 
    ON DELETE CASCADE;

ALTER TABLE IF EXISTS acme_app.alerts
    ADD CONSTRAINT alerts_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_alerts_principal
    ON acme_app.alerts(principal_id);

ALTER TABLE IF EXISTS acme_app.alerts
    ADD CONSTRAINT alerts_rule_id_fkey FOREIGN KEY (rule_id)
    REFERENCES acme_app.rules (rule_id) 
    ON DELETE NO ACTION;

ALTER TABLE IF EXISTS acme_app.baseline_decisions
    ADD CONSTRAINT baseline_decisions_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_baseline_decisions_principal
    ON acme_app.baseline_decisions(principal_id);

ALTER TABLE IF EXISTS acme_app.baseline_values
    ADD CONSTRAINT baseline_values_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.baselines (principal_id) 
    ON DELETE CASCADE;

ALTER TABLE IF EXISTS acme_app.baselines
    ADD CONSTRAINT baselines_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) 
    ON DELETE CASCADE;

ALTER TABLE IF EXISTS acme_app.baselines
    ADD CONSTRAINT baselines_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS baselines_pkey
    ON acme_app.baselines(principal_id);

ALTER TABLE IF EXISTS acme_app.binding
    ADD CONSTRAINT binding_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_binding_principal
    ON acme_app.binding(principal_id);

ALTER TABLE IF EXISTS acme_app.credential
    ADD CONSTRAINT credential_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_credential_principal
    ON acme_app.credential(principal_id);

ALTER TABLE IF EXISTS acme_app.entitlement
    ADD CONSTRAINT entitlement_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_entitlement_principal
    ON acme_app.entitlement(principal_id);

ALTER TABLE IF EXISTS acme_app.events
    ADD CONSTRAINT events_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) 
    ON DELETE CASCADE;

ALTER TABLE IF EXISTS acme_app.events
    ADD CONSTRAINT events_on_behalf_of_principal_id_fkey FOREIGN KEY (on_behalf_of_principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE SET NULL;

ALTER TABLE IF EXISTS acme_app.events
    ADD CONSTRAINT events_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE SET NULL;

ALTER TABLE IF EXISTS acme_app.events
    ADD CONSTRAINT events_target_principal_id_fkey FOREIGN KEY (target_principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE SET NULL;

ALTER TABLE IF EXISTS acme_app.ispm_categories
    ADD CONSTRAINT ispm_categories_pillar_fk FOREIGN KEY (pillar_code)
    REFERENCES acme_app.ispm_pillars (pillar_code) MATCH SIMPLE
    ON UPDATE CASCADE
    ON DELETE NO ACTION;

ALTER TABLE IF EXISTS acme_app.ispm_finding_history
    ADD CONSTRAINT finding_history_finding_id_fkey FOREIGN KEY (finding_id)
    REFERENCES acme_app.ispm_nhi_findings (finding_id) 
    ON DELETE CASCADE;

ALTER TABLE IF EXISTS acme_app.ispm_okta_evidence
    ADD CONSTRAINT ispm_okta_evidence_source_tenant_id_connection_id_fkey FOREIGN KEY (source_tenant_id, connection_id)
    REFERENCES acme_app.ispm_okta_scan_scope (source_tenant_id, connection_id) 
    ON DELETE NO ACTION;

ALTER TABLE IF EXISTS acme_app.ispm_rule_weights
    ADD CONSTRAINT ispm_rule_weights_category_code_fkey FOREIGN KEY (category_code)
    REFERENCES acme_app.ispm_categories (category_code) 
    ON DELETE NO ACTION;
CREATE INDEX IF NOT EXISTS idx_ispm_rule_weights_category
    ON acme_app.ispm_rule_weights(category_code);

ALTER TABLE IF EXISTS acme_app.ispm_rule_weights
    ADD CONSTRAINT ispm_rule_weights_category_fk FOREIGN KEY (category_code)
    REFERENCES acme_app.ispm_categories (category_code) MATCH SIMPLE
    ON UPDATE CASCADE
    ON DELETE NO ACTION;
CREATE INDEX IF NOT EXISTS idx_ispm_rule_weights_category
    ON acme_app.ispm_rule_weights(category_code);

ALTER TABLE IF EXISTS acme_app.monitor_state
    ADD CONSTRAINT monitor_state_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) 
    ON DELETE CASCADE;

ALTER TABLE IF EXISTS acme_app.principal
    ADD CONSTRAINT fk_principal_connection FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) 
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS principal_connection_idx
    ON acme_app.principal(connection_id);

ALTER TABLE IF EXISTS acme_app.principal
    ADD CONSTRAINT principal_last_sync_run_id_fkey FOREIGN KEY (last_sync_run_id)
    REFERENCES acme_app.sync_run (id) 
    ON DELETE NO ACTION;

ALTER TABLE IF EXISTS acme_app.principal_version
    ADD CONSTRAINT principal_version_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) 
    ON DELETE CASCADE;

ALTER TABLE IF EXISTS acme_app.principal_version
    ADD CONSTRAINT principal_version_sync_run_id_fkey FOREIGN KEY (sync_run_id)
    REFERENCES acme_app.sync_run (id) 
    ON DELETE NO ACTION;

ALTER TABLE IF EXISTS acme_app.resource
    ADD CONSTRAINT fk_resource_connection FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) 
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_resource_connection
    ON acme_app.resource(connection_id);

ALTER TABLE IF EXISTS acme_app.sync_run
    ADD CONSTRAINT fk_sync_run_connection FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) 
    ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS acme_app.itdr_alerts
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    alert_id character varying(64) NOT NULL,
    tenant_id character varying(100) NOT NULL,
    session_id character varying(64) NOT NULL,
    rule_id character varying(100) NOT NULL,
    rule_name character varying(255) NOT NULL,
    use_case_id character varying(100),
    category_id character varying(100),
    stage character varying(8),
    severity character varying(20) NOT NULL DEFAULT 'MEDIUM'::character varying,
    mitre_id character varying(64),
    attack_type character varying(128),
    is_critical_activity boolean NOT NULL DEFAULT false,
    weight numeric(5, 2) DEFAULT 0,
    actor_email character varying(320),
    entities jsonb NOT NULL DEFAULT '[]'::jsonb,
    devices jsonb NOT NULL DEFAULT '[]'::jsonb,
    first_seen timestamp with time zone NOT NULL DEFAULT now(),
    last_seen timestamp with time zone NOT NULL DEFAULT now(),
    occurrence_count integer NOT NULL DEFAULT 1,
    incident_id character varying(64),
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    is_step boolean NOT NULL DEFAULT false,
    technique_name character varying(160),
    technique_rank integer,
    command_line text,
    command_source character varying(64),
    is_unverified boolean NOT NULL DEFAULT false,
    device_key character varying(255),
    service_key character varying(255),
    actor_name character varying(320),
    domain_id bigint,
    ad_domain_name character varying(255),
    key_stolen_by character varying(320),
    key_stolen_at timestamp with time zone,
    key_theft_ip character varying(64),
    key_link_incident character varying(64),
    CONSTRAINT itdr_alerts_pkey PRIMARY KEY (id),
    CONSTRAINT itdr_alerts_aid_uq UNIQUE (alert_id)
);

CREATE TABLE IF NOT EXISTS acme_app.itdr_correlated_incidents
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    incident_id character varying(64) NOT NULL,
    tenant_id character varying(100) NOT NULL,
    title character varying(500) NOT NULL DEFAULT ''::character varying,
    attack_type character varying(128),
    attack_types jsonb NOT NULL DEFAULT '[]'::jsonb,
    status character varying(20) NOT NULL DEFAULT 'OPEN'::character varying,
    priority character varying(4) NOT NULL DEFAULT 'P4'::character varying,
    risk_score numeric(6, 2) NOT NULL DEFAULT 0,
    first_seen timestamp with time zone NOT NULL DEFAULT now(),
    last_seen timestamp with time zone NOT NULL DEFAULT now(),
    entities jsonb NOT NULL DEFAULT '[]'::jsonb,
    join_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
    stages jsonb NOT NULL DEFAULT '[]'::jsonb,
    mitre jsonb NOT NULL DEFAULT '[]'::jsonb,
    alert_count integer NOT NULL DEFAULT 0,
    critical_activity_count integer NOT NULL DEFAULT 0,
    version integer NOT NULL DEFAULT 1,
    merged_into character varying(64),
    resolved_at timestamp with time zone,
    resolved_by character varying(320),
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    engine_reset_at timestamp with time zone,
    actor_name character varying(320),
    domain_id bigint,
    ad_domain_name character varying(255),
    CONSTRAINT itdr_correlated_incidents_pkey PRIMARY KEY (id),
    CONSTRAINT itdr_correlated_incidents_iid_uq UNIQUE (incident_id)
);

CREATE TABLE IF NOT EXISTS acme_app.itdr_incident_activity
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    incident_id character varying(64) NOT NULL,
    at timestamp with time zone NOT NULL DEFAULT now(),
    kind character varying(30) NOT NULL,
    title character varying(500) NOT NULL,
    detail jsonb,
    actor character varying(320),
    CONSTRAINT itdr_incident_activity_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.itdr_incident_mitigations
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    incident_id character varying(64) NOT NULL,
    technique_id bigint NOT NULL,
    technique_key character varying(100) NOT NULL,
    action character varying(100) NOT NULL,
    label character varying(255) NOT NULL,
    detail text,
    category character varying(50),
    use_case_id character varying(100),
    priority character varying(4),
    step_order integer NOT NULL DEFAULT 99,
    mode character varying(10) NOT NULL,
    targets jsonb NOT NULL DEFAULT '[]'::jsonb,
    params jsonb NOT NULL DEFAULT '{}'::jsonb,
    note text,
    status character varying(12) NOT NULL DEFAULT 'PENDING'::character varying,
    executed_by character varying(320),
    executed_at timestamp with time zone,
    result jsonb,
    error text,
    promoted_to_auto boolean NOT NULL DEFAULT false,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    done_targets jsonb NOT NULL DEFAULT '[]'::jsonb,
    CONSTRAINT itdr_incident_mitigations_pkey PRIMARY KEY (id),
    CONSTRAINT itdr_incident_mitigations_uq UNIQUE (incident_id, technique_id)
);

CREATE TABLE IF NOT EXISTS acme_app.itdr_incident_relations
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    relation_id character varying(64) NOT NULL,
    tenant_id character varying(100) NOT NULL,
    incident_a character varying(64) NOT NULL,
    incident_b character varying(64) NOT NULL,
    shared_key character varying(512) NOT NULL,
    key_role character varying(20) NOT NULL DEFAULT 'source'::character varying,
    reason character varying(500) NOT NULL DEFAULT ''::character varying,
    first_seen timestamp with time zone NOT NULL DEFAULT now(),
    last_seen timestamp with time zone NOT NULL DEFAULT now(),
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    from_incident character varying(64) NOT NULL DEFAULT ''::character varying,
    CONSTRAINT itdr_incident_relations_pkey PRIMARY KEY (id),
    CONSTRAINT itdr_incident_relations_rid_uq UNIQUE (relation_id)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_actions
(
    platform character varying(32) NOT NULL,
    action_type text NOT NULL,
    remediation_group text NOT NULL,
    title text NOT NULL,
    description text NOT NULL DEFAULT ''::text,
    subject_types text[] NOT NULL DEFAULT '{}'::text[],
    risk_level text NOT NULL,
    reversible boolean NOT NULL DEFAULT true,
    one_click_supported boolean NOT NULL DEFAULT true,
    default_grace_days integer NOT NULL DEFAULT 0,
    required_permissions text[] NOT NULL DEFAULT '{}'::text[],
    steps_template jsonb NOT NULL DEFAULT '[]'::jsonb,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT remediation_actions_pkey PRIMARY KEY (platform, action_type)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_approvals
(
    approval_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    approver text NOT NULL,
    approver_role text NOT NULL,
    decision text NOT NULL,
    comment text,
    plan_hash text NOT NULL,
    decided_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT remediation_approvals_pkey PRIMARY KEY (approval_id),
    CONSTRAINT remediation_approvals_plan_id_approver_plan_hash_key UNIQUE (plan_id, approver, plan_hash)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_audit_log
(
    id bigserial NOT NULL,
    tenant_id uuid NOT NULL,
    platform character varying(32),
    connection_id character varying(255),
    plan_id uuid,
    execution_id uuid,
    batch_id uuid,
    event text NOT NULL,
    actor text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT remediation_audit_log_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_batches
(
    batch_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    mode text NOT NULL,
    requested_by text NOT NULL,
    plan_count integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'RUNNING'::text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    completed_at timestamp with time zone,
    CONSTRAINT remediation_batches_pkey PRIMARY KEY (batch_id)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_executions
(
    execution_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    platform character varying(32) NOT NULL,
    connection_id character varying(255) NOT NULL,
    kind text NOT NULL,
    rollback_of uuid,
    attempt integer NOT NULL DEFAULT 0,
    triggered_by text NOT NULL,
    status text NOT NULL,
    scheduled_for timestamp with time zone NOT NULL DEFAULT now(),
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    executor_ref text,
    session_name text,
    steps jsonb NOT NULL DEFAULT '[]'::jsonb,
    rollback_state jsonb NOT NULL DEFAULT '{}'::jsonb,
    result jsonb NOT NULL DEFAULT '{}'::jsonb,
    verify_result jsonb NOT NULL DEFAULT '{}'::jsonb,
    error_code text,
    error_message text,
    rescan_job_id text,
    grace_notified boolean NOT NULL DEFAULT false,
    locked_by text,
    locked_until timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT remediation_executions_pkey PRIMARY KEY (execution_id)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_integrations
(
    integration_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    type text NOT NULL,
    enabled boolean NOT NULL DEFAULT false,
    config jsonb NOT NULL DEFAULT '{}'::jsonb,
    secret_ref text,
    cursor_at timestamp with time zone,
    cursor_id text,
    audit_cursor bigint NOT NULL DEFAULT 0,
    last_sync_at timestamp with time zone,
    last_error text,
    CONSTRAINT remediation_integrations_pkey PRIMARY KEY (integration_id),
    CONSTRAINT remediation_integrations_tenant_id_type_key UNIQUE (tenant_id, type)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_notifications
(
    id bigserial NOT NULL,
    tenant_id uuid NOT NULL,
    platform character varying(32),
    connection_id character varying(255),
    type text NOT NULL,
    plan_id uuid,
    recipients text[] NOT NULL DEFAULT '{}'::text[],
    subject text NOT NULL,
    body_html text NOT NULL,
    body_text text NOT NULL,
    status text NOT NULL DEFAULT 'PENDING'::text,
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamp with time zone NOT NULL DEFAULT now(),
    sent_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT remediation_notifications_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_plans
(
    plan_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    batch_id uuid,
    policy_id uuid,
    identity_class character varying(8) NOT NULL DEFAULT 'NHI'::character varying,
    platform character varying(32) NOT NULL,
    connection_id character varying(255) NOT NULL,
    scope text,
    finding_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
    rule_ids text[] NOT NULL DEFAULT '{}'::text[],
    subject_type character varying(32),
    subject_id text,
    subject_ids text[] NOT NULL DEFAULT '{}'::text[],
    action_type text NOT NULL,
    target_type text NOT NULL,
    target_native_id text NOT NULL,
    target_key text,
    params jsonb NOT NULL DEFAULT '{}'::jsonb,
    before_state jsonb NOT NULL DEFAULT '{}'::jsonb,
    after_state jsonb NOT NULL DEFAULT '{}'::jsonb,
    diff jsonb NOT NULL DEFAULT '[]'::jsonb,
    live_state_hash text NOT NULL DEFAULT ''::text,
    steps jsonb NOT NULL DEFAULT '[]'::jsonb,
    prechecks jsonb NOT NULL DEFAULT '[]'::jsonb,
    usage_basis jsonb NOT NULL DEFAULT '{}'::jsonb,
    risk_level text NOT NULL,
    required_approvals integer NOT NULL DEFAULT 1,
    score_current numeric(6, 1),
    score_gain numeric(6, 1),
    score_projected numeric(6, 1),
    fleet_gain numeric(6, 2),
    mode text NOT NULL,
    status text NOT NULL,
    status_reason text,
    plan_hash text NOT NULL DEFAULT ''::text,
    superseded_by uuid,
    follow_up_of uuid,
    scan_id text,
    valid_until timestamp with time zone,
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT remediation_plans_pkey PRIMARY KEY (plan_id)
);

CREATE TABLE IF NOT EXISTS acme_app.remediation_ticket_links
(
    finding_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    platform character varying(32) NOT NULL,
    connection_id character varying(255),
    integration_id uuid NOT NULL,
    external_key text NOT NULL,
    external_id text,
    url text,
    ticket_state text NOT NULL DEFAULT 'OPEN'::text,
    last_event text,
    last_synced_at timestamp with time zone,
    last_checked_at timestamp with time zone,
    last_error text,
    CONSTRAINT remediation_ticket_links_pkey PRIMARY KEY (finding_id)
);
