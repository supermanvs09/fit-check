package api

import (
	"encoding/json"
	"net/netip"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/ids"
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

// ── investigations ──────────────────────────────────────────────────────

func (a *API) investigations(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, status, q := p.Page(), p.CSVOf("status", "open", "contained", "closed"), p.Text("search")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "i.tenant_id = " + args.Add(c.Tenant.ID) + anyOf(args, "i.status", status) + search(args, q, "i.title", "i.summary", "i.number::text")
	out := listSoon(c, pg, "i.id", `i.id, i.number, i.title, i.severity, i.status, i.verdict, i.lead, i.window_from, i.window_to, i.created_by, i.created_at, i.updated_at, i.closed_at, (SELECT count(*) FROM {investigation_note} n WHERE n.investigation_id = i.id) AS notes,
		(SELECT coalesce(json_agg(json_build_object('id', p.id, 'name', p.display_name, 'platform', p.platform, 'type', p.principal_type) ORDER BY s.added_at), '[]') FROM {investigation_subject} s JOIN {principal} p ON p.id = s.principal_id WHERE s.investigation_id = i.id) AS subjects`,
		"{investigation} i WHERE "+w, "(i.status = 'closed'), i.updated_at DESC, i.id", args)
	args = &store.Args{}
	return a.counted(c, out, `SELECT count(*) AS total, count(*) FILTER (WHERE status = 'open') AS open, count(*) FILTER (WHERE status = 'contained') AS contained, count(*) FILTER (WHERE status = 'closed') AS closed,
			(SELECT count(DISTINCT s.principal_id) FROM {investigation_subject} s JOIN {investigation} x ON x.id = s.investigation_id WHERE x.tenant_id = $1 AND x.status <> 'closed') AS identities
		FROM {investigation} WHERE tenant_id = `+args.Add(c.Tenant.ID), args)
}

type investigationInput struct {
	Title    *string    `json:"title"`
	Summary  *string    `json:"summary"`
	Severity *string    `json:"severity"`
	Status   *string    `json:"status"`
	Verdict  *string    `json:"verdict"`
	Lead     *string    `json:"lead"`
	From     *time.Time `json:"window_from"`
	To       *time.Time `json:"window_to"`
	Subjects []string   `json:"principal_ids"`
}

func (a *API) checkInvestigation(c *web.Ctx, in *investigationInput) error {
	for _, v := range []*string{in.Title, in.Summary} {
		if v != nil {
			*v = strings.TrimSpace(*v)
		}
	}
	switch {
	case in.Title != nil && (*in.Title == "" || len(*in.Title) > 255):
		return web.Bad("Give it a title of at most 255 characters")
	case in.Summary != nil && len(*in.Summary) > 10_000:
		return web.Bad("The summary is too long")
	case in.Severity != nil && !oneOf(*in.Severity, "critical", "high", "medium", "low"):
		return web.Bad("severity must be critical, high, medium or low")
	case in.Status != nil && !oneOf(*in.Status, "open", "contained", "closed"):
		return web.Bad("status must be open, contained or closed")
	case in.Verdict != nil && !oneOf(*in.Verdict, "compromised", "misuse", "harmless"):
		return web.Bad("verdict must be compromised, misuse or harmless")
	case in.From != nil && in.To != nil && !in.From.Before(*in.To):
		return web.Bad("The time span ends before it begins")
	}
	if in.Lead != nil && *in.Lead != "" {
		return a.isPerson(c, *in.Lead)
	}
	return nil
}

func (a *API) addInvestigation(c *web.Ctx) (any, error) {
	var in investigationInput
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if err := a.checkInvestigation(c, &in); err != nil {
		return nil, err
	}
	if in.Title == nil || len(in.Subjects) == 0 || len(in.Subjects) > 50 {
		return nil, web.Bad("A title and between 1 and 50 identities are needed")
	}
	if in.To == nil {
		in.To = ptr(time.Now())
	}
	if in.From == nil {
		in.From = ptr(in.To.AddDate(0, 0, -7))
	}
	id := ids.New("inv")
	err := change(c, "investigation.opened", "investigation", id, *in.Title, nil, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, c.SQL("INSERT INTO {investigation} (id, tenant_id, title, summary, severity, lead, window_from, window_to, created_by) VALUES ($1,$2,$3,coalesce($4,''),coalesce($5,'high'),coalesce(nullif($6,''),$9),$7,$8,$9)"),
			id, c.Tenant.ID, *in.Title, in.Summary, in.Severity, in.Lead, in.From, in.To, c.User.Email); err != nil {
			return err
		}
		return a.suspects(c, tx, id, in.Subjects)
	})
	return obj{"id": id}, err
}

func (a *API) suspects(c *web.Ctx, tx pgx.Tx, id string, principals []string) error {
	tag, err := tx.Exec(c, c.SQL(`INSERT INTO {investigation_subject} (investigation_id, tenant_id, principal_id, added_by) SELECT $1, $2::varchar, p.id, $4 FROM {principal} p WHERE p.tenant_id = $2::varchar AND p.id = ANY($3) ON CONFLICT DO NOTHING`), id, c.Tenant.ID, principals, c.User.Email)
	if err == nil && tag.RowsAffected() == 0 {
		return web.Bad("These identities are part of it already, or do not exist any more")
	}
	return err
}

