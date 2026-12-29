-- The tables of the secret scanner, for the example company and for tests
-- only. In a real schema the scanner makes them itself. Names, columns and
-- types are those of the description the scanner's team gives out.
DO $$
DECLARE t text; p text;
BEGIN
    FOREACH t IN ARRAY ARRAY['secscan_findings','secscan_deep_findings'] LOOP
        EXECUTE format($q$CREATE TABLE IF NOT EXISTS {{schema}}.%I (
            finding_id varchar(1000) PRIMARY KEY, client_id varchar(200) NOT NULL, repository varchar(500) NOT NULL, branch varchar(500) NOT NULL, commit_id varchar(100) NOT NULL, author varchar(300) NOT NULL,
            created_at varchar(50) NOT NULL, detector varchar(100) NOT NULL, severity varchar(50) NOT NULL, file_path varchar(1000) NOT NULL, line_number integer NOT NULL, redacted varchar(4000) NOT NULL,
            verification_status varchar(50) NOT NULL, risk_tier varchar(50) NOT NULL, recommended_action varchar(200) NOT NULL, codecommit_uri varchar(2000), platform varchar(50), github_uri varchar(2000),
            line_preview varchar(4000), confidence varchar(50), category varchar(100), committer varchar(300), commit_message varchar(4000), commit_authored_at varchar(50), files_changed integer, additions integer,
            deletions integer, repo_visibility varchar(50), repo_stars integer, repo_forks integer, repo_pushed_at varchar(50), ml_score double precision, ml_decision varchar(50), ml_model_version varchar(100),
            analyst_decision varchar(50), analyst_decided_at varchar(50), analyst_decided_by varchar(300), value_fingerprint varchar(64), noise_flags varchar(500), ml_veto_score double precision,
            ml_veto_model_version varchar(100), ml_features text, bitbucket_uri varchar(2000))$q$, t);
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON {{schema}}.%I (platform, created_at)', t || '_platform_created_idx', t);
    END LOOP;
    FOREACH p IN ARRAY ARRAY['codecommit','github','bitbucket'] LOOP
        EXECUTE format('CREATE TABLE IF NOT EXISTS {{schema}}.%I (client_id varchar(200) NOT NULL, repo_key varchar(500) NOT NULL, platform varchar(50) NOT NULL, last_commit_id varchar(100), updated_at varchar(50), pending_commit_id varchar(100), pending_since varchar(50), PRIMARY KEY (client_id, repo_key, platform))', 'secscan_ledger_' || p);
        EXECUTE format('CREATE TABLE IF NOT EXISTS {{schema}}.%I (client_id varchar(200) NOT NULL, repo_key varchar(500) NOT NULL, platform varchar(50) NOT NULL, requested_at varchar(50) NOT NULL, completed_at varchar(50), commits_scanned integer, findings integer, failed_at varchar(50), error varchar(4000), PRIMARY KEY (client_id, repo_key, platform))', 'secscan_deepscan_' || p);
        EXECUTE format('CREATE TABLE IF NOT EXISTS {{schema}}.%I (client_id varchar(200) NOT NULL, file_path varchar(1000) NOT NULL, detector varchar(200) NOT NULL, redacted varchar(500) NOT NULL, reason varchar(1000) NOT NULL DEFAULT '''', dismissed_by varchar(200) NOT NULL DEFAULT '''', dismissed_at varchar(50) NOT NULL, PRIMARY KEY (client_id, file_path, detector, redacted))', 'secscan_allowlist_' || p);
    END LOOP;
END $$;
