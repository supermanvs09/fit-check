package api

import (
	"encoding/json"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// heads reads the first block of a record, by the kind of object. All kinds
// answer with the same names, so the console needs one page for all of them.
var heads = map[string]string{
	"principal": `SELECT p.principal_type AS type, p.nhi_subtype AS subject_type, p.identity_class, p.class_confidence, p.class_method, p.directory_source AS source, p.resource_path AS path, p.native_id, ` + statusOf + ` AS status,
		p.is_enabled, p.is_privileged, p.environment, p.region, p.created_at_source AS created_at, p.first_seen, p.last_seen, p.last_active_at AS last_used_at, p.raw_payload AS facts, p.owner_team, p.owner_contact FROM {principal} p WHERE p.id = $1`,
	"credential": `SELECT c.credential_type AS type, 'non_human' AS identity_class, c.secret_store AS source, c.file_system_path AS path, c.native_id, CASE WHEN c.deleted_at IS NOT NULL THEN 'deleted' WHEN c.expires_at <= now() THEN 'expired' ELSE c.status END AS status,
		c.is_plaintext, c.is_long_lived, c.is_exposed, c.region, c.created_at_source AS created_at, c.first_seen, c.last_seen, c.last_used_at, host(c.last_used_source_ip) AS last_used_from, c.last_rotated_at, c.expires_at, left(c.fingerprint, 16) AS fingerprint, c.raw_payload AS facts,
		coalesce(c.owner_team, p.owner_team) AS owner_team, coalesce(c.owner_contact, p.owner_contact) AS owner_contact, p.id AS holder_id, p.display_name AS holder_name, p.principal_type AS holder_type
		FROM {credential} c LEFT JOIN {principal} p ON p.id = c.principal_id WHERE c.id = $1`,
	"access_role": `SELECT r.role_type AS type, 'access_role' AS subject_type, r.scope AS path, r.native_id, CASE WHEN r.deleted_at IS NOT NULL THEN 'deleted' ELSE 'active' END AS status, r.is_builtin, r.is_admin AS is_privileged, r.first_seen, r.last_seen, r.raw_payload AS facts, r.owner_team FROM {access_role} r WHERE r.id = $1`,
	"group":       `SELECT 'group' AS type, 'group' AS subject_type, g.native_id, CASE WHEN g.deleted_at IS NOT NULL THEN 'deleted' ELSE 'active' END AS status, g.first_seen, g.last_seen, g.raw_payload AS facts FROM {directory_group} g WHERE g.id = $1`,
	"resource":    `SELECT r.resource_type AS type, 'resource' AS subject_type, r.native_id, CASE WHEN r.deleted_at IS NOT NULL THEN 'deleted' ELSE 'active' END AS status, r.sensitivity, r.is_public, r.region, r.first_seen, r.last_seen, r.raw_payload AS facts, r.owner_team FROM {resource} r WHERE r.id = $1`,
}

type found struct{ id, kind, name, platform, conn string }

func (a *API) find(c *web.Ctx, id string) (*found, error) {
	f := found{id: id}
	err := c.DB.Pool.QueryRow(c, c.SQL("SELECT kind, name, platform, connection_id FROM {object_index} WHERE tenant_id = $1 AND id = $2"), c.Tenant.ID, id).Scan(&f.kind, &f.name, &f.platform, &f.conn)
	if err == pgx.ErrNoRows {
		return nil, web.Missing("RECORD_NOT_FOUND", "This does not exist any more")
	}
	return &f, err
}

func (a *API) record(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	f, err := a.find(c, c.R.PathValue("id"))
	if err != nil {
		return nil, err
	}
	out := obj{"id": f.id, "kind": f.kind, "name": f.name, "platform": f.platform}
	// Some twenty small questions, sent together in one go.
	b := &pgx.Batch{}
	one := func(key, q string, args ...any) { b.Queue(store.One(c.SQL(q)), args...).QueryRow(into(out, key)) }
	many := func(key, q string, args ...any) { b.Queue(store.List(c.SQL(q)), args...).QueryRow(into(out, key)) }
	t := c.Tenant.ID
	one("head", heads[f.kind], f.id)
	one("connection", "SELECT n.id, n.display_name AS name, n.scope_id, n.status, "+lastRead+" AS last_full_sync FROM {platform_connection} n WHERE n.id = $1", f.conn)
	one("owner", "SELECT owner_team, owner_contact, set_by, set_at FROM {owner_assignment} WHERE tenant_id = $1 AND object_id = $2", t, f.id)
	one("posture", `SELECT score, band, grade, points_lost, checks_evaluated, checks_failed, failed_critical, failed_high, failed_medium, failed_low, weakest_pillar, pillar_scores, why_this_score, previous_score, score_change, score_change_7d, score_change_30d,
		drop_alert, drop_alert_at, drop_from_score, drop_to_score, drop_reasons, computed_at FROM {ispm_subject_posture} WHERE tenant_id = $1 AND subject_id = $2`, t, f.id)
	many("checks", `SELECT k.rule_id, w.rule_name AS name, w.check_title AS check, k.status, k.severity, k.category_code AS category, k.pillar_code AS pillar, k.penalty_points, k.points_lost, k.finding_id, k.detail, k.failing_since, w.fix_label AS fix,
		k.inherited_from_id AS from_id, o.name AS from_name FROM {ispm_subject_checks} k JOIN {ispm_rule_weights} w ON w.rule_id = k.rule_id LEFT JOIN {object_index} o ON o.id = k.inherited_from_id
		WHERE k.tenant_id = $1 AND k.subject_id = $2 ORDER BY array_position(ARRAY['fail','accepted','no_data','pass'], k.status::text), k.points_lost DESC, array_position(ARRAY['critical','high','medium','low'], k.severity::text), k.rule_id`, t, f.id)
	many("trend", "SELECT snapshot_date AS date, score, band, checks_failed FROM {ispm_subject_posture_daily} WHERE tenant_id = $1 AND subject_id = $2 AND snapshot_date > current_date - 91 ORDER BY 1", t, f.id)
	many("plans", "SELECT plan_id AS id, number, title, status, created_by, created_at, score_after FROM {remediation_plans} WHERE tenant_id = $1 AND subject_id = $2 ORDER BY created_at DESC LIMIT 20", t, f.id)
	many("alerts", "SELECT id, kind, severity, title, detail, status, last_at AS created_at FROM {all_alert} a WHERE tenant_id = $1 AND subject_id = $2 ORDER BY status = 'closed', last_at DESC LIMIT 20", t, f.id)
	one("counts", `SELECT (SELECT count(*) FROM {object_change} WHERE object_id = $1 OR principal_id = $1) AS changes, (SELECT count(*) FROM {all_activity} e WHERE tenant_id = $2 AND principal_id = $1 AND at > now() - interval '30 days') AS activity,
		(SELECT count(*) FROM {ispm_subject_links} WHERE tenant_id = $2 AND to_id = $1) AS used_by, (SELECT count(*) FROM {ispm_subject_links} WHERE tenant_id = $2 AND from_id = $1) AS uses`, f.id, t)
	entitlement := `SELECT e.id, e.source_type, e.source_ref, e.effect, e.actions, e.target_resources, e.conditions, e.is_admin_grant, e.last_used_at`
	switch f.kind {
	case "principal":
		many("credentials", "SELECT "+credentialCols+", sp.score, sp.band FROM {credential} c LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = c.tenant_id AND sp.subject_id = c.id WHERE c.principal_id = $1 AND c.deleted_at IS NULL ORDER BY c.is_exposed DESC, c.created_at_source LIMIT 200", f.id)
		many("entitlements", entitlement+`, NULL AS role_id, NULL AS role_name FROM {entitlement} e WHERE e.principal_id = $1 AND e.deleted_at IS NULL
			UNION ALL `+entitlement+`, r.id, r.display_name FROM {entitlement} e JOIN {access_role} r ON r.id = e.role_id WHERE e.deleted_at IS NULL AND r.deleted_at IS NULL AND r.id IN (SELECT to_id FROM {ispm_subject_links} WHERE tenant_id = $2 AND from_id = $1 AND relation = 'holds_role') LIMIT 300`, f.id, t)
		many("roles", `SELECT r.id, r.display_name AS name, r.role_type AS type, r.is_admin, l.scope, l.attributes->>'through' AS through, coalesce((l.attributes->>'eligible')::boolean, false) AS eligible FROM {ispm_subject_links} l JOIN {access_role} r ON r.id = l.to_id
			WHERE l.tenant_id = $1 AND l.from_id = $2 AND l.relation = 'holds_role' ORDER BY r.is_admin DESC, 2`, t, f.id)
		many("bindings", `SELECT b.id, b.binding_type, b.workload_ref, b.workload_kind, w.id AS workload_id, coalesce(w.display_name, b.workload_ref) AS workload_name, b.issuer_uri, b.subject_claim, b.is_wildcard_subject, b.bound_network_cidr::text AS bound_network_cidr, b.trust_condition, b.last_used_at, b.sessions
			FROM {binding} b LEFT JOIN {principal} w ON w.connection_id = $2 AND w.native_id = b.workload_ref AND w.deleted_at IS NULL WHERE b.principal_id = $1 AND b.deleted_at IS NULL ORDER BY b.is_wildcard_subject DESC NULLS LAST, b.sessions DESC LIMIT 200`, f.id, f.conn)
		one("behaviour", "SELECT status, days_seen, days_needed, events, daily_mean, error_rate, updated_at, (SELECT count(*) FROM {all_anomaly} a WHERE a.principal_id = b.principal_id AND a.status IN ('new','suspicious')) AS anomalies FROM {all_baseline} b WHERE tenant_id = $1 AND principal_id = $2", t, f.id)
	case "credential":
		many("leaks", `SELECT f.id, f.code_host, f.repository_path, f.file_path, f.line_number, f.branch, f.commit_hash, f.detection_status, f.verification, f.decision, f.detected_at, f.remediated_at FROM {all_leak} f WHERE f.tenant_id = $2 AND f.credential_id = $1 ORDER BY f.detected_at DESC LIMIT 50`, f.id, t)
	case "access_role":
		many("entitlements", entitlement+" FROM {entitlement} e WHERE e.role_id = $1 AND e.deleted_at IS NULL ORDER BY e.effect DESC, e.source_ref LIMIT 300", f.id)
		many("holders", `SELECT o.id, o.kind, o.name, o.type, o.identity_class, x.scope, x.is_eligible_only AS eligible, sp.score, sp.band FROM {role_assignment} x JOIN {object_index} o ON o.id = x.assignee_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = $2 AND sp.subject_id = o.id
			WHERE x.role_id = $1 AND x.deleted_at IS NULL ORDER BY o.identity_class DESC, lower(o.name) LIMIT 300`, f.id, t)
	case "group":
		many("holders", `SELECT p.id, 'principal' AS kind, p.display_name AS name, p.principal_type AS type, p.identity_class, sp.score, sp.band FROM {group_member} m JOIN {principal} p ON p.id = m.principal_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = $2 AND sp.subject_id = p.id
			WHERE m.group_id = $1 AND m.deleted_at IS NULL ORDER BY 3 LIMIT 300`, f.id, t)
		many("roles", "SELECT r.id, r.display_name AS name, r.role_type AS type, r.is_admin, x.scope FROM {role_assignment} x JOIN {access_role} r ON r.id = x.role_id WHERE x.assignee_type = 'group' AND x.assignee_id = $1 AND x.deleted_at IS NULL ORDER BY 2", f.id)
	}
	return out, c.DB.Pool.SendBatch(c, b).Close()
}

// into puts a JSON answer into a place of a larger one, null if there is none.
func into(out obj, key string) func(pgx.Row) error {
	return func(r pgx.Row) error {
		var v *json.RawMessage
		err := r.Scan(&v)
		if err == pgx.ErrNoRows {
			err = nil
		}
		if out[key] = nil; v != nil {
			out[key] = *v
		}
		return err
	}
}

const linkCols = `l.relation, l.scope, l.sessions, l.last_used_at, l.attributes, l.platform`

// recordLinks lists what a record uses and who uses it.
func (a *API) recordLinks(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	f, err := a.find(c, c.R.PathValue("id"))
	if err != nil {
		return nil, err
	}
	side := func(near, far string) (json.RawMessage, error) {
		return c.List(`SELECT `+linkCols+`, l.`+far+`_type AS type, l.`+far+`_id AS id, o.kind, coalesce(o.name, l.attributes->>'name', l.`+far+`_id) AS name, o.type AS native_type, o.identity_class, o.id IS NOT NULL AS known, sp.score, sp.band
			FROM {ispm_subject_links} l LEFT JOIN {object_index} o ON o.id = l.`+far+`_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = l.tenant_id AND sp.subject_id = l.`+far+`_id
			WHERE l.tenant_id = $1 AND l.`+near+`_id = $2 ORDER BY l.relation, l.sessions DESC, 9 LIMIT 500`, c.Tenant.ID, f.id)
	}
	usedBy := soon(func() (any, error) { return side("to", "from") })
	uses, err := side("from", "to")
	return with(obj{"uses": uses}, err, "used_by", usedBy)
}

// setOwner keeps an owner a person chose. The next sync does not overwrite it.
func (a *API) setOwner(c *web.Ctx) (any, error) {
	var in struct {
		Team    string `json:"owner_team"`
		Contact string `json:"owner_contact"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	in.Team, in.Contact = strings.TrimSpace(in.Team), strings.TrimSpace(in.Contact)
	if len(in.Team) > 128 || len(in.Contact) > 128 {
		return nil, web.Bad("Team and contact can be at most 128 characters")
	}
	f, err := a.find(c, c.R.PathValue("id"))
	if err != nil {
		return nil, err
	}
	table := map[string]string{"principal": "{principal}", "credential": "{credential}", "access_role": "{access_role}", "resource": "{resource}"}[f.kind]
	if table == "" {
		return nil, web.Bad("A group has no owner")
	}
	return obj{"owner_team": in.Team, "owner_contact": in.Contact}, change(c, "record.owner_set", f.kind, f.id, f.name, obj{"team": in.Team, "contact": in.Contact}, func(tx pgx.Tx) error {
		if in.Team == "" {
			if _, err := tx.Exec(c, c.SQL("DELETE FROM {owner_assignment} WHERE tenant_id = $1 AND object_type = $2 AND object_id = $3"), c.Tenant.ID, f.kind, f.id); err != nil {
				return err
			}
		} else if _, err := tx.Exec(c, c.SQL(`INSERT INTO {owner_assignment} (tenant_id, object_type, object_id, owner_team, owner_contact, set_by) VALUES ($1,$2,$3,$4,nullif($5,''),$6)
			ON CONFLICT (tenant_id, object_type, object_id) DO UPDATE SET owner_team = excluded.owner_team, owner_contact = excluded.owner_contact, set_by = excluded.set_by, set_at = now()`), c.Tenant.ID, f.kind, f.id, in.Team, in.Contact, c.User.Email); err != nil {
			return err
		}
		set := "owner_team = nullif($2,'')"
		args := []any{f.id, in.Team}
		if f.kind == "principal" || f.kind == "credential" {
			set, args = set+", owner_contact = nullif($3,'')", append(args, in.Contact)
		}
		if _, err := tx.Exec(c, c.SQL("UPDATE "+table+" SET "+set+" WHERE id = $1"), args...); err != nil {
			return err
		}
		_, err := tx.Exec(c, c.SQL("UPDATE {ispm_subject_posture} SET owner_team = nullif($3,'') WHERE tenant_id = $1 AND subject_id = $2"), c.Tenant.ID, f.id, in.Team)
		return err
	})
}

// ── the access graph ────────────────────────────────────────────────────

const graphLimit = 160

type node struct {
	ID       string   `json:"id"`
	Type     string   `json:"type"`
	Kind     string   `json:"kind"`
	Name     string   `json:"name"`
	Native   string   `json:"native_type"`
	Platform string   `json:"platform"`
	Score    *float64 `json:"score"`
	Band     *string  `json:"band"`
	Class    string   `json:"identity_class"`
	Sense    string   `json:"sensitivity"` // of data, empty for everything else
	Depth    int      `json:"depth"`       // below zero: it uses the start; above: the start uses it
	More     int      `json:"more"`        // links that are not drawn
}

type edge struct {
	From     string          `json:"from"`
	To       string          `json:"to"`
	Relation string          `json:"relation"`
	Sessions int64           `json:"sessions"`
	Used     any             `json:"last_used_at"`
	Attrs    json.RawMessage `json:"attributes"`
}

// graph walks from one object to what it can reach and to who can act as it.
// Without a start it offers the places worth starting from. "also" are more
// starts beside the first, "way=out" leaves out who can act as them.
func (a *API) graph(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	start, depth, also, way := p.Text("focus"), p.Int("depth", 2, 4), p.CSV("also"), p.Enum("way", "both", "out")
	relations := p.CSVOf("relation", "uses_role", "can_assume", "holds_role", "member_of", "owns_credential", "reads_secret", "uses_certificate", "federates_from", "owned_by", "can_reach")
	if err := p.Err(); err != nil {
		return nil, err
	}
	if start == "" {
		args := &store.Args{}
		w := "l.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "l.platform", "l.connection_id")
		rows, err := a.keep(c, []any{"most connected", s.key()}, func(c *web.Ctx) (any, error) {
			return c.List(`WITH x AS MATERIALIZED (SELECT coalesce(i.id, u.id) AS id, coalesce(i.n, 0) + coalesce(u.n, 0) AS links, coalesce(i.n, 0) AS used_by FROM (SELECT l.to_id AS id, count(*) AS n FROM {ispm_subject_links} l WHERE `+w+` GROUP BY 1 ORDER BY 2 DESC LIMIT 2000) i
					FULL JOIN (SELECT l.from_id AS id, count(*) AS n FROM {ispm_subject_links} l WHERE `+w+` GROUP BY 1 ORDER BY 2 DESC LIMIT 2000) u USING (id))
				SELECT o.id, o.kind, o.type AS native_type, o.name, o.platform, o.identity_class, x.links, x.used_by, sp.score, sp.band FROM x JOIN {object_index} o ON o.id = x.id AND o.kind IN ('principal','access_role') LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = o.tenant_id AND sp.subject_id = o.id
				WHERE o.identity_class IS DISTINCT FROM 'human' ORDER BY x.used_by DESC, x.links DESC, o.name LIMIT 24`, args.List...)
		})
		return obj{"suggestions": rows}, err
	}
	f, err := a.find(c, start)
	if err != nil {
		return nil, err
	}
	nodes := map[string]*node{f.id: {ID: f.id}}
	order := []string{f.id}
	if len(also) > 0 {
		rows, err := c.DB.Pool.Query(c, c.SQL("SELECT id FROM {object_index} WHERE tenant_id = $1 AND id = ANY($2) AND id <> $3 ORDER BY id"), c.Tenant.ID, also, f.id)
		if err != nil {
			return nil, err
		}
		more, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return nil, err
		}
		for _, id := range more {
			nodes[id], order = &node{ID: id}, append(order, id)
		}
	}
	starts := slices.Clone(order)
	edges := map[string]edge{}
	walk := func(near, far string, dir int) error {
		front := starts
		for d := 1; d <= depth && len(front) > 0 && len(nodes) < graphLimit; d++ {
			args := &store.Args{}
			rows, err := c.DB.Pool.Query(c, c.SQL("SELECT from_id, to_id, from_type, to_type, relation, sessions, last_used_at, attributes, platform FROM {ispm_subject_links} WHERE tenant_id = "+args.Add(c.Tenant.ID)+" AND "+near+"_id = ANY("+args.Add(front)+")"+
				anyOf(args, "relation", relations)+" ORDER BY sessions DESC, relation, to_id, from_id"), args.List...)
			if err != nil {
				return err
			}
			var next []string
			for rows.Next() {
				var from, to, ft, tt, rel, plat string
				var sessions int64
				var used any
				var attrs json.RawMessage
				if err := rows.Scan(&from, &to, &ft, &tt, &rel, &sessions, &used, &attrs, &plat); err != nil {
					rows.Close()
					return err
				}
				id, typ := to, tt
				at := from
				if dir < 0 {
					id, typ, at = from, ft, to
				}
				if nodes[id] == nil {
					if len(nodes) >= graphLimit {
						nodes[at].More++
						continue
					}
					nodes[id] = &node{ID: id, Type: typ, Platform: plat, Depth: d * dir}
					var m map[string]any
					if json.Unmarshal(attrs, &m) == nil {
						nodes[id].Name, _ = m["name"].(string)
					}
					next, order = append(next, id), append(order, id)
				}
				edges[from+to+rel] = edge{from, to, rel, sessions, used, attrs}
			}
			rows.Close()
			if err := rows.Err(); err != nil {
				return err
			}
			front = next
		}
		return nil
	}
	if err := walk("from", "to", 1); err != nil {
		return nil, err
	}
	if way == "both" {
		if err := walk("to", "from", -1); err != nil {
			return nil, err
		}
	}
	rows, err := c.DB.Pool.Query(c, c.SQL(`SELECT o.id, o.kind, o.name, o.type, o.platform, o.identity_class, sp.score, sp.band, coalesce(sp.subject_type, ''), coalesce(r.sensitivity::text, '') FROM {object_index} o LEFT JOIN {resource} r ON r.id = o.id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = o.tenant_id AND sp.subject_id = o.id
		WHERE o.tenant_id = $1 AND o.id = ANY($2)`), c.Tenant.ID, order)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var n node
		var typ string
		if err := rows.Scan(&n.ID, &n.Kind, &n.Name, &n.Native, &n.Platform, &n.Class, &n.Score, &n.Band, &typ, &n.Sense); err != nil {
			return nil, err
		}
		o := nodes[n.ID]
		n.Type, n.Depth, n.More = o.Type, o.Depth, o.More
		if n.Type == "" {
			n.Type = typ
		}
		if n.Type == "" {
			if n.Type = catalog.TypeOf(n.Platform, n.Native); n.Type == "" {
				n.Type = n.Kind
			}
		}
		if n.Class == "human" {
			n.Type = "person"
		}
		*o = n
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	ns, es := make([]*node, 0, len(order)), make([]edge, 0, len(edges))
	for _, id := range order {
		if n := nodes[id]; n.Name == "" {
			n.Name = id
		}
		ns = append(ns, nodes[id])
	}
	for _, e := range edges {
		es = append(es, e)
	}
	return obj{"focus": f.id, "nodes": ns, "edges": es, "limited": len(nodes) >= graphLimit}, nil
}
