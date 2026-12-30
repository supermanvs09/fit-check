package store

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// The threat detection (ITDR) of the company is another service. It writes the
// rules that fired and groups them into incidents, in tables of its own in the
// schema of the company. This service reads them; it writes only that an
// incident is resolved, and the columns of a finding that are meant for people.
//
// The tables are called itdr_alerts and so on; the first version of the engine
// called them itdr_test_alerts. The columns differ between versions too. So
// every value is asked for under the names it may have: the first one that is
// there is taken, and a value that is not there is empty and never an error.
// These names stand for the tables, in one shape:
//
//	{incident}           one attack
//	{incident_alert}     one rule that fired in one session
//	{incident_action}    what can be done about an incident
//	{incident_event}     its history
//	{incident_relation}  incidents that share something
//	{incident_hop}       a step from one machine to the next
//	{triggered}          one rule on one account
var itdrTables = map[string][]string{
	"incident": {"itdr_correlated_incidents", "itdr_test_correlated_incidents"}, "incident_alert": {"itdr_alerts", "itdr_test_alerts"}, "incident_action": {"itdr_incident_mitigations", "itdr_test_incident_mitigations"},
	"incident_event": {"itdr_incident_activity", "itdr_test_incident_activity"}, "incident_relation": {"itdr_incident_relations", "itdr_test_incident_relations"}, "incident_hop": {"itdr_movement_hops", "itdr_test_movement_hops"}, "triggered": {"itdr_findings"},
}

type itdr struct {
	at   time.Time
	cols map[string]map[string]string // table, column, type
}

// table is the one of its names that a table has here, or else the first.
func (x itdr) table(name string) string {
	names := itdrTables[name]
	for _, n := range names {
		if x.cols[n] != nil {
			return n
		}
	}
	if names == nil {
		return ""
	}
	return names[0]
}

// LookForIncidents finds out which of these tables the schema of a company
// has, and their columns, at most once a minute.
func (d *DB) LookForIncidents(ctx context.Context, t *Tenant) error {
	seen.RLock()
	old, ok := seen.itdr[t.Schema.name]
	seen.RUnlock()
	if ok && time.Since(old.at) < time.Minute {
		return nil
	}
	found := itdr{at: time.Now(), cols: map[string]map[string]string{}}
	tables := make([]string, 0, len(itdrTables))
	for _, x := range itdrTables {
		tables = append(tables, x...)
	}
	rows, err := d.Pool.Query(ctx, "SELECT table_name::text, column_name::text, data_type::text FROM information_schema.columns WHERE table_schema = $1 AND table_name = ANY($2)", Direct([]any{t.Schema.name, tables})...)
	if err != nil {
		return err
	}
	var tab, col, typ string
	if _, err := pgx.ForEachRow(rows, []any{&tab, &col, &typ}, func() error {
		if found.cols[tab] == nil {
			found.cols[tab] = map[string]string{}
		}
		found.cols[tab][col] = typ
		return nil
	}); err != nil {
		return err
	}
	seen.Lock()
	seen.itdr[t.Schema.name] = found
	seen.Unlock()
	return nil
}

// ForgetIncidents makes the next look a real one.
func (d *DB) ForgetIncidents(s Schema) {
	seen.Lock()
	delete(seen.itdr, s.name)
	seen.Unlock()
}

func (s Schema) itdr() itdr {
	seen.RLock()
	defer seen.RUnlock()
	return seen.itdr[s.name]
}

// Incidents reports whether one of the tables above is there.
func (s Schema) Incidents(name string) bool {
	x := s.itdr()
	return x.cols[x.table(name)] != nil
}

// IncidentTable is the full name of a table and those of the given columns
// that it has, for the few places that write.
func (s Schema) IncidentTable(name string, columns ...string) (string, map[string]string) {
	x, has := s.itdr(), map[string]string{}
	for _, c := range columns {
		if t := x.cols[x.table(name)][c]; t != "" {
			has[c] = t
		}
	}
	return s.name + "." + x.table(name), has
}

// reads picks columns of one table t by the names they may have.
type reads map[string]string

func (r reads) pick(null string, f func(col, typ string) string, names []string) string {
	var out []string
	for _, n := range names {
		if typ, ok := r[n]; ok {
			out = append(out, f(`t."`+n+`"`, typ))
		}
	}
	switch len(out) {
	case 0:
		return "NULL::" + null
	case 1:
		return out[0]
	}
	return "coalesce(" + strings.Join(out, ", ") + ")"
}

