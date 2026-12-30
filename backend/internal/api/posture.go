package api

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

var windows = map[string]struct {
	days   int
	column string
	finest bool // one point per scan instead of one per day
}{"24h": {1, "score_change_1d", true}, "3d": {3, "score_change_3d", true}, "7d": {7, "score_change_7d", true}, "30d": {30, "score_change_30d", false}, "60d": {60, "score_change_60d", false}, "90d": {90, "score_change_90d", false}}

// current is the summary of what a person looks at. The engine keeps one for
// everything and one per platform; any other choice is worked out now.
func (a *API) current(c *web.Ctx, s scope) (obj, error) {
	v, err := a.keep(c, []any{"posture", s.key()}, func(c *web.Ctx) (any, error) { return a.currentNow(c, s) })
	if raw, ok := v.(json.RawMessage); ok && err == nil {
		out := obj{}
		return out, json.Unmarshal(raw, &out)
	}
	out, _ := v.(obj)
	return out, err
}

func (a *API) currentNow(c *web.Ctx, s scope) (obj, error) {
	platform, simple := "all", len(s.Connections)+len(s.picked.connections) == 0
	switch both := append(append([]string{}, s.Platforms...), s.picked.platforms...); {
	case len(both) == 1:
		platform = both[0]
	case len(both) > 1:
		simple = false
	}
	if simple {
		raw, err := c.One(`SELECT fleet_score AS score, fleet_grade AS grade, fleet_band AS band, subjects_scored AS subjects, json_build_object('healthy', band_healthy, 'fair', band_fair, 'poor', band_poor, 'critical', band_critical) AS bands,
				total_findings, json_build_object('critical', critical_count, 'high', high_count, 'medium', medium_count, 'low', low_count) AS open, new_last_7d, resolved_last_7d, pillar_summary AS pillars, by_category AS categories, by_connection AS connections,
				by_principal_type AS native_types, by_subject_type AS by_type, top_failing_rules AS rules, compliance_scores AS frameworks, weakest_subjects AS weakest, subjects_with AS "with", quick_wins AS wins, computed_at
			FROM {ispm_nhi_dashboard_cache} WHERE tenant_id = $1 AND platform = $2 ORDER BY snapshot_date DESC LIMIT 1`, c.Tenant.ID, platform)
		if err != nil || raw == nil {
			return obj{"score": nil, "subjects": 0, "bands": obj{"healthy": 0, "fair": 0, "poor": 0, "critical": 0}, "total_findings": 0, "open": obj{"critical": 0, "high": 0, "medium": 0, "low": 0}, "new_last_7d": 0, "resolved_last_7d": 0,
				"pillars": []any{}, "categories": []any{}, "connections": []any{}, "native_types": []any{}, "by_type": obj{}, "rules": []any{}, "frameworks": []any{}, "weakest": []any{}, "with": obj{}, "wins": []any{}, "computed_at": nil}, err
		}
		out := obj{}
		return out, json.Unmarshal(raw, &out)
	}
	args := &store.Args{}
	w := "tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "platform", "id")
	var conns []string
	if err := c.DB.Pool.QueryRow(c, c.SQL("SELECT coalesce(array_agg(id), '{}') FROM {platform_connection} WHERE "+w), args.List...).Scan(&conns); err != nil {
		return nil, err
	}
	out, err := engine.Overview(c, c.DB, c.Tenant, conns, time.Now())
	if err != nil {
		return nil, err
	}
	out["bands"] = obj{"healthy": out["healthy"], "fair": out["fair"], "poor": out["poor"], "critical": out["critical"]}
	open := obj{"critical": 0, "high": 0, "medium": 0, "low": 0}
	if m, ok := out["open"].(map[string]int); ok {
		for k, v := range m {
			open[k] = v
		}
	}
	out["open"] = open
	for _, k := range []string{"healthy", "fair", "poor", "critical", "category_scores"} {
		delete(out, k)
	}
	return out, nil
}

// trend is the average score over the window, for exactly what is looked at.
func (a *API) trend(c *web.Ctx, s scope, window string) (json.RawMessage, error) {
	v := windows[window]
	args := &store.Args{}
	t, d := args.Add(c.Tenant.ID), args.Add(v.days)
	if s.empty() || len(s.Platforms)+len(s.picked.platforms) == 1 && len(s.Connections)+len(s.picked.connections) == 0 {
		platform := "all"
		for _, p := range slices.Concat(s.Platforms, s.picked.platforms) {
			platform = p
		}
		pick := "captured_at"
		if !v.finest {
			pick = "captured_at::date"
		}
		return c.List(`SELECT DISTINCT ON (`+pick+`) `+pick+` AS at, fleet_score AS score, open_findings, subjects_scored AS subjects, band_healthy AS healthy, band_fair AS fair, band_poor AS poor, band_critical AS critical
			FROM {ispm_posture_snapshots} WHERE tenant_id = `+t+` AND platform = `+args.Add(platform)+` AND captured_at > now() - make_interval(days => `+d+`) - interval '1 hour' AND subjects_scored > 0 ORDER BY 1, captured_at DESC`, args.List...)
	}
	from, at := "{ispm_subject_posture_daily}", "x.snapshot_date"
	if v.finest {
		from, at = "{ispm_subject_posture_hourly}", "x.captured_at"
	}
	return c.List(`SELECT `+at+` AS at, round(avg(x.score), 1) AS score, sum(x.checks_failed)::int AS open_findings, count(*) AS subjects, count(*) FILTER (WHERE x.band = 'healthy') AS healthy, count(*) FILTER (WHERE x.band = 'fair') AS fair,
			count(*) FILTER (WHERE x.band = 'poor') AS poor, count(*) FILTER (WHERE x.band = 'critical') AS critical
		FROM `+from+` x JOIN {ispm_subject_posture} p ON p.tenant_id = x.tenant_id AND p.subject_type = x.subject_type AND p.subject_id = x.subject_id
		WHERE x.tenant_id = `+t+` AND `+at+` > now() - make_interval(days => `+d+`) - interval '1 hour'`+s.where(args, "p.platform", "p.connection_id")+` GROUP BY 1 ORDER BY 1`, args.List...)
}

