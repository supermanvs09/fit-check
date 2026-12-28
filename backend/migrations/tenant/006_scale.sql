-- For companies with hundreds of thousands of identities. Every list is read
-- one page at a time, in the order it is shown, so the database must be able to
-- walk an index and stop after a page instead of sorting everything.

-- Identities
CREATE INDEX IF NOT EXISTS idx_principal_name     ON {{schema}}.principal (tenant_id, lower(display_name), id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_principal_first    ON {{schema}}.principal (tenant_id, first_seen DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_principal_active   ON {{schema}}.principal (tenant_id, last_active_at DESC NULLS LAST, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_principal_conn     ON {{schema}}.principal (connection_id, identity_class) WHERE deleted_at IS NULL;

-- Credentials
CREATE INDEX IF NOT EXISTS idx_credential_created ON {{schema}}.credential (tenant_id, created_at_source, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_credential_name    ON {{schema}}.credential (tenant_id, lower(coalesce(display_name, native_id)), id) WHERE deleted_at IS NULL;

-- Roles, groups and resources
CREATE INDEX IF NOT EXISTS idx_access_role_name   ON {{schema}}.access_role (tenant_id, lower(display_name), id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_group_name         ON {{schema}}.directory_group (tenant_id, lower(display_name), id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_resource_list      ON {{schema}}.resource (tenant_id, sensitivity, lower(display_name), id) WHERE deleted_at IS NULL;

-- Posture
CREATE INDEX IF NOT EXISTS idx_ispm_findings_new  ON {{schema}}.ispm_nhi_findings (tenant_id, status, first_seen DESC, finding_id);
CREATE INDEX IF NOT EXISTS idx_ispm_findings_done ON {{schema}}.ispm_nhi_findings (tenant_id, resolved_at DESC) WHERE resolved_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ispm_findings_of   ON {{schema}}.ispm_nhi_findings (tenant_id, subject_id, status);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_name  ON {{schema}}.ispm_subject_posture (tenant_id, lower(display_name), subject_id);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_fails ON {{schema}}.ispm_subject_posture (tenant_id, checks_failed DESC, subject_id);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_conn  ON {{schema}}.ispm_subject_posture (connection_id, score);
CREATE INDEX IF NOT EXISTS idx_ispm_scan_platform ON {{schema}}.ispm_scan_history (tenant_id, platform, started_at DESC);

-- Threats and work
CREATE INDEX IF NOT EXISTS idx_alert_subject      ON {{schema}}.alert (tenant_id, subject_id, status);
CREATE INDEX IF NOT EXISTS idx_alert_ref          ON {{schema}}.alert (tenant_id, ref_type, ref_id);
CREATE INDEX IF NOT EXISTS idx_activity_time      ON {{schema}}.activity_event (tenant_id, at DESC, id);

-- Finding something by a part of its name. pg_trgm comes with Postgres; where
-- an administrator does not allow it, search works too, only slower.
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
    CREATE INDEX IF NOT EXISTS idx_principal_find  ON {{schema}}.principal USING gin (display_name gin_trgm_ops, native_id gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_credential_find ON {{schema}}.credential USING gin (display_name gin_trgm_ops, native_id gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_role_find       ON {{schema}}.access_role USING gin (display_name gin_trgm_ops, native_id gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_resource_find   ON {{schema}}.resource USING gin (display_name gin_trgm_ops, native_id gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_posture_find    ON {{schema}}.ispm_subject_posture USING gin (display_name gin_trgm_ops, native_id gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_finding_find    ON {{schema}}.ispm_nhi_findings USING gin (subject_name gin_trgm_ops);
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm is not available here, so searching by name reads whole tables: %', SQLERRM;
END $$;
