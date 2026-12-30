package api

import (
	"encoding/json"
	"net/netip"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// ── activity ────────────────────────────────────────────────────────────

type activityQuery struct {
	days   int
	from   *time.Time
	to     *time.Time
	scope  scope
	narrow bool // more is asked for than the days and the connections
}

func (a *API) activityWhere(c *web.Ctx, p *web.Params, args *store.Args) (string, *activityQuery, error) {
	s, err := a.scope(c, p)
	if err != nil {
		return "", nil, err
	}
	window := p.Enum("window", "7d", "1h", "6h", "24h", "3d", "30d", "60d", "90d")
	from, to := p.Time("from"), p.Time("to")
	if short := map[string]time.Duration{"1h": time.Hour, "6h": 6 * time.Hour}[window]; short > 0 && from == nil {
		from, window = ptr(time.Now().Add(-short).Truncate(time.Minute)), "24h"
	}
	q, principal, ip, action := p.Text("search"), p.Text("principal_id"), p.Text("ip"), p.CSV("action")
	service, result, country, write := p.CSV("service"), p.CSVOf("result", "success", "denied", "error", "unknown"), p.CSV("country"), p.Bool("is_write")
	if err := p.Err(); err != nil {
		return "", nil, err
	}
	days := windows[window].days
	asked := activityQuery{from: from, to: to, scope: s}
	asked.narrow = q != "" || principal != "" || ip != "" || len(action)+len(service)+len(result)+len(country) > 0 || write != nil
	w := "e.tenant_id = " + args.Add(c.Tenant.ID)
	if from != nil {
		w += " AND e.at >= " + args.Add(*from)
		if to == nil {
			to = ptr(time.Now())
		}
		days = int(to.Sub(*from).Hours()/24) + 1
	} else {
		w += " AND e.at >= " + args.Add(time.Now().AddDate(0, 0, -days))
	}
	if to != nil {
		w += " AND e.at < " + args.Add(*to)
	}
	w += s.where(args, "e.platform", "e.connection_id") + search(args, q, "e.actor", "e.action", "e.resource", "e.service") + anyOf(args, "e.service", service) + anyOf(args, "e.result", result) + anyOf(args, "e.country", country) + anyOf(args, "e.action", action) + isBool(args, "e.is_write", write)
	if principal != "" {
		w += " AND e.principal_id = " + args.Add(principal)
	}
	if ip != "" {
		n, err := netip.ParsePrefix(ip)
		if err != nil {
			addr, err := netip.ParseAddr(ip)
			if err != nil {
				return "", nil, web.Bad("%q is not an IP address or a network such as 10.0.0.0/8", ip)
			}
			n = netip.PrefixFrom(addr, addr.BitLen())
		}
		w += " AND e.source_ip <<= " + args.Add(n.Masked())
	}
	asked.days = days
	return w, &asked, nil
}

func (a *API) activity(c *web.Ctx) (any, error) {
	p, args := c.Params(), &store.Args{}
	pg := p.Page()
	w, _, err := a.activityWhere(c, p, args)
	if err != nil {
		return nil, err
	}
	from := "{all_activity} e WHERE " + w
	var n int
	var more bool
	var rows json.RawMessage
	own := &store.Args{List: append([]any{}, args.List...)}
	err = web.Together(func() (err error) { n, more, err = total(c, from, args); return }, func() (err error) {
		rows, err = c.List(`SELECT e.id, e.at, e.platform, e.connection_id, n.display_name AS connection_name, e.principal_id, e.actor, p.principal_type AS type, e.service, e.action, e.resource, e.result, e.error_code, e.is_write, host(e.source_ip) AS ip, e.country, e.user_agent, e.details, CASE WHEN p.identity_class = 'human' THEN 'user' ELSE 'app' END AS about
			FROM (SELECT * FROM `+from+" ORDER BY e.at DESC, e.id LIMIT "+own.Add(pg.Size)+" OFFSET "+own.Add(min(pg.Offset(), countUpTo))+`) e LEFT JOIN {platform_connection} n ON n.id = e.connection_id LEFT JOIN {principal} p ON p.id = e.principal_id ORDER BY e.at DESC, e.id`, own.List...)
		return
	})
	if err != nil {
		return nil, err
	}
	return paged(pg, n, more, rows), nil
}

func (a *API) activitySummary(c *web.Ctx) (any, error) {
	p, args := c.Params(), &store.Args{}
	w, asked, err := a.activityWhere(c, p, args)
	if err != nil {
		return nil, err
	}
	step := "day"
	if asked.days <= 3 {
		step = "hour"
	} else if !asked.narrow && asked.from == nil && asked.to == nil {
		return a.activityByDay(c, asked)
	}
	top := func(cols, by string, n string) string {
		return "(SELECT coalesce(json_agg(x), '[]') FROM (SELECT " + cols + ", count(*) AS count, count(*) FILTER (WHERE result = 'denied') AS denied FROM e WHERE " + by + " IS NOT NULL GROUP BY " + by + " ORDER BY count(*) DESC, 1 LIMIT " + n + ") x)"
	}
	name := []any{"activity", c.R.URL.Query().Encode(), asked.scope.key()}
	return a.keep(c, name, func(c *web.Ctx) (any, error) { return a.activityExact(c, w, step, top, args) })
}

func (a *API) activityExact(c *web.Ctx, w, step string, top func(cols, by, n string) string, args *store.Args) (any, error) {
	return c.One(`WITH e AS MATERIALIZED (SELECT at, platform, principal_id, actor, service, action, result, is_write, source_ip, country FROM {all_activity} e WHERE `+w+`)
		SELECT count(*) AS total, count(*) FILTER (WHERE result = 'denied') AS denied, count(*) FILTER (WHERE result = 'error') AS errors, count(*) FILTER (WHERE is_write) AS writes, count(DISTINCT principal_id) AS identities, count(DISTINCT source_ip) AS addresses,
		'`+step+`' AS step, (SELECT coalesce(json_agg(x ORDER BY x.at), '[]') FROM (SELECT date_trunc('`+step+`', at) AS at, count(*) AS total, count(*) FILTER (WHERE result = 'denied') AS denied, count(*) FILTER (WHERE result = 'error') AS errors, count(*) FILTER (WHERE is_write) AS writes FROM e GROUP BY 1) x) AS series,
		`+top("service AS name, min(platform) AS platform", "service", "8")+` AS services, `+top("action AS name, min(service) AS service, bool_or(is_write) AS is_write", "action", "8")+` AS actions,
		`+top("principal_id AS id, min(actor) AS name, min(platform) AS platform, (SELECT p.principal_type FROM {principal} p WHERE p.id = principal_id) AS type, (SELECT n.display_name FROM {principal} p JOIN {platform_connection} n ON n.id = p.connection_id WHERE p.id = principal_id) AS connection_name", "principal_id", "8")+` AS identities_top, `+top("country AS name", "country", "8")+` AS countries, `+top("platform AS name", "platform", "12")+` AS platforms FROM e`, args.List...)
}

// activityByDay answers for whole days from the daily numbers the database
// keeps, so it does not matter how many events there were.
func (a *API) activityByDay(c *web.Ctx, asked *activityQuery) (any, error) {
	args := &store.Args{}
	w := " WHERE d.tenant_id = " + args.Add(c.Tenant.ID) + " AND d.day > (now() AT TIME ZONE 'UTC')::date - " + args.Add(asked.days) + "::int" + asked.scope.where(args, "d.platform", "d.connection_id")
	top := func(cols, kind, n string) string {
		return "(SELECT coalesce(json_agg(x), '[]') FROM (SELECT " + cols + ", sum(d.total)::bigint AS count, sum(d.denied)::bigint AS denied FROM {activity_daily} d" + w + " AND d.kind = '" + kind + "' GROUP BY 1 ORDER BY sum(d.total) DESC, 1 LIMIT " + n + ") x)"
	}
	const sums = "coalesce(sum(d.total), 0)::bigint AS total, coalesce(sum(d.denied), 0)::bigint AS denied, coalesce(sum(d.errors), 0)::bigint AS errors, coalesce(sum(d.writes), 0)::bigint AS writes"
	many := func(kind string) string {
		return "(SELECT count(DISTINCT d.name) FROM {activity_daily} d" + w + " AND d.kind = '" + kind + "')"
	}
	return a.keep(c, []any{"activity by day", args.List}, func(c *web.Ctx) (any, error) {
		return c.One(`SELECT `+sums+`, `+many("identity")+` AS identities, `+many("address")+` AS addresses, 'day' AS step,
			(SELECT coalesce(json_agg(x ORDER BY x.at), '[]') FROM (SELECT d.day::timestamptz AS at, `+sums+` FROM {activity_daily} d`+w+` AND d.kind = 'all' GROUP BY 1) x) AS series,
			`+top("d.name, min(d.platform) AS platform", "service", "8")+` AS services, `+top("d.name, min(d.label) AS service, sum(d.writes) > 0 AS is_write", "action", "8")+` AS actions,
			(SELECT coalesce(json_agg(y ORDER BY y.count DESC, y.id), '[]') FROM (SELECT x.*, p.principal_type AS type, n.display_name AS connection_name FROM (SELECT d.name AS id, min(d.label) AS name, min(d.platform) AS platform, sum(d.total)::bigint AS count, sum(d.denied)::bigint AS denied
				FROM {activity_daily} d`+w+` AND d.kind = 'identity' GROUP BY 1 ORDER BY 4 DESC, 1 LIMIT 8) x LEFT JOIN {principal} p ON p.id = x.id LEFT JOIN {platform_connection} n ON n.id = p.connection_id) y) AS identities_top,
			`+top("d.name", "country", "8")+` AS countries, `+top("d.platform AS name", "all", "12")+` AS platforms FROM {activity_daily} d`+w+` AND d.kind = 'all'`, args.List...)
	})
}

// ── behaviour ───────────────────────────────────────────────────────────

func (a *API) behaviours(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q, status, odd := p.Page(), p.Text("search"), p.CSVOf("status", "learning", "trial", "ready", "stale"), p.Bool("has_anomalies")
	about := p.CSVOf("about", "app", "user")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	base := "b.tenant_id = " + args.Add(c.Tenant.ID) + " AND p.deleted_at IS NULL" + s.where(args, "p.platform", "p.connection_id")
	from := "{all_baseline} b JOIN {principal} p ON p.id = b.principal_id"
	counts := a.sumSoon(c, `SELECT count(*) AS total, count(*) FILTER (WHERE b.status = 'ready') AS ready, count(*) FILTER (WHERE b.status = 'learning') AS learning, count(*) FILTER (WHERE b.status = 'trial') AS trial, count(*) FILTER (WHERE p.identity_class = 'human') AS users, count(*) FILTER (WHERE p.identity_class <> 'human') AS apps, count(*) FILTER (WHERE b.status = 'stale') AS stale,
		(SELECT count(*) FROM {all_anomaly} x JOIN {principal} p ON p.id = x.principal_id WHERE x.tenant_id = $1 AND x.status = 'new' AND p.deleted_at IS NULL`+s.where(&store.Args{List: args.List[:1]}, "p.platform", "p.connection_id")+`) AS to_review FROM `+from+" WHERE "+base, args)
	from += " LEFT JOIN (SELECT principal_id, count(*) AS n FROM {all_anomaly} a WHERE tenant_id = $1 AND status IN ('new','suspicious') AND last_at > now() - interval '30 days' GROUP BY 1) x ON x.principal_id = b.principal_id"
	w := base + search(args, q, "p.display_name", "p.native_id") + anyOf(args, "b.status", status) + aboutIs(about)
	if odd != nil {
		w += " AND (x.n IS NOT NULL) = " + args.Add(*odd)
	}
	devices := "0" // only the monitor tells which devices a person uses
	if c.Tenant.Schema.Monitored() {
		devices = "(SELECT count(*) FROM {baseline_values} v WHERE v.principal_id = p.id AND v.signal = 'device_os' AND v.status = 'learned')"
	}
	out, err := list(c, pg, "p.id", `p.id, p.display_name AS name, p.platform, p.principal_type AS type, `+aboutCol+`, p.owner_team, n.display_name AS connection_name, b.source, b.status, b.status_since, b.days_seen, b.days_needed, b.events, b.daily_mean, b.daily_stddev, b.error_rate, b.updated_at, p.last_active_at,
		coalesce(x.n, 0) AS anomalies, (SELECT coalesce(json_agg(x->>'name'), '[]') FROM (SELECT x FROM jsonb_array_elements(b.actions) WITH ORDINALITY t(x, o) ORDER BY o LIMIT 3) y) AS top_actions, jsonb_path_query_array(b.actions, '$[0]') AS actions, jsonb_path_query_array(b.resources, '$[0]') AS resources, jsonb_path_query_array(b.networks, '$[0]') AS networks, jsonb_path_query_array(b.countries, '$[0 to 2]') AS countries,
		(SELECT coalesce(json_object_agg(z.kind, json_build_object('count', z.n, 'names', z.names)), '{}') FROM (SELECT y.kind, count(*) AS n, (array_agg(y.observed ORDER BY y.last_at DESC))[1:3] AS names FROM {all_anomaly} y WHERE x.n IS NOT NULL AND y.principal_id = p.id AND y.status IN ('new','suspicious') AND y.last_at > now() - interval '30 days' GROUP BY 1) z) AS fresh,
		json_build_object('actions', jsonb_array_length(b.actions), 'resources', jsonb_array_length(b.resources), 'networks', jsonb_array_length(b.networks), 'countries', jsonb_array_length(b.countries), 'devices', `+devices+`) AS seen,
		(SELECT json_build_object('peak', coalesce(max(e.total), 0), 'calls', coalesce(sum(e.total), 0), 'failed', coalesce(sum(e.denied + e.errors), 0)) FROM generate_series((now() AT TIME ZONE 'UTC')::date - 6, (now() AT TIME ZONE 'UTC')::date, interval '1 day') d JOIN {activity_daily} e ON e.tenant_id = p.tenant_id AND e.kind = 'identity' AND e.day = d::date AND e.connection_id = p.connection_id AND e.name = p.id) AS week,
		(SELECT json_agg(n ORDER BY h) FROM (SELECT (o - 1) % 24 AS h, sum(v::int) AS n FROM jsonb_array_elements_text(b.hours) WITH ORDINALITY t(v, o) GROUP BY 1) z) AS by_hour`,
		from+" LEFT JOIN {platform_connection} n ON n.id = p.connection_id WHERE "+w, "coalesce(x.n, 0) DESC, b.events DESC, p.id", args)
	return with(out, err, "counts", counts)
}

// aboutCol tells apps from people in the words of the pages.
const aboutCol = "CASE WHEN p.identity_class = 'human' THEN 'user' ELSE 'app' END AS about"

func aboutIs(v []string) string {
	if len(v) != 1 {
		return ""
	}
	return " AND p.identity_class " + map[string]string{"user": "= 'human'", "app": "<> 'human'"}[v[0]]
}

// What was new stands beside what is usual: usual lists the values seen most,
// by_hour how much an identity does in each hour of the day.
// The monitor stores a network by its number; its name is known from the habits.
const observedCol = `coalesce((SELECT h.networks->>x.observed FROM {monitor_habit} h WHERE x.signal = 'asn' AND h.principal_id = x.principal_id), x.observed)`

const anomalyCols = `x.id, x.principal_id, p.display_name AS principal_name, p.principal_type AS type, ` + aboutCol + `, x.platform, x.kind, x.severity, x.title, ` + observedCol + ` AS observed, x.expected, x.score, x.first_at, x.last_at, x.event_count, x.status, x.decided_by, x.decided_at, x.note,
	x.source, x.signal, x.rule_id, x.rule_title, x.about AS rule_about, x.evidence,
	CASE WHEN x.source = 'monitor' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('name', coalesce((SELECT h.networks->>(n->>'value') FROM {monitor_habit} h WHERE x.signal = 'asn' AND h.principal_id = x.principal_id), n->>'value'), 'days', n->'days') ORDER BY o), '[]') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(x.evidence->'normal') = 'array' THEN x.evidence->'normal' ELSE '[]' END) WITH ORDINALITY t(n, o) WHERE o <= 6)
		ELSE (SELECT jsonb_path_query_array(CASE x.kind WHEN 'new_action' THEN b.actions WHEN 'new_resource' THEN b.resources WHEN 'new_network' THEN b.networks WHEN 'new_country' THEN b.countries ELSE '[]' END, '$[0 to 5]') FROM {behaviour_baseline} b WHERE b.tenant_id = x.tenant_id AND b.principal_id = x.principal_id) END AS usual,
	CASE WHEN x.kind = 'unusual_hour' THEN (SELECT json_agg(n ORDER BY h) FROM (SELECT (o - 1) % 24 AS h, sum(v::int) AS n FROM jsonb_array_elements_text(CASE WHEN x.source = 'monitor' THEN (SELECT h.hours FROM {monitor_habit} h WHERE h.principal_id = x.principal_id) ELSE (SELECT b.hours FROM {behaviour_baseline} b WHERE b.tenant_id = x.tenant_id AND b.principal_id = x.principal_id) END) WITH ORDINALITY t(v, o) GROUP BY 1) z) END AS by_hour`

func (a *API) behaviour(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	raw, err := c.One(`SELECT p.id, p.display_name AS name, p.platform, p.principal_type AS type, `+aboutCol+`, p.owner_team, b.source, b.status, b.status_since, b.version, b.learned_from, b.learned_to, b.days_seen, b.days_needed, b.events, b.daily_mean, b.daily_stddev, b.error_rate, b.actions, b.resources, b.networks, b.countries, b.hours, b.updated_at,
			(SELECT json_agg(json_build_object('date', d::date, 'count', (SELECT coalesce(sum(e.total), 0) FROM {activity_daily} e WHERE e.tenant_id = p.tenant_id AND e.kind = 'identity' AND e.day = d::date AND e.connection_id = p.connection_id AND e.name = p.id)) ORDER BY d) FROM generate_series(current_date - 29, current_date, interval '1 day') d) AS daily,
			(SELECT json_build_object('peak', coalesce(max(e.total), 0), 'calls', coalesce(sum(e.total), 0), 'failed', coalesce(sum(e.denied + e.errors), 0)) FROM generate_series((now() AT TIME ZONE 'UTC')::date - 6, (now() AT TIME ZONE 'UTC')::date, interval '1 day') d JOIN {activity_daily} e ON e.tenant_id = p.tenant_id AND e.kind = 'identity' AND e.day = d::date AND e.connection_id = p.connection_id AND e.name = p.id) AS week,
			(SELECT coalesce(json_agg(y), '[]') FROM (SELECT `+strings.ReplaceAll(anomalyCols, "p.display_name AS principal_name, p.principal_type AS type, "+aboutCol+", ", "")+` FROM {all_anomaly} x WHERE x.principal_id = p.id ORDER BY x.last_at DESC LIMIT 50) y) AS anomalies, `+a.signals(c)+` AS signals
		FROM {principal} p LEFT JOIN {all_baseline} b ON b.principal_id = p.id AND b.tenant_id = p.tenant_id WHERE p.tenant_id = $1 AND p.id = $2`, c.Tenant.ID, c.R.PathValue("id"))
	if err == nil && raw == nil {
		return nil, web.Missing("IDENTITY_NOT_FOUND", "This identity does not exist any more")
	}
	return raw, err
}

// signals is everything the monitor has learned about one identity: for each
// thing it looks at, the values it takes as normal and those it does not yet.
func (a *API) signals(c *web.Ctx) string {
	if !c.Tenant.Schema.Monitored() {
		return "'[]'::json"
	}
	return `(SELECT coalesce(json_agg(json_build_object('signal', s.signal, 'values', s.values, 'total', s.total) ORDER BY s.signal), '[]') FROM (SELECT v.signal::text AS signal, count(*) AS total, (json_agg(json_build_object('value', coalesce(CASE WHEN v.signal = 'asn' THEN (SELECT h.networks->>v.value::text FROM {monitor_habit} h WHERE h.principal_id = v.principal_id) END, v.value), 'status', v.status, 'count', v.count, 'first_seen', v.first_seen, 'last_seen', v.last_seen,
			'days', CASE WHEN jsonb_typeof(v.days::jsonb) = 'array' THEN jsonb_array_length(v.days::jsonb) END) ORDER BY (v.status = 'learned'), v.count DESC, v.value) FILTER (WHERE v.nth <= 30)) AS values
		FROM (SELECT v.*, row_number() OVER (PARTITION BY v.signal ORDER BY (v.status = 'learned'), v.count DESC, v.value) AS nth FROM {baseline_values} v WHERE v.principal_id = p.id) v GROUP BY 1) s)`
}

// anomalyWhere reads what the two lists of unusual behaviour have in common.
func (a *API) anomalyWhere(c *web.Ctx, args *store.Args) (from, base, w string, pg web.Page, err error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return
	}
	pg = p.Page()
	status, kind, severity, principal, q := p.CSVOf("status", "new", "expected", "suspicious", "closed"), p.CSV("kind"), p.CSVOf("severity", "critical", "high", "medium", "low", "info"), p.Text("principal_id"), p.Text("search")
	about, mode := p.CSVOf("about", "app", "user"), p.Enum("mode", "live", "trial")
	if err = p.Err(); err != nil {
		return
	}
	from = "{all_anomaly} x JOIN {principal} p ON p.id = x.principal_id"
	if mode == "trial" {
		from = "{trial_anomaly} x JOIN {principal} p ON p.id = x.principal_id"
	}
	base = "x.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "x.platform", "p.connection_id")
	w = base + anyOf(args, "x.status", status) + anyOf(args, "x.kind", kind) + anyOf(args, "x.severity", severity) + aboutIs(about) + search(args, q, "p.display_name", "x.observed", "x.title")
	if principal != "" {
		w += " AND x.principal_id = " + args.Add(principal)
	}
	return
}

