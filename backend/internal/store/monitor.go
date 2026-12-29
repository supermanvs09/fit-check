package store

import (
	"context"
	"strings"
	"sync"
	"time"
)

// The NHI monitor is another service. It writes what it sees into tables of
// its own in the schema of the company, and this service only reads them.
//
// Some pages show the same thing from two sources: what this service worked
// out from the activity it collected, and what the monitor stored. The names
// below stand for both together. They are used like tables:
//
//	SELECT count(*) FROM {all_alert} a WHERE a.tenant_id = $1
//
// They are put together here and not as views in the database, because a view
// would keep the monitor from changing its own tables.
//
// A connection the monitor watches is read from the monitor alone. Otherwise
// one sign-in would count twice.

// MonitorTables are the tables that must be there to read from the monitor.
var MonitorTables = []string{"events", "rules", "alerts", "alert_events", "baselines", "baseline_values", "monitor_state"}

func notWatched(col string) string {
	return " AND NOT (" + col + " = ANY(ARRAY(SELECT connection_id::text FROM {monitor_state})))"
}

// NotWatched is a condition that leaves out the connections the monitor
// watches. col is the column with the connection.
func (s Schema) NotWatched(col string) string {
	if !s.Monitored() {
		return ""
	}
	return notWatched(col)
}

type both struct{ own, monitor string }

