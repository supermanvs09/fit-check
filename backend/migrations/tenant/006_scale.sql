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

-- Roles, groups and resources. How many hold a role or reach a resource is
-- counted once, after every read, because lists are sorted by it.
ALTER TABLE {{schema}}.access_role     ADD COLUMN IF NOT EXISTS holders integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS entitlements integer NOT NULL DEFAULT 0;
ALTER TABLE {{schema}}.directory_group ADD COLUMN IF NOT EXISTS members integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS roles integer NOT NULL DEFAULT 0;
ALTER TABLE {{schema}}.resource        ADD COLUMN IF NOT EXISTS reached_by integer NOT NULL DEFAULT 0;
UPDATE {{schema}}.access_role r SET holders = x.n FROM (SELECT role_id, count(*) AS n FROM {{schema}}.role_assignment WHERE deleted_at IS NULL GROUP BY 1) x WHERE x.role_id = r.id;
UPDATE {{schema}}.access_role r SET entitlements = x.n FROM (SELECT role_id, count(*) AS n FROM {{schema}}.entitlement WHERE deleted_at IS NULL AND role_id IS NOT NULL GROUP BY 1) x WHERE x.role_id = r.id;
UPDATE {{schema}}.directory_group g SET members = x.n FROM (SELECT group_id, count(*) AS n FROM {{schema}}.group_member WHERE deleted_at IS NULL GROUP BY 1) x WHERE x.group_id = g.id;
UPDATE {{schema}}.directory_group g SET roles = x.n FROM (SELECT assignee_id, count(*) AS n FROM {{schema}}.role_assignment WHERE assignee_type = 'group' AND deleted_at IS NULL GROUP BY 1) x WHERE x.assignee_id = g.id;
UPDATE {{schema}}.resource r SET reached_by = x.n FROM (SELECT to_id, count(DISTINCT from_id) AS n FROM {{schema}}.ispm_subject_links WHERE relation = 'can_reach' GROUP BY 1) x WHERE x.to_id = r.id;
CREATE INDEX IF NOT EXISTS idx_access_role_held   ON {{schema}}.access_role (tenant_id, holders DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_access_role_name   ON {{schema}}.access_role (tenant_id, lower(display_name), id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_group_size         ON {{schema}}.directory_group (tenant_id, members DESC, lower(display_name), id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_resource_reached   ON {{schema}}.resource (tenant_id, reached_by DESC, lower(display_name), id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_resource_name      ON {{schema}}.resource (tenant_id, lower(display_name), id) WHERE deleted_at IS NULL;

-- Posture
CREATE INDEX IF NOT EXISTS idx_ispm_findings_new  ON {{schema}}.ispm_nhi_findings (tenant_id, status, first_seen DESC, finding_id);
CREATE INDEX IF NOT EXISTS idx_ispm_findings_done ON {{schema}}.ispm_nhi_findings (tenant_id, resolved_at DESC) WHERE resolved_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ispm_findings_of   ON {{schema}}.ispm_nhi_findings (tenant_id, subject_id, status);
CREATE INDEX IF NOT EXISTS idx_ispm_findings_conn ON {{schema}}.ispm_nhi_findings (tenant_id, connection_id, status);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_name  ON {{schema}}.ispm_subject_posture (tenant_id, lower(display_name), subject_id);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_fails ON {{schema}}.ispm_subject_posture (tenant_id, checks_failed DESC, subject_id);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_team  ON {{schema}}.ispm_subject_posture (tenant_id, owner_team);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_links ON {{schema}}.ispm_subject_posture (tenant_id, linked_count DESC, subject_id);
CREATE INDEX IF NOT EXISTS idx_ispm_posture_conn  ON {{schema}}.ispm_subject_posture (connection_id, score);
CREATE INDEX IF NOT EXISTS idx_ispm_scan_platform ON {{schema}}.ispm_scan_history (tenant_id, platform, started_at DESC);

-- Threats and work
CREATE INDEX IF NOT EXISTS idx_alert_subject      ON {{schema}}.alert (tenant_id, subject_id, status);
CREATE INDEX IF NOT EXISTS idx_alert_ref          ON {{schema}}.alert (tenant_id, ref_type, ref_id);
CREATE INDEX IF NOT EXISTS idx_activity_time      ON {{schema}}.activity_event (tenant_id, at DESC, id);

-- Activity, added up per day. A company has millions of events, and the page
-- about them asks for the busiest services of ninety days. The database keeps
-- this itself: whoever writes an event, by whichever way, is counted here in
-- the same transaction.
CREATE TABLE IF NOT EXISTS {{schema}}.activity_daily (
    tenant_id     varchar(64) NOT NULL,
    kind          varchar(12) NOT NULL CHECK (kind IN ('all','service','action','country','identity','address')),
    day           date NOT NULL,
    connection_id varchar(64) NOT NULL,
    name          varchar(512) NOT NULL,
    platform      varchar(32) NOT NULL,
    label         varchar(512) NOT NULL DEFAULT '',  -- the actor of an identity, the service of an action
    total         bigint NOT NULL,
    denied        bigint NOT NULL,
    errors        bigint NOT NULL,
    writes        bigint NOT NULL,
    PRIMARY KEY (tenant_id, kind, day, connection_id, name)
);
CREATE OR REPLACE FUNCTION {{schema}}.count_activity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO {{schema}}.activity_daily AS d (tenant_id, kind, day, connection_id, name, platform, label, total, denied, errors, writes)
        SELECT e.tenant_id, v.kind, (e.at AT TIME ZONE 'UTC')::date, e.connection_id, v.name, min(e.platform), min(v.label), count(*), count(*) FILTER (WHERE e.result = 'denied'), count(*) FILTER (WHERE e.result = 'error'), count(*) FILTER (WHERE e.is_write)
        FROM new_rows e CROSS JOIN LATERAL (VALUES ('all', '', ''), ('service', e.service, ''), ('action', e.action, e.service), ('country', e.country, ''), ('identity', e.principal_id, e.actor), ('address', host(e.source_ip), '')) v(kind, name, label)
        WHERE v.name IS NOT NULL GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5
        ON CONFLICT (tenant_id, kind, day, connection_id, name) DO UPDATE SET total = d.total + excluded.total, denied = d.denied + excluded.denied, errors = d.errors + excluded.errors, writes = d.writes + excluded.writes;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS activity_counted ON {{schema}}.activity_event;
CREATE TRIGGER activity_counted AFTER INSERT ON {{schema}}.activity_event REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION {{schema}}.count_activity();
-- what is there already
INSERT INTO {{schema}}.activity_daily (tenant_id, kind, day, connection_id, name, platform, label, total, denied, errors, writes)
    SELECT e.tenant_id, v.kind, (e.at AT TIME ZONE 'UTC')::date, e.connection_id, v.name, min(e.platform), min(v.label), count(*), count(*) FILTER (WHERE e.result = 'denied'), count(*) FILTER (WHERE e.result = 'error'), count(*) FILTER (WHERE e.is_write)
    FROM {{schema}}.activity_event e CROSS JOIN LATERAL (VALUES ('all', '', ''), ('service', e.service, ''), ('action', e.action, e.service), ('country', e.country, ''), ('identity', e.principal_id, e.actor), ('address', host(e.source_ip), '')) v(kind, name, label)
    WHERE v.name IS NOT NULL GROUP BY 1, 2, 3, 4, 5
    ON CONFLICT DO NOTHING;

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
