package api

import (
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// ── what changed between two reads ──────────────────────────────────────
//
// The reader writes one row per object that differs (object_change). For a
// person, three things are worked out here: what a change means for access
// (its effect), the single facts behind a change of the platform's raw answer,
// and which rows are one piece of work: the same change, by the same person,
// on the same day.

var (
	effects   = []string{"more", "less", "object", "care"}
	rightsSQL = "('role_assignment','entitlement','binding')"
	classes   = []string{"principal", "credential", "access_role", "directory_group", "role_assignment", "entitlement", "binding", "resource"}
	zoneName  = regexp.MustCompile(`^[A-Za-z0-9_+/-]{1,64}$`)
	list0     = func(v string) string {
		return "CASE WHEN jsonb_typeof(" + v + ") = 'array' THEN " + v + " ELSE '[]' END"
	}
	object0 = func(v string) string {
		return "CASE WHEN jsonb_typeof(" + v + ") = 'object' THEN " + v + " ELSE '{}' END"
	}
	inList  = func(v []string) string { return "('" + strings.Join(v, "','") + "')" }
	reaches = func(from, to string) string { // something in `to` that nothing in `from` covers
		return "EXISTS (SELECT 1 FROM jsonb_array_elements_text(" + list0(to) + ") n WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(" + list0(from) + ") h WHERE h.value = n.value OR h.value IN ('*', 'ALL') OR lower(n.value) LIKE lower(replace(replace(replace(h.value, '\\', '\\\\'), '_', '\\_'), '*', '%'))))"
	}
	wider = func(b, a string) string {
		return "CASE WHEN v.field IN " + inList(catalog.Opens) + " THEN " + a + " = 'true' WHEN v.field IN " + inList(catalog.Guards) + " THEN " + b + " = 'true' WHEN v.field IN " + inList(append([]string{"expires_at"}, catalog.Limits...)) + " THEN " + a + " IS NULL" +
			" WHEN v.field IN ('actions','target_resources') THEN " + reaches(b, a) + " WHEN v.field = 'scope' THEN NOT starts_with(" + a + " #>> '{}', " + b + " #>> '{}') WHEN v.field = 'status' THEN " + a + " = '\"active\"' ELSE false END"
	}
	// changeFrom gives each row its facts one by one (v.fields), their names
	// (v.names) and its effect (x.effect).
	changeFrom = `{object_change} o CROSS JOIN LATERAL (
			SELECT coalesce(jsonb_agg(jsonb_build_object('field', v.field, 'before', v.b, 'after', v.a) ORDER BY v.field), '[]') AS fields, coalesce(string_agg(v.field, ',' ORDER BY v.field), '') AS names,
				coalesce(bool_or(` + wider("v.b", "v.a") + `), false) AS more, coalesce(bool_or(` + wider("v.a", "v.b") + `), false) AS less
			FROM (SELECT v.field, nullif(v.b, 'null') AS b, nullif(v.a, 'null') AS a FROM (
				SELECT f->>'field' AS field, f->'before' AS b, f->'after' AS a FROM jsonb_array_elements(` + list0("o.fields") + `) f WHERE f->>'field' NOT IN ('raw_payload', 'content_hash')
				UNION ALL SELECT k.key, r.b->k.key, r.a->k.key FROM jsonb_array_elements(` + list0("o.fields") + `) f CROSS JOIN LATERAL (SELECT ` + object0("f->'before'") + ` AS b, ` + object0("f->'after'") + ` AS a) r CROSS JOIN LATERAL jsonb_object_keys(r.b || r.a) k(key)
					WHERE f->>'field' = 'raw_payload' AND r.b->k.key IS DISTINCT FROM r.a->k.key) v) v) v
		CROSS JOIN LATERAL (SELECT o.object_class = 'entitlement' AND EXISTS (SELECT 1 FROM {entitlement} e WHERE e.id = o.object_id AND e.effect = 'deny') AS no) d
		CROSS JOIN LATERAL (SELECT CASE WHEN o.object_class IN ` + rightsSQL + ` AND o.change_type <> 'modified' THEN CASE WHEN (o.change_type = 'created') <> d.no THEN 'more' ELSE 'less' END
			WHEN o.change_type <> 'modified' THEN 'object' WHEN v.more THEN CASE WHEN d.no THEN 'less' ELSE 'more' END WHEN v.less THEN CASE WHEN d.no THEN 'more' ELSE 'less' END ELSE 'care' END AS effect) x`
)

// what a list of changes is narrowed to
type changeFilter struct {
	search, object, run, on, zone string
	class, kind, effect, actor    []string
	days                          int
}

func changesAsked(p *web.Params, days int) (f changeFilter, err error) {
	f = changeFilter{search: p.Text("search"), object: p.Text("object_id"), run: p.Text("sync_run_id"), on: p.Text("on"), zone: p.Text("tz"), class: p.CSVOf("object_class", classes...), kind: p.CSVOf("change_type", "created", "modified", "deleted"), effect: p.CSVOf("effect", effects...), actor: p.CSV("actor"), days: p.Int("days", days, 3650)}
	if err = p.Err(); err != nil {
		return
	}
	if f.zone == "" {
		f.zone = "UTC"
	}
	if _, bad := time.LoadLocation(f.zone); bad != nil || !zoneName.MatchString(f.zone) || f.zone == "Local" {
		return f, web.Bad("tz is not a time zone")
	}
	if f.on != "" {
		if _, bad := time.Parse(time.DateOnly, f.on); bad != nil {
			return f, web.Bad("on must be a day like 2026-12-29")
		}
	}
	return
}

// echoes leaves out what only follows from another change of the same read: an
// identity counts as privileged because of the right it was given, and what it
// held goes when it goes. The change it follows from lists them.
const echoes = ` AND NOT (o.object_class = 'principal' AND o.change_type = 'modified' AND v.names = 'is_privileged' AND EXISTS (SELECT 1 FROM {object_change} z WHERE z.sync_run_id = o.sync_run_id AND z.principal_id = o.object_id AND z.object_class IN ('entitlement', 'role_assignment')))
	AND NOT (o.object_class <> 'principal' AND o.change_type = 'deleted' AND EXISTS (SELECT 1 FROM {object_change} z WHERE z.sync_run_id = o.sync_run_id AND z.object_id = o.principal_id AND z.object_class = 'principal' AND z.change_type = 'deleted'))`

func (f changeFilter) where(c *web.Ctx, s scope, args *store.Args) string {
	w := "o.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "o.platform", "o.connection_id") + searchVia(args, f.search, "{object_change}", "o.id", "display_name", "actor") + anyOf(args, "o.object_class", f.class) + anyOf(args, "o.change_type", f.kind) + anyOf(args, "o.actor", f.actor) + anyOf(args, "x.effect", f.effect)
	if f.object != "" {
		id := args.Add(f.object)
		w += " AND (o.object_id = " + id + " OR o.principal_id = " + id + ")"
	}
	if f.run != "" {
		w += " AND o.sync_run_id = " + args.Add(f.run)
	}
	switch {
	case f.on != "":
		day, zone := args.Add(f.on), args.Add(f.zone)
		w += " AND o.detected_at >= " + day + "::text::timestamp AT TIME ZONE " + zone + "::text AND o.detected_at < (" + day + "::text::timestamp + interval '1 day') AT TIME ZONE " + zone + "::text"
	case f.days > 0: // whole days: today and the ones before it
		zone := args.Add(f.zone)
		w += " AND o.detected_at >= (date_trunc('day', now() AT TIME ZONE " + zone + "::text) - make_interval(days => " + args.Add(f.days-1) + ")) AT TIME ZONE " + zone + "::text"
	}
	return w
}

// changes lists every row by itself, for one record or one read.
func (a *API) changes(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg := p.Page()
	f, err := changesAsked(p, 0)
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	return list(c, pg, "o.id", `o.id, o.platform, o.connection_id, pc.display_name AS connection_name, o.object_class, o.object_id, o.principal_id, p.display_name AS principal_name, `+rightName+` AS display_name, o.change_type, x.effect, v.fields, o.actor, o.detected_at, o.sync_run_id,
		(SELECT i.type FROM {object_index} i WHERE i.id = o.object_id LIMIT 1) AS type`,
		changeFrom+" JOIN {platform_connection} pc ON pc.id = o.connection_id LEFT JOIN {principal} p ON p.id = o.principal_id WHERE "+f.where(c, s, args), "o.detected_at DESC, o.id DESC", args)
}

// rightName is what a changed object is called. A role given to somebody is
// written down under the platform's number of the role.
const rightName = `coalesce(CASE WHEN o.object_class = 'role_assignment' THEN (SELECT r.display_name FROM {role_assignment} g JOIN {access_role} r ON r.id = g.role_id WHERE g.id = o.object_id) END, nullif(o.display_name, ''))`

// changeDays is the picture over the list: for each day how many changes of
// each effect there were, and who made them.
func (a *API) changeDays(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	f, err := changesAsked(p, 30)
	if err != nil {
		return nil, err
	}
	f.days = max(1, min(f.days, 366))
	args := &store.Args{}
	w := f.where(c, s, args) + echoes
	zone, days := args.Add(f.zone), args.Add(f.days)
	return a.sum(c, `WITH o AS MATERIALIZED (SELECT (o.detected_at AT TIME ZONE `+zone+`::text)::date AS day, x.effect, o.actor FROM `+changeFrom+` WHERE `+w+`)
		SELECT (SELECT json_agg(json_build_object('date', to_char(d, 'YYYY-MM-DD'), 'more', n.more, 'less', n.less, 'object', n.object, 'care', n.care) ORDER BY d) FROM generate_series((now() AT TIME ZONE `+zone+`::text)::date - (`+days+`::int - 1), (now() AT TIME ZONE `+zone+`::text)::date, interval '1 day') d
				LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE o.effect = 'more') AS more, count(*) FILTER (WHERE o.effect = 'less') AS less, count(*) FILTER (WHERE o.effect = 'object') AS object, count(*) FILTER (WHERE o.effect = 'care') AS care FROM o WHERE o.day = d::date) n ON true) AS days,
			(SELECT json_build_object('total', count(*), 'more', count(*) FILTER (WHERE o.effect = 'more'), 'less', count(*) FILTER (WHERE o.effect = 'less'), 'object', count(*) FILTER (WHERE o.effect = 'object'), 'care', count(*) FILTER (WHERE o.effect = 'care')) FROM o) AS counts,
			(SELECT coalesce(json_agg(json_build_object('name', q.actor, 'n', q.n) ORDER BY q.n DESC, q.actor), '[]') FROM (SELECT o.actor, count(*) AS n FROM o WHERE o.actor IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 50) q) AS actors`, args)
}

// one piece of work: the same facts of the same kind of object, changed by the
// same person on the same day. Rights belong together when it is the same right.
func setKey(zone string) string {
	return "(o.detected_at AT TIME ZONE " + zone + "::text)::date, x.effect, o.object_class, o.change_type, v.names, coalesce(o.actor, ''), CASE WHEN o.object_class IN ('entitlement','role_assignment') THEN o.display_name WHEN o.object_class = 'binding' THEN o.id::text ELSE '' END"
}

// member is one object of a set, with what is needed to name and open it.
const member = `json_build_object('id', o.id, 'object_id', o.object_id, 'principal_id', o.principal_id, 'name', CASE WHEN o.object_class IN ('entitlement','role_assignment','binding') THEN coalesce(p.display_name, (SELECT coalesce(r.display_name, g.display_name) FROM {object_change} z LEFT JOIN {entitlement} e ON e.id = z.object_id LEFT JOIN {access_role} r ON r.id = e.role_id LEFT JOIN {role_assignment} m ON m.id = z.object_id LEFT JOIN {directory_group} g ON g.id = m.assignee_id WHERE z.id = o.id)) ELSE coalesce(nullif(o.display_name, ''), p.display_name) END,
	'right', CASE WHEN o.object_class IN ('entitlement','role_assignment') THEN ` + rightName + ` END, 'platform', o.platform, 'connection_name', pc.display_name, 'owner_team', p.owner_team, 'fields', v.fields,
	'type', coalesce((SELECT i.type FROM {object_index} i WHERE i.id = CASE WHEN o.object_class IN ('entitlement','role_assignment','binding') THEN o.principal_id ELSE o.object_id END LIMIT 1), p.principal_type), 'person', coalesce(p.identity_class = 'human', false), 'detected_at', o.detected_at)`

var setCols = `t.id, t.at, t.effect, t.object_class, t.change_type, t.actor, t.n, t.platforms,
		(SELECT coalesce(json_agg(` + member + ` ORDER BY o.id DESC), '[]') FROM ` + changeFrom + ` JOIN {platform_connection} pc ON pc.id = o.connection_id LEFT JOIN {principal} p ON p.id = o.principal_id WHERE o.id = ANY(t.first)) AS items`

func setsFrom(where, zone string) string {
	return "(SELECT max(o.id) AS id, max(o.detected_at) AS at, x.effect, o.object_class, o.change_type, max(o.actor) AS actor, count(*) AS n, array_agg(DISTINCT o.platform) AS platforms, (array_agg(o.id ORDER BY o.id DESC))[1:3] AS first FROM " + changeFrom + " WHERE " + where + " GROUP BY " + setKey(zone) + ") t"
}

// latestSets is the last few pieces of work, for the home page.
func latestSets(where string, args *store.Args, n int) string {
	return "SELECT " + setCols + " FROM (SELECT * FROM " + setsFrom(where, args.Add("UTC")) + " ORDER BY t.at DESC, t.id DESC LIMIT " + strconv.Itoa(n) + ") t ORDER BY t.at DESC, t.id DESC"
}

func (a *API) changeSets(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg := p.Page()
	f, err := changesAsked(p, 30)
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := f.where(c, s, args) + echoes
	return list(c, pg, "", setCols, setsFrom(w, args.Add(f.zone)), "t.at DESC, t.id DESC", args)
}

// membersUpTo is how many objects of one set are listed with it.
const membersUpTo = 200

// changeSet is one piece of work with what it touched, what it means and what
// followed from it.
func (a *API) changeSet(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	f, err := changesAsked(p, 0)
	if err != nil {
		return nil, err
	}
	id, bad := strconv.ParseInt(c.R.PathValue("id"), 10, 64)
	if bad != nil {
		return nil, web.Missing("CHANGE_NOT_FOUND", "This change is not kept any more")
	}
	args := &store.Args{}
	mine := "o.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "o.platform", "o.connection_id")
	it, zone := args.Add(id), args.Add(f.zone)
	raw, err := c.One(`WITH one AS (SELECT concat_ws('|', `+setKey(zone)+`) AS key, o.detected_at FROM `+changeFrom+` WHERE `+mine+` AND o.id = `+it+`),
		o AS MATERIALIZED (SELECT o.id, x.effect, o.object_class, o.change_type, o.object_id, o.principal_id, o.connection_id, o.platform, o.actor, o.detected_at, `+member+` AS item
			FROM `+changeFrom+` JOIN {platform_connection} pc ON pc.id = o.connection_id LEFT JOIN {principal} p ON p.id = o.principal_id
			WHERE `+mine+` AND o.detected_at BETWEEN (SELECT detected_at FROM one) - interval '1 day' AND (SELECT detected_at FROM one) + interval '1 day' AND concat_ws('|', `+setKey(zone)+`) = (SELECT key FROM one)),
		f AS (SELECT * FROM o ORDER BY id DESC LIMIT 1)
		SELECT f.id, f.effect, f.object_class, f.change_type, f.object_id, f.principal_id, f.connection_id, f.platform, f.actor, f.detected_at AS at, (SELECT count(*) FROM o) AS n, (SELECT json_agg(q.item ORDER BY q.id DESC) FROM (SELECT * FROM o ORDER BY id DESC LIMIT `+strconv.Itoa(membersUpTo)+`) q) AS items,
			(SELECT max(r.finished_at) FROM {sync_run} r WHERE r.connection_id = f.connection_id AND r.status = 'complete' AND r.started_at < f.detected_at) AS seen_before,
			(SELECT json_build_object('role', r.display_name, 'role_id', r.id, 'source', e.source_type, 'actions', e.actions, 'targets', e.target_resources, 'conditions', e.conditions, 'admin', e.is_admin_grant, 'deny', e.effect = 'deny') FROM {entitlement} e LEFT JOIN {access_role} r ON r.id = e.role_id WHERE f.object_class = 'entitlement' AND e.id = f.object_id) AS rule,
			(SELECT json_build_object('role', r.display_name, 'role_id', r.id, 'admin', r.is_admin, 'scope', coalesce(g.scope, r.scope), 'eligible', g.is_eligible_only, 'group', d.display_name, 'actions', (SELECT coalesce(array_agg(DISTINCT z.a), '{}') FROM (SELECT unnest(e.actions) AS a FROM {entitlement} e WHERE e.role_id = r.id AND e.deleted_at IS NULL LIMIT 40) z))
				FROM {role_assignment} g JOIN {access_role} r ON r.id = g.role_id LEFT JOIN {directory_group} d ON d.id = g.assignee_id WHERE f.object_class = 'role_assignment' AND g.id = f.object_id) AS given,
			(SELECT json_build_object('kind', b.binding_type, 'workload', b.workload_ref, 'issuer', b.issuer_uri, 'subject', b.subject_claim, 'network', b.bound_network_cidr, 'trust', b.trust_condition) FROM {binding} b WHERE f.object_class = 'binding' AND b.id = f.object_id) AS bound,
			(SELECT json_build_object('public', r.is_public, 'sensitivity', r.sensitivity, 'owner_team', r.owner_team) FROM {resource} r WHERE f.object_class = 'resource' AND r.id = f.object_id) AS resource
		FROM f`, args.List...)
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, web.Missing("CHANGE_NOT_FOUND", "This change is not kept any more")
	}
	out := obj{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	out["after"] = nil
	if n, _ := out["n"].(float64); n != 1 {
		return out, nil
	}
	return out, a.followed(c, out)
}

// followed adds what came of a change of a single object: the score of the day
// before and of the day itself, the findings of that day, and the fix the
// change was part of.
func (a *API) followed(c *web.Ctx, out obj) error {
	subject := text(out["principal_id"])
	if out["object_class"] == "principal" || subject == "" {
		subject = text(out["object_id"])
	}
	native := "" // a workload is named by its number where an identity trusts it
	if err := c.DB.Pool.QueryRow(c, c.SQL("SELECT coalesce((SELECT native_id FROM {object_index} WHERE id = $1 LIMIT 1), '')"), subject).Scan(&native); err != nil {
		return err
	}
	raw, err := c.One(`SELECT
			(SELECT coalesce(json_agg(q.item ORDER BY q.id), '[]') FROM (SELECT o.id, json_build_object('id', o.id, 'object_class', o.object_class, 'change_type', o.change_type, 'effect', x.effect, 'name', `+rightName+`, 'holder', CASE WHEN o.principal_id <> $2 THEN p.display_name END, 'fields', v.fields) AS item
				FROM `+changeFrom+` LEFT JOIN {principal} p ON p.id = o.principal_id WHERE o.tenant_id = $1 AND o.sync_run_id = (SELECT z.sync_run_id FROM {object_change} z WHERE z.id = $4) AND (o.principal_id = $2 OR o.object_id = $2 OR o.object_class = 'binding' AND o.display_name = $5 AND $5 <> '') AND o.id <> $4 ORDER BY o.id LIMIT 12) q) AS with,
			(SELECT p.score FROM {ispm_subject_posture_daily} p WHERE p.tenant_id = $1 AND p.subject_id = $2 AND p.snapshot_date < x.at::date AND p.snapshot_date >= x.at::date - 7 ORDER BY p.snapshot_date DESC LIMIT 1) AS score_before,
			(SELECT p.score FROM {ispm_subject_posture_daily} p WHERE p.tenant_id = $1 AND p.subject_id = $2 AND p.snapshot_date >= x.at::date AND p.snapshot_date <= x.at::date + 1 ORDER BY p.snapshot_date LIMIT 1) AS score_after,
			(SELECT coalesce(json_agg(q), '[]') FROM (SELECT f.finding_id AS id, f.rule_name AS name, f.severity, f.status FROM {ispm_nhi_findings} f WHERE f.tenant_id = $1 AND f.subject_id = $2 AND f.first_seen >= x.at AND f.first_seen < x.at + interval '1 day' ORDER BY f.risk_score DESC, f.finding_id LIMIT 6) q) AS opened,
			(SELECT coalesce(json_agg(q), '[]') FROM (SELECT f.finding_id AS id, f.rule_name AS name, f.severity, f.status FROM {ispm_nhi_findings} f WHERE f.tenant_id = $1 AND f.subject_id = $2 AND f.status = 'resolved' AND f.resolved_at >= x.at AND f.resolved_at < x.at + interval '1 day' ORDER BY f.risk_score DESC, f.finding_id LIMIT 6) q) AS closed,
			(SELECT json_build_object('id', r.plan_id, 'number', r.number, 'title', r.title, 'status', r.status) FROM {remediation_plans} r WHERE r.tenant_id = $1 AND r.subject_id = $2 AND r.applied_at <= x.at AND r.applied_at > x.at - interval '7 days' AND r.status IN ('applied','verified','not_fixed') ORDER BY r.applied_at DESC LIMIT 1) AS plan,
			(SELECT p.score FROM {ispm_subject_posture} p WHERE p.tenant_id = $1 AND p.subject_id = $2) AS score_now,
			(SELECT i.deleted_at IS NULL FROM {object_index} i WHERE i.id = $2 LIMIT 1) AS there
		FROM (SELECT $3::text::timestamptz AS at) x`, c.Tenant.ID, subject, text(out["at"]), int64(out["id"].(float64)), native)
	if err != nil {
		return err
	}
	out["after"], out["subject_id"] = json.RawMessage(raw), subject
	return nil
}