var combined = map[string]both{
	// ── what identities did ─────────────────────────────────────────────
	"all_activity": {
		own: `SELECT id::text, tenant_id::text, connection_id::text, platform::text, at, principal_id::text, actor::text, service::text, action::text, resource::text, result::text, error_code::text, is_write, source_ip, country::text, user_agent::text, NULL::jsonb AS details
			FROM {activity_event} WHERE true`,
		monitor: `SELECT e.event_id::text, c.tenant_id::text, e.connection_id::text, c.platform::text, e.time, e.principal_id::text, coalesce(e.actor_name::text, ''),
				CASE WHEN e.category = 'change' THEN 'Directory changes' WHEN e.log_type = 'signin_sp' THEN 'App sign-ins' ELSE 'User sign-ins' END, e.action::text,
				coalesce(nullif(e.target_name::text, ''), CASE WHEN e.category <> 'change' THEN e.client_app_name::text END),
				CASE WHEN e.outcome = 'success' THEN 'success' WHEN e.outcome = 'failure' AND e.category = 'change' THEN 'error' WHEN e.outcome = 'failure' THEN 'denied' ELSE 'unknown' END,
				coalesce(nullif(e.failure_reason::text, ''), nullif(e.failure_code::text, '')), e.category = 'change',
				CASE WHEN e.ip::text ~ '^((25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(\.|$)){4}$' AND e.ip::text !~ '\.$' THEN e.ip::text::inet WHEN e.ip::text LIKE '%:%' THEN {address}(e.ip::text) END,
				e.country::text, e.user_agent::text,
				jsonb_strip_nulls(jsonb_build_object('native_action', nullif(e.native_action::text, ''), 'region', nullif(e.region::text, ''), 'city', nullif(e.city::text, ''), 'network', nullif(e.asn_org::text, ''), 'network_kind', nullif(e.network_class::text, ''),
					'app', nullif(e.client_app_name::text, ''), 'browser', nullif(e.browser::text, ''), 'device', nullif(e.device_os::text, ''), 'device_trust', nullif(e.device_trust::text, ''), 'sign_in_method', nullif(e.auth_method::text, ''), 'strength', nullif(e.auth_strength::text, ''),
					'credential', nullif(e.credential_type::text, ''), 'interactive', e.interactive, 'target_kind', nullif(e.target_type::text, ''), 'target_id', e.target_principal_id::text, 'code', nullif(e.failure_code::text, ''), 'flag', nullif(e.flag::text, '')))
			FROM {events} e JOIN {platform_connection} c ON c.id = e.connection_id`,
	},

	// ── what is normal ──────────────────────────────────────────────────
	// The monitor learns values per signal, such as country or device. The
	// four lists the pages compare are filled from the signals that mean the
	// same; the page of one identity shows all signals.
	"all_baseline": {
		own: `SELECT tenant_id::text, principal_id::text, platform::text, status::text, version, learned_from, learned_to, days_seen, days_needed, events, daily_mean::numeric, daily_stddev::numeric, error_rate::numeric, actions, resources, networks, countries, hours, updated_at, 'own'::text AS source, NULL::timestamptz AS status_since
			FROM {behaviour_baseline} WHERE NOT EXISTS (SELECT 1 FROM {baselines} m WHERE m.principal_id = {behaviour_baseline}.principal_id)`,
		monitor: `SELECT c.tenant_id::text, b.principal_id::text, c.platform::text, CASE b.state WHEN 'active' THEN 'ready' WHEN 'shadow' THEN 'trial' ELSE 'learning' END, 1, b.history_from::timestamptz, b.history_to::timestamptz, b.active_days::integer, NULL::integer, b.events_learned::bigint,
				(SELECT round(coalesce(sum(d.total), 0) / 30.0, 2) FROM {activity_daily} d WHERE d.tenant_id = c.tenant_id AND d.kind = 'identity' AND d.connection_id = b.connection_id AND d.name = b.principal_id AND d.day > (now() AT TIME ZONE 'UTC')::date - 30),
				(SELECT round(sqrt(greatest(coalesce(sum(d.total::numeric * d.total), 0) / 30.0 - (coalesce(sum(d.total), 0) / 30.0) ^ 2, 0)), 2) FROM {activity_daily} d WHERE d.tenant_id = c.tenant_id AND d.kind = 'identity' AND d.connection_id = b.connection_id AND d.name = b.principal_id AND d.day > (now() AT TIME ZONE 'UTC')::date - 30),
				(SELECT coalesce(round(sum(d.denied + d.errors) / nullif(sum(d.total), 0), 4), 0) FROM {activity_daily} d WHERE d.tenant_id = c.tenant_id AND d.kind = 'identity' AND d.connection_id = b.connection_id AND d.name = b.principal_id AND d.day > (now() AT TIME ZONE 'UTC')::date - 30),
				` + learned("'app'", "NULL") + `, ` + learned("'resource'", "NULL") + `, ` + learned("'asn'", "(SELECT h.networks->>v.value::text FROM {monitor_habit} h WHERE h.principal_id = b.principal_id)") + `, ` + learned("'country'", "NULL") + `,
				coalesce((SELECT h.hours FROM {monitor_habit} h WHERE h.principal_id = b.principal_id), '[]'::jsonb), coalesce(b.last_scored_at, b.state_since)::timestamptz, 'monitor', b.state_since::timestamptz
			FROM {baselines} b JOIN {platform_connection} c ON c.id = b.connection_id`,
	},

	// ── what was not normal ─────────────────────────────────────────────
	"all_anomaly":   {own: ownAnomaly + " WHERE true", monitor: watched("live")},
	"trial_anomaly": {own: ownAnomaly + " WHERE false", monitor: watched("shadow")},

	// ── alerts ──────────────────────────────────────────────────────────
	"all_alert":   {own: ownAlert + " WHERE true", monitor: raised("live")},
	"trial_alert": {own: ownAlert + " WHERE false", monitor: raised("shadow")},
}

func learned(signal, words string) string {
	return `(SELECT coalesce(jsonb_agg(jsonb_build_object('name', coalesce(x.words, x.value), 'count', x.count, 'share', round(x.count / nullif(x.total, 0), 3)) ORDER BY x.count DESC, x.value), '[]'::jsonb) FROM (SELECT v.value::text AS value, ` + words + ` AS words, v.count::numeric AS count, sum(v.count) OVER () AS total
					FROM {baseline_values} v WHERE v.principal_id = b.principal_id AND v.signal = ` + signal + ` AND v.status = 'learned' ORDER BY v.count DESC LIMIT 40) x)`
}

const ownAnomaly = `SELECT id::text, tenant_id::text, principal_id::text, platform::text, kind::text, severity::text, title, observed, expected, score::numeric, first_at, last_at, event_count, status::text, decided_by::text, decided_at, note, 'own'::text AS source, NULL::text AS rule_id, NULL::text AS rule_title, NULL::text AS about, NULL::text AS signal, NULL::jsonb AS evidence
			FROM {behaviour_anomaly}`