func (a *API) investigation(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id := c.R.PathValue("id")
	// Who and when, worked out once before anything is read, so that the calls
	// come from the index and not from a pass over all of them.
	const (
		who   = "ANY(ARRAY(SELECT principal_id::text FROM {investigation_subject} WHERE tenant_id = $1 AND investigation_id = $2))"
		since = "(SELECT window_from FROM {investigation} WHERE tenant_id = $1 AND id = $2)"
		until = "(SELECT window_to FROM {investigation} WHERE tenant_id = $1 AND id = $2)"
	)
	var raw, line json.RawMessage
	err := web.Together(func() (err error) {
		raw, err = c.One(`SELECT i.*, (SELECT coalesce(json_agg(x), '[]') FROM (SELECT n.id, n.kind, n.body, n.event_id, n.author, n.at FROM {investigation_note} n WHERE n.investigation_id = i.id ORDER BY n.id DESC) x) AS notes,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT p.id, p.display_name AS name, p.platform, p.principal_type AS type, p.owner_team, p.is_privileged, p.last_active_at, sp.score, sp.band, s.added_by, s.added_at,
				(SELECT count(*) FROM {all_activity} e WHERE e.tenant_id = i.tenant_id AND e.principal_id = p.id AND e.at BETWEEN `+since+` AND `+until+`) AS events,
				(SELECT count(*) FROM {all_anomaly} y WHERE y.principal_id = p.id AND y.last_at >= i.window_from AND y.first_at <= i.window_to) AS anomalies
				FROM {investigation_subject} s JOIN {principal} p ON p.id = s.principal_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = i.tenant_id AND sp.subject_id = p.id WHERE s.investigation_id = i.id ORDER BY s.added_at, p.id) x) AS subjects,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT DISTINCT ON (o.id) o.id, o.name, o.kind, o.type, o.platform, l.relation, r.sensitivity, l.attributes->'writes' AS writes FROM {investigation_subject} s JOIN {ispm_subject_links} l ON l.tenant_id = i.tenant_id AND l.from_id = s.principal_id AND l.relation IN ('can_reach','reads_secret','holds_role')
				JOIN {object_index} o ON o.id = l.to_id LEFT JOIN {resource} r ON r.id = o.id WHERE s.investigation_id = i.id ORDER BY o.id LIMIT 100) x) AS reach,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT host(e.source_ip) AS ip, e.country, count(*) AS events, count(*) FILTER (WHERE e.result = 'denied') AS denied, min(e.at) AS first_at, max(e.at) AS last_at,
				NOT EXISTS (SELECT 1 FROM {all_activity} b WHERE b.tenant_id = $1 AND b.principal_id = `+who+` AND b.source_ip = e.source_ip AND b.at < `+since+`) AS is_new
				FROM {all_activity} e WHERE e.tenant_id = $1 AND e.at BETWEEN `+since+` AND `+until+` AND e.principal_id = `+who+` AND e.source_ip IS NOT NULL
				GROUP BY e.source_ip, e.country ORDER BY 7 DESC, 3 DESC LIMIT 30) x) AS addresses
		FROM {investigation} i WHERE i.tenant_id = $1 AND i.id = $2`, c.Tenant.ID, id)
		return err
	}, func() (err error) {
		// one line of time: what looked odd, what was changed, and every refused or writing call
		line, err = c.List(`SELECT * FROM (
			SELECT 'anomaly' AS kind, x.id, x.first_at AS at, x.principal_id, p.display_name AS name, x.title, x.observed AS detail, x.severity FROM {all_anomaly} x JOIN {principal} p ON p.id = x.principal_id WHERE x.principal_id = `+who+` AND x.last_at >= `+since+` AND x.first_at <= `+until+`
			UNION ALL SELECT 'change', o.id::text, o.detected_at, coalesce(o.principal_id, o.object_id), o.display_name, o.change_type || ' ' || replace(o.object_class, '_', ' '), coalesce(o.actor, ''), NULL FROM {object_change} o WHERE o.tenant_id = $1 AND (o.principal_id = `+who+` OR o.object_id = `+who+`) AND o.detected_at BETWEEN `+since+` AND `+until+`
			UNION ALL SELECT 'alert', l.id, l.created_at, l.subject_id, l.subject_name, l.title, l.detail, l.severity FROM {all_alert} l WHERE l.tenant_id = $1 AND l.subject_id = `+who+` AND l.created_at BETWEEN `+since+` AND `+until+`
			UNION ALL (SELECT 'event', e.id, e.at, e.principal_id, e.actor, e.action, concat_ws(', ', nullif(e.resource, ''), host(e.source_ip), e.country, CASE e.result WHEN 'denied' THEN 'refused' WHEN 'error' THEN 'failed' END), CASE WHEN e.result = 'denied' THEN 'medium' END FROM {all_activity} e
				WHERE e.tenant_id = $1 AND e.principal_id = `+who+` AND e.at BETWEEN `+since+` AND `+until+` AND (e.result = 'denied' OR EXISTS (SELECT 1 FROM {all_anomaly} x WHERE x.principal_id = e.principal_id AND e.at BETWEEN x.first_at AND x.last_at)) ORDER BY e.at DESC LIMIT 200)
		) t ORDER BY at DESC, kind LIMIT 300`, c.Tenant.ID, id)
		return err
	})
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, web.Missing("INVESTIGATION_NOT_FOUND", "This investigation does not exist any more")
	}
	out := obj{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	out["timeline"] = line
	return out, nil
}

