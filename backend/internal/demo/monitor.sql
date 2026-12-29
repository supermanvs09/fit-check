-- The tables of the NHI monitor, for the example company and for tests only.
-- In a real schema the monitor makes them itself. The columns are those of the
-- description the monitor's team gives out; the types are the plain ones.
DO $$
BEGIN
    IF to_regclass('{{schema}}.events') IS NULL THEN
        CREATE TABLE {{schema}}.events (
            event_id            text PRIMARY KEY,
            tenant_id           text,
            connection_id       varchar(64) NOT NULL,
            native_event_id     text,
            seq                 bigserial,
            time                timestamptz NOT NULL,
            ingested_at         timestamptz NOT NULL DEFAULT now(),
            log_type            text NOT NULL,             -- signin_sp, signin_user, audit
            category            text NOT NULL,             -- authentication, change
            identity_class      text NOT NULL DEFAULT 'unknown',
            principal_id        varchar(64),               -- who did it; NULL when the monitor does not know them
            actor_name          text,
            action              text NOT NULL,
            native_action       text,
            outcome             text NOT NULL DEFAULT 'unknown',
            failure_code        text,
            failure_reason      text,
            ip                  text,
            country             text,
            region              text,
            city                text,
            asn                 text,
            asn_org             text,
            network_class       text,
            client_app_name     text,
            user_agent          text,
            browser             text,
            device_os           text,
            device_trust        text,
            auth_method         text,
            auth_strength       text,
            credential_type     text,
            interactive         boolean,
            target_type         text,
            target_name         text,
            target_principal_id varchar(64),
            flag                text,
            ext                 jsonb
        );
        CREATE INDEX idx_events_time      ON {{schema}}.events (connection_id, time DESC);
        CREATE INDEX idx_events_principal ON {{schema}}.events (principal_id, time DESC);
        CREATE INDEX idx_events_change    ON {{schema}}.events (connection_id, time DESC) WHERE category = 'change';
        CREATE INDEX idx_events_stored    ON {{schema}}.events (connection_id, ingested_at DESC);
    END IF;
    IF to_regclass('{{schema}}.rules') IS NULL THEN
        CREATE TABLE {{schema}}.rules (
            rule_id          text PRIMARY KEY,
            title            text NOT NULL,
            description      text,
            identity_class   text NOT NULL,
            kind             text NOT NULL,                -- rule, baseline
            default_severity text NOT NULL,
            enabled          boolean NOT NULL DEFAULT true,
            params           jsonb,
            version          integer NOT NULL DEFAULT 1,
            holds_learning   boolean NOT NULL DEFAULT false,
            source           text
        );
    END IF;
    IF to_regclass('{{schema}}.alerts') IS NULL THEN
        CREATE TABLE {{schema}}.alerts (
            alert_id        text PRIMARY KEY,
            connection_id   varchar(64) NOT NULL,
            rule_id         text NOT NULL,
            principal_id    varchar(64),
            identity_class  text NOT NULL,
            severity        text NOT NULL,                 -- critical, high, medium, low, info
            mode            text NOT NULL DEFAULT 'live',  -- live, or shadow while a baseline is on trial
            status          text NOT NULL DEFAULT 'open',
            title           text NOT NULL,
            detail          text,
            first_seen      timestamptz NOT NULL,
            last_seen       timestamptz NOT NULL,
            event_count     integer NOT NULL DEFAULT 1,
            evidence        jsonb,
            assigned_to     text,
            resolved_by     text,
            resolved_at     timestamptz,
            resolution_note text,
            created_at      timestamptz NOT NULL DEFAULT now(),
            updated_at      timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX idx_alerts_list      ON {{schema}}.alerts (connection_id, last_seen DESC);
        CREATE INDEX idx_alerts_principal ON {{schema}}.alerts (principal_id);
    END IF;
    IF to_regclass('{{schema}}.alert_events') IS NULL THEN
        CREATE TABLE {{schema}}.alert_events (alert_id text NOT NULL, event_id text NOT NULL, PRIMARY KEY (alert_id, event_id));
    END IF;
    IF to_regclass('{{schema}}.baselines') IS NULL THEN
        CREATE TABLE {{schema}}.baselines (
            principal_id   varchar(64) PRIMARY KEY,
            connection_id  varchar(64) NOT NULL,
            identity_class text NOT NULL,
            state          text NOT NULL,                  -- learning, shadow (on trial), active
            state_since    timestamptz,
            events_learned bigint NOT NULL DEFAULT 0,
            active_days    integer NOT NULL DEFAULT 0,
            history_from   timestamptz,
            history_to     timestamptz,
            last_scored_at timestamptz,
            model          text,
            stats          jsonb
        );
    END IF;
    IF to_regclass('{{schema}}.baseline_values') IS NULL THEN
        CREATE TABLE {{schema}}.baseline_values (
            principal_id varchar(64) NOT NULL,
            signal       text NOT NULL,                    -- country, app, device_os ..., or a pair such as country|device_os
            value        text NOT NULL,
            status       text NOT NULL,                    -- learned, pending, suspect
            count        bigint NOT NULL DEFAULT 0,
            first_seen   date,
            last_seen    date,
            days         jsonb,
            PRIMARY KEY (principal_id, signal, value)
        );
    END IF;
    IF to_regclass('{{schema}}.baseline_decisions') IS NULL THEN
        CREATE TABLE {{schema}}.baseline_decisions (id bigserial PRIMARY KEY, principal_id varchar(64) NOT NULL, signal text NOT NULL, value text NOT NULL, decision text NOT NULL, decided_by text, decided_at timestamptz NOT NULL DEFAULT now(), note text);
    END IF;
    IF to_regclass('{{schema}}.monitor_state') IS NULL THEN
        CREATE TABLE {{schema}}.monitor_state (connection_id varchar(64) PRIMARY KEY, updated_at timestamptz NOT NULL, state jsonb);
    END IF;
END $$;
