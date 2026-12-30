-- Remediation: from a finding to a reviewed, applied and proven change.
-- The remediator of the company keeps its own remediation_plans, _approvals and
-- _guides in the same schema. The tables here have a name of their own, so that
-- neither gets in the way of the other. Until January 2027 they had the same
-- names: where that is so (only this service had remediation_events), they are
-- renamed with everything in them.
DO $$ DECLARE x text; i text; BEGIN
    IF to_regclass('{{schema}}.remediation_events') IS NOT NULL AND to_regclass('{{schema}}.console_remediation_events') IS NULL THEN
        FOREACH x IN ARRAY ARRAY['guides','plans','approvals','events','runs'] LOOP
            IF to_regclass('{{schema}}.remediation_' || x) IS NOT NULL THEN
                EXECUTE format('ALTER TABLE {{schema}}.%I RENAME TO %I', 'remediation_' || x, 'console_remediation_' || x);
                FOR i IN SELECT indexname FROM pg_indexes WHERE schemaname = '{{schema}}' AND tablename = 'console_remediation_' || x AND indexname ~ '^(idx_)?rem_' LOOP
                    EXECUTE format('ALTER INDEX {{schema}}.%I RENAME TO %I', i, regexp_replace(i, '^(idx_)?rem_', '\1console_rem_'));
                END LOOP;
            END IF;
        END LOOP;
    END IF;
END $$;
CREATE TABLE IF NOT EXISTS {{schema}}.console_remediation_guides (
    rule_id     varchar(32) PRIMARY KEY,
    platform    varchar(32),
    title       varchar(255) NOT NULL,
    description text NOT NULL DEFAULT '',
    risk_level  varchar(8) NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low','medium','high')),
    steps       jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{title, detail, command}]
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS {{schema}}.console_remediation_plans (
    plan_id            varchar(64) PRIMARY KEY,
    number             bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id          varchar(64) NOT NULL,
    platform           varchar(32) NOT NULL,
    connection_id      varchar(64) NOT NULL,
    subject_type       varchar(32) NOT NULL,
    subject_id         varchar(64) NOT NULL,
    subject_name       varchar(512) NOT NULL,
    native_id          varchar(1024) NOT NULL DEFAULT '',
    finding_ids        text[] NOT NULL,
    rule_ids           text[] NOT NULL,
    title              varchar(255) NOT NULL,
    reason             text NOT NULL DEFAULT '',
    params             jsonb NOT NULL DEFAULT '{}'::jsonb,
    before_state       jsonb NOT NULL DEFAULT '{}'::jsonb,
    after_state        jsonb NOT NULL DEFAULT '{}'::jsonb,
    steps              jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{title, detail, command, done_by, done_at}]
    risk_level         varchar(8) NOT NULL CHECK (risk_level IN ('low','medium','high')),
    required_approvals integer NOT NULL DEFAULT 1,
    affected           jsonb NOT NULL DEFAULT '[]'::jsonb,
    score_now          numeric(5,1),
    score_after        numeric(5,1),
    status             varchar(16) NOT NULL CHECK (status IN
                       ('draft','in_review','approved','rejected','applied','verified','not_fixed','cancelled')),
    assigned_to        varchar(255),
    due_at             timestamptz,
    created_by         varchar(255) NOT NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    submitted_at       timestamptz,
    applied_by         varchar(255),
    applied_at         timestamptz,
    verified_at        timestamptz,
    verify_scan_id     varchar(64),
    updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_console_rem_plans_status   ON {{schema}}.console_remediation_plans (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_console_rem_plans_findings ON {{schema}}.console_remediation_plans USING gin (finding_ids);
CREATE INDEX IF NOT EXISTS idx_console_rem_plans_subject  ON {{schema}}.console_remediation_plans (tenant_id, subject_id);

CREATE TABLE IF NOT EXISTS {{schema}}.console_remediation_approvals (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id  varchar(64) NOT NULL,
    plan_id    varchar(64) NOT NULL REFERENCES {{schema}}.console_remediation_plans (plan_id) ON DELETE CASCADE,
    approver   varchar(255) NOT NULL,
    decision   varchar(16) NOT NULL CHECK (decision IN ('approved','rejected')),
    comment    text NOT NULL DEFAULT '',
    decided_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (plan_id, approver)
);

CREATE TABLE IF NOT EXISTS {{schema}}.console_remediation_events (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id  varchar(64) NOT NULL,
    plan_id    varchar(64) NOT NULL REFERENCES {{schema}}.console_remediation_plans (plan_id) ON DELETE CASCADE,
    event      varchar(32) NOT NULL,
    actor      varchar(255) NOT NULL,
    details    jsonb NOT NULL DEFAULT '{}'::jsonb,
    at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_console_rem_events_plan ON {{schema}}.console_remediation_events (plan_id, id);