func (a *API) changeInvestigation(c *web.Ctx) (any, error) {
	var in investigationInput
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if err := a.checkInvestigation(c, &in); err != nil {
		return nil, err
	}
	id := c.R.PathValue("id")
	err := c.DB.Tx(c, func(tx pgx.Tx) error {
		var title, status string
		var verdict *string
		err := tx.QueryRow(c, c.SQL("SELECT title, status, verdict FROM {investigation} WHERE tenant_id = $1 AND id = $2 FOR UPDATE"), c.Tenant.ID, id).Scan(&title, &status, &verdict)
		if err == pgx.ErrNoRows {
			return web.Missing("INVESTIGATION_NOT_FOUND", "This investigation does not exist any more")
		}
		if err != nil {
			return err
		}
		if in.Status != nil && *in.Status == "closed" && in.Verdict == nil && verdict == nil {
			return web.Bad("Choose what it turned out to be before you close it")
		}
		if _, err := tx.Exec(c, c.SQL(`UPDATE {investigation} SET title = coalesce($2, title), summary = coalesce($3, summary), severity = coalesce($4, severity), status = coalesce($5, status), verdict = coalesce($6, verdict), lead = CASE WHEN $7::text IS NULL THEN lead ELSE nullif($7, '') END,
			window_from = coalesce($8, window_from), window_to = coalesce($9, window_to), closed_at = CASE WHEN coalesce($5, status) = 'closed' THEN coalesce(closed_at, now()) END, updated_at = now() WHERE id = $1`), id, in.Title, in.Summary, in.Severity, in.Status, in.Verdict, in.Lead, in.From, in.To); err != nil {
			return err
		}
		if in.Status != nil && *in.Status != status {
			body := "Status: " + status + " → " + *in.Status
			if in.Verdict != nil {
				body += ", " + *in.Verdict
			}
			if _, err := tx.Exec(c, c.SQL("INSERT INTO {investigation_note} (investigation_id, tenant_id, kind, body, author) VALUES ($1,$2,'status',$3,$4)"), id, c.Tenant.ID, body, c.User.Email); err != nil {
				return err
			}
		}
		raw, _ := json.Marshal(in)
		d := obj{}
		_ = json.Unmarshal(raw, &d)
		for k, v := range d {
			if v == nil {
				delete(d, k)
			}
		}
		return audit.Write(c, tx, c.DB.Registry, audit.By(c, "investigation.changed", "investigation", id, title, d))
	})
	return obj{"id": id}, err
}

func (a *API) addSuspects(c *web.Ctx) (any, error) {
	var in struct {
		Principals []string `json:"principal_ids"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	id, title, err := a.openCase(c)
	if err != nil {
		return nil, err
	}
	return obj{"id": id}, change(c, "investigation.identities_added", "investigation", id, title, obj{"count": len(in.Principals)}, func(tx pgx.Tx) error { return a.suspects(c, tx, id, in.Principals) })
}

func (a *API) openCase(c *web.Ctx) (string, string, error) {
	id, title := c.R.PathValue("id"), ""
	err := c.DB.Pool.QueryRow(c, c.SQL("SELECT title FROM {investigation} WHERE tenant_id = $1 AND id = $2"), c.Tenant.ID, id).Scan(&title)
	if err == pgx.ErrNoRows {
		err = web.Missing("INVESTIGATION_NOT_FOUND", "This investigation does not exist any more")
	}
	return id, title, err
}

func (a *API) addNote(c *web.Ctx) (any, error) {
	var in struct {
		Kind  string `json:"kind"`
		Body  string `json:"body"`
		Event string `json:"event_id"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if in.Body = strings.TrimSpace(in.Body); in.Body == "" || len(in.Body) > 10_000 {
		return nil, web.Bad("The note is empty or too long")
	}
	if in.Kind == "" {
		in.Kind = "note"
	}
	if !oneOf(in.Kind, "note", "evidence") {
		return nil, web.Bad("kind must be note or evidence")
	}
	id, title, err := a.openCase(c)
	if err != nil {
		return nil, err
	}
	return obj{"id": id}, change(c, "investigation.noted", "investigation", id, title, nil, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, c.SQL("INSERT INTO {investigation_note} (investigation_id, tenant_id, kind, body, event_id, author) VALUES ($1,$2,$3,$4,nullif($5,''),$6)"), id, c.Tenant.ID, in.Kind, in.Body, in.Event, c.User.Email); err != nil {
			return err
		}
		_, err := tx.Exec(c, c.SQL("UPDATE {investigation} SET updated_at = now() WHERE id = $1"), id)
		return err
	})
}