const connectionsShown = 50

func (a *API) posture(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	window := p.Enum("window", "30d", "24h", "3d", "7d", "60d", "90d")
	if err := p.Err(); err != nil {
		return nil, err
	}
	parts := map[string]answer{"trend": soon(func() (any, error) { return a.trend(c, s, window) })}
	ask := func(key string, many bool, sql string, args ...any) {
		parts[key] = soon(func() (any, error) {
			if many {
				return c.List(sql, args...)
			}
			return c.One(sql, args...)
		})
	}
	col := windows[window].column
	for key, side := range map[string]string{"fell": "< 0 ORDER BY " + col, "rose": "> 0 ORDER BY " + col + " DESC"} {
		args := &store.Args{}
		w := "tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "platform", "connection_id")
		ask(key, true, "SELECT subject_id AS id, display_name AS name, platform, principal_type AS type, subject_type, score, band, "+col+" AS change, drop_reasons AS reasons FROM {ispm_subject_posture} WHERE "+w+" AND "+col+" "+side+", display_name LIMIT 8", args.List...)
	}
	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	d := args.Add(windows[window].days)
	flow := func(col string) string {
		return `(SELECT ` + col + `::date AS date, count(*) AS n FROM {ispm_nhi_findings} f WHERE f.tenant_id = ` + t + s.where(args, "f.platform", "f.connection_id") + ` AND ` + col + ` >= current_date - (` + d + `::int - 1) GROUP BY 1)`
	}
	ask("flow", true, `SELECT d::date AS date, coalesce(a.n, 0) AS found, coalesce(b.n, 0) AS fixed FROM generate_series(current_date - (`+d+`::int - 1), current_date, interval '1 day') d
		LEFT JOIN `+flow("f.first_seen")+` a ON a.date = d::date LEFT JOIN `+flow("f.resolved_at")+` b ON b.date = d::date ORDER BY 1`, args.List...)
	where := &store.Args{}
	ask("areas", true, `SELECT g.pillar_code AS pillar, count(*) FILTER (WHERE f.severity = 'critical') AS critical, count(*) FILTER (WHERE f.severity = 'high') AS high, count(*) FILTER (WHERE f.severity = 'medium') AS medium, count(*) FILTER (WHERE f.severity = 'low') AS low
		FROM {ispm_nhi_findings} f JOIN {ispm_categories} g ON g.category_code = f.rule_category WHERE f.tenant_id = `+where.Add(c.Tenant.ID)+s.where(where, "f.platform", "f.connection_id")+` AND f.status = 'open' GROUP BY 1`, where.List...)
	ask("last_scan", false, `SELECT scan_id, started_at, status, subjects_scanned, rules_evaluated, new_findings, resolved_findings, connections_failed, duration_seconds, requested_by FROM {ispm_scan_history} WHERE tenant_id = $1 AND platform = 'all' ORDER BY started_at DESC`, c.Tenant.ID)
	out, err := a.current(c, s)
	if err != nil {
		return nil, err
	}
	// The table on the page holds the weakest; all of them are on the page of the integrations.
	if all, ok := out["connections"].([]any); ok && len(all) > connectionsShown {
		out["connections"], out["more_connections"] = all[:connectionsShown], len(all)-connectionsShown
	}
	for key, f := range parts {
		if out[key], err = f(); err != nil {
			return nil, err
		}
	}
	out["window"] = window
	return out, nil
}

func (a *API) subjects(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q := p.Page(), p.Text("search")
	bands, types, teams, rule := p.CSVOf("band", "healthy", "fair", "poor", "critical"), p.CSV("subject_type"), p.CSV("owner_team"), p.Text("rule_id")
	native, pillars := p.CSV("type"), p.CSV("pillar")
	privileged, owned, dropped := p.Bool("is_privileged"), p.Bool("has_owner"), p.Bool("dropped")
	by, dir := p.Enum("sort_by", "score", "display_name", "checks_failed", "change", "last_active_at"), p.Enum("sort_order", "asc", "desc")
	window := p.Enum("window", "30d", "24h", "3d", "7d", "60d", "90d")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "p.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "p.platform", "p.connection_id") + search(args, q, "p.display_name", "p.native_id", "p.owner_team") + anyOf(args, "p.band", bands) + anyOf(args, "p.subject_type", types) +
		anyOf(args, "p.principal_type", native) + anyOf(args, "p.owner_team", teams) + isBool(args, "p.is_privileged", privileged) + isBool(args, "(p.owner_team IS NOT NULL)", owned) + isBool(args, "p.drop_alert", dropped)
	if rule != "" {
		w += " AND EXISTS (SELECT 1 FROM {ispm_subject_checks} k WHERE k.tenant_id = p.tenant_id AND k.subject_type = p.subject_type AND k.subject_id = p.subject_id AND k.status = 'fail' AND k.rule_id = " + args.Add(rule) + ")"
	}
	if len(pillars) > 0 {
		w += " AND EXISTS (SELECT 1 FROM unnest(" + args.Add(pillars) + "::text[]) x WHERE (p.pillar_scores->x->>'failed')::int > 0)"
	}
	col := windows[window].column
	sort := map[string]string{"score": "p.score " + dir, "display_name": "lower(p.display_name) " + dir, "checks_failed": "p.checks_failed " + dir, "change": "p." + col + " " + dir + " NULLS LAST", "last_active_at": "p.last_active_at " + dir + " NULLS LAST"}[by]
	return list(c, pg, "p.subject_id", `p.subject_id AS id, p.subject_type, p.display_name, p.platform, p.connection_id, p.scope_name AS connection_name, p.principal_type AS type, p.owner_team, p.environment, p.is_privileged, p.is_enabled, p.last_active_at, p.expires_at, p.linked_count,
		p.score, p.band, p.grade, p.checks_evaluated, p.checks_failed, p.failed_critical, p.failed_high, p.failed_medium, p.failed_low, p.weakest_pillar, p.pillar_scores, p.why_this_score, p.`+col+` AS change, p.drop_alert, p.open_alerts`,
		"{ispm_subject_posture} p WHERE "+w, sort+", p.subject_id", args)
}

