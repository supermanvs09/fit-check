-- The secret scanner of the company keeps what it finds in tables of its own
-- in this schema, named secscan_…. This service reads them and writes only the
-- analyst_ columns of a finding and the dashboard's allowlist
-- (internal/store/secrets.go).
--
-- The scanner knows two answers to a finding: a real secret, or not one. What
-- people did about a real one, and why, stands here beside it.
CREATE TABLE IF NOT EXISTS {{schema}}.leak_decision (
    finding_id varchar(1200) PRIMARY KEY,
    tenant_id  varchar(64) NOT NULL,
    outcome    varchar(16) CHECK (outcome IN ('fixed','accepted')),  -- NULL: only the note
    note       text NOT NULL DEFAULT '',
    decided_by varchar(255) NOT NULL,
    decided_at timestamptz NOT NULL DEFAULT now()
);