func (r reads) text(names ...string) string {
	return r.pick("text", func(c, _ string) string { return "nullif(" + c + "::text, '')" }, names)
}

func (r reads) time(names ...string) string {
	return r.pick("timestamptz", func(c, typ string) string {
		switch {
		case typ == "timestamp with time zone":
			return c
		case strings.HasPrefix(typ, "timestamp"):
			return "(" + c + " AT TIME ZONE 'UTC')"
		}
		return "(" + Moment(c+"::text") + ")"
	}, names)
}

func (r reads) number(names ...string) string {
	return r.pick("numeric", func(c, _ string) string {
		return "CASE WHEN " + c + `::text ~ '^-?\d{1,15}(\.\d+)?$' THEN ` + c + "::text::numeric END"
	}, names)
}

func (r reads) flag(names ...string) string {
	return r.pick("boolean", func(c, _ string) string {
		return "(lower(" + c + "::text) IN ('true','t','1','yes','auto','automatic','automated'))"
	}, names)
}

func (r reads) json(names ...string) string {
	return r.pick("jsonb", func(c, _ string) string { return "to_jsonb(" + c + ")" }, names) // JSON kept as text stays a text here
}

// said is what came out of something. Where that is kept as JSON only the part
// that is written for people is read.
func (r reads) said(names ...string) string {
	return r.pick("text", func(c, typ string) string {
		if strings.HasPrefix(typ, "json") {
			return "coalesce(" + c + "->>'error', " + c + "->>'message', " + c + "->>'detail')"
		}
		return "nullif(" + c + "::text, '')"
	}, names)
}

// targets reads what a mitigation is for, from a list of names or of objects.
func (r reads) targets(what string) string {
	if !strings.HasPrefix(r["targets"], "json") {
		return "NULL::text"
	}
	list := " FROM jsonb_array_elements(CASE WHEN jsonb_typeof(to_jsonb(t.targets)) = 'array' THEN to_jsonb(t.targets) ELSE '[]' END) e"
	if what == "type" {
		return "(SELECT min(coalesce(e->>'type', e->>'kind'))" + list + " WHERE jsonb_typeof(e) = 'object')"
	}
	return "(SELECT string_agg(DISTINCT " + clean("CASE jsonb_typeof(e) WHEN 'object' THEN coalesce(e->>'name', e->>'value', e->>'label', e->>'account', e->>'host', e->>'id') ELSE e#>>'{}' END") + ", ', ')" + list + ")"
}

// stolen says whose key was used, where the engine found that out.
func stolen(r reads) string {
	if r["key_stolen_by"] == "" {
		return "NULL::text"
	}
	return "'With a key that ' || " + clean(r.text("key_stolen_by")) + " || ' took' || coalesce(' from ' || " + r.text("key_theft_ip") + ", '') || coalesce(' on ' || to_char(" + r.time("key_stolen_at") + " AT TIME ZONE 'UTC', 'FMDD Mon YYYY HH24:MI') || ' UTC', '') || coalesce(', see ' || " + r.text("key_link_incident") + ", '')"
}

// company is empty where the table says nothing about companies: the schema
// belongs to one of them.
func (r reads) company() string {
	if _, ok := r["tenant_id"]; ok {
		return "coalesce(t.tenant_id::text, '?')"
	}
	return "''::text"
}

func level(col string) string {
	return "CASE lower(" + col + ") WHEN 'critical' THEN 'critical' WHEN 'high' THEN 'high' WHEN 'medium' THEN 'medium' WHEN 'low' THEN 'low' WHEN 'info' THEN 'low' WHEN 'informational' THEN 'low' ELSE 'medium' END"
}

// word finds a word in rule ids like okta_push_01 too, where \m would not.
func word(col, words string) string { return col + ` ~* '(^|[^a-z])(` + words + `)([^a-z]|$)'` }

// platforms are the words that name one, in the order they are looked for.
var platforms = [][2]string{{"okta", "okta"}, {"entra", "entra|azure|m365|o365"}, {"ping", "ping|pingone|pingfederate|pingid"}, {"aws", "aws|cloudtrail|guardduty"}, {"kubernetes", "kubernetes|k8s|eks|aks|gke"}, {"github", "github|gh"}, {"gitlab", "gitlab"}, {"kong", "kong"},
	{"active_directory", "ad|active.?directory|windows|sysmon|kerberos|ldap"}}

