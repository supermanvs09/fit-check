-- A schema that a discovery service has filled before this service came. Its
-- tables may be older or newer than the ones 001 describes, so whatever 001
-- counts on is added here first. Nothing happens in an empty schema.
-- Only columns are added. No column of the other service is changed or removed.
ALTER TABLE IF EXISTS {{schema}}.platform_connection
    ADD COLUMN IF NOT EXISTS scope_type          varchar(32) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS scope_id            varchar(255) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS datacenter_location varchar(64),
    ADD COLUMN IF NOT EXISTS endpoint_url        varchar(512) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS credential_ref      varchar(512) NOT NULL DEFAULT '',   -- a name, never the secret itself
    ADD COLUMN IF NOT EXISTS capabilities        text[] NOT NULL DEFAULT '{}';
ALTER TABLE IF EXISTS {{schema}}.credential
    ADD COLUMN IF NOT EXISTS connection_id varchar(64);
ALTER TABLE IF EXISTS {{schema}}.entitlement
    ADD COLUMN IF NOT EXISTS role_id varchar(64);