// ── checks ──────────────────────────────────────────────────────────────

func (a *API) checks(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q := p.Page(), p.Text("search")
	pillar, category, severity, state, framework := p.CSV("pillar"), p.CSV("category"), p.CSVOf("severity", "critical", "high", "medium", "low"), p.Enum("state", "", "failing", "passing", "off", "no_data"), p.CSV("framework")
	order := "x.enabled DESC, (x.failed > 0) DESC, array_position(ARRAY['critical','high','medium','low'], x.severity::text), x.failed DESC, x.rule_id"
	if p.Enum("sort_by", "severity", "severity", "failed") == "failed" {
		order = "x.enabled DESC, x.failed DESC, x.rule_id"
	}
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	inner := "k.tenant_id = " + t + s.where(args, "k.platform", "k.connection_id")
	w := "TRUE" + search(args, q, "x.rule_name", "x.rule_id", "x.check_title") + anyOf(args, "x.pillar", pillar) + anyOf(args, "x.category_code", category) + anyOf(args, "x.severity", severity)
	switch state {
	case "failing":
		w += " AND x.enabled AND x.failed > 0"
	case "passing":
		w += " AND x.enabled AND x.failed = 0 AND x.evaluated > 0"
	case "no_data":
		w += " AND x.enabled AND x.evaluated = 0"
	case "off":
		w += " AND NOT x.enabled"
	}
	if len(framework) > 0 {
		w += " AND EXISTS (SELECT 1 FROM unnest(x.compliance_tags) g, unnest(" + args.Add(framework) + "::text[]) y WHERE starts_with(g, y))"
	}
	// only checks of platforms that are connected
	from := `(SELECT w.rule_id, w.rule_name, w.check_title, w.severity, w.enabled, w.category_code, cat.category_name, cat.pillar_code AS pillar, w.platforms[1] AS platform, w.fix_label AS fix, w.compliance_tags,
			coalesce(k.failed, 0) AS failed, coalesce(k.accepted, 0) AS accepted, coalesce(k.evaluated, 0) AS evaluated, coalesce(k.no_data, 0) AS no_data, k.since
		FROM {ispm_rule_weights} w JOIN {ispm_categories} cat USING (category_code)
		LEFT JOIN (SELECT k.rule_id, count(*) FILTER (WHERE status = 'fail') AS failed, count(*) FILTER (WHERE status = 'accepted') AS accepted, count(*) FILTER (WHERE status <> 'no_data') AS evaluated, count(*) FILTER (WHERE status = 'no_data') AS no_data,
				min(failing_since) FILTER (WHERE status = 'fail') AS since FROM {ispm_subject_checks} k WHERE ` + inner + ` AND k.inherited_key = '' GROUP BY 1) k ON k.rule_id = w.rule_id
		WHERE w.platforms[1] IN (SELECT n.platform FROM {platform_connection} n WHERE n.tenant_id = ` + t + ` AND n.deleted_at IS NULL` + s.where(args, "n.platform", "n.id") + `)) x WHERE ` + w
	out := listSoon(c, pg, "", "x.*", from, order, args)
	args = &store.Args{}
	t = args.Add(c.Tenant.ID)
	return a.counted(c, out, `SELECT count(*) AS all, count(*) FILTER (WHERE enabled AND failed > 0) AS failing, count(*) FILTER (WHERE enabled AND failed = 0 AND evaluated > 0) AS passing, count(*) FILTER (WHERE enabled AND evaluated = 0) AS no_data, count(*) FILTER (WHERE NOT enabled) AS off
		FROM (SELECT w.enabled, coalesce(k.failed, 0) AS failed, coalesce(k.evaluated, 0) AS evaluated FROM {ispm_rule_weights} w
			LEFT JOIN (SELECT rule_id, count(*) FILTER (WHERE status = 'fail') AS failed, count(*) FILTER (WHERE status <> 'no_data') AS evaluated FROM {ispm_subject_checks} k WHERE k.tenant_id = `+t+s.where(args, "k.platform", "k.connection_id")+` AND k.inherited_key = '' GROUP BY 1) k USING (rule_id)
			WHERE w.platforms[1] IN (SELECT n.platform FROM {platform_connection} n WHERE n.tenant_id = `+t+` AND n.deleted_at IS NULL`+s.where(args, "n.platform", "n.id")+`)) x`, args)
}

func (a *API) check(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id := c.R.PathValue("id")
	raw, err := c.One(`SELECT w.rule_id, w.rule_name, w.check_title, w.severity, w.enabled, w.category_code, cat.category_name, cat.pillar_code AS pillar, w.platforms[1] AS platform, w.description, w.fix_label AS fix, w.compliance_tags, w.penalty_points, w.subject_types, w.updated_by,
			g.description AS risk, g.risk_level, g.steps,
			(SELECT json_build_object('failed', count(*) FILTER (WHERE status = 'fail'), 'accepted', count(*) FILTER (WHERE status = 'accepted'), 'passed', count(*) FILTER (WHERE status = 'pass'), 'no_data', count(*) FILTER (WHERE status = 'no_data'))
				FROM {ispm_subject_checks} k WHERE k.tenant_id = $1 AND k.rule_id = w.rule_id AND k.inherited_key = '') AS counts,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT f.finding_id AS id, f.subject_id, f.subject_type, f.subject_name, f.principal_type AS type, f.status, f.evidence->>'detail' AS detail, f.first_seen, f.affected_count, f.assigned_to, f.risk_score, n.display_name AS connection_name, sp.owner_team, sp.score, sp.band
				FROM {ispm_nhi_findings} f LEFT JOIN {platform_connection} n ON n.id = f.connection_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = f.tenant_id AND sp.subject_id = f.subject_id
				WHERE f.tenant_id = $1 AND f.rule_id = w.rule_id AND f.status <> 'resolved' ORDER BY f.status = 'open' DESC, f.risk_score DESC, f.first_seen LIMIT 25) x) AS findings
		FROM {ispm_rule_weights} w JOIN {ispm_categories} cat USING (category_code) LEFT JOIN {remediation_guides} g ON g.rule_id = w.rule_id WHERE w.rule_id = $2`, c.Tenant.ID, id)
	if err == nil && raw == nil {
		return nil, web.Missing("CHECK_NOT_FOUND", "There is no guardrail %s", id)
	}
	return raw, err
}