// platformOf takes the platform the engine names, or else what the names of
// the log source, the rule and its category say. What is left is the Active
// Directory.
func platformOf(named, source, hints string) string {
	of := "CASE"
	for _, col := range []string{named, source, hints} {
		for _, p := range platforms {
			of += " WHEN " + word(col, p[1]) + " THEN '" + p[0] + "'"
		}
		if col == named { // one that is not known here is still a platform
			of += " WHEN " + named + " <> '' THEN lower(" + named + ")"
		}
	}
	return of + " ELSE 'active_directory' END"
}

// clean takes the long number of a directory off a name: S-1-5-21-…#jsmith.
func clean(col string) string { return `nullif(regexp_replace(` + col + `, '^S-1-[0-9-]+#', ''), '')` }

func (s Schema) incidents(name string) (string, bool) {
	x := s.itdr()
	table := x.table(name)
	if table == "" {
		return "", false
	}
	r, from := reads(x.cols[table]), "(SELECT 1 WHERE false) t"
	if r != nil {
		from = s.name + "." + table + " t"
	}
	q := ""
	switch name {
	case "incident":
		status, sev := "upper(coalesce("+r.text("status", "state")+", 'OPEN'))", r.text("severity", "max_severity")
		q = "SELECT " + r.text("incident_id", "id") + " AS id, " + r.company() + " AS tenant_id, coalesce(" + r.text("title", "incident_title", "name") + ", 'Incident') AS title, " + r.text("description", "summary", "narrative") + " AS summary, " +
			"CASE WHEN " + r.text("priority", "incident_priority") + " ~ '[1-4]' THEN 'P' || substring(" + r.text("priority", "incident_priority") + " from '[1-4]') ELSE CASE lower(" + sev + ") WHEN 'critical' THEN 'P1' WHEN 'high' THEN 'P2' WHEN 'medium' THEN 'P3' ELSE 'P4' END END AS priority, " +
			status + " AS status, CASE WHEN " + status + " = 'MERGED' THEN 'merged' WHEN " + status + " IN ('RESOLVED','CLOSED','DONE') THEN 'resolved' ELSE 'open' END AS state, " +
			r.time("first_seen", "started_at", "created_at") + " AS first_at, " + r.time("last_seen", "last_activity", "updated_at") + " AS last_at, " + r.number("critical_activity_count") + " AS critical, " +
			r.text("merged_into", "merged_into_incident_id", "merged_into_id", "parent_incident_id") + " AS merged_into, " + r.time("resolved_at", "closed_at") + " AS resolved_at, " + r.text("resolved_by", "closed_by") + " AS resolved_by, " + r.time("sla_due_at", "sla_deadline", "response_due_at", "due_at") + " AS due_at FROM " + from
	case "incident_alert":
		rule, tech := "coalesce("+r.text("rule_name", "rule_title", "use_case", "title", "name")+", "+r.text("rule_id")+", 'Rule')", r.text("mitre_id", "mitre_technique_id", "technique_id")
		tech = "coalesce(upper(substring(" + tech + ` from '[Tt]\d{4}(?:\.\d{3})?')), ` + tech + ")" // one rule may name several
		q = "SELECT " + r.text("alert_id", "id") + " AS id, " + r.company() + " AS tenant_id, " + r.text("incident_id") + " AS incident_id, " + r.text("rule_id") + " AS rule_id, " + rule + " AS rule_name, " + level(r.text("severity", "risk_level")) + " AS severity, " +
			r.text("mitre_tactic", "tactic", "tactic_name", "attack_stage", "stage") + " AS tactic, " + r.text("technique_name", "technique") + " AS technique, " + tech + " AS mitre_id, coalesce(" + clean(r.text("actor_name")) + ", " + clean(r.text("actor_email")) + ") AS actor, " +
			"CASE WHEN " + r.text("actor_email") + " LIKE '%_@_%' THEN lower(" + r.text("actor_email") + ") END AS mail, " + r.json("entities") + " AS entities, coalesce(" + r.number("occurrence_count", "event_count") + ", 1) AS times, " +
			"coalesce(" + r.time("first_seen", "created_at", "detected_at") + ", " + r.time("last_seen", "updated_at") + ") AS first_at, coalesce(" + r.time("last_seen", "updated_at") + ", " + r.time("first_seen", "created_at") + ") AS last_at, " +
			platformOf(r.text("platform", "provider"), r.text("log_source", "source"), "concat_ws(' ', "+r.text("rule_category", "category", "category_id")+", "+r.text("use_case_id")+", "+r.text("rule_id")+", "+rule+")") + " AS platform, " + "coalesce(" + r.text("description", "detail", "message", "summary") + ", " + stolen(r) + ") AS detail, " + r.text("command_line", "process_command_line") + " AS command, " + r.text("log_source", "source_category", "rule_category", "category", "data_source") + " AS source, coalesce(" + r.flag("is_step") + ", false) OR coalesce(" +
			rule + " ~* '^step:', false) AS step FROM " + from
	case "incident_action":
		q = "SELECT " + r.text("mitigation_id", "id") + " AS id, " + r.text("incident_id") + " AS incident_id, coalesce(" + r.text("action_name", "label", "title", "mitigation_name", "name", "action", "mitigation_action", "action_type") + ", 'Mitigation') AS name, " + r.text("description", "detail", "details", "reason") + " AS detail, " +
			"coalesce(" + clean(r.text("target_name", "target", "target_account", "target_entity", "account", "entity")) + ", " + r.targets("name") + ") AS target, coalesce(" + r.text("target_type", "entity_type") + ", " + r.targets("type") + ") AS target_type, upper(coalesce(" + r.text("status", "state") + ", 'PENDING')) AS status, coalesce(" + r.flag("is_automatic", "automatic", "is_auto", "auto", "execution_mode", "mode") + ", false) AS automatic, " +
			r.time("executed_at", "completed_at") + " AS at, " + r.text("executed_by", "performed_by") + " AS by, " + r.said("error_message", "error", "result", "result_message") + " AS result FROM " + from
	case "incident_event":
		q = "SELECT " + r.text("activity_id", "id") + " AS id, " + r.text("incident_id") + " AS incident_id, " + r.text("activity_type", "event_type", "type", "kind", "action") + " AS kind, " + r.text("message", "description", "title", "details", "summary", "note") + " AS text, " + r.time("created_at", "occurred_at", "timestamp", "at") + " AS at, " +
			r.text("performed_by", "actor", "user_name", "created_by", "user_id") + " AS by, upper(" + r.text("status", "state") + ") AS status FROM " + from
	case "incident_relation":
		q = "SELECT " + r.text("incident_id", "source_incident_id", "incident_a") + " AS a, " + r.text("related_incident_id", "target_incident_id", "incident_b") + " AS b, " + r.text("reason", "relation_type", "shared_entity", "shared_key", "description") + " AS reason FROM " + from
	case "incident_hop":
		q = "SELECT " + r.text("hop_id", "id") + " AS id, " + r.text("incident_id") + " AS incident_id, " + r.text("source_host", "from_host", "src_host", "source_ip", "src_ip") + " AS source, " + r.text("target_host", "to_host", "dest_host", "destination_host", "dst_host") + " AS target, " +
			clean(r.text("account", "actor_name", "account_name", "user_name", "username")) + " AS actor, " + r.text("protocol", "method", "technique", "logon_type") + " AS method, " + r.time("hop_time", "occurred_at", "first_seen", "created_at", "timestamp") + " AS at FROM " + from
	case "triggered":
		if r == nil && s.Incidents("incident_alert") {
			// Until the engine fills its own list, the same one is worked out
			// from the rules that fired: one row for one rule on one account.
			q = `SELECT 'rule-' || md5(concat_ws('|', a.platform, coalesce(a.rule_id, a.rule_name), lower(a.actor))) AS id, a.tenant_id, a.platform, a.rule_id, a.rule_name, NULL::text AS category, NULL::text AS scope, NULL::text AS native_id, a.actor AS subject, NULL::text AS subject_type, NULL::text AS identity_class,
					(ARRAY['critical','high','medium','low'])[min(array_position(ARRAY['critical','high','medium','low'], a.severity))] AS severity, max(a.detail) AS description, NULL::text AS risk, NULL::text AS fix, CASE WHEN bool_or(coalesce(i.state, 'open') = 'open') THEN 'open' ELSE 'resolved' END AS status,
					min(a.first_at) AS first_at, max(a.last_at) AS last_at, NULL::timestamptz AS resolved_at, sum(a.times) AS times, jsonb_build_object('incident_ids', array_remove(array_agg(DISTINCT a.incident_id), NULL), 'mitre_id', max(a.mitre_id), 'entities', jsonb_agg(a.entities)) AS evidence, NULL::jsonb AS affected, NULL::numeric AS affected_count,
					NULL::text AS assigned_to, NULL::text AS notes, NULL::text AS accepted_reason, NULL::timestamptz AS until
				FROM {incident_alert} a LEFT JOIN {incident} i ON i.id = a.incident_id WHERE NOT a.step GROUP BY 1, 2, 3, 4, 5, a.actor`
			break
		}
		q = "SELECT " + r.text("finding_id") + " AS id, " + r.company() + " AS tenant_id, " + platformOf(r.text("platform"), "NULL::text", "NULL::text") + " AS platform, " + r.text("rule_id") + " AS rule_id, coalesce(" + r.text("rule_name", "title") + ", " + r.text("rule_id") + ") AS rule_name, " + r.text("rule_category") + " AS category, " + r.text("scope_id") + " AS scope, " + r.text("native_id") + " AS native_id, " +
			clean(r.text("subject_name")) + " AS subject, " + r.text("principal_type", "subject_type") + " AS subject_type, upper(" + r.text("identity_class") + ") AS identity_class, " + level(r.text("severity")) + " AS severity, " + r.text("description") + " AS description, " + r.text("risk_explanation") + " AS risk, " + r.text("remediation") + " AS fix, " +
			"CASE WHEN upper(" + r.text("status") + ") IN ('RESOLVED','CLOSED') THEN 'resolved' WHEN upper(" + r.text("status") + ") = 'ACCEPTED' THEN 'accepted' WHEN upper(" + r.text("status") + ") = 'SUPPRESSED' AND coalesce(" + r.time("suppressed_until") + ", 'infinity') > now() THEN 'paused' ELSE 'open' END AS status, " +
			r.time("first_seen") + " AS first_at, " + r.time("last_seen") + " AS last_at, " + r.time("resolved_at") + " AS resolved_at, coalesce(" + r.number("scan_count") + ", 1) AS times, " + r.json("evidence") + " AS evidence, " + r.json("affected_subjects") + " AS affected, " + r.number("affected_count") + " AS affected_count, " +
			r.text("assigned_to") + " AS assigned_to, " + r.text("notes") + " AS notes, " + r.text("accepted_reason") + " AS accepted_reason, " + r.time("suppressed_until") + " AS until FROM " + from
	}
	return q, true
}