// anomalyCounts are the numbers above both lists, whatever is filtered.
func (a *API) anomalyCounts(c *web.Ctx, from, base string, args *store.Args) (any, error) {
	return a.sum(c, `SELECT count(*) FILTER (WHERE x.status = 'new') AS new, count(*) FILTER (WHERE x.status = 'suspicious') AS suspicious, count(*) FILTER (WHERE x.status = 'expected') AS expected, count(*) FILTER (WHERE x.status = 'closed') AS closed,
		count(DISTINCT x.principal_id) FILTER (WHERE x.status = 'new') AS identities, (SELECT count(*) FROM {trial_anomaly} x JOIN {principal} p ON p.id = x.principal_id WHERE `+base+`) AS trial FROM `+from+" WHERE "+base, args)
}

func (a *API) anomalies(c *web.Ctx) (any, error) {
	return a.odd(c, func(pg web.Page, from, w string, args *store.Args) (any, error) {
		return list(c, pg, "x.id", anomalyCols, from+" WHERE "+w, "(x.status = 'new') DESC, "+worst+", x.last_at DESC, x.id", args)
	})
}

const worst = "array_position(ARRAY['critical','high','medium','low','info'], x.severity)"

// anomalous lists the identities behind the same entries, one row each, so
// that a person can judge one identity after the other.
func (a *API) anomalous(c *web.Ctx) (any, error) {
	return a.odd(c, func(pg web.Page, from, w string, args *store.Args) (any, error) {
		return list(c, pg, "", `g.principal_id, p.display_name AS name, p.platform, p.principal_type AS type, `+aboutCol+`, p.owner_team, p.is_privileged, p.last_active_at, n.display_name AS connection_name, g.count, g.waiting, (ARRAY['critical','high','medium','low','info'])[g.worst] AS severity, g.first_at, g.last_at, g.kinds, g.items, sp.score, sp.band, b.status AS baseline, b.source`,
			`(SELECT x.principal_id, count(*) AS count, count(*) FILTER (WHERE x.status = 'new') AS waiting, min(`+worst+`) AS worst, min(x.first_at) AS first_at, max(x.last_at) AS last_at, array_agg(DISTINCT x.kind) AS kinds, (array_agg(json_build_object('kind', x.kind, 'observed', `+observedCol+`, 'expected', x.expected) ORDER BY (x.status = 'new') DESC, `+worst+`, x.score DESC, x.id))[1:3] AS items FROM `+from+" WHERE "+w+` GROUP BY 1) g JOIN {principal} p ON p.id = g.principal_id
				LEFT JOIN {platform_connection} n ON n.id = p.connection_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = p.tenant_id AND sp.subject_id = p.id LEFT JOIN {all_baseline} b ON b.tenant_id = p.tenant_id AND b.principal_id = p.id WHERE true`,
			"(g.waiting > 0) DESC, g.worst, g.last_at DESC, g.principal_id", args)
	})
}

