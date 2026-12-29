-- The NHI monitor stores every sign-in and directory change of a connection,
-- what it has learned about each identity, and its alerts, in tables of its own
-- in this schema: events, rules, alerts, alert_events, baselines,
-- baseline_values, baseline_decisions and monitor_state. Those belong to the
-- monitor. This service reads them and never writes, creates or changes them.
-- It finds out by itself whether they are there (internal/store/monitor.go).
--
-- Below are tables of this service that go with them.

-- An address of the monitor's log as an address, or nothing if it is not one.
CREATE OR REPLACE FUNCTION {{schema}}.address(v text) RETURNS inet LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
BEGIN
    RETURN v::inet;
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END $$;

-- What people decided about an alert of the monitor. It lies over the
-- monitor's row, which stays as it is.
CREATE TABLE IF NOT EXISTS {{schema}}.alert_decision (
    alert_id    text PRIMARY KEY,
    tenant_id   varchar(64) NOT NULL,
    status      varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','closed')),
    verdict     varchar(16) CHECK (verdict IN ('expected','suspicious')),
    assigned_to varchar(255),
    note        text NOT NULL DEFAULT '',
    decided_by  varchar(255),
    decided_at  timestamptz NOT NULL DEFAULT now()
);

-- How far the events of the monitor have been added up. The sums stand in
-- activity_daily beside those of the other platforms.
CREATE TABLE IF NOT EXISTS {{schema}}.monitor_seen (
    connection_id varchar(64) PRIMARY KEY,
    tenant_id     varchar(64) NOT NULL,
    stored_to     timestamptz,             -- the newest event that is counted, by when it was stored
    habits_at     timestamptz,             -- when monitor_habit was last worked out
    updated_at    timestamptz NOT NULL DEFAULT now()
);

-- What the monitor keeps to itself and the pages show: in which hours of the
-- week an identity is active, and who runs the networks it comes from.
CREATE TABLE IF NOT EXISTS {{schema}}.monitor_habit (
    principal_id varchar(64) PRIMARY KEY,
    tenant_id    varchar(64) NOT NULL,
    hours        jsonb NOT NULL,           -- 168 counts of the last 30 days, Monday 00:00 UTC first
    networks     jsonb NOT NULL            -- network number -> the company that runs it
);