// UnknownIncidentColumns lists what a person has to look at: the columns that none of the
// names above was found for. Without them the pages leave a blank.
func (s Schema) UnknownIncidentColumns() []string {
	need := map[string][]string{
		"incident":        {"incident_id|id", "title|incident_title|name", "priority|incident_priority", "status|state", "first_seen|started_at|created_at", "last_seen|last_activity|updated_at", "critical_activity_count", "merged_into|merged_into_incident_id|merged_into_id|parent_incident_id", "resolved_at|closed_at", "resolved_by|closed_by"},
		"incident_alert":  {"alert_id|id", "incident_id", "rule_id", "rule_name|rule_title|use_case|title|name", "severity|risk_level", "mitre_tactic|tactic|tactic_name|attack_stage|stage", "technique_name|technique", "mitre_id|mitre_technique_id|technique_id", "actor_name", "entities", "occurrence_count|event_count", "first_seen|created_at|detected_at", "last_seen|updated_at", "platform|provider|log_source|source"},
		"incident_action": {"mitigation_id|id", "incident_id", "action_name|label|title|mitigation_name|name|action|mitigation_action|action_type", "target_name|target|target_account|target_entity|account|entity|targets", "status|state", "is_automatic|automatic|is_auto|auto|execution_mode|mode", "executed_at|completed_at", "executed_by|performed_by"},
		"incident_event":  {"incident_id", "message|description|title|details|summary|note", "created_at|occurred_at|timestamp|at"},
		"incident_hop":    {"incident_id", "source_host|from_host|src_host|source_ip|src_ip", "target_host|to_host|dest_host|destination_host|dst_host", "hop_time|occurred_at|first_seen|created_at|timestamp"},
	}
	var out []string
	x := s.itdr()
	for _, name := range []string{"incident", "incident_alert", "incident_action", "incident_event", "incident_hop"} {
		table := x.table(name)
		cols := x.cols[table]
		if cols == nil {
			out = append(out, fmt.Sprintf("the table %s is not there", table))
			continue
		}
	next:
		for _, n := range need[name] {
			for _, one := range strings.Split(n, "|") {
				if cols[one] != "" {
					continue next
				}
			}
			out = append(out, fmt.Sprintf("%s has no column %s", table, strings.ReplaceAll(n, "|", " or ")))
		}
	}
	return out
}
