-- Incidents are found and kept by the threat detection of the company, in
-- tables of its own (internal/store/itdr.go). What people do about one here
-- stands in these three: who works on it, what they noted, and which steps
-- they carried out by hand because the engine could not.
CREATE TABLE IF NOT EXISTS {{schema}}.incident_owner (
    tenant_id   varchar(64) NOT NULL,
    incident_id varchar(255) NOT NULL,
    assigned_to varchar(255) NOT NULL,
    assigned_by varchar(255) NOT NULL,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, incident_id)
);
CREATE TABLE IF NOT EXISTS {{schema}}.incident_note (
    id          varchar(64) PRIMARY KEY,
    tenant_id   varchar(64) NOT NULL,
    incident_id varchar(255) NOT NULL,
    body        text NOT NULL,
    author      varchar(255) NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_incident_note ON {{schema}}.incident_note (tenant_id, incident_id, created_at);
CREATE TABLE IF NOT EXISTS {{schema}}.incident_by_hand (
    tenant_id     varchar(64) NOT NULL,
    incident_id   varchar(255) NOT NULL,
    mitigation_id varchar(255) NOT NULL,
    note          text NOT NULL,
    done_by       varchar(255) NOT NULL,
    done_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, incident_id, mitigation_id)
);
