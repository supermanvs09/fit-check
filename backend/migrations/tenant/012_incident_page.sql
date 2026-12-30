-- What the incident page saves beside 011: which steps of the guided
-- investigation are ticked, incidents that were no attack, and mitigations an
-- administrator says are not needed. The detection engine has no place for them.
CREATE TABLE IF NOT EXISTS {{schema}}.incident_guide (
    tenant_id   varchar(64) NOT NULL,
    incident_id varchar(255) NOT NULL,
    step        varchar(32) NOT NULL,
    done_by     varchar(255) NOT NULL,
    done_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, incident_id, step)
);
CREATE TABLE IF NOT EXISTS {{schema}}.incident_false_positive (
    tenant_id   varchar(64) NOT NULL,
    incident_id varchar(255) NOT NULL,
    reason      text NOT NULL,
    decided_by  varchar(255) NOT NULL,
    decided_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, incident_id)
);
ALTER TABLE {{schema}}.incident_by_hand ADD COLUMN IF NOT EXISTS not_required boolean NOT NULL DEFAULT false;