const ownAlert = `SELECT id::text, tenant_id::text, kind::text, severity::text, platform::text, connection_id::text, subject_type::text, subject_id::text, subject_name::text, title, detail, ref_type::text, ref_id::text, status::text, assigned_to::text, created_at, updated_at, closed_by::text, closed_at,
				'own'::text AS source, created_at AS last_at, 1 AS event_count, NULL::text AS rule_id, NULL::text AS rule_title, NULL::text AS about, NULL::jsonb AS evidence, ''::text AS note
			FROM {alert}`

// decided is the state of a monitor alert after what people here decided.
const decided = `coalesce(d.status::text, CASE WHEN a.status = 'open' THEN 'open' ELSE 'closed' END)`

// raised are all alerts of the monitor, live ones or those on trial.
func raised(mode string) string {
	return `SELECT a.alert_id::text, c.tenant_id::text, CASE WHEN r.kind = 'baseline' THEN 'anomaly' ELSE 'activity' END, a.severity::text, c.platform::text, a.connection_id::text, CASE WHEN p.id IS NULL THEN '' ELSE 'principal' END, coalesce(p.id::text, ''), coalesce(p.display_name::text, ''), a.title::text, coalesce(a.detail::text, ''),
				'monitor_alert', a.alert_id::text, ` + decided + `, coalesce(d.assigned_to, a.assigned_to)::text, a.first_seen, greatest(a.updated_at, d.decided_at), CASE WHEN d.status = 'closed' THEN d.decided_by WHEN d.status IS NULL THEN a.resolved_by END::text, CASE WHEN d.status = 'closed' THEN d.decided_at WHEN d.status IS NULL THEN a.resolved_at END,
				'monitor', a.last_seen, a.event_count::integer, a.rule_id::text, r.title::text, r.description::text, a.evidence::jsonb, coalesce(nullif(d.note, ''), a.resolution_note::text, '')
			FROM {alerts} a JOIN {platform_connection} c ON c.id = a.connection_id LEFT JOIN {rules} r ON r.rule_id = a.rule_id LEFT JOIN {principal} p ON p.id = a.principal_id LEFT JOIN {alert_decision} d ON d.alert_id = a.alert_id
			WHERE a.mode = '` + mode + `'`
}

// watched are the alerts of the monitor that say "this is new for it".
//
// The signal is the kind of value that was new. The monitor writes it into the
// evidence, or else it is the one under which it keeps that value.
func watched(mode string) string {
	return `SELECT x.id, x.tenant_id, x.principal_id, x.platform,
				CASE WHEN x.signal IN ('app','client_app') THEN 'new_app' WHEN x.signal = 'resource' THEN 'new_resource' WHEN x.signal IN ('asn','network_class','ip') THEN 'new_network' WHEN x.signal LIKE 'country%' THEN 'new_country' WHEN x.signal IN ('device_os','browser','device_trust','user_agent_family') THEN 'new_device'
					WHEN x.signal IN ('auth_method','credential_type','credential_key') THEN 'new_method' WHEN x.signal = 'failure_code' THEN 'errors' WHEN x.said ~* '(schedule|hour|weekend|night)' THEN 'unusual_hour' WHEN x.said ~* '(volume|burst|spike|many)' THEN 'volume' ELSE 'other' END,
				x.severity, x.title, x.observed, x.expected, x.score, x.first_at, x.last_at, x.event_count, x.status, x.decided_by, x.decided_at, x.note, 'monitor', x.rule_id, x.rule_title, x.about, x.signal, x.evidence
			FROM (SELECT a.alert_id::text AS id, c.tenant_id::text AS tenant_id, a.principal_id::text AS principal_id, c.platform::text AS platform, a.severity::text AS severity, a.title::text AS title, coalesce(a.evidence::jsonb->>'value', '') AS observed,
					coalesce((SELECT string_agg(n->>'value' || CASE WHEN n->>'days' IS NOT NULL THEN ' (' || (n->>'days') || CASE WHEN n->>'days' = '1' THEN ' day)' ELSE ' days)' END ELSE '' END, ', ' ORDER BY o) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.evidence::jsonb->'normal') = 'array' THEN a.evidence::jsonb->'normal' ELSE '[]'::jsonb END) WITH ORDINALITY t(n, o) WHERE o <= 5), '') AS expected,
					CASE WHEN jsonb_typeof(a.evidence::jsonb->'score') = 'number' THEN round((a.evidence::jsonb->>'score')::numeric, 2) ELSE 0 END AS score, a.first_seen AS first_at, a.last_seen AS last_at, a.event_count::integer AS event_count,
					CASE WHEN d.verdict IS NOT NULL THEN d.verdict::text WHEN ` + decided + ` = 'closed' THEN 'closed' ELSE 'new' END AS status, CASE WHEN d.verdict IS NOT NULL OR d.status = 'closed' THEN d.decided_by END::text AS decided_by, CASE WHEN d.verdict IS NOT NULL OR d.status = 'closed' THEN d.decided_at END AS decided_at, coalesce(d.note, '') AS note,
					a.rule_id::text AS rule_id, r.title::text AS rule_title, r.description::text AS about, a.evidence::jsonb AS evidence, coalesce(r.title::text, '') || ' ' || a.title::text AS said,
					coalesce(a.evidence::jsonb->>'signal', (SELECT v.signal::text FROM {baseline_values} v WHERE v.principal_id = a.principal_id AND v.value = a.evidence::jsonb->>'value' ORDER BY (v.status = 'learned'), length(v.signal::text) LIMIT 1)) AS signal
				FROM {alerts} a JOIN {rules} r ON r.rule_id = a.rule_id AND r.kind = 'baseline' JOIN {platform_connection} c ON c.id = a.connection_id JOIN {principal} p ON p.id = a.principal_id LEFT JOIN {alert_decision} d ON d.alert_id = a.alert_id WHERE a.mode = '` + mode + `') x`
}

