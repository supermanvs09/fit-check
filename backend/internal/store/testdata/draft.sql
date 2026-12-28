


CREATE TABLE IF NOT EXISTS acme_app.access_role
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    connection_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    platform character varying(32) COLLATE pg_catalog."default" NOT NULL,
    native_id character varying(512) COLLATE pg_catalog."default" NOT NULL,
    role_type character varying(64) COLLATE pg_catalog."default" NOT NULL,
    display_name character varying(255) COLLATE pg_catalog."default" NOT NULL,
    scope character varying(255) COLLATE pg_catalog."default",
    is_builtin boolean NOT NULL DEFAULT false,
    is_admin boolean NOT NULL DEFAULT false,
    owner_team character varying(128) COLLATE pg_catalog."default",
    first_seen timestamp with time zone NOT NULL,
    last_seen timestamp with time zone NOT NULL,
    last_sync_run_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    deleted_at timestamp with time zone,
    content_hash bytea NOT NULL,
    raw_payload jsonb,
    CONSTRAINT access_role_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.binding
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    principal_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    binding_type character varying(64) COLLATE pg_catalog."default" NOT NULL,
    workload_ref character varying(512) COLLATE pg_catalog."default",
    workload_kind character varying(64) COLLATE pg_catalog."default",
    bound_network_cidr cidr,
    issuer_uri character varying(512) COLLATE pg_catalog."default",
    subject_claim character varying(512) COLLATE pg_catalog."default",
    trust_condition jsonb,
    is_wildcard_subject boolean GENERATED ALWAYS AS (((subject_claim)::text ~~ '%*%'::text)) STORED,
    deleted_at timestamp with time zone,
    raw_payload jsonb,
    CONSTRAINT binding_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.credential
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    principal_id character varying(64) COLLATE pg_catalog."default",
    credential_type character varying(64) COLLATE pg_catalog."default" NOT NULL,
    native_id character varying(512) COLLATE pg_catalog."default",
    fingerprint character varying(128) COLLATE pg_catalog."default",
    secret_store character varying(128) COLLATE pg_catalog."default" NOT NULL,
    file_system_path character varying(512) COLLATE pg_catalog."default",
    is_plaintext boolean DEFAULT false,
    created_at_source timestamp with time zone,
    expires_at timestamp with time zone,
    last_used_at timestamp with time zone,
    last_used_source_ip inet,
    last_rotated_at timestamp with time zone,
    status character varying(32) COLLATE pg_catalog."default" DEFAULT 'active'::character varying,
    is_long_lived boolean,
    is_exposed boolean NOT NULL DEFAULT false,
    raw_payload jsonb,
    connection_id character varying(64) COLLATE pg_catalog."default",
    CONSTRAINT credential_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.directory_group
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    connection_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    platform character varying(32) COLLATE pg_catalog."default" NOT NULL,
    native_id character varying(512) COLLATE pg_catalog."default" NOT NULL,
    display_name character varying(255) COLLATE pg_catalog."default" NOT NULL,
    deleted_at timestamp with time zone,
    raw_payload jsonb,
    CONSTRAINT directory_group_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.entitlement
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    principal_id character varying(64) COLLATE pg_catalog."default",
    source_type character varying(64) COLLATE pg_catalog."default" NOT NULL,
    source_ref character varying(255) COLLATE pg_catalog."default" NOT NULL,
    effect character varying(16) COLLATE pg_catalog."default" NOT NULL,
    actions text[] COLLATE pg_catalog."default" NOT NULL,
    target_resources text[] COLLATE pg_catalog."default" NOT NULL,
    conditions jsonb,
    is_admin_grant boolean NOT NULL DEFAULT false,
    deleted_at timestamp with time zone,
    raw_payload jsonb,
    role_id character varying(64) COLLATE pg_catalog."default",
    CONSTRAINT entitlement_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.group_member
(
    group_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    principal_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT group_member_pkey PRIMARY KEY (group_id, principal_id)
);

