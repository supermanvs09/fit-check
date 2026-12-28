package api

import (
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// meta is what the console needs to know once: platforms, words, checks.
func (a *API) meta(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	types := map[string][2]string{}
	for k, v := range catalog.TypeName {
		types[k] = v
	}
	quick := map[string][]obj{}
	for _, q := range catalog.Quicks {
		quick[q.Platform] = append(quick[q.Platform], obj{"name": q.Name, "about": q.About, "risk_level": q.Risk})
	}
	return obj{"one_click": quick, "platforms": catalog.Platforms, "pillars": catalog.Pillars, "categories": catalog.Categories, "subject_types": types, "penalty": catalog.Penalty}, nil
}

func (a *API) filters(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	s, err := a.scope(c, nil)
	if err != nil {
		return nil, err
	}
	return a.keep(c, []any{"filters", s.key()}, func(c *web.Ctx) (any, error) { return a.facets(c, s) })
}

// facets are the choices in the filters, each with how often it occurs. The
// identities are read once for all of theirs.
func (a *API) facets(c *web.Ctx, s scope) (any, error) {
	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	pw := "p.tenant_id = " + t + " AND p.deleted_at IS NULL" + s.where(args, "p.platform", "p.connection_id")
	cw := "{credential} c WHERE c.tenant_id = " + t + " AND c.deleted_at IS NULL" + s.where(args, "c.platform", "c.connection_id")
	lw := "{access_role} l WHERE l.tenant_id = " + t + " AND l.deleted_at IS NULL" + s.where(args, "l.platform", "l.connection_id")
	ow := "{resource} o WHERE o.tenant_id = " + t + " AND o.deleted_at IS NULL" + s.where(args, "o.platform", "o.connection_id")
	facet := func(name, col, from string) string {
		return "(SELECT coalesce(json_agg(x), '[]') FROM (SELECT " + col + " AS " + name + ", count(*) AS count FROM " + from + " AND " + col + " IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 200) x)"
	}
	one := func(name, col, extra string) string {
		return "(SELECT coalesce(json_agg(x), '[]') FROM (SELECT " + col + " AS " + name + ", sum(n)::bigint AS count FROM g WHERE " + col + " IS NOT NULL" + extra + " GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 200) x)"
	}
	return c.One(`WITH g AS MATERIALIZED (SELECT p.platform, p.connection_id, p.principal_type, p.identity_class, p.nhi_subtype, p.is_enabled, p.owner_team, p.environment, p.region, count(*) AS n FROM {principal} p WHERE `+pw+` GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9)
		SELECT `+one("type", "platform", "")+` AS platforms, `+one("type", "principal_type", "")+` AS principal_types, `+one("class", "identity_class", "")+` AS identity_classes,
		`+one("type", "nhi_subtype", "")+` AS nhi_subtypes, `+one("status", "CASE WHEN is_enabled THEN 'active' ELSE 'disabled' END", "")+` AS statuses, `+one("type", "owner_team", "")+` AS owner_teams,
		`+one("type", "environment", "")+` AS environments, `+one("type", "region", "")+` AS regions, `+one("type", "principal_type", " AND identity_class = 'human'")+` AS people_types, `+one("type", "owner_team", " AND identity_class = 'human'")+` AS people_teams, `+facet("type", "c.status", cw)+` AS credential_statuses,
		`+facet("type", "o.owner_team", ow)+` AS resource_teams,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT g.connection_id, pc.display_name, sum(g.n)::bigint AS count FROM g JOIN {platform_connection} pc ON pc.id = g.connection_id GROUP BY 1, 2 ORDER BY 3 DESC, 2 LIMIT 200) x) AS connections,
		`+facet("type", "c.credential_type", cw)+` AS credential_types, `+facet("type", "c.secret_store", cw)+` AS secret_stores, `+facet("type", "l.role_type", lw)+` AS role_types, `+facet("type", "o.resource_type", ow)+` AS resource_types,
		`+one("type", "principal_type", " AND identity_class <> 'human'")+` AS machine_types,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT b.binding_type AS type, count(*) AS count FROM {binding} b JOIN {principal} p ON p.id = b.principal_id
			WHERE b.tenant_id = `+t+` AND b.deleted_at IS NULL`+s.where(args, "p.platform", "p.connection_id")+` GROUP BY 1 ORDER BY 2 DESC, 1) x) AS binding_types`, args.List...)
}

func (a *API) overview(c *web.Ctx) (any, error) {
	p := c.Params()
	p.Bool("refresh") // every answer is worked out fresh, so there is nothing to skip
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	if err := p.Err(); err != nil {
		return nil, err
	}
	return a.keep(c, []any{"overview", s.key()}, func(c *web.Ctx) (any, error) { return a.sums(c, s) })
}

// sums reads the identities and the credentials once each, and takes all the
// numbers and charts of the overview from that.
func (a *API) sums(c *web.Ctx, s scope) (any, error) {
	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	pw := "p.tenant_id = " + t + " AND p.deleted_at IS NULL" + s.where(args, "p.platform", "p.connection_id")
	cw := "c.tenant_id = " + t + " AND c.deleted_at IS NULL" + s.where(args, "c.platform", "c.connection_id")
	nw := "n.tenant_id = " + t + " AND n.deleted_at IS NULL" + s.where(args, "n.platform", "n.id")
	group := func(name, col, from string) string {
		return "(SELECT coalesce(json_agg(x), '[]') FROM (SELECT " + col + " AS " + name + ", sum(n)::bigint AS count FROM " + from + " GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 200) x)"
	}
	sum := func(from, when string) string {
		return "(SELECT coalesce(sum(n) FILTER (WHERE " + when + "), 0)::bigint FROM " + from + ")"
	}
	return c.One(`WITH p AS MATERIALIZED (SELECT platform, principal_type, identity_class, is_enabled, is_privileged, owner_team IS NULL AS unowned, coalesce(last_active_at < now() - interval '90 days', false) AS idle, greatest(first_seen::date, current_date - 30) AS seen, count(*) AS n
				FROM {principal} p WHERE `+pw+` GROUP BY 1, 2, 3, 4, 5, 6, 7, 8),
			c AS MATERIALIZED (SELECT credential_type, is_exposed, is_long_lived, CASE WHEN expires_at <= now() THEN 'expired' WHEN expires_at <= now() + interval '30 days' THEN 'soon' ELSE '' END AS ends,
				CASE WHEN last_used_at IS NULL THEN 'never_used' WHEN last_used_at >= now() - interval '7 days' THEN 'used_7d' WHEN last_used_at >= now() - interval '30 days' THEN 'used_30d' WHEN last_used_at >= now() - interval '90 days' THEN 'used_90d' ELSE 'idle_90d' END AS used, count(*) AS n
				FROM {credential} c WHERE `+cw+` GROUP BY 1, 2, 3, 4, 5),
			m AS MATERIALIZED (SELECT coalesce(nullif(p.environment, ''), '') AS environment, coalesce(p.region, '') AS region, coalesce(p.owner_team, '') AS team, p.principal_type, date_trunc('month', coalesce(p.created_at_source, p.first_seen))::date AS month, count(*) AS n
				FROM {principal} p WHERE `+pw+` AND p.identity_class <> 'human' GROUP BY 1, 2, 3, 4, 5),
			n AS (SELECT * FROM {platform_connection} n WHERE `+nw+`)
		SELECT json_build_object(
			'total_identities', `+sum("p", "true")+`, 'non_human_identities', `+sum("p", "identity_class <> 'human'")+`,
			'privileged_identities', `+sum("p", "is_privileged")+`, 'disabled_identities', `+sum("p", "NOT is_enabled")+`,
			'unowned_identities', `+sum("p", "identity_class <> 'human' AND unowned")+`, 'idle_identities', `+sum("p", "idle")+`,
			'total_credentials', `+sum("c", "true")+`, 'exposed_credentials', `+sum("c", "is_exposed")+`, 'long_lived_credentials', `+sum("c", "is_long_lived")+`,
			'expiring_soon_credentials', `+sum("c", "ends = 'soon'")+`, 'expired_credentials', `+sum("c", "ends = 'expired'")+`,
			'wildcard_bindings', (SELECT count(*) FROM {binding} b JOIN {principal} p ON p.id = b.principal_id WHERE b.deleted_at IS NULL AND b.is_wildcard_subject AND `+pw+`),
			'active_connections', (SELECT count(*) FROM n WHERE status = 'active'), 'total_connections', (SELECT count(*) FROM n)) AS kpis,
		json_build_object(
			'identities_by_platform', `+group("type", "platform", "p")+`, 'identities_by_principal_type', `+group("type", "principal_type", "p")+`, 'identities_by_identity_class', `+group("class", "identity_class", "p")+`,
			'identities_by_status', `+group("status", "CASE WHEN is_enabled THEN 'active' ELSE 'disabled' END", "p")+`,
			'identity_growth', (SELECT json_agg(json_build_object('date', d::date, 'count', (SELECT coalesce(sum(n), 0) FROM p WHERE seen <= d::date)) ORDER BY d) FROM generate_series(current_date - 29, current_date, interval '1 day') d),
			'machines_by_environment', `+group("type", "environment", "m")+`, 'machines_by_region', `+group("type", "region", "m")+`, 'machines_by_team', `+group("type", "team", "m")+`, 'machines_by_type', `+group("type", "principal_type", "m")+`,
			'machines_by_month', (SELECT json_agg(json_build_object('date', d::date, 'count', (SELECT coalesce(sum(n), 0) FROM m WHERE month = d::date)) ORDER BY d) FROM generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month') d),
			'credential_types', `+group("type", "credential_type", "c")+`,
			'credentials_expiring_soon', (SELECT coalesce(json_agg(x), '[]') FROM (SELECT c.id, coalesce(c.display_name, c.native_id) AS name, c.platform, c.credential_type, floor(extract(epoch FROM c.expires_at - now()) / 86400)::int AS days_until_expiry, p.display_name AS principal_name
				FROM {credential} c LEFT JOIN {principal} p ON p.id = c.principal_id AND p.deleted_at IS NULL WHERE `+cw+` AND c.status = 'active' AND c.expires_at > now() AND c.expires_at <= now() + interval '30 days' ORDER BY c.expires_at LIMIT 10) x),
			'credential_utilization', (SELECT json_agg(json_build_object('bucket', b, 'count', (SELECT coalesce(sum(n), 0) FROM c WHERE used = b)) ORDER BY o)
				FROM unnest(ARRAY['used_7d','used_30d','used_90d','idle_90d','never_used']) WITH ORDINALITY u(b, o))) AS charts,
		(SELECT row_to_json(x) FROM (SELECT r.id AS sync_run_id, r.connection_id, r.run_type, r.status, r.objects_seen, r.objects_written, r.started_at, r.finished_at FROM {sync_run} r JOIN n ON n.id = r.connection_id
			ORDER BY r.finished_at DESC NULLS LAST, r.started_at DESC LIMIT 1) x) AS recent_sync`, args.List...)
}

const statusOf = "CASE WHEN p.deleted_at IS NOT NULL THEN 'deleted' WHEN NOT p.is_enabled THEN 'disabled' ELSE 'active' END"

const identityCols = `p.id, p.display_name, p.platform, p.principal_type, p.identity_class, p.class_confidence, p.class_method, p.nhi_subtype, p.directory_source, p.resource_path, p.native_id, ` + statusOf + ` AS status,
	p.is_enabled, p.is_privileged, p.owner_team, p.owner_contact, p.connection_id, p.first_seen, p.last_seen, p.last_active_at, floor(extract(epoch FROM now() - p.first_seen) / 86400)::int AS age_days,
	floor(extract(epoch FROM now() - p.last_active_at) / 86400)::int AS idle_days, p.environment, p.region, CASE WHEN p.identity_class = 'human' THEN (p.raw_payload->>'mfa')::boolean END AS mfa`

func (a *API) identities(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q := p.Page(), p.Text("search")
	types, classes, subs := p.CSV("principal_type"), p.CSVOf("identity_class", "non_human", "human", "unknown"), p.CSV("nhi_subtype")
	status, teams, envs, bands := p.CSVOf("status", "active", "disabled", "deleted"), p.CSV("owner_team"), p.CSV("environment"), p.CSVOf("band", "healthy", "fair", "poor", "critical")
	enabled, privileged, owned, deleted := p.Bool("is_enabled"), p.Bool("is_privileged"), p.Bool("has_owner"), p.Bool("include_deleted")
	idle, fresh, regions := p.Int("idle_days", 0, 3650), p.Int("new_days", 0, 3650), p.CSV("region")
	mfa, failing, seen := p.Bool("mfa"), p.Bool("has_findings"), p.Bool("ever_used")
	by, dir := p.Enum("sort_by", "last_seen", "display_name", "first_seen", "last_active_at", "score"), p.Enum("sort_order", "desc", "asc")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "p.tenant_id = " + args.Add(c.Tenant.ID)
	if !(deleted != nil && *deleted) && !oneOf("deleted", status...) {
		w += " AND p.deleted_at IS NULL"
	}
	w += s.where(args, "p.platform", "p.connection_id") + search(args, q, "p.display_name", "p.resource_path", "p.native_id", "p.owner_team") + anyOf(args, "p.principal_type", types) + anyOf(args, "p.identity_class", classes) +
		anyOf(args, "p.nhi_subtype", subs) + anyOf(args, statusOf, status) + anyOf(args, "p.owner_team", teams) + anyOf(args, "p.environment", envs) + isBool(args, "p.is_enabled", enabled) + isBool(args, "p.is_privileged", privileged) +
		isBool(args, "(p.owner_team IS NOT NULL)", owned) +
		anyOf(args, "p.region", regions) + isBool(args, "(p.raw_payload->>'mfa')::boolean", mfa) + isBool(args, "(p.last_active_at IS NOT NULL)", seen)
	if failing != nil {
		w += " AND " + map[bool]string{true: "", false: "NOT "}[*failing] + "EXISTS (SELECT 1 FROM {ispm_nhi_findings} f WHERE f.tenant_id = p.tenant_id AND f.subject_id = p.id AND f.status = 'open')"
	}
	if fresh > 0 {
		w += " AND p.first_seen > now() - make_interval(days => " + args.Add(fresh) + ")"
	}
	if len(bands) > 0 {
		w += " AND sp.band = ANY(" + args.Add(bands) + ")"
	}
	if idle > 0 {
		w += " AND p.last_active_at < now() - make_interval(days => " + args.Add(idle) + ")"
	}
	sort := map[string]string{"last_seen": "p.last_seen " + dir, "first_seen": "p.first_seen " + dir, "display_name": "lower(p.display_name) " + dir, "last_active_at": "p.last_active_at " + dir + " NULLS LAST", "score": "sp.score " + dir + " NULLS LAST"}[by]
	out, err := list(c, pg, "p.id", identityCols+`, pc.display_name AS connection_name, sp.score, sp.band, sp.checks_failed, (SELECT count(*) FROM {ispm_nhi_findings} f WHERE f.tenant_id = p.tenant_id AND f.subject_id = p.id AND f.status = 'open') AS open_findings,
		(SELECT count(*) FROM {credential} k WHERE k.principal_id = p.id AND k.deleted_at IS NULL) AS credential_count, (SELECT count(*) FROM {binding} b WHERE b.principal_id = p.id AND b.deleted_at IS NULL) AS binding_count`,
		"{principal} p JOIN {platform_connection} pc ON pc.id = p.connection_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = p.tenant_id AND sp.subject_id = p.id WHERE "+w,
		sort+", p.id", args)
	if err != nil {
		return nil, err
	}
	args = &store.Args{}
	return a.counted(c, out, `SELECT count(*) AS total, count(*) FILTER (WHERE p.is_privileged) AS privileged, count(*) FILTER (WHERE p.owner_team IS NULL) AS unowned, count(*) FILTER (WHERE p.last_active_at < now() - interval '90 days') AS idle, count(*) FILTER (WHERE NOT p.is_enabled) AS disabled,
			count(*) FILTER (WHERE p.first_seen > now() - interval '30 days') AS new_last_30d, count(*) FILTER (WHERE p.identity_class = 'human' AND (p.raw_payload->>'mfa')::boolean = false) AS no_mfa
		FROM {principal} p WHERE p.tenant_id = `+args.Add(c.Tenant.ID)+` AND p.deleted_at IS NULL`+anyOf(args, "p.identity_class", classes)+s.where(args, "p.platform", "p.connection_id"), args)
}

func (a *API) identity(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	out, err := c.One(`SELECT (SELECT row_to_json(x) FROM (SELECT `+identityCols+`, p.created_at_source, p.last_sync_run_id) x) AS identity,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT id, credential_type, native_id, secret_store, is_plaintext, status, is_long_lived, is_exposed, created_at_source, floor(extract(epoch FROM now() - created_at_source) / 86400)::int AS age_days, expires_at,
			CASE WHEN expires_at > now() THEN floor(extract(epoch FROM expires_at - now()) / 86400)::int END AS days_until_expiry, last_used_at, host(last_used_source_ip) AS last_used_source_ip, last_rotated_at
			FROM {credential} WHERE principal_id = p.id AND deleted_at IS NULL ORDER BY is_exposed DESC, created_at_source LIMIT 500) x) AS credentials,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT id, binding_type, workload_ref, workload_kind, issuer_uri, subject_claim, is_wildcard_subject, bound_network_cidr::text AS bound_network_cidr, trust_condition
			FROM {binding} WHERE principal_id = p.id AND deleted_at IS NULL ORDER BY is_wildcard_subject DESC NULLS LAST, id LIMIT 500) x) AS bindings,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT id, source_type, source_ref, effect, actions, target_resources, conditions, is_admin_grant FROM {entitlement} WHERE principal_id = p.id AND deleted_at IS NULL ORDER BY effect, source_type, id LIMIT 500) x) AS entitlements,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT r.id, r.native_id AS resource_path, r.resource_type, r.display_name, r.sensitivity FROM {resource} r WHERE r.tenant_id = p.tenant_id AND r.deleted_at IS NULL AND r.connection_id = p.connection_id
			AND EXISTS (SELECT 1 FROM {entitlement} e, unnest(e.target_resources) t WHERE e.principal_id = p.id AND e.deleted_at IS NULL AND e.effect = 'allow' AND (t = '*' OR t = r.native_id OR t = r.native_id || '/*'))
			ORDER BY array_position(ARRAY['restricted','confidential','internal','public'], r.sensitivity::text), r.display_name LIMIT 500) x) AS reachable_resources,
		p.raw_payload AS raw
		FROM {principal} p WHERE p.tenant_id = $1 AND p.id = $2 AND p.deleted_at IS NULL`, c.Tenant.ID, c.R.PathValue("id"))
	if err == nil && out == nil {
		return nil, web.Missing("IDENTITY_NOT_FOUND", "This identity does not exist any more")
	}
	return out, err
}

const credentialCols = `c.id, c.native_id AS name, c.display_name, c.platform, c.credential_type, c.status, c.secret_store, c.is_plaintext, c.is_long_lived, c.is_exposed, c.created_at_source, floor(extract(epoch FROM now() - c.created_at_source) / 86400)::int AS age_days,
	c.expires_at, CASE WHEN c.expires_at > now() THEN floor(extract(epoch FROM c.expires_at - now()) / 86400)::int END AS days_until_expiry, c.last_used_at, host(c.last_used_source_ip) AS last_used_source_ip, c.last_rotated_at`

func (a *API) credentials(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q := p.Page(), p.Text("search")
	types, status, stores, bands := p.CSV("credential_type"), p.CSV("status"), p.CSV("secret_store"), p.CSVOf("band", "healthy", "fair", "poor", "critical")
	exposed, long, plain, owned := p.Bool("is_exposed"), p.Bool("is_long_lived"), p.Bool("is_plaintext"), p.Bool("has_owner")
	owner, within, older, unused := p.Text("principal_id"), p.Int("expires_within_days", 0, 3650), p.Int("older_than_days", 0, 36500), p.Int("unused_days", 0, 3650)
	expired := p.Bool("expired")
	by, dir := p.Enum("sort_by", "last_used_at", "created_at_source", "expires_at", "display_name", "score"), p.Enum("sort_order", "desc", "asc")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "c.tenant_id = " + args.Add(c.Tenant.ID) + " AND c.deleted_at IS NULL" + s.where(args, "c.platform", "c.connection_id") + searchVia(args, q, "{credential}", "c.id", "native_id", "display_name") + anyOf(args, "c.credential_type", types) +
		anyOf(args, "c.status", status) + anyOf(args, "c.secret_store", stores) + anyOf(args, "sp.band", bands) + isBool(args, "c.is_exposed", exposed) + isBool(args, "c.is_long_lived", long) + isBool(args, "c.is_plaintext", plain) +
		isBool(args, "(coalesce(c.owner_team, p.owner_team) IS NOT NULL)", owned) + isBool(args, "coalesce(c.expires_at <= now(), false)", expired)
	if owner != "" {
		w += " AND c.principal_id = " + args.Add(owner)
	}
	if within > 0 {
		w += " AND c.expires_at > now() AND c.expires_at <= now() + make_interval(days => " + args.Add(within) + ")"
	}
	if older > 0 {
		w += " AND c.created_at_source < now() - make_interval(days => " + args.Add(older) + ")"
	}
	if unused > 0 {
		w += " AND c.last_used_at < now() - make_interval(days => " + args.Add(unused) + ")"
	}
	sort := "c." + by
	switch by {
	case "score":
		sort = "sp.score"
	case "display_name":
		sort = "lower(coalesce(c.display_name, c.native_id))"
	}
	out, err := list(c, pg, "c.id", credentialCols+`, CASE WHEN p.id IS NOT NULL THEN json_build_object('id', p.id, 'display_name', p.display_name, 'resource_path', p.resource_path) END AS principal,
		coalesce(c.owner_team, p.owner_team) AS owner_team, c.connection_id, pc.display_name AS connection_name, sp.score, sp.band, sp.checks_failed`,
		"{credential} c LEFT JOIN {principal} p ON p.id = c.principal_id LEFT JOIN {platform_connection} pc ON pc.id = c.connection_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = c.tenant_id AND sp.subject_id = c.id WHERE "+w,
		sort+" "+dir+" NULLS LAST, c.id", args)
	if err != nil {
		return nil, err
	}
	args = &store.Args{}
	return a.counted(c, out, `SELECT count(*) AS total, count(*) FILTER (WHERE c.expires_at BETWEEN now() AND now() + interval '30 days') AS expiring, count(*) FILTER (WHERE c.expires_at <= now()) AS expired, count(*) FILTER (WHERE c.is_exposed) AS exposed, count(*) FILTER (WHERE c.is_plaintext) AS plaintext,
			count(*) FILTER (WHERE c.is_long_lived) AS long_lived, count(*) FILTER (WHERE c.last_used_at < now() - interval '90 days') AS unused, count(*) FILTER (WHERE c.created_at_source < now() - interval '90 days' AND coalesce(c.last_rotated_at, c.created_at_source) < now() - interval '90 days') AS old
		FROM {credential} c WHERE c.tenant_id = `+args.Add(c.Tenant.ID)+` AND c.deleted_at IS NULL`+s.where(args, "c.platform", "c.connection_id"), args)
}

func (a *API) credential(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	out, err := c.One(`SELECT (SELECT row_to_json(x) FROM (SELECT `+credentialCols+`, c.file_system_path, c.fingerprint, c.tenant_id) x) AS credential,
		(SELECT row_to_json(x) FROM (SELECT p.id, p.display_name, p.resource_path, p.principal_type, p.identity_class, p.nhi_subtype, p.is_privileged, `+statusOf+` AS status FROM {principal} p WHERE p.id = c.principal_id) x) AS principal,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT id, scanner_name, repository_path, file_path, line_number, committer_email, detection_status, detected_at, remediated_at FROM {secret_finding} f
			WHERE f.tenant_id = c.tenant_id AND f.fingerprint = c.fingerprint ORDER BY detected_at DESC) x) AS findings
		FROM {credential} c WHERE c.tenant_id = $1 AND c.id = $2 AND c.deleted_at IS NULL`, c.Tenant.ID, c.R.PathValue("id"))
	if err == nil && out == nil {
		return nil, web.Missing("CREDENTIAL_NOT_FOUND", "This credential does not exist any more")
	}
	return out, err
}

func (a *API) roles(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q, types, admin := p.Page(), p.Text("search"), p.CSV("role_type"), p.Bool("is_admin")
	held, failing := p.Bool("has_holders"), p.Bool("has_findings")
	by, dir := p.Enum("sort_by", "holders", "display_name", "last_seen"), p.Enum("sort_order", "desc", "asc")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "r.tenant_id = " + args.Add(c.Tenant.ID) + " AND r.deleted_at IS NULL" + s.where(args, "r.platform", "r.connection_id") + search(args, q, "r.display_name", "r.native_id") + anyOf(args, "r.role_type", types) + isBool(args, "r.is_admin", admin) +
		isBool(args, "(r.holders > 0)", held) + isBool(args, "EXISTS (SELECT 1 FROM {ispm_nhi_findings} f WHERE f.tenant_id = r.tenant_id AND f.subject_id = r.id AND f.status = 'open')", failing)
	out, err := list(c, pg, "r.id", `r.id, r.display_name, r.platform, r.role_type, r.scope, r.is_builtin, r.is_admin, r.native_id, r.connection_id, pc.display_name AS connection_name, r.first_seen, r.last_seen,
		r.holders, r.entitlements,
		(SELECT count(*) FROM {ispm_nhi_findings} f WHERE f.tenant_id = r.tenant_id AND f.subject_id = r.id AND f.status = 'open') AS open_findings`,
		"{access_role} r JOIN {platform_connection} pc ON pc.id = r.connection_id WHERE "+w,
		map[string]string{"holders": "r.holders", "display_name": "lower(r.display_name)", "last_seen": "r.last_seen"}[by]+" "+dir+", r.id", args)
	if err != nil {
		return nil, err
	}
	args = &store.Args{}
	return a.counted(c, out, `SELECT count(*) AS total, count(*) FILTER (WHERE admin) AS admin, count(*) FILTER (WHERE n = 0) AS unused, count(*) FILTER (WHERE bad) AS failing, coalesce(sum(n) FILTER (WHERE admin), 0) AS admin_holders FROM (
			SELECT r.is_admin AS admin, r.holders AS n, EXISTS (SELECT 1 FROM {ispm_nhi_findings} f WHERE f.tenant_id = r.tenant_id AND f.subject_id = r.id AND f.status = 'open') AS bad
			FROM {access_role} r WHERE r.tenant_id = `+args.Add(c.Tenant.ID)+` AND r.deleted_at IS NULL`+s.where(args, "r.platform", "r.connection_id")+`) x`, args)
}

func (a *API) groups(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q, full, gives := p.Page(), p.Text("search"), p.Bool("has_members"), p.Bool("has_roles")
	by, dir := p.Enum("sort_by", "members", "roles", "display_name"), p.Enum("sort_order", "desc", "asc")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "g.tenant_id = " + args.Add(c.Tenant.ID) + " AND g.deleted_at IS NULL" + s.where(args, "g.platform", "g.connection_id") + search(args, q, "g.display_name", "g.native_id") + isBool(args, "(g.members > 0)", full) + isBool(args, "(g.roles > 0)", gives)
	return list(c, pg, "g.id", `g.id, g.display_name, g.platform, g.native_id, g.connection_id, pc.display_name AS connection_name, g.first_seen, g.last_seen, g.members, g.roles`,
		"{directory_group} g JOIN {platform_connection} pc ON pc.id = g.connection_id WHERE "+w, map[string]string{"members": "g.members", "roles": "g.roles", "display_name": "lower(g.display_name)"}[by]+" "+dir+", lower(g.display_name), g.id", args)
}

func (a *API) resources(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q, types, sens, public := p.Page(), p.Text("search"), p.CSV("resource_type"), p.CSVOf("sensitivity", "restricted", "confidential", "internal", "public"), p.Bool("is_public")
	teams, owned, reached := p.CSV("owner_team"), p.Bool("has_owner"), p.Bool("is_reached")
	by, dir := p.Enum("sort_by", "sensitivity", "display_name", "reached_by"), p.Enum("sort_order", "desc", "asc")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "r.tenant_id = " + args.Add(c.Tenant.ID) + " AND r.deleted_at IS NULL" + s.where(args, "r.platform", "r.connection_id") + search(args, q, "r.display_name", "r.native_id") + anyOf(args, "r.resource_type", types) + anyOf(args, "r.sensitivity", sens) + isBool(args, "r.is_public", public) +
		anyOf(args, "r.owner_team", teams) + isBool(args, "(r.owner_team IS NOT NULL)", owned) + isBool(args, "(r.reached_by > 0)", reached)
	out, err := list(c, pg, "r.id", `r.id, r.display_name, r.platform, r.resource_type, r.sensitivity, r.is_public, r.owner_team, r.region, r.native_id, r.connection_id, pc.display_name AS connection_name, r.first_seen, r.last_seen, r.reached_by`,
		"{resource} r JOIN {platform_connection} pc ON pc.id = r.connection_id WHERE "+w,
		map[string]string{"sensitivity": "array_position(ARRAY['public','internal','confidential','restricted'], r.sensitivity::text)", "display_name": "lower(r.display_name)", "reached_by": "r.reached_by"}[by]+" "+dir+", lower(r.display_name), r.id", args)
	if err != nil {
		return nil, err
	}
	args = &store.Args{}
	return a.counted(c, out, `SELECT count(*) AS total, count(*) FILTER (WHERE r.sensitivity IN ('restricted', 'confidential')) AS sensitive, count(*) FILTER (WHERE r.is_public) AS public, count(*) FILTER (WHERE r.owner_team IS NULL) AS unowned
		FROM {resource} r WHERE r.tenant_id = `+args.Add(c.Tenant.ID)+` AND r.deleted_at IS NULL`+s.where(args, "r.platform", "r.connection_id"), args)
}

// ── settings of one person ──────────────────────────────────────────────

func (a *API) settings(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	return readSettings(c)
}

func readSettings(c *web.Ctx) (any, error) {
	conns, plats, prefs, source := []string{}, []string{}, json.RawMessage("{}"), "user_settings"
	err := c.DB.Pool.QueryRow(c, c.SQL("SELECT selected_connection_ids, selected_platforms, preferences FROM {user_settings} WHERE user_id = $1"), c.User.ID).Scan(&conns, &plats, &prefs)
	if err == pgx.ErrNoRows {
		err, source = nil, "default"
	}
	if err != nil {
		return nil, err
	}
	return obj{"settings": obj{"connections": obj{"selected": conns, "is_default": source == "default"}, "platforms": obj{"selected": plats, "is_default": source == "default"}, "preferences": prefs}, "source": source}, nil
}

func (a *API) saveSettings(c *web.Ctx) (any, error) {
	var in struct {
		Connections *[]string       `json:"selected_connection_ids"`
		Platforms   *[]string       `json:"selected_platforms"`
		Preferences json.RawMessage `json:"preferences"`
	}
	if err := noParams(c); err != nil {
		return nil, err
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if in.Preferences != nil {
		var m map[string]any
		if json.Unmarshal(in.Preferences, &m) != nil || len(in.Preferences) > 4000 {
			return nil, web.Refuse(400, "INVALID_SETTING_VALUE", "preferences must be a small object")
		}
	}
	check := func(list *[]string, q, what string) error {
		if list == nil || len(*list) == 0 {
			return nil
		}
		var known []string
		if err := c.DB.Pool.QueryRow(c, c.SQL("SELECT coalesce(array_agg(DISTINCT v), '{}') FROM ("+q+") x(v)"), c.Tenant.ID).Scan(&known); err != nil {
			return err
		}
		for _, v := range *list {
			if !oneOf(v, known...) {
				return web.Refuse(400, "INVALID_SETTING_VALUE", "%s %q is not part of this workspace", what, v)
			}
		}
		return nil
	}
	if err := check(in.Connections, "SELECT id FROM {platform_connection} WHERE tenant_id = $1 AND deleted_at IS NULL", "Connection"); err != nil {
		return nil, err
	}
	if err := check(in.Platforms, "SELECT platform FROM {platform_connection} WHERE tenant_id = $1 UNION SELECT platform FROM {principal} WHERE tenant_id = $1", "Platform"); err != nil {
		return nil, err
	}
	conns, plats := []string{}, []string{}
	err := c.DB.Pool.QueryRow(c, c.SQL(`INSERT INTO {user_settings} AS u (user_id, selected_connection_ids, selected_platforms, preferences) VALUES ($1, coalesce($2::text[], '{}'), coalesce($3::text[], '{}'), coalesce($4::jsonb, '{}'))
		ON CONFLICT (user_id) DO UPDATE SET selected_connection_ids = coalesce($2::text[], u.selected_connection_ids), selected_platforms = coalesce($3::text[], u.selected_platforms), preferences = u.preferences || coalesce($4::jsonb, '{}'), updated_at = now()
		RETURNING selected_connection_ids, selected_platforms`), c.User.ID, in.Connections, in.Platforms, in.Preferences).Scan(&conns, &plats)
	return obj{"success": err == nil, "settings": obj{"selected_connection_ids": conns, "selected_platforms": plats}}, err
}

// ── looking for something ───────────────────────────────────────────────

func (a *API) search(c *web.Ctx) (any, error) {
	p := c.Params()
	q := p.Text("q")
	if err := p.Err(); err != nil {
		return nil, err
	}
	if len([]rune(q)) < 2 {
		return obj{"objects": []any{}, "checks": []any{}}, nil
	}
	objects, err := c.List(`SELECT o.id, o.kind, o.type, o.name, o.platform, o.identity_class, o.owner_team, pc.display_name AS connection_name, sp.score, sp.band FROM {object_index} o JOIN {platform_connection} pc ON pc.id = o.connection_id
		LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = o.tenant_id AND sp.subject_id = o.id
		WHERE o.tenant_id = $1 AND o.deleted_at IS NULL AND (o.name ILIKE $2 OR o.native_id ILIKE $2) ORDER BY lower(o.name) <> lower($3), o.name NOT ILIKE $4, length(o.name), o.name, o.id LIMIT 12`, c.Tenant.ID, like(q), q, escape(q)+"%")
	if err != nil {
		return nil, err
	}
	checks, err := c.List(`SELECT w.rule_id AS id, w.rule_name AS name, w.severity, w.platforms[1] AS platform, count(f.finding_id) AS open FROM {ispm_rule_weights} w JOIN {ispm_nhi_findings} f ON f.rule_id = w.rule_id AND f.status = 'open' AND f.tenant_id = $1
		WHERE w.rule_name ILIKE $2 OR w.rule_id ILIKE $2 GROUP BY 1, 2, 3, 4 ORDER BY 5 DESC, 1 LIMIT 5`, c.Tenant.ID, like(q))
	return obj{"objects": objects, "checks": checks}, err
}

func (a *API) changes(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q := p.Page(), p.Text("search")
	class, kind := p.CSVOf("object_class", "principal", "credential", "access_role", "directory_group", "role_assignment", "entitlement", "binding", "resource"), p.CSVOf("change_type", "created", "modified", "deleted")
	object, run, days := p.Text("object_id"), p.Text("sync_run_id"), p.Int("days", 0, 3650)
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "o.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "o.platform", "o.connection_id") + searchVia(args, q, "{object_change}", "o.id", "display_name", "actor") + anyOf(args, "o.object_class", class) + anyOf(args, "o.change_type", kind)
	if object != "" {
		id := args.Add(object)
		w += " AND (o.object_id = " + id + " OR o.principal_id = " + id + ")"
	}
	if run != "" {
		w += " AND o.sync_run_id = " + args.Add(run)
	}
	if days > 0 {
		w += " AND o.detected_at > now() - make_interval(days => " + args.Add(days) + ")"
	}
	out, err := list(c, pg, "o.id", `o.id, o.platform, o.connection_id, pc.display_name AS connection_name, o.object_class, o.object_id, o.principal_id, p.display_name AS principal_name, o.display_name, o.change_type, o.fields, o.actor, o.detected_at, o.sync_run_id,
		(SELECT x.type FROM {object_index} x WHERE x.id = o.object_id LIMIT 1) AS type`,
		"{object_change} o JOIN {platform_connection} pc ON pc.id = o.connection_id LEFT JOIN {principal} p ON p.id = o.principal_id WHERE "+w, "o.detected_at DESC, o.id DESC", args)
	if err != nil {
		return nil, err
	}
	args = &store.Args{}
	return a.counted(c, out, `SELECT count(*) AS total, count(*) FILTER (WHERE o.change_type = 'created') AS created, count(*) FILTER (WHERE o.change_type = 'modified') AS modified, count(*) FILTER (WHERE o.change_type = 'deleted') AS deleted, count(*) FILTER (WHERE o.object_class IN ('role_assignment', 'entitlement', 'binding')) AS access
		FROM {object_change} o WHERE o.tenant_id = `+args.Add(c.Tenant.ID)+` AND o.detected_at > now() - interval '30 days'`+s.where(args, "o.platform", "o.connection_id"), args)
}