// combine writes out one of the names above.
func (s Schema) combine(name string) (string, bool) {
	q, ok := s.secrets(name)
	if !ok {
		q, ok = s.incidents(name)
	}
	if ok {
		return "(" + s.SQL(q) + ")", true
	}
	b, ok := combined[name]
	if !ok {
		return "", false
	}
	if !s.Monitored() {
		own := b.own
		if name == "all_baseline" {
			own = own[:strings.Index(own, " WHERE NOT EXISTS")]
		}
		return s.SQL("(" + own + ")"), true
	}
	if name == "all_activity" {
		b.own += notWatched("connection_id")
	}
	return s.SQL("(" + b.own + " UNION ALL " + b.monitor + ")"), true
}

// seen remembers for which schemas the monitor's tables were found.
var seen = struct {
	sync.RWMutex
	at      map[string]time.Time
	is      map[string]bool
	scanned map[string]bool            // see posture.go
	itdr    map[string]itdr            // see itdr.go
	secrets map[string]map[string]bool // the tables of the secret scanner, see secrets.go
}{at: map[string]time.Time{}, is: map[string]bool{}, scanned: map[string]bool{}, secrets: map[string]map[string]bool{}, itdr: map[string]itdr{}}

// Monitored reports whether the monitor's tables are in this schema.
func (s Schema) Monitored() bool {
	seen.RLock()
	defer seen.RUnlock()
	return seen.is[s.name]
}

// Look checks for the monitor's tables, at most once a minute per schema. The
// monitor may be set up long after this service.
func (d *DB) Look(ctx context.Context, s Schema) error {
	seen.RLock()
	fresh := time.Since(seen.at[s.name]) < time.Minute
	seen.RUnlock()
	if fresh {
		return nil
	}
	return d.LookNow(ctx, s)
}

// LookNow is Look without waiting for the minute to be over.
func (d *DB) LookNow(ctx context.Context, s Schema) error {
	var n int
	var scanned bool
	var names []string
	if err := d.Pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM unnest($2::text[]) t WHERE to_regclass($1 || '.' || t) IS NOT NULL), (`+scannedSQL+`),
			(SELECT coalesce(array_agg(relname::text), '{}') FROM pg_class WHERE relnamespace = to_regnamespace($1) AND relkind IN ('r','p') AND relname LIKE 'secscan\_%')`, s.name, MonitorTables).Scan(&n, &scanned, &names); err != nil {
		return err
	}
	secrets := map[string]bool{}
	for _, t := range names {
		secrets[t] = true
	}
	seen.Lock()
	seen.at[s.name], seen.is[s.name], seen.scanned[s.name], seen.secrets[s.name] = time.Now(), n == len(MonitorTables), scanned, secrets
	seen.Unlock()
	return nil
}