CREATE TABLE IF NOT EXISTS acme_app.platform_connection
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    platform character varying(32) COLLATE pg_catalog."default" NOT NULL,
    scope_type character varying(32) COLLATE pg_catalog."default" NOT NULL,
    scope_id character varying(255) COLLATE pg_catalog."default" NOT NULL,
    display_name character varying(255) COLLATE pg_catalog."default" NOT NULL,
    datacenter_location character varying(64) COLLATE pg_catalog."default",
    endpoint_url character varying(512) COLLATE pg_catalog."default" NOT NULL,
    credential_ref character varying(512) COLLATE pg_catalog."default" NOT NULL,
    capabilities text[] COLLATE pg_catalog."default" NOT NULL,
    status character varying(32) COLLATE pg_catalog."default" DEFAULT 'active'::character varying,
    last_full_sync timestamp with time zone,
    last_delta_sync timestamp with time zone,
    sync_cursor jsonb,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT platform_connection_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.principal
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    connection_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    platform character varying(32) COLLATE pg_catalog."default" NOT NULL,
    native_id character varying(512) COLLATE pg_catalog."default" NOT NULL,
    resource_path character varying(1024) COLLATE pg_catalog."default" NOT NULL,
    principal_type character varying(64) COLLATE pg_catalog."default" NOT NULL,
    identity_class character varying(32) COLLATE pg_catalog."default" NOT NULL DEFAULT 'non_human'::character varying,
    class_confidence numeric(3, 2) NOT NULL,
    class_method character varying(64) COLLATE pg_catalog."default" NOT NULL,
    nhi_subtype character varying(64) COLLATE pg_catalog."default" NOT NULL,
    display_name character varying(255) COLLATE pg_catalog."default" NOT NULL,
    directory_source character varying(64) COLLATE pg_catalog."default" NOT NULL,
    owner_team character varying(128) COLLATE pg_catalog."default",
    owner_contact character varying(128) COLLATE pg_catalog."default",
    is_enabled boolean NOT NULL DEFAULT true,
    is_privileged boolean NOT NULL DEFAULT false,
    created_at_source timestamp with time zone,
    first_seen timestamp with time zone NOT NULL,
    last_seen timestamp with time zone NOT NULL,
    last_active_at timestamp with time zone,
    last_sync_run_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    deleted_at timestamp with time zone,
    content_hash bytea NOT NULL,
    raw_payload jsonb NOT NULL,
    CONSTRAINT principal_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.principal_version
