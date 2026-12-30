-- The tables of the assessment service (Threat investigation), for the
-- example company and for tests only. In a real database that service makes
-- them itself, with these names and columns and with the same row security:
-- a transaction sees the case it has named in awsca.case_id, and '*' lists the
-- cases.
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_cases (case_id text PRIMARY KEY, tenant_id uuid, name text, created text, settings jsonb DEFAULT '{}');
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_events (
    case_id text, event_id text, rowid bigint, event_time text, event_source text, event_name text, aws_region text, source_ip text, user_agent text, error_code text, error_message text, read_only bigint, event_type text,
    event_category text, management_event bigint, recipient_account text, request_id text, shared_event_id text, vpc_endpoint_id text, ui_type text, ui_arn text, ui_principal_id text, ui_account text, access_key_id text,
    ui_user_name text, issuer_arn text, issuer_type text, issuer_name text, session_name text, mfa bigint, session_created text, source_identity text, ec2_role_delivery text, invoked_by text, console_session bigint,
    tls_version text, actor text, partial bigint, sources bigint, file_id bigint, raw bytea,
    PRIMARY KEY (case_id, event_id), UNIQUE (case_id, rowid)
);
CREATE INDEX IF NOT EXISTS idx_awsca_events_time ON {{schema}}.awsca_events (case_id, event_time, event_id, actor);
CREATE INDEX IF NOT EXISTS idx_awsca_events_actor ON {{schema}}.awsca_events (case_id, actor, event_time);
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_files (
    case_id text, id bigserial PRIMARY KEY, parent_id bigint, rel_path text, size bigint, sha256 text, content_sha256 text, kind text, status text, note text, records bigint, new_events bigint, rejected bigint,
    account text, region text, oldest text, newest text, evidence_path text, uploaded_at text
);
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_digests (case_id text, file_id bigint, account text, region text, digest_start text, digest_end text, s3_bucket text, s3_object text, prev_s3_object text, prev_hash text, prev_signature text, key_fingerprint text, content_sha256 text, log_files text);
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_findings (
    case_id text, id bigint, rule_id text, title text, severity text, sev bigint, tactic text, technique text, actor text, grp text, first text, last text, count bigint, confidence text, attempted bigint, summary text,
    description text, remediation text, source text, evidence text, ips text, keys text, sessions text, details text, origin text, story_id bigint, PRIMARY KEY (case_id, id)
);
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_stories (case_id text, id bigint, title text, severity text, label text, tactics text, origins text, actors text, ips text, first text, last text, steps text, PRIMARY KEY (case_id, id));
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_identities (
    case_id text, actor text, kind text, nature text, ui_type text, first text, last text, events bigint, errors bigint, ips bigint, keys bigint, sessions bigint, services bigint, top_ua text, findings bigint, max_severity text, origin text,
    PRIMARY KEY (case_id, actor)
);
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_review (case_id text, fkey text, status text, note text, updated text, PRIMARY KEY (case_id, fkey));
CREATE TABLE IF NOT EXISTS {{schema}}.awsca_allowlist (case_id text, id bigserial PRIMARY KEY, rule_id text, actor text, ip text, note text, created text);
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['awsca_cases','awsca_events','awsca_files','awsca_digests','awsca_findings','awsca_stories','awsca_identities','awsca_review','awsca_allowlist'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = '{{schema}}' AND tablename = t) THEN
            EXECUTE format('ALTER TABLE {{schema}}.%I ENABLE ROW LEVEL SECURITY', t);
            EXECUTE format('CREATE POLICY one_case ON {{schema}}.%I USING (case_id = current_setting(''awsca.case_id'', true)%s)', t, CASE WHEN t = 'awsca_cases' THEN ' OR current_setting(''awsca.case_id'', true) = ''*''' ELSE '' END);
        END IF;
    END LOOP;
END $$;
