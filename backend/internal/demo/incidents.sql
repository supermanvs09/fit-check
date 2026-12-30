-- The tables of the threat detection, for the example company and for tests
-- only. In a real database the detection engine makes them itself. The names
-- of the tables and of the columns named in its description are taken from
-- there; the other columns are only what the example needs.
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_test_correlated_incidents (
    incident_id varchar(64) PRIMARY KEY, title text NOT NULL, description text, priority varchar(8) NOT NULL, status varchar(32) NOT NULL DEFAULT 'OPEN', first_seen timestamptz NOT NULL, last_seen timestamptz NOT NULL,
    critical_activity_count integer NOT NULL DEFAULT 0, merged_into varchar(64), resolved_at timestamptz, resolved_by varchar(255), sla_due_at timestamptz
);
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_test_alerts (
    alert_id varchar(64) PRIMARY KEY, incident_id varchar(64), rule_id varchar(64) NOT NULL, rule_name text NOT NULL, severity varchar(16) NOT NULL, mitre_id varchar(32), technique_name text, platform varchar(32),
    actor_name varchar(255), actor_email varchar(255), entities jsonb, description text, command_line text, occurrence_count integer NOT NULL DEFAULT 1, first_seen timestamptz NOT NULL, last_seen timestamptz NOT NULL, rule_category varchar(128)
);
CREATE INDEX IF NOT EXISTS idx_itdr_test_alerts_incident ON {{schema}}.itdr_test_alerts (incident_id);
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_test_incident_mitigations (
    mitigation_id varchar(64) PRIMARY KEY, incident_id varchar(64) NOT NULL, action_name text NOT NULL, description text, target_name varchar(255), target_type varchar(32), is_automatic boolean NOT NULL DEFAULT false,
    status varchar(32) NOT NULL DEFAULT 'PENDING', executed_at timestamptz, executed_by varchar(255), error_message text
);
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_test_incident_activity (activity_id varchar(64) PRIMARY KEY, incident_id varchar(64) NOT NULL, activity_type varchar(64) NOT NULL, message text NOT NULL, performed_by varchar(255), created_at timestamptz NOT NULL, status varchar(32));
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_test_incident_relations (incident_id varchar(64) NOT NULL, related_incident_id varchar(64) NOT NULL, reason text, PRIMARY KEY (incident_id, related_incident_id));
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_test_movement_hops (hop_id varchar(64) PRIMARY KEY, incident_id varchar(64), source_host varchar(255), target_host varchar(255), account varchar(255), protocol varchar(64), occurred_at timestamptz);
-- The table the plan of the detection team describes, with its columns.
CREATE TABLE IF NOT EXISTS {{schema}}.itdr_findings (
    finding_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), finding_key varchar(128) NOT NULL UNIQUE, tenant_id varchar(64) NOT NULL, platform varchar(32) NOT NULL, scope_id varchar(255), connection_id varchar(64), subject_id varchar(64), native_id varchar(512),
    subject_name varchar(255), subject_type varchar(64), principal_type varchar(64), identity_class varchar(16), rule_id varchar(64) NOT NULL, rule_name varchar(255) NOT NULL, rule_category varchar(128), severity varchar(16) NOT NULL, risk_score numeric(5,2),
    title varchar(512), description text, risk_explanation text, remediation text, status varchar(32) NOT NULL DEFAULT 'OPEN', first_seen timestamptz NOT NULL, last_seen timestamptz NOT NULL, resolved_at timestamptz, scan_count integer NOT NULL DEFAULT 1,
    evidence jsonb, affected_subjects jsonb, affected_count integer, assigned_to varchar(255), notes text, accepted_reason text, suppressed_until timestamptz, last_scan_id varchar(64), related_findings jsonb, compliance_tags jsonb,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_itdr_findings_list ON {{schema}}.itdr_findings (tenant_id, status, severity, last_seen DESC);