func (a *API) changeCheck(c *web.Ctx) (any, error) {
	var in struct {
		Enabled *bool  `json:"enabled"`
		Reason  string `json:"reason"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	rule := catalog.RuleByID(c.R.PathValue("id"))
	if rule == nil {
		return nil, web.Missing("CHECK_NOT_FOUND", "There is no such guardrail here. Guardrails of your own scanner are switched on and off there")
	}
	if in.Enabled == nil {
		return nil, web.Bad("enabled is needed")
	}
	if !*in.Enabled && strings.TrimSpace(in.Reason) == "" {
		return nil, web.Bad("Say why this guardrail is switched off")
	}
	err := change(c, map[bool]string{true: "check.switched_on", false: "check.switched_off"}[*in.Enabled], "check", rule.ID, rule.Name, obj{"reason": in.Reason}, func(tx pgx.Tx) error {
		_, err := tx.Exec(c, c.SQL("UPDATE {ispm_rule_weights} SET enabled = $2, updated_by = $3, updated_at = now() WHERE rule_id = $1"), rule.ID, *in.Enabled, c.User.Email)
		return err
	})
	if err == nil {
		a.rescore(c)
	}
	return obj{"rule_id": rule.ID, "enabled": *in.Enabled}, err
}

// ── findings ────────────────────────────────────────────────────────────

var findingCols = `f.finding_id AS id, f.rule_id, f.rule_name, f.rule_category AS category, f.severity, f.platform, f.connection_id, n.display_name AS connection_name, f.subject_id, f.subject_type, f.subject_name, f.principal_type AS type, f.affected_count, f.evidence->>'detail' AS detail, coalesce((SELECT w.fix_label FROM {ispm_rule_weights} w WHERE w.rule_id = f.rule_id), split_part(f.remediation, chr(10), 1)) AS fix,
	f.status, f.first_seen, f.last_seen, f.resolved_at, f.assigned_to, f.accepted_reason, f.suppressed_until, f.risk_score, sp.owner_team, sp.score, sp.band, f.status = 'open' AND ` + quickSQL + ` AS one_click,
	(SELECT json_build_object('id', p.plan_id, 'number', p.number, 'status', p.status) FROM {remediation_plans} p WHERE p.finding_ids @> ARRAY[f.finding_id::text] AND (p.status NOT IN ('cancelled','rejected','verified','undone') OR p.status = 'verified' AND f.status = 'resolved') ORDER BY p.created_at DESC LIMIT 1) AS plan`

// findingsAsked turns the filters of the address into a condition on the
// findings f and the posture sp of the thing they are about.
func (a *API) findingsAsked(c *web.Ctx, p *web.Params, sorts ...string) (s scope, where func(*store.Args) string, by, dir string, err error) {
	if s, err = a.scope(c, p); err != nil {
		return
	}
	q := p.Text("search")
	status, severity, category, rule := p.CSVOf("status", "open", "accepted", "suppressed", "resolved"), p.CSVOf("severity", "critical", "high", "medium", "low"), p.CSV("category"), p.CSV("rule_id")
	subject, assigned, teams, types := p.Text("subject_id"), p.Text("assigned_to"), p.CSV("owner_team"), p.CSV("subject_type")
	planned, pillar, quick, cause := p.Bool("has_plan"), p.CSV("pillar"), p.Bool("one_click"), p.Text("cause")
	by, dir = p.Enum("sort_by", sorts...), p.Enum("sort_order", "desc", "asc")
	if err = p.Err(); err != nil {
		return
	}
	if status == nil {
		status = []string{"open"}
	}
	if assigned == "me" {
		assigned = c.User.Email
	}
	where = func(args *store.Args) string {
		w := "f.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "f.platform", "f.connection_id") + search(args, q, "f.subject_name", "f.rule_name", "f.rule_id", "f.native_id") + anyOf(args, "f.status", status) + anyOf(args, "f.severity", severity) +
			anyOf(args, "f.rule_category", category) + anyOf(args, "(SELECT g.pillar_code FROM {ispm_categories} g WHERE g.category_code = f.rule_category)", pillar) + anyOf(args, "f.rule_id", rule) + anyOf(args, "sp.owner_team", teams) + anyOf(args, "f.subject_type", types)
		if subject != "" {
			w += " AND f.subject_id = " + args.Add(subject)
		}
		if assigned != "" {
			w += " AND f.assigned_to = " + args.Add(assigned)
		}
		if cause != "" {
			w += " AND f.rule_name = " + args.Add(cause)
		}
		if planned != nil {
			w += " AND " + "f.finding_id " + map[bool]string{true: "", false: "NOT "}[*planned] + "IN " + inPlans
		}
		return w + isBool(args, quickSQL, quick)
	}
	return
}

// inPlans are the findings somebody already makes a fix for.
const inPlans = "(SELECT unnest(r.finding_ids) FROM {remediation_plans} r WHERE r.tenant_id = $1 AND r.status NOT IN ('cancelled','rejected','verified','undone'))"

const findingFrom = "{ispm_nhi_findings} f LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = f.tenant_id AND sp.subject_id = f.subject_id"

func (a *API) findings(c *web.Ctx) (any, error) {
	p := c.Params()
	pg := p.Page()
	s, where, by, dir, err := a.findingsAsked(c, p, "risk", "first_seen", "subject", "resolved_at")
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := where(args)
	out := listSoon(c, pg, "f.finding_id", findingCols, findingFrom+" LEFT JOIN {platform_connection} n ON n.id = f.connection_id WHERE "+w,
		map[string]string{"risk": "f.risk_score", "first_seen": "f.first_seen", "subject": "lower(f.subject_name)", "resolved_at": "f.resolved_at"}[by]+" "+dir+", f.finding_id", args)
	return a.findingCounts(c, s, out)
}

func (a *API) findingCounts(c *web.Ctx, s scope, out answer) (any, error) {
	args := &store.Args{}
	return a.counted(c, out, `SELECT count(*) FILTER (WHERE f.status = 'open') AS open, count(*) FILTER (WHERE f.status = 'suppressed') AS suppressed, count(*) FILTER (WHERE f.status = 'accepted') AS accepted, count(*) FILTER (WHERE f.status = 'resolved') AS resolved,
			count(*) FILTER (WHERE f.status = 'open' AND f.severity = 'critical') AS critical, count(*) FILTER (WHERE f.status = 'open' AND f.severity = 'high') AS high, count(*) FILTER (WHERE f.status = 'open' AND f.first_seen > now() - interval '7 days') AS new_last_7d,
			count(*) FILTER (WHERE f.status = 'resolved' AND f.resolved_at > now() - interval '7 days') AS resolved_last_7d
		FROM {ispm_nhi_findings} f WHERE f.tenant_id = `+args.Add(c.Tenant.ID)+s.where(args, "f.platform", "f.connection_id"), args)
}

// causes puts the findings together by what is wrong. The same thing is wrong
// on many identities, and on many platforms, and it is fixed the same way.
// quick says how many of the 100 most dangerous ones that nobody works on yet
// can be fixed in one click: 100 is as many as may be fixed in one go.
func (a *API) causes(c *web.Ctx) (any, error) {
	p := c.Params()
	pg := p.Page()
	s, where, by, dir, err := a.findingsAsked(c, p, "risk", "count", "newest", "name")
	if err != nil {
		return nil, err
	}
	return a.keep(c, []any{"causes", s.key(), c.User.Email, c.R.URL.Query().Encode()}, func(c *web.Ctx) (any, error) {
		args := &store.Args{}
		w := where(args)
		rank := "array_position(ARRAY['low','medium','high','critical'], f.severity::text)"
		from := `(SELECT f.rule_name AS name, max(f.rule_category) AS category, min(f.rule_id) AS rule_id, count(*) AS n, max(f.risk_score) AS risk, max(` + rank + `) AS top, array_agg(DISTINCT f.platform) AS platforms, min(f.first_seen) AS since, max(f.first_seen) AS newest,
			count(*) FILTER (WHERE f.first_seen > now() - interval '7 days') AS fresh, count(*) FILTER (WHERE f.finding_id IN ` + inPlans + `) AS planned
		FROM ` + findingFrom + ` WHERE ` + w + ` GROUP BY f.rule_name) t`
		order := map[string]string{"risk": "t.top " + dir + ", t.risk", "count": "t.n", "newest": "t.newest", "name": "lower(t.name)"}[by] + " " + dir + ", t.n DESC, t.name"
		out := listSoon(c, pg, "", `t.name, t.category, t.n, t.planned, t.fresh, (ARRAY['low','medium','high','critical'])[t.top] AS severity, t.platforms, t.since, t.newest,
			(SELECT count(*) FILTER (WHERE q.quick) FROM (SELECT `+quickSQL+` AS quick FROM `+findingFrom+` WHERE `+w+` AND f.rule_name = t.name AND f.finding_id NOT IN `+inPlans+` ORDER BY f.risk_score DESC, f.finding_id LIMIT 100) q) AS quick,
			coalesce((SELECT r.fix_label FROM {ispm_rule_weights} r WHERE r.rule_id = t.rule_id), '') AS fix`, from, order, args)
		return a.findingCounts(c, s, out)
	})
}

func (a *API) finding(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	raw, err := c.One(`SELECT `+findingCols+`, f.native_id, f.title, f.description, f.evidence, f.risk_explanation AS risk, f.remediation, f.scope_id, f.compliance_tags, f.affected_subjects, f.notes, f.scan_count, w.check_title AS "check",
			(SELECT json_build_object('met', count(*) FILTER (WHERE k.status = 'pass'), 'of', count(*) FILTER (WHERE k.status <> 'no_data')) FROM {ispm_subject_checks} k WHERE k.tenant_id = f.tenant_id AND k.subject_type = f.subject_type AND k.subject_id = f.subject_id) AS controls,
			(SELECT coalesce(json_agg(h ORDER BY h.id DESC), '[]') FROM (SELECT id, old_status, new_status, changed_by, reason, created_at FROM {ispm_finding_history} WHERE finding_id = f.finding_id) h) AS history
		FROM {ispm_nhi_findings} f LEFT JOIN {ispm_rule_weights} w ON w.rule_id = f.rule_id LEFT JOIN {platform_connection} n ON n.id = f.connection_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = f.tenant_id AND sp.subject_id = f.subject_id
		WHERE f.tenant_id = $1 AND f.finding_id = $2`, c.Tenant.ID, c.R.PathValue("id"))
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, web.Missing("FINDING_NOT_FOUND", "This finding does not exist any more")
	}
	out := obj{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	rule, subject := out["rule_id"].(string), out["subject_id"].(string)
	var steps []catalog.Step
	var after any
	if err := web.Together(func() (err error) { steps, err = a.guide(c, []string{rule}, subject); return }, func() (err error) { after, err = a.scoreAfter(c, subject, []string{rule}); return }); err != nil {
		return nil, err
	}
	out["steps"], out["score_after"] = steps, after
	if r := catalog.RuleByID(rule); r != nil {
		out["risk_level"] = r.RiskLevel
	}
	// there is a change for it, but it is not set up for this connection
	out["one_click_off"] = out["status"] == "open" && out["one_click"] == false && catalog.QuickFor(rule, text(out["type"])) != nil
	return out, nil
}

// scoreAfter is the score a subject gets when these checks pass.
func (a *API) scoreAfter(c *web.Ctx, subject string, rules []string) (*float64, error) {
	var v *float64
	err := c.DB.Pool.QueryRow(c, c.SQL(`SELECT greatest(0, least(100, 100 - (SELECT coalesce(sum(points_lost), 0) FROM {ispm_subject_checks} k WHERE k.tenant_id = p.tenant_id AND k.subject_id = p.subject_id AND NOT (k.rule_id = ANY($3) AND k.inherited_key = ''))))::float8
		FROM {ispm_subject_posture} p WHERE p.tenant_id = $1 AND p.subject_id = $2`), c.Tenant.ID, subject, rules).Scan(&v)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	return v, err
}

var plain = regexp.MustCompile(`^[A-Za-z0-9_./:@%+,=-]+$`)

// quote makes a value from a platform safe to paste into a command. Names are
// chosen by whoever creates an identity, so they are never trusted.
func quote(v, before string, sql bool) string {
	v = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, v)
	inside := strings.HasSuffix(before, `"`)
	switch {
	case sql && inside:
		return strings.ReplaceAll(v, `"`, `""`)
	case inside:
		return strings.NewReplacer(`\`, `\\`, `"`, `\"`, "$", `\$`, "`", "\\`").Replace(v)
	case plain.MatchString(v) && !strings.HasPrefix(v, "-"):
		return v
	}
	return "'" + strings.ReplaceAll(v, "'", `'\''`) + "'"
}

var hole = regexp.MustCompile(`\{[a-z_]+\}`)

func fill(cmd string, vars map[string]string, sql bool) string {
	var out strings.Builder
	last := 0
	for _, m := range hole.FindAllStringIndex(cmd, -1) {
		out.WriteString(cmd[last:m[0]])
		if v, ok := vars[cmd[m[0]+1:m[1]-1]]; ok && v != "" {
			out.WriteString(quote(v, cmd[:m[0]], sql))
		} else {
			out.WriteString(strings.ToUpper(cmd[m[0]+1 : m[1]-1])) // left for the person to fill in
		}
		last = m[1]
	}
	out.WriteString(cmd[last:])
	return out.String()
}

// guide is how to fix some checks of one object, with its own names filled in.
func (a *API) guide(c *web.Ctx, rules []string, subject string) ([]catalog.Step, error) {
	vars := map[string]string{}
	var platform, name, native, scope string
	var owner, ownerID, policy *string
	var facts map[string]any
	err := c.DB.Pool.QueryRow(c, c.SQL(`SELECT o.platform, o.name, coalesce(o.native_id, ''), n.scope_id, h.display_name, h.native_id, coalesce(p.raw_payload, k.raw_payload, r.raw_payload, x.raw_payload, '{}'),
			(SELECT e.source_ref FROM {entitlement} e WHERE (e.principal_id = o.id OR e.role_id = o.id) AND e.deleted_at IS NULL AND e.effect = 'allow' ORDER BY e.is_admin_grant DESC, 'iam:PassRole' = ANY(e.actions) DESC, '*' = ANY(e.target_resources) DESC, e.source_ref LIMIT 1)
		FROM {object_index} o JOIN {platform_connection} n ON n.id = o.connection_id LEFT JOIN {principal} p ON p.id = o.id LEFT JOIN {credential} k ON k.id = o.id LEFT JOIN {access_role} r ON r.id = o.id LEFT JOIN {resource} x ON x.id = o.id
			LEFT JOIN {principal} h ON h.id = k.principal_id WHERE o.tenant_id = $1 AND o.id = $2`), c.Tenant.ID, subject).Scan(&platform, &name, &native, &scope, &owner, &ownerID, &facts, &policy)
	if err != nil && err != pgx.ErrNoRows {
		return nil, err
	}
	vars["name"], vars["native_id"], vars["scope"] = name, native, scope
	for k, v := range map[string]*string{"owner": owner, "owner_id": ownerID, "policy": policy} {
		if v != nil {
			vars[k] = *v
		}
	}
	for _, k := range []string{"namespace", "instance_id"} {
		vars[k], _ = facts[k].(string)
	}
	steps := []catalog.Step{}
	for _, id := range rules {
		if r := catalog.RuleByID(id); r != nil {
			for _, s := range r.Steps {
				s.Command = fill(s.Command, vars, platform == "postgres")
				steps = append(steps, s)
			}
		}
	}
	return steps, nil
}

func (a *API) actOnFindings(c *web.Ctx) (any, error) {
	var in struct {
		IDs        []string   `json:"ids"`
		Action     string     `json:"action"`
		Reason     string     `json:"reason"`
		Until      *time.Time `json:"until"`
		AssignedTo string     `json:"assigned_to"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if len(in.IDs) == 0 || len(in.IDs) > 200 {
		return nil, web.Bad("Choose between 1 and 200 findings")
	}
	if len(in.Reason) > 2000 {
		return nil, web.Bad("The text can be at most 2000 characters")
	}
	status := ""
	switch in.Action {
	case "accept":
		status = "accepted"
	case "pause":
		status = "suppressed"
		if in.Until == nil || in.Until.Before(time.Now()) || in.Until.After(time.Now().AddDate(1, 0, 1)) {
			return nil, web.Bad("Choose a day within the next year")
		}
	case "reopen":
		status = "open"
	case "assign":
		if in.AssignedTo != "" {
			if err := a.isPerson(c, in.AssignedTo); err != nil {
				return nil, err
			}
		}
	case "note":
	default:
		return nil, web.Bad("action must be accept, pause, reopen, assign or note")
	}
	if in.Reason == "" && oneOf(in.Action, "accept", "pause") {
		return nil, web.Bad("Write down why, so that the next person understands it")
	}
	n := 0
	err := c.DB.Tx(c, func(tx pgx.Tx) error {
		rows, err := tx.Query(c, c.SQL("SELECT finding_id, status, title FROM {ispm_nhi_findings} WHERE tenant_id = $1 AND finding_id = ANY($2) ORDER BY finding_id FOR UPDATE"), c.Tenant.ID, in.IDs)
		if err != nil {
			return err
		}
		type row struct{ ID, Status, Title string }
		found, err := pgx.CollectRows(rows, pgx.RowToStructByPos[row])
		if err != nil {
			return err
		}
		if len(found) == 0 {
			return web.Missing("FINDING_NOT_FOUND", "These findings do not exist any more")
		}
		for _, f := range found {
			switch {
			case status != "":
				if f.Status == "resolved" || f.Status == status {
					continue
				}
				if _, err = tx.Exec(c, c.SQL(`UPDATE {ispm_nhi_findings} SET status = $2::varchar, accepted_reason = CASE WHEN $2::varchar = 'accepted' THEN $3::text END, suppressed_until = CASE WHEN $2::varchar = 'suppressed' THEN $4::timestamptz END, notes = CASE WHEN $3::text <> '' THEN $3::text ELSE notes END, updated_at = now() WHERE finding_id = $1`), f.ID, status, in.Reason, in.Until); err != nil {
					return err
				}
				if _, err = tx.Exec(c, c.SQL("INSERT INTO {ispm_finding_history} (tenant_id, finding_id, old_status, new_status, changed_by, reason) VALUES ($1,$2,$3,$4,$5,$6)"), c.Tenant.ID, f.ID, f.Status, status, c.User.Email, in.Reason); err != nil {
					return err
				}
				if status != "open" {
					if _, err = tx.Exec(c, c.SQL("UPDATE {alert} SET status = 'closed', closed_by = $3, closed_at = now(), updated_at = now() WHERE tenant_id = $1 AND ref_type = 'finding' AND ref_id = $2 AND status <> 'closed'"), c.Tenant.ID, f.ID, c.User.Email); err != nil {
						return err
					}
				}
			case in.Action == "assign":
				_, err = tx.Exec(c, c.SQL("UPDATE {ispm_nhi_findings} SET assigned_to = nullif($2, ''), updated_at = now() WHERE finding_id = $1"), f.ID, in.AssignedTo)
			default:
				_, err = tx.Exec(c, c.SQL("UPDATE {ispm_nhi_findings} SET notes = nullif($2, ''), updated_at = now() WHERE finding_id = $1"), f.ID, in.Reason)
			}
			if err != nil {
				return err
			}
			if err := tellScanner(c, tx, f.ID, in.Action, f.Status, status, in.Reason, in.AssignedTo, in.Until); err != nil {
				return err
			}
			n++
			d := obj{}
			for k, v := range map[string]string{"reason": in.Reason, "assigned_to": in.AssignedTo} {
				if v != "" {
					d[k] = v
				}
			}
			if in.Until != nil {
				d["until"] = in.Until
			}
			if err := audit.Write(c, tx, c.DB.Registry, audit.By(c, "finding."+map[string]string{"accept": "accepted", "pause": "paused", "reopen": "reopened", "assign": "assigned", "note": "noted"}[in.Action], "finding", f.ID, f.Title, d)); err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil && status != "" && n > 0 {
		a.rescore(c)
	}
	return obj{"changed": n}, err
}

var uuidShape = regexp.MustCompile(`^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$`)

// tellScanner writes a decision into the finding of the company's own scanner,
// in its words. The scanner then leaves the finding alone, and takes the
// points off its score.
func tellScanner(c *web.Ctx, tx pgx.Tx, id, action, was, status, reason, person string, until *time.Time) error {
	if !c.Tenant.Schema.Scanned() || !uuidShape.MatchString(id) { // the findings of this service have other ids
		return nil
	}
	set, note, args := "", "", []any{id}
	switch {
	case status != "":
		set, args = "status = $2::text, accepted_reason = CASE WHEN $2::text = 'ACCEPTED' THEN $3::text END, suppressed_until = CASE WHEN $2::text = 'SUPPRESSED' THEN $4::timestamptz END", append(args, strings.ToUpper(status), reason, until)
		note = map[string]string{"accepted": "ACCEPTED", "suppressed": "SUPPRESSED", "open": "REOPENED"}[status]
	case action == "assign":
		set, note, args = "assigned_to = nullif($2, '')", "ASSIGNED", append(args, person)
	default:
		set, note, args = "notes = nullif($2, '')", "NOTE_ADDED", append(args, reason)
	}
	tag, err := tx.Exec(c, c.SQL("UPDATE {scanner_ispm_nhi_findings} SET "+set+", updated_at = now() WHERE finding_id = $1::uuid"), args...)
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}
	from, to := "", person
	if status != "" {
		from, to = strings.ToUpper(was), strings.ToUpper(status)
	}
	_, err = tx.Exec(c, c.SQL("INSERT INTO {scanner_ispm_finding_history} (id, finding_id, action, old_value, new_value, actor, reason) VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4, $5, $6)"), id, note, from, to, c.User.Email, reason)
	return err
}

func (a *API) isPerson(c *web.Ctx, email string) error {
	var ok bool
	if err := c.DB.Pool.QueryRow(c, c.DB.Registry.SQL("SELECT EXISTS (SELECT 1 FROM {dashboard_user} WHERE tenant_id = $1 AND email = $2 AND is_active)"), c.Tenant.ID, email).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return web.Bad("%s has no active account in this workspace", email)
	}
	return nil
}

// ── scans ───────────────────────────────────────────────────────────────

func (a *API) scans(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, platform := p.Page(), p.Text("platform")
	if err := p.Err(); err != nil {
		return nil, err
	}
	if platform == "" {
		platform = "all"
	}
	args := &store.Args{}
	return list(c, pg, "", "s.scan_id, s.started_at, s.completed_at, s.status, s.connections_scanned, s.connections_failed, s.subjects_scanned, s.rules_evaluated, s.new_findings, s.resolved_findings, s.total_open, s.duration_seconds, s.requested_by, x.fleet_score AS score",
		"{ispm_scan_history} s LEFT JOIN {ispm_posture_snapshots} x ON x.tenant_id = s.tenant_id AND x.scan_id = s.scan_id AND x.platform = s.platform WHERE s.tenant_id = "+args.Add(c.Tenant.ID)+" AND s.platform = "+args.Add(platform), "s.started_at DESC", args)
}

func (a *API) scanNow(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c), 10*time.Minute)
	defer cancel()
	sum, err := engine.Run(ctx, c.DB, c.Tenant, c.User.Email, time.Now())
	if errors.Is(err, engine.ErrBusy) {
		return nil, web.Refuse(409, "SCAN_RUNNING", "An assessment is running already")
	}
	if err != nil {
		return nil, err
	}
	return sum, audit.Write(c, c.DB.Pool, c.DB.Registry, audit.By(c, "checks.run", "scan", "", "", obj{"new": sum.New, "resolved": sum.Resolved}))
}

// ── accounts of other companies ─────────────────────────────────────────

func (a *API) trusted(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, platforms, kinds := p.Page(), p.Text("search"), p.CSV("platform"), p.CSVOf("scope_type", "own", "vendor", "partner", "external")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	out := listSoon(c, pg, "", "r.platform, r.scope_id, r.scope_type, r.scope_name, r.notes, r.enabled, r.updated_at, (SELECT count(*) FROM {ispm_subject_links} l WHERE l.tenant_id = "+t+" AND l.relation = 'can_assume' AND l.platform = r.platform AND l.from_id = r.scope_id) AS used_by",
		"{ispm_scope_registry} r WHERE "+t+"::text IS NOT NULL"+search(args, q, "r.scope_name", "r.scope_id", "r.notes")+anyOf(args, "r.platform", platforms)+anyOf(args, "r.scope_type", kinds), "r.platform, lower(r.scope_name), r.scope_id", args)
	// Accounts that are used and that nobody has said anything about, the most
	// used first. Each names a few of the identities that trust it.
	unknown := soon(func() (any, error) {
		return c.List(`SELECT x.platform, x.scope_id, x.used_by, x.last_used_at, x.of, (SELECT json_agg(json_build_object('id', o.id, 'name', o.name) ORDER BY o.name) FROM {object_index} o WHERE o.id = ANY(x.ids[1:5])) AS identities
		FROM (SELECT l.platform, l.from_id AS scope_id, count(*) AS used_by, max(l.last_used_at) AS last_used_at, array_agg(l.to_id ORDER BY l.sessions DESC, l.to_id) AS ids, count(*) OVER () AS of FROM {ispm_subject_links} l
			WHERE l.tenant_id = $1 AND l.relation = 'can_assume' AND l.from_type = 'account' AND l.from_id <> '*' AND NOT EXISTS (SELECT 1 FROM {ispm_scope_registry} r WHERE r.platform = l.platform AND r.scope_id = l.from_id AND r.enabled) GROUP BY 1, 2 ORDER BY 3 DESC, 2 LIMIT 50) x ORDER BY 3 DESC, 2`, c.Tenant.ID)
	})
	v, err := out()
	return with(v, err, "unknown", unknown)
}

func (a *API) saveTrusted(c *web.Ctx) (any, error) {
	var in struct {
		Platform string `json:"platform"`
		ID       string `json:"scope_id"`
		Type     string `json:"scope_type"`
		Name     string `json:"scope_name"`
		Notes    string `json:"notes"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	in.ID, in.Name = strings.TrimSpace(in.ID), strings.TrimSpace(in.Name)
	switch {
	case catalog.ByKey(in.Platform) == nil:
		return nil, web.Bad("Choose a platform")
	case in.ID == "" || len(in.ID) > 255 || in.ID == "*":
		return nil, web.Bad("Enter the account or tenant ID")
	case in.Name == "" || len(in.Name) > 255 || len(in.Notes) > 2000:
		return nil, web.Bad("Enter a name of at most 255 characters")
	case !oneOf(in.Type, "own", "vendor", "partner", "external"):
		return nil, web.Bad("scope_type must be own, vendor, partner or external")
	}
	err := change(c, "trusted.saved", "trusted_account", in.ID, in.Name, obj{"platform": in.Platform, "type": in.Type}, func(tx pgx.Tx) error {
		_, err := tx.Exec(c, c.SQL(`INSERT INTO {ispm_scope_registry} (platform, scope_id, scope_type, scope_name, notes) VALUES ($1,$2,$3,$4,$5)
			ON CONFLICT (platform, scope_id) DO UPDATE SET scope_type = excluded.scope_type, scope_name = excluded.scope_name, notes = excluded.notes, enabled = true, updated_at = now()`), in.Platform, in.ID, in.Type, in.Name, in.Notes)
		return err
	})
	if err == nil {
		a.rescore(c)
	}
	return in, err
}

func (a *API) dropTrusted(c *web.Ctx) (any, error) {
	platform, id := c.R.PathValue("platform"), c.R.PathValue("id")
	err := change(c, "trusted.removed", "trusted_account", id, id, obj{"platform": platform}, func(tx pgx.Tx) error {
		tag, err := tx.Exec(c, c.SQL("DELETE FROM {ispm_scope_registry} WHERE platform = $1 AND scope_id = $2"), platform, id)
		if err == nil && tag.RowsAffected() == 0 {
			return web.Missing("TRUSTED_NOT_FOUND", "This account is not on the list")
		}
		return err
	})
	if err == nil {
		a.rescore(c)
	}
	return nil, err
}