(
    id bigserial NOT NULL,
    principal_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    version_no integer NOT NULL,
    valid_from timestamp with time zone NOT NULL,
    valid_to timestamp with time zone,
    content_hash bytea NOT NULL,
    changed_cols text[] COLLATE pg_catalog."default",
    snapshot jsonb NOT NULL,
    sync_run_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    CONSTRAINT principal_version_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.resource
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    connection_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    platform character varying(32) COLLATE pg_catalog."default" NOT NULL,
    native_id character varying(512) COLLATE pg_catalog."default" NOT NULL,
    resource_type character varying(64) COLLATE pg_catalog."default" NOT NULL,
    display_name character varying(255) COLLATE pg_catalog."default" NOT NULL,
    sensitivity character varying(32) COLLATE pg_catalog."default" DEFAULT 'internal'::character varying,
    raw_payload jsonb,
    CONSTRAINT resource_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.role_assignment
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    role_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    assignee_type character varying(16) COLLATE pg_catalog."default" NOT NULL,
    assignee_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    native_id character varying(512) COLLATE pg_catalog."default",
    scope character varying(255) COLLATE pg_catalog."default",
    conditions jsonb,
    is_eligible_only boolean NOT NULL DEFAULT false,
    deleted_at timestamp with time zone,
    raw_payload jsonb,
    CONSTRAINT role_assignment_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.secret_finding
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    tenant_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    scanner_name character varying(64) COLLATE pg_catalog."default" NOT NULL,
    fingerprint character varying(128) COLLATE pg_catalog."default" NOT NULL,
    repository_path character varying(512) COLLATE pg_catalog."default" NOT NULL,
    file_path character varying(512) COLLATE pg_catalog."default" NOT NULL,
    line_number integer,
    commit_hash character varying(64) COLLATE pg_catalog."default" NOT NULL,
    committer_email character varying(128) COLLATE pg_catalog."default",
    detection_status character varying(32) COLLATE pg_catalog."default" DEFAULT 'active'::character varying,
    detected_at timestamp with time zone NOT NULL,
    remediated_at timestamp with time zone,
    raw_payload jsonb,
    CONSTRAINT secret_finding_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS acme_app.sync_run
(
    id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    connection_id character varying(64) COLLATE pg_catalog."default" NOT NULL,
    run_type character varying(16) COLLATE pg_catalog."default" NOT NULL,
    object_classes text[] COLLATE pg_catalog."default" NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone,
    status character varying(32) COLLATE pg_catalog."default" NOT NULL,
    objects_seen integer NOT NULL DEFAULT 0,
    objects_written integer NOT NULL DEFAULT 0,
    content_hash bytea,
    error_detail jsonb,
    CONSTRAINT sync_run_pkey PRIMARY KEY (id)
);

ALTER TABLE IF EXISTS acme_app.access_role
    ADD CONSTRAINT access_role_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;


ALTER TABLE IF EXISTS acme_app.access_role
    ADD CONSTRAINT access_role_last_sync_run_id_fkey FOREIGN KEY (last_sync_run_id)
    REFERENCES acme_app.sync_run (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE NO ACTION;


ALTER TABLE IF EXISTS acme_app.binding
    ADD CONSTRAINT binding_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_binding_principal
    ON acme_app.binding(principal_id);


ALTER TABLE IF EXISTS acme_app.credential
    ADD CONSTRAINT credential_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_credential_connection
    ON acme_app.credential(connection_id);


ALTER TABLE IF EXISTS acme_app.credential
    ADD CONSTRAINT credential_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_credential_principal
    ON acme_app.credential(principal_id);


ALTER TABLE IF EXISTS acme_app.directory_group
    ADD CONSTRAINT directory_group_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;


ALTER TABLE IF EXISTS acme_app.entitlement
    ADD CONSTRAINT entitlement_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_entitlement_principal
    ON acme_app.entitlement(principal_id);


ALTER TABLE IF EXISTS acme_app.entitlement
    ADD CONSTRAINT entitlement_role_id_fkey FOREIGN KEY (role_id)
    REFERENCES acme_app.access_role (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_entitlement_role
    ON acme_app.entitlement(role_id);


ALTER TABLE IF EXISTS acme_app.group_member
    ADD CONSTRAINT group_member_group_id_fkey FOREIGN KEY (group_id)
    REFERENCES acme_app.directory_group (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;


ALTER TABLE IF EXISTS acme_app.group_member
    ADD CONSTRAINT group_member_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_group_member_principal
    ON acme_app.group_member(principal_id);


ALTER TABLE IF EXISTS acme_app.principal
    ADD CONSTRAINT principal_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;


ALTER TABLE IF EXISTS acme_app.principal
    ADD CONSTRAINT principal_last_sync_run_id_fkey FOREIGN KEY (last_sync_run_id)
    REFERENCES acme_app.sync_run (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE NO ACTION;


ALTER TABLE IF EXISTS acme_app.principal_version
    ADD CONSTRAINT principal_version_principal_id_fkey FOREIGN KEY (principal_id)
    REFERENCES acme_app.principal (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;


ALTER TABLE IF EXISTS acme_app.principal_version
    ADD CONSTRAINT principal_version_sync_run_id_fkey FOREIGN KEY (sync_run_id)
    REFERENCES acme_app.sync_run (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE NO ACTION;


ALTER TABLE IF EXISTS acme_app.resource
    ADD CONSTRAINT resource_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_resource_connection
    ON acme_app.resource(connection_id);


ALTER TABLE IF EXISTS acme_app.role_assignment
    ADD CONSTRAINT role_assignment_role_id_fkey FOREIGN KEY (role_id)
    REFERENCES acme_app.access_role (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_role_assignment_role
    ON acme_app.role_assignment(role_id);


ALTER TABLE IF EXISTS acme_app.sync_run
    ADD CONSTRAINT sync_run_connection_id_fkey FOREIGN KEY (connection_id)
    REFERENCES acme_app.platform_connection (id) MATCH SIMPLE
    ON UPDATE NO ACTION
    ON DELETE CASCADE;


