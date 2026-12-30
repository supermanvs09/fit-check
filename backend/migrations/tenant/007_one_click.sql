-- One-click fix: this service carries out a reviewed fix itself. That needs an
-- access of its own for each connection, apart from the one that reads.
ALTER TABLE {{schema}}.ispm_connection_settings
    ADD COLUMN IF NOT EXISTS remediation_checked_at timestamptz,   -- when the access was last tried
    ADD COLUMN IF NOT EXISTS remediation_check      jsonb;         -- [{title, ok, detail}]

ALTER TABLE {{schema}}.console_remediation_plans
    ADD COLUMN IF NOT EXISTS way varchar(16) NOT NULL DEFAULT 'guided';   -- guided: a person does it; one_click: this service does
ALTER TABLE {{schema}}.console_remediation_plans DROP CONSTRAINT IF EXISTS console_remediation_plans_status_check;
ALTER TABLE {{schema}}.console_remediation_plans ADD CONSTRAINT console_remediation_plans_status_check
    CHECK (status IN ('draft','in_review','approved','rejected','applied','verified','not_fixed','cancelled','undone'));
ALTER TABLE {{schema}}.console_remediation_plans DROP CONSTRAINT IF EXISTS console_remediation_plans_way_check;
ALTER TABLE {{schema}}.console_remediation_plans ADD CONSTRAINT console_remediation_plans_way_check CHECK (way IN ('guided','one_click'));

-- Every time a platform is changed, or changed back.
CREATE TABLE IF NOT EXISTS {{schema}}.console_remediation_runs (
    run_id       varchar(64) PRIMARY KEY,
    tenant_id    varchar(64) NOT NULL,
    plan_id      varchar(64) NOT NULL REFERENCES {{schema}}.console_remediation_plans (plan_id) ON DELETE CASCADE,
    kind         varchar(8)  NOT NULL CHECK (kind IN ('fix','undo')),
    status       varchar(16) NOT NULL CHECK (status IN ('queued','running','done','failed','cancelled')),
    steps        jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{title, status, already, undo, calls: [{what, request, at}], error}]; undo is what was there before, never a secret
    error        text,
    requested_by varchar(255) NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT now(),
    started_at   timestamptz,
    finished_at  timestamptz,
    locked_until timestamptz
);
CREATE INDEX IF NOT EXISTS idx_console_rem_runs_plan ON {{schema}}.console_remediation_runs (plan_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_console_rem_runs_wait ON {{schema}}.console_remediation_runs (requested_at) WHERE status IN ('queued','running');
CREATE UNIQUE INDEX IF NOT EXISTS console_rem_runs_open_uq ON {{schema}}.console_remediation_runs (plan_id) WHERE status IN ('queued','running');   -- never twice at the same time
