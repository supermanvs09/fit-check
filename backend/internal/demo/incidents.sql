-- The tables of the threat detection, for the example company and for tests
-- only. In a real database the detection engine makes them itself. The first
-- five are copied from there. The columns below them, itdr_movement_hops and
-- itdr_findings do not exist there yet: see "Wanted from the ITDR team" in
-- DATABASE.md.
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_correlated_incidents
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
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_alerts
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
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_incident_mitigations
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
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_incident_activity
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
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_incident_relations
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
CREATE INDEX IF NOT EXISTS idx_itdr_alerts_incident ON {{schema}}.itdr_alerts (incident_id);
ALTER TABLE {{schema}}.itdr_correlated_incidents ADD COLUMN IF NOT EXISTS sla_due_at timestamptz;
ALTER TABLE {{schema}}.itdr_alerts ADD COLUMN IF NOT EXISTS log_source varchar(128);
ALTER TABLE {{schema}}.itdr_incident_activity ADD COLUMN IF NOT EXISTS status varchar(32);
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_movement_hops (hop_id varchar(64) PRIMARY KEY, incident_id varchar(64), source_host varchar(255), target_host varchar(255), account varchar(255), protocol varchar(64), occurred_at timestamptz);
-- The table the plan of the detection team describes, with its columns.
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_findings (
    finding_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), finding_key varchar(128) NOT NULL UNIQUE, tenant_id varchar(64) NOT NULL, platform varchar(32) NOT NULL, scope_id varchar(255), connection_id varchar(64), subject_id varchar(64), native_id varchar(512),
    subject_name varchar(255), subject_type varchar(64), principal_type varchar(64), identity_class varchar(16), rule_id varchar(64) NOT NULL, rule_name varchar(255) NOT NULL, rule_category varchar(128), severity varchar(16) NOT NULL, risk_score numeric(5,2),
    title varchar(512), description text, risk_explanation text, remediation text, status varchar(32) NOT NULL DEFAULT 'OPEN', first_seen timestamptz NOT NULL, last_seen timestamptz NOT NULL, resolved_at timestamptz, scan_count integer NOT NULL DEFAULT 1,
    evidence jsonb, affected_subjects jsonb, affected_count integer, assigned_to varchar(255), notes text, accepted_reason text, suppressed_until timestamptz, last_scan_id varchar(64), related_findings jsonb, compliance_tags jsonb,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_itdr_findings_list ON {{schema}}.itdr_findings (tenant_id, status, severity, last_seen DESC);