func (a *API) odd(c *web.Ctx, f func(web.Page, string, string, *store.Args) (any, error)) (any, error) {
	args := &store.Args{}
	from, base, w, pg, err := a.anomalyWhere(c, args)
	if err != nil {
		return nil, err
	}
	own := &store.Args{List: args.List[:highest(base)]}
	counts := soon(func() (any, error) { return a.anomalyCounts(c, from, base, own) })
	out, err := f(pg, from, w, args)
	return with(out, err, "counts", counts)
}

// highest is the highest number of a bind parameter in a condition.
func highest(sql string) int {
	n := 0
	for i := 0; i < len(sql); i++ {
		if sql[i] != '$' {
			continue
		}
		v := 0
		for i+1 < len(sql) && sql[i+1] >= '0' && sql[i+1] <= '9' {
			i++
			v = v*10 + int(sql[i]-'0')
		}
		n = max(n, v)
	}
	return n
}

func (a *API) actOnAnomalies(c *web.Ctx) (any, error) {
	in, err := readAct(c)
	if err != nil {
		return nil, err
	}
	if !oneOf(in.Action, "expected", "suspicious", "new") {
		return nil, web.Bad("action must be expected, suspicious or new")
	}
	n := 0
	err = c.DB.Tx(c, func(tx pgx.Tx) error {
		rows, err := tx.Query(c, c.SQL(`UPDATE {behaviour_anomaly} x SET status = $3::varchar, note = $4, decided_by = CASE WHEN $3::varchar = 'new' THEN NULL ELSE $5 END, decided_at = CASE WHEN $3::varchar = 'new' THEN NULL ELSE now() END WHERE tenant_id = $1 AND id = ANY($2) RETURNING id, title, principal_id`), c.Tenant.ID, in.IDs, in.Action, in.Note, c.User.Email)
		if err != nil {
			return err
		}
		type row struct{ ID, Title, Principal string }
		done, err := pgx.CollectRows(rows, pgx.RowToStructByPos[row])
		if err != nil {
			return err
		}
		more, err := decide(c, tx, in, c.User.Email)
		if err != nil {
			return err
		}
		for _, r := range more {
			done = append(done, row(r))
		}
		n = len(done)
		for _, r := range done {
			if err := audit.Write(c, tx, c.DB.Registry, audit.By(c, "anomaly."+in.Action, "anomaly", r.ID, r.Title, obj{"note": in.Note})); err != nil {
				return err
			}
			// the alert of an identity goes once nothing about it is left to judge
			if _, err := tx.Exec(c, c.SQL(`UPDATE {alert} SET status = 'closed', closed_by = $3, closed_at = now(), updated_at = now() WHERE tenant_id = $1 AND kind = 'anomaly' AND subject_id = $2 AND status <> 'closed'
				AND NOT EXISTS (SELECT 1 FROM {behaviour_anomaly} x WHERE x.principal_id = $2 AND x.status <> 'expected')`), c.Tenant.ID, r.Principal, c.User.Email); err != nil {
				return err
			}
		}
		return nil
	})
	return obj{"changed": n}, err
}
