package api

import (
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/fixer"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// ── alerts ──────────────────────────────────────────────────────────────

// alertKinds are the kinds of the posture engine and the worker, and two of the
// monitor: anomaly is something new for the identity, activity anything else.
var alertKinds = []string{"score_drop", "critical_finding", "exposed_secret", "anomaly", "activity", "expiring", "sync_failed"}

func (a *API) alerts(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q := p.Page(), p.Text("search")
	status, kind, severity := p.CSVOf("status", "open", "acknowledged", "closed"), p.CSVOf("kind", alertKinds...), p.CSVOf("severity", "critical", "high", "medium", "low", "info")
	assigned, subject, about, rule, mode := p.Text("assigned_to"), p.Text("subject_id"), p.CSVOf("about", "app", "user"), p.CSV("rule_id"), p.Enum("mode", "live", "trial")
	if err := p.Err(); err != nil {
		return nil, err
	}
	// an alert on trial comes from a picture that is not trusted yet, so it is
	// never mixed with the others
	table := "{all_alert} a"
	if mode == "trial" {
		table = "{trial_alert} a"
	}
	args := &store.Args{}
	base := "a.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "a.platform", "a.connection_id")
	const app = "coalesce(p.identity_class, 'non_human') <> 'human'"
	counts, err := a.sum(c, `SELECT count(*) FILTER (WHERE status = 'open') AS open, count(*) FILTER (WHERE status = 'acknowledged') AS acknowledged, count(*) FILTER (WHERE status = 'closed') AS closed,
		count(*) FILTER (WHERE status <> 'closed' AND severity = 'critical') AS critical, count(*) FILTER (WHERE status <> 'closed' AND severity = 'high') AS high,
		(SELECT coalesce(json_object_agg(kind, n), '{}') FROM (SELECT kind, count(*) AS n FROM `+table+` WHERE `+base+` AND status <> 'closed' GROUP BY 1) k) AS kinds,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT a.rule_id AS id, min(a.rule_title) AS title, count(*) AS n FROM `+table+` WHERE `+base+` AND a.rule_id IS NOT NULL AND a.status <> 'closed' GROUP BY 1 ORDER BY 3 DESC, 1 LIMIT 60) x) AS rules,
		(SELECT json_build_object(`+bySeverity("app", app)+`, `+bySeverity("user", "p.identity_class = 'human'")+`) FROM `+table+` LEFT JOIN {principal} p ON p.id = a.subject_id WHERE `+base+` AND a.status = 'open' AND a.subject_id <> '') AS open_by,
		(SELECT count(*) FROM {trial_alert} a WHERE `+base+` AND a.status <> 'closed') AS trial,
		count(*) FILTER (WHERE last_at > now() - interval '7 days') AS last_7d FROM `+table+` WHERE `+base, args)
	if err != nil {
		return nil, err
	}
	w := base + search(args, q, "a.title", "a.detail", "a.subject_name", "a.rule_title") + anyOf(args, "a.status", status) + anyOf(args, "a.kind", kind) + anyOf(args, "a.severity", severity) + anyOf(args, "a.rule_id", rule)
	if assigned == "me" {
		assigned = c.User.Email
	}
	if assigned != "" {
		w += " AND a.assigned_to = " + args.Add(assigned)
	}
	if subject != "" {
		w += " AND a.subject_id = " + args.Add(subject)
	}
	if len(about) == 1 {
		w += " AND a.subject_id <> '' AND " + map[bool]string{true: "", false: "NOT "}[about[0] == "user"] + "EXISTS (SELECT 1 FROM {principal} h WHERE h.id = a.subject_id AND h.identity_class = 'human')"
	}
	out, err := list(c, pg, "a.id", `a.id, a.kind, a.severity, a.platform, a.connection_id, n.display_name AS connection_name, a.subject_type, nullif(a.subject_id, '') AS subject_id, a.subject_name, a.title, a.detail, a.ref_type, a.ref_id, a.status, a.assigned_to, a.created_at, a.last_at, a.event_count, a.closed_by, a.closed_at,
		a.source, a.rule_id, a.rule_title, CASE WHEN a.subject_id <> '' THEN CASE WHEN o.identity_class = 'human' THEN 'user' ELSE 'app' END END AS about, o.type, sp.score, sp.band, coalesce(sp.owner_team, o.owner_team) AS owner_team`,
		table+` LEFT JOIN {platform_connection} n ON n.id = a.connection_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = a.tenant_id AND sp.subject_id = a.subject_id
			LEFT JOIN LATERAL (SELECT i.type, i.identity_class, i.owner_team FROM {object_index} i WHERE i.id = a.subject_id LIMIT 1) o ON true WHERE `+w,
		"(a.status = 'closed'), a.last_at DESC, a.id", args)
	if m, ok := out.(obj); ok {
		m["counts"] = counts
	}
	return out, err
}

func bySeverity(name, cond string) string {
	out := "'" + name + "', json_build_object("
	for i, s := range []string{"critical", "high", "medium", "low", "info"} {
		if i > 0 {
			out += ", "
		}
		out += "'" + s + "', count(*) FILTER (WHERE a.severity = '" + s + "' AND " + cond + ")"
	}
	return out + ")"
}

// alert is one alert with the reason for it and the events behind it.
func (a *API) alert(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	const cols = `SELECT a.id, a.kind, a.severity, a.platform, a.connection_id, n.display_name AS connection_name, nullif(a.subject_id, '') AS subject_id, a.subject_name, a.title, a.detail, a.ref_type, a.ref_id, a.status, a.assigned_to, a.created_at, a.last_at, a.event_count, a.closed_by, a.closed_at,
			a.source, a.rule_id, a.rule_title, a.about AS rule_about, a.evidence, a.note, CASE WHEN a.subject_id <> '' THEN CASE WHEN o.identity_class = 'human' THEN 'user' ELSE 'app' END END AS about, o.type, sp.score, sp.band, coalesce(sp.owner_team, o.owner_team) AS owner_team, `
	const from = ` a LEFT JOIN {platform_connection} n ON n.id = a.connection_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = a.tenant_id AND sp.subject_id = a.subject_id
			LEFT JOIN LATERAL (SELECT i.type, i.identity_class, i.owner_team FROM {object_index} i WHERE i.id = a.subject_id LIMIT 1) o ON true WHERE a.tenant_id = $1 AND a.id = $2`
	raw, err := c.One(cols+"'live' AS mode FROM {all_alert}"+from+" UNION ALL "+cols+"'trial' AS mode FROM {trial_alert}"+from, c.Tenant.ID, c.R.PathValue("id"))
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, web.Missing("ALERT_NOT_FOUND", "This alert does not exist any more")
	}
	out := obj{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	out["events"], err = a.eventsBehind(c, out["source"], c.R.PathValue("id"))
	return out, err
}

// eventsBehind are the newest events that belong to an alert of the monitor.
func (a *API) eventsBehind(c *web.Ctx, source any, id string) (any, error) {
	if source != "monitor" || !c.Tenant.Schema.Monitored() {
		return []any{}, nil
	}
	return c.List(`SELECT e.id, e.at, e.platform, e.principal_id, e.actor, e.service, e.action, e.resource, e.result, e.error_code, e.is_write, host(e.source_ip) AS ip, e.country, e.user_agent, e.details
		FROM {all_activity} e WHERE e.tenant_id = $1 AND e.id = ANY(ARRAY(SELECT v.event_id::text FROM {alert_events} v WHERE v.alert_id = $2)) ORDER BY e.at DESC, e.id LIMIT 100`, c.Tenant.ID, id)
}

func (a *API) alertsSeen(c *web.Ctx) (any, error) {
	_, err := c.DB.Pool.Exec(c, c.SQL("INSERT INTO {user_settings} (user_id, alerts_seen_at) VALUES ($1, now()) ON CONFLICT (user_id) DO UPDATE SET alerts_seen_at = now()"), c.User.ID)
	return nil, err
}

type act struct {
	IDs        []string `json:"ids"`
	Action     string   `json:"action"`
	Note       string   `json:"note"`
	AssignedTo string   `json:"assigned_to"`
}

func readAct(c *web.Ctx) (act, error) {
	var in act
	if err := web.Body(c.W, c.R, &in); err != nil {
		return in, err
	}
	in.Note = strings.TrimSpace(in.Note)
	if len(in.IDs) == 0 || len(in.IDs) > 200 {
		return in, web.Bad("Choose between 1 and 200 entries")
	}
	if len(in.Note) > 2000 {
		return in, web.Bad("The note can be at most 2000 characters")
	}
	return in, nil
}

func (a *API) actOnAlerts(c *web.Ctx) (any, error) {
	in, err := readAct(c)
	if err != nil {
		return nil, err
	}
	set := ""
	switch in.Action {
	case "acknowledge":
		set = "status = 'acknowledged', closed_by = NULL, closed_at = NULL, assigned_to = coalesce(assigned_to, $3)"
	case "close":
		set = "status = 'closed', closed_by = $3, closed_at = now()"
	case "reopen":
		set = "status = CASE WHEN $3::text IS NULL THEN status ELSE 'open' END, closed_by = NULL, closed_at = NULL"
	case "assign":
		if in.AssignedTo != "" {
			if err := a.isPerson(c, in.AssignedTo); err != nil {
				return nil, err
			}
		}
		set = "assigned_to = nullif($3, '')"
	default:
		return nil, web.Bad("action must be acknowledge, close, reopen or assign")
	}
	who := c.User.Email
	if in.Action == "assign" {
		who = in.AssignedTo
	}
	n := 0
	err = c.DB.Tx(c, func(tx pgx.Tx) error {
		rows, err := tx.Query(c, c.SQL("UPDATE {alert} SET "+set+", updated_at = now() WHERE tenant_id = $1 AND id = ANY($2) RETURNING id, title, subject_id"), c.Tenant.ID, in.IDs, who)
		if err != nil {
			return err
		}
		type row struct{ ID, Title, Subject string }
		done, err := pgx.CollectRows(rows, pgx.RowToStructByPos[row])
		if err != nil {
			return err
		}
		more, err := decide(c, tx, in, who)
		if err != nil {
			return err
		}
		for _, r := range more {
			done = append(done, row{r.ID, r.Title, r.Principal})
		}
		n = len(done)
		word := map[string]string{"acknowledge": "acknowledged", "close": "closed", "reopen": "reopened", "assign": "assigned"}[in.Action]
		for _, r := range done {
			d := obj{}
			if in.Note != "" {
				d["note"] = in.Note
			}
			if in.Action == "assign" {
				d["assigned_to"] = in.AssignedTo
			}
			if err := audit.Write(c, tx, c.DB.Registry, audit.By(c, "alert."+word, "alert", r.ID, r.Title, d)); err != nil {
				return err
			}
			if _, err := tx.Exec(c, c.SQL("UPDATE {ispm_subject_posture} p SET open_alerts = (SELECT count(*) FROM {all_alert} x WHERE x.tenant_id = p.tenant_id AND x.subject_id = p.subject_id AND x.status = 'open') WHERE p.tenant_id = $1 AND p.subject_id = $2"), c.Tenant.ID, r.Subject); err != nil {
				return err
			}
		}
		return nil
	})
	return obj{"changed": n}, err
}

type decided struct{ ID, Title, Principal string }

// decide keeps what somebody decided about alerts of the monitor. The rows of
// the monitor stay as they are: ours lies over them.
func decide(c *web.Ctx, tx pgx.Tx, in act, who string) ([]decided, error) {
	if !c.Tenant.Schema.Monitored() {
		return nil, nil
	}
	set := map[string]string{ // status, verdict, assigned_to
		"acknowledge": "'acknowledged', d.verdict, coalesce(d.assigned_to, a.assigned_to, $3)",
		"close":       "'closed', d.verdict, d.assigned_to",
		"reopen":      "'open', NULL, d.assigned_to",
		"assign":      "coalesce(d.status, CASE WHEN a.status = 'open' THEN 'open' ELSE 'closed' END), d.verdict, nullif($3, '')",
		"expected":    "'closed', 'expected', d.assigned_to",
		"suspicious":  "CASE WHEN d.status = 'acknowledged' THEN 'acknowledged' ELSE 'open' END, 'suspicious', d.assigned_to",
		"new":         "'open', NULL, d.assigned_to",
	}[in.Action]
	rows, err := tx.Query(c, c.SQL(`WITH w AS (INSERT INTO {alert_decision} (alert_id, tenant_id, status, verdict, assigned_to, note, decided_by)
			SELECT a.alert_id, $1, `+set+`, coalesce(nullif($4, ''), d.note, ''), $5 FROM {alerts} a JOIN {platform_connection} c ON c.id = a.connection_id AND c.tenant_id = $1 LEFT JOIN {alert_decision} d ON d.alert_id = a.alert_id
			WHERE a.alert_id = ANY($2) AND a.mode = 'live' AND $3::text IS NOT NULL
			ON CONFLICT (alert_id) DO UPDATE SET status = excluded.status, verdict = excluded.verdict, assigned_to = excluded.assigned_to, note = excluded.note, decided_by = excluded.decided_by, decided_at = now() RETURNING alert_id)
		SELECT a.alert_id::text, a.title::text, coalesce(a.principal_id::text, '') FROM w JOIN {alerts} a USING (alert_id)`), c.Tenant.ID, in.IDs, who, in.Note, c.User.Email)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[decided])
}

// ── plans ───────────────────────────────────────────────────────────────
// A plan holds what is going to change, and a second person reviews it. Then
// either somebody carries out the steps, or this service makes the change by
// itself (see fixes.go). The next complete sync proves whether it worked.

const planCols = `r.plan_id AS id, r.number, r.title, r.platform, r.connection_id, n.display_name AS connection_name, r.subject_type, r.subject_id, r.subject_name, r.rule_ids, r.finding_ids, r.risk_level, r.status, r.assigned_to, r.due_at, r.created_by, r.created_at, r.submitted_at, r.applied_by, r.applied_at, r.verified_at,
	r.score_now, r.score_after, r.required_approvals, r.way,
	(SELECT row_to_json(x) FROM (SELECT u.kind, u.status, u.error, u.requested_at, u.finished_at FROM {remediation_runs} u WHERE u.plan_id = r.plan_id ORDER BY u.requested_at DESC, u.run_id DESC LIMIT 1) x) AS run, (SELECT count(*) FROM {remediation_approvals} v WHERE v.plan_id = r.plan_id AND v.decision = 'approved') AS approvals, jsonb_array_length(r.steps) AS steps_total,
	(SELECT count(*) FROM jsonb_array_elements(r.steps) x WHERE x->>'done_at' IS NOT NULL) AS steps_done, (SELECT o.type FROM {object_index} o WHERE o.id = r.subject_id LIMIT 1) AS type`

func (a *API) plans(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	pg, q, status, mine := p.Page(), p.Text("search"), p.CSVOf("status", "draft", "in_review", "approved", "rejected", "applied", "verified", "not_fixed", "cancelled", "undone"), p.Bool("mine")
	risks, late, way := p.CSVOf("risk_level", "low", "medium", "high"), p.Bool("late"), p.CSVOf("way", "guided", "one_click")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	base := "r.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "r.platform", "r.connection_id")
	counts, err := a.sum(c, "SELECT coalesce(json_object_agg(status, n), '{}') AS by_status, coalesce(sum(late), 0)::bigint AS late, coalesce(sum(risky), 0)::bigint AS risky FROM (SELECT status, count(*) AS n, count(*) FILTER (WHERE "+planLate+") AS late, count(*) FILTER (WHERE r.status = 'in_review' AND r.risk_level = 'high') AS risky FROM {remediation_plans} r WHERE "+base+" GROUP BY 1) x", args)
	if err != nil {
		return nil, err
	}
	w := base + search(args, q, "r.title", "r.subject_name", "r.number::text") + anyOf(args, "r.status", status) + anyOf(args, "r.risk_level", risks) + anyOf(args, "r.way", way) + isBool(args, "coalesce("+planLate+", false)", late)
	if mine != nil && *mine {
		me := args.Add(c.User.Email)
		w += " AND (r.assigned_to = " + me + " OR r.created_by = " + me + ")"
	}
	out, err := list(c, pg, "r.plan_id", planCols, "{remediation_plans} r LEFT JOIN {platform_connection} n ON n.id = r.connection_id WHERE "+w,
		"array_position(ARRAY['in_review','approved','not_fixed','draft','applied','verified','rejected','undone','cancelled'], r.status::text), r.due_at NULLS LAST, r.created_at DESC, r.plan_id", args)
	if m, ok := out.(obj); ok {
		m["counts"] = counts
	}
	return out, err
}

// planLate is a fix whose day has passed while it still waits for somebody.
const planLate = "r.due_at < now() AND r.status IN ('in_review', 'approved', 'not_fixed')"

func (a *API) plan(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	return a.readPlan(c, c.R.PathValue("id"))
}

func (a *API) readPlan(c *web.Ctx, id string) (any, error) {
	raw, err := c.One(`SELECT `+planCols+`, r.reason, r.steps, r.affected, r.native_id, coalesce(r.params->'acts', '[]') AS acts, coalesce((n.settings->>'example')::boolean, false) AS is_example,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT u.run_id AS id, u.kind, u.status, u.steps, u.error, u.requested_by, u.requested_at, u.started_at, u.finished_at FROM {remediation_runs} u WHERE u.plan_id = r.plan_id ORDER BY u.requested_at DESC, u.run_id DESC LIMIT 20) x) AS runs,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT approver, decision, comment, decided_at FROM {remediation_approvals} v WHERE v.plan_id = r.plan_id ORDER BY decided_at) x) AS reviews,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT event, actor, details, at FROM {remediation_events} v WHERE v.plan_id = r.plan_id ORDER BY id DESC) x) AS events,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT f.finding_id AS id, f.rule_id, f.rule_name, f.severity, f.status, f.evidence->>'detail' AS detail, f.resolved_at FROM {ispm_nhi_findings} f WHERE f.tenant_id = r.tenant_id AND f.finding_id = ANY(r.finding_ids) ORDER BY f.risk_score DESC) x) AS findings
		FROM {remediation_plans} r LEFT JOIN {platform_connection} n ON n.id = r.connection_id WHERE r.tenant_id = $1 AND r.plan_id = $2`, c.Tenant.ID, id)
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, web.Missing("PLAN_NOT_FOUND", "This plan does not exist any more")
	}
	out := obj{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	reviewed := false
	for _, v := range out["reviews"].([]any) {
		reviewed = reviewed || v.(obj)["approver"] == c.User.Email
	}
	out["can_approve"] = out["status"] == "in_review" && c.Can(authz.Approve) && out["created_by"] != c.User.Email && !reviewed
	out["own"] = out["created_by"] == c.User.Email
	return out, a.readRuns(c, out)
}

type planStep struct {
	catalog.Step
	DoneBy string     `json:"done_by,omitempty"`
	DoneAt *time.Time `json:"done_at,omitempty"`
}

var riskOrder = map[string]int{"low": 0, "medium": 1, "high": 2}

func (a *API) addPlans(c *web.Ctx) (any, error) {
	var in struct {
		Findings   []string          `json:"finding_ids"`
		Title      string            `json:"title"`
		Reason     string            `json:"reason"`
		AssignedTo string            `json:"assigned_to"`
		Due        *time.Time        `json:"due_at"`
		Submit     bool              `json:"submit"`
		Way        string            `json:"way"`     // guided or one_click
		Choices    map[string]string `json:"choices"` // finding -> the credential to switch off, when there are several
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	in.Title, in.Reason = strings.TrimSpace(in.Title), strings.TrimSpace(in.Reason)
	if len(in.Findings) == 0 || len(in.Findings) > 100 {
		return nil, web.Bad("Choose between 1 and 100 findings")
	}
	if in.Way == "" {
		in.Way = "guided"
	}
	if !oneOf(in.Way, "guided", "one_click") {
		return nil, web.Bad("way must be guided or one_click")
	}
	if len(in.Title) > 255 || len(in.Reason) > 2000 {
		return nil, web.Bad("The title can be at most 255 and the reason 2000 characters")
	}
	if in.AssignedTo != "" {
		if err := a.isPerson(c, in.AssignedTo); err != nil {
			return nil, err
		}
	}
	type finding struct {
		ID, Rule, Name, Platform, Conn, Type, Subject, SubjectName, Native string
		Affected                                                           json.RawMessage
		Approvals                                                          map[string]int
		Planned                                                            bool
	}
	rows, err := c.DB.Pool.Query(c, c.SQL(`SELECT f.finding_id, f.rule_id, f.rule_name, f.platform, f.connection_id, f.subject_type, f.subject_id, f.subject_name, f.native_id, f.affected_subjects, coalesce(s.required_approvals, '{}'),
			EXISTS (SELECT 1 FROM {remediation_plans} r WHERE r.finding_ids @> ARRAY[f.finding_id::text] AND r.status NOT IN ('cancelled','rejected','verified','not_fixed','undone'))
		FROM {ispm_nhi_findings} f LEFT JOIN {ispm_connection_settings} s ON s.tenant_id = f.tenant_id AND s.connection_id = f.connection_id WHERE f.tenant_id = $1 AND f.finding_id = ANY($2) AND f.status = 'open' ORDER BY f.risk_score DESC, f.finding_id`), c.Tenant.ID, in.Findings)
	if err != nil {
		return nil, err
	}
	found, err := pgx.CollectRows(rows, pgx.RowToStructByPos[finding])
	if err != nil {
		return nil, err
	}
	quick := map[string]*fixer.Act{}
	why := ""
	if in.Way == "one_click" {
		l, err := a.quicks(c, in.Findings, in.Choices)
		if err != nil {
			return nil, err
		}
		for _, x := range l {
			if x.State == "ready" {
				quick[x.Finding] = x.Act
			} else if why == "" && x.State != "planned" {
				why = x.Why
			}
		}
	}
	groups, order := map[string][]finding{}, []string{}
	skipped := 0
	for _, f := range found {
		if f.Planned || in.Way == "one_click" && quick[f.ID] == nil {
			skipped++
			continue
		}
		if groups[f.Subject] == nil {
			order = append(order, f.Subject)
		}
		groups[f.Subject] = append(groups[f.Subject], f)
	}
	if len(order) == 0 {
		if why != "" {
			return nil, web.Refuse(409, "NOT_ONE_CLICK", "%s", why)
		}
		if skipped > 0 {
			return nil, web.Refuse(409, "ALREADY_PLANNED", "There is a plan for this already")
		}
		return nil, web.Missing("FINDING_NOT_FOUND", "These findings are not open any more")
	}
	created := []obj{}
	for _, subject := range order {
		g := groups[subject]
		var rules, findings, names []string
		risk := "low"
		affected := map[string]any{}
		for _, f := range g {
			rules, findings, names = append(rules, f.Rule), append(findings, f.ID), append(names, f.Name)
			if r := catalog.RuleByID(f.Rule); r != nil && riskOrder[r.RiskLevel] > riskOrder[risk] {
				risk = r.RiskLevel
			}
			var l []obj
			if json.Unmarshal(f.Affected, &l) == nil {
				for _, x := range l {
					affected[fmt.Sprint(x["id"])] = x
				}
			}
		}
		guide, err := a.guide(c, rules, subject)
		if err != nil {
			return nil, err
		}
		steps := []planStep{}
		for _, s := range guide {
			steps = append(steps, planStep{Step: s})
		}
		hit := []any{}
		for _, k := range sortedKeys(affected) {
			hit = append(hit, affected[k])
		}
		after, err := a.scoreAfter(c, subject, rules)
		if err != nil {
			return nil, err
		}
		acts := []fixer.Act{}
		if in.Way == "one_click" {
			risk = "low"
			for _, f := range g {
				act := quick[f.ID]
				if riskOrder[act.Risk] > riskOrder[risk] {
					risk = act.Risk
				}
				if i := slices.IndexFunc(acts, func(x fixer.Act) bool { return x.Job.Action == act.Job.Action && x.Job.ID == act.Job.ID }); i >= 0 {
					acts[i].Findings = append(acts[i].Findings, f.ID) // one change answers both
					continue
				}
				acts = append(acts, *act)
			}
		}
		title := in.Title
		if (title == "" || len(order) > 1) && len(acts) == 1 {
			title = cutText(g[0].SubjectName+": "+strings.ToLower(acts[0].Title[:1])+acts[0].Title[1:], 255)
		} else if title == "" || len(order) > 1 {
			title = g[0].SubjectName + ": "
			if r := catalog.RuleByID(g[0].Rule); r != nil && len(g) == 1 {
				title += strings.ToLower(r.Fix[:1]) + r.Fix[1:]
			} else {
				title += fmt.Sprintf("fix %d findings", len(g))
			}
			title = cutText(title, 255)
		}
		need := approvalsFor(g[0].Approvals, risk, in.Way)
		status, submitted := "draft", any(nil)
		if in.Submit {
			status, submitted = "in_review", time.Now()
			if need == 0 {
				status = "approved"
			}
		}
		id := ids.New("pln")
		var number int64
		err = change(c, "plan.created", "plan", id, title, obj{"findings": len(g), "submitted": in.Submit}, func(tx pgx.Tx) error {
			if err := tx.QueryRow(c, c.SQL(`INSERT INTO {remediation_plans} (plan_id, tenant_id, platform, connection_id, subject_type, subject_id, subject_name, native_id, finding_ids, rule_ids, title, reason, steps, risk_level, required_approvals, affected, score_now, score_after, status, assigned_to, due_at, created_by, submitted_at, way, params)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,(SELECT p.score FROM {ispm_subject_posture} p WHERE p.tenant_id = $2::varchar AND p.subject_id = $6::varchar LIMIT 1),$17,$18,nullif($19,''),$20,$21,$22,$23,$24) RETURNING number`),
				id, c.Tenant.ID, g[0].Platform, g[0].Conn, g[0].Type, subject, g[0].SubjectName, g[0].Native, findings, rules, title, in.Reason, steps, risk, need, hit, after, status, in.AssignedTo, in.Due, c.User.Email, submitted, in.Way, obj{"acts": acts}).Scan(&number); err != nil {
				return err
			}
			if err := planEvent(c, tx, id, map[bool]string{true: "submitted", false: "created"}[in.Submit], obj{"checks": names}); err != nil || status != "approved" {
				return err
			}
			return a.start(c, tx, id, "fix", fixer.Waiting(acts))
		})
		if err != nil {
			return nil, err
		}
		created = append(created, obj{"id": id, "number": number, "title": title, "status": status})
	}
	if in.Way == "one_click" {
		a.Wake()
	}
	return obj{"plans": created, "skipped": skipped}, nil
}

func sortedKeys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func cutText(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n-1]) + "…"
	}
	return s
}

func planEvent(c *web.Ctx, tx pgx.Tx, plan, event string, details obj) error {
	_, err := tx.Exec(c, c.SQL("INSERT INTO {remediation_events} (tenant_id, plan_id, event, actor, details) VALUES ($1,$2,$3,$4,$5)"), c.Tenant.ID, plan, event, c.User.Email, details)
	return err
}

func (a *API) actOnPlan(c *web.Ctx) (any, error) {
	var in struct {
		Action     string     `json:"action"`
		Comment    string     `json:"comment"`
		Step       *int       `json:"step"`
		Done       bool       `json:"done"`
		AssignedTo string     `json:"assigned_to"`
		Due        *time.Time `json:"due_at"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	in.Comment = strings.TrimSpace(in.Comment)
	if len(in.Comment) > 2000 {
		return nil, web.Bad("The comment can be at most 2000 characters")
	}
	need := authz.Write
	if oneOf(in.Action, "approve", "reject") {
		need = authz.Approve
	}
	if !c.Can(need) && !(in.Action == "undo" && c.Can(authz.Approve)) { // in a hurry, whoever may approve may also take back
		return nil, web.Refuse(403, "FORBIDDEN", "Your role does not allow this. Ask an administrator.")
	}
	if in.Action == "assign" && in.AssignedTo != "" {
		if err := a.isPerson(c, in.AssignedTo); err != nil {
			return nil, err
		}
	}
	id := c.R.PathValue("id")
	err := c.DB.Tx(c, func(tx pgx.Tx) error {
		var status, title, author, way string
		var required int
		var steps []planStep
		var acts []fixer.Act
		err := tx.QueryRow(c, c.SQL("SELECT status, title, created_by, required_approvals, steps, way, coalesce(params->'acts', '[]') FROM {remediation_plans} WHERE tenant_id = $1 AND plan_id = $2 FOR UPDATE"), c.Tenant.ID, id).Scan(&status, &title, &author, &required, &steps, &way, &acts)
		if err == pgx.ErrNoRows {
			return web.Missing("PLAN_NOT_FOUND", "This plan does not exist any more")
		}
		if err != nil {
			return err
		}
		from := func(allowed ...string) error {
			if !oneOf(status, allowed...) {
				return web.Refuse(409, "WRONG_STATE", "The plan is %s now, so this is not possible. Load it again.", strings.ReplaceAll(status, "_", " "))
			}
			return nil
		}
		quick := way == "one_click"
		byHand := func() error {
			if quick {
				return web.Refuse(409, "ONE_CLICK", "This fix carries itself out. Choose to do it by hand first.")
			}
			return nil
		}
		event, set, args := "", "", []any{id}
		details := obj{}
		if in.Comment != "" {
			details["comment"] = in.Comment
		}
		switch in.Action {
		case "submit":
			if err := from("draft", "rejected", "not_fixed"); err != nil {
				return err
			}
			if _, err := tx.Exec(c, c.SQL("DELETE FROM {remediation_approvals} WHERE plan_id = $1"), id); err != nil {
				return err // a new round needs new reviews; the old ones stay in the events
			}
			for i := range steps {
				steps[i].DoneAt, steps[i].DoneBy = nil, ""
			}
			event, set, args = "submitted", "status = 'in_review', submitted_at = now(), applied_at = NULL, applied_by = NULL, verified_at = NULL, steps = $2", append(args, steps)
			if quick && required == 0 {
				set = strings.Replace(set, "in_review", "approved", 1)
				if err := a.start(c, tx, id, "fix", fixer.Waiting(acts)); err != nil {
					return err
				}
			}
		case "approve", "reject":
			if err := from("in_review"); err != nil {
				return err
			}
			if author == c.User.Email {
				return web.Refuse(409, "OWN_PLAN", "Somebody else has to review a plan you wrote")
			}
			if in.Action == "reject" && in.Comment == "" {
				return web.Bad("Say what has to change")
			}
			word := in.Action + "ed"
			if in.Action == "approve" {
				word = "approved"
			}
			if _, err := tx.Exec(c, c.SQL("INSERT INTO {remediation_approvals} (tenant_id, plan_id, approver, decision, comment) VALUES ($1,$2,$3,$4,$5)"), c.Tenant.ID, id, c.User.Email, word, in.Comment); err != nil {
				if store.Unique(err) {
					return web.Refuse(409, "ALREADY_REVIEWED", "You reviewed this plan already")
				}
				return err
			}
			var n int
			if err := tx.QueryRow(c, c.SQL("SELECT count(*) FROM {remediation_approvals} WHERE plan_id = $1 AND decision = 'approved'"), id).Scan(&n); err != nil {
				return err
			}
			event = word
			if in.Action == "reject" {
				set = "status = 'rejected'"
			} else if n >= required {
				set = "status = 'approved'"
				if quick { // the last approval starts it
					if err := a.start(c, tx, id, "fix", fixer.Waiting(acts)); err != nil {
						return err
					}
				}
			} else {
				set = "updated_at = now()"
			}
		case "run": // again, after it failed
			if err := from("approved"); err != nil {
				return err
			}
			if !quick {
				return web.Refuse(409, "NOT_ONE_CLICK", "This fix is carried out by a person")
			}
			kind, was, log, err := lastRun(c, tx, id)
			if err != nil {
				return err
			}
			if kind != "fix" || was != "failed" || len(log) != len(acts) {
				log = fixer.Waiting(acts)
			}
			if err := a.start(c, tx, id, "fix", log); err != nil {
				return err
			}
			event, set = "run_again", "updated_at = now()"
		case "undo":
			if err := from("approved", "applied", "verified", "not_fixed"); err != nil {
				return err
			}
			kind, was, log, err := lastRun(c, tx, id)
			if err != nil {
				return err
			}
			again := kind == "undo" && was == "failed" // what is left to take back stands in its log
			if !quick || kind != "fix" && !again || !fixer.CanUndo(acts, log) {
				return web.Refuse(409, "NO_UNDO", "There is nothing here that can be taken back")
			}
			if err := a.start(c, tx, id, "undo", log); err != nil {
				return err
			}
			event, set = "undo_asked", "updated_at = now()"
		case "by_hand":
			if err := from("draft", "in_review", "approved", "rejected", "not_fixed"); err != nil {
				return err
			}
			if !quick {
				return web.Refuse(409, "WRONG_STATE", "This fix is carried out by a person already")
			}
			if err := idle(c, tx, id); err != nil {
				return err
			}
			event, set = "by_hand", "way = 'guided', required_approvals = greatest(1, required_approvals)"
			if required == 0 && status == "approved" { // nobody has looked at it so far
				set += ", status = 'in_review'"
			}
		case "step":
			if err := from("approved"); err != nil {
				return err
			}
			if err := byHand(); err != nil {
				return err
			}
			if in.Step == nil || *in.Step < 0 || *in.Step >= len(steps) {
				return web.Bad("There is no such step")
			}
			s := &steps[*in.Step]
			s.DoneAt, s.DoneBy = nil, ""
			event = "step_reopened"
			if in.Done {
				s.DoneAt, s.DoneBy = ptr(time.Now().UTC()), c.User.Email
				event = "step_done"
			}
			details["step"], set, args = s.Title, "steps = $2", append(args, steps)
		case "applied":
			if err := from("approved"); err != nil {
				return err
			}
			if err := byHand(); err != nil {
				return err
			}
			for i := range steps {
				if steps[i].DoneAt == nil {
					steps[i].DoneAt, steps[i].DoneBy = ptr(time.Now().UTC()), c.User.Email
				}
			}
			event, set, args = "applied", "status = 'applied', applied_at = now(), applied_by = $2, steps = $3", append(args, c.User.Email, steps)
		case "cancel":
			if err := from("draft", "in_review", "approved", "rejected", "not_fixed"); err != nil {
				return err
			}
			if err := idle(c, tx, id); err != nil {
				return err
			}
			event, set = "cancelled", "status = 'cancelled'"
		case "assign":
			event, set, args = "assigned", "assigned_to = nullif($2, ''), due_at = $3", append(args, in.AssignedTo, in.Due)
			details["assigned_to"], details["due_at"] = in.AssignedTo, in.Due
		case "comment":
			if in.Comment == "" {
				return web.Bad("The comment is empty")
			}
			event, set = "comment", "updated_at = now()"
		default:
			return web.Bad("action must be submit, approve, reject, run, undo, by_hand, step, applied, cancel, assign or comment")
		}
		if !strings.Contains(set, "updated_at") {
			set += ", updated_at = now()"
		}
		if _, err := tx.Exec(c, c.SQL("UPDATE {remediation_plans} SET "+set+" WHERE plan_id = $1"), args...); err != nil {
			return err
		}
		if err := planEvent(c, tx, id, event, details); err != nil {
			return err
		}
		return audit.Write(c, tx, c.DB.Registry, audit.By(c, "plan."+event, "plan", id, title, details))
	})
	if err != nil {
		return nil, err
	}
	a.Wake()
	return a.readPlan(c, id)
}

func ptr[T any](v T) *T { return &v }

// ── secrets found in code ───────────────────────────────────────────────

const leakCols = `f.id, f.scanner_name, f.code_host, f.repository_path, f.file_path, f.line_number, f.branch, f.commit_hash, f.committer_email, f.secret_type, f.severity, f.redacted, f.verification, f.in_history, f.confidence, f.detection_status, f.detected_at, f.remediated_at, f.decision, f.decision_note, f.decided_by, f.decided_at,
	(SELECT count(*) FROM {secret_finding} o WHERE o.tenant_id = f.tenant_id AND o.fingerprint = f.fingerprint) AS places,
	(SELECT row_to_json(x) FROM (SELECT k.id, coalesce(k.display_name, k.native_id) AS name, k.platform, k.credential_type AS type, k.deleted_at IS NOT NULL AS gone, p.id AS holder_id, p.display_name AS holder_name, p.is_privileged AS holder_privileged FROM {credential} k LEFT JOIN {principal} p ON p.id = k.principal_id
		WHERE k.tenant_id = f.tenant_id AND k.fingerprint = f.fingerprint ORDER BY k.deleted_at NULLS FIRST LIMIT 1) x) AS credential`

var leakViews = map[string]string{
	"review":    "f.detection_status = 'active' AND f.decision IS NULL",
	"confirmed": "f.detection_status = 'active' AND f.decision = 'real'",
	"fixed":     "f.detection_status <> 'active'",
	"dismissed": "f.detection_status = 'active' AND f.decision IN ('false_alarm','accepted')",
}

func (a *API) exposure(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q := p.Page(), p.Text("search")
	view := p.Enum("view", "review", "confirmed", "fixed", "dismissed")
	hosts, repos, kinds, state, history := p.CSV("code_host"), p.CSV("repository"), p.CSV("secret_type"), p.CSVOf("verification", "live", "dead", "unknown"), p.Bool("in_history")
	if err := p.Err(); err != nil {
		return nil, err
	}
	counts, err := a.sum(c, `SELECT count(*) FILTER (WHERE `+leakViews["review"]+`) AS review, count(*) FILTER (WHERE `+leakViews["confirmed"]+`) AS confirmed, count(*) FILTER (WHERE `+leakViews["fixed"]+`) AS fixed, count(*) FILTER (WHERE `+leakViews["dismissed"]+`) AS dismissed,
		count(*) FILTER (WHERE f.detection_status = 'active' AND f.verification = 'live' AND f.decision IS DISTINCT FROM 'false_alarm') AS live,
		(SELECT count(*) FROM {credential} k WHERE k.tenant_id = $1 AND k.deleted_at IS NULL AND k.is_exposed) AS credentials FROM {secret_finding} f WHERE f.tenant_id = $1`, &store.Args{List: []any{c.Tenant.ID}})
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "f.tenant_id = " + args.Add(c.Tenant.ID) + " AND " + leakViews[view] + search(args, q, "f.repository_path", "f.file_path", "f.secret_type", "f.committer_email") + anyOf(args, "f.code_host", hosts) + anyOf(args, "f.repository_path", repos) +
		anyOf(args, "f.secret_type", kinds) + anyOf(args, "f.verification", state) + isBool(args, "f.in_history", history)
	out, err := list(c, pg, "f.id", leakCols, "{secret_finding} f WHERE "+w, "(f.verification = 'live') DESC, f.detected_at DESC, f.id", args)
	if m, ok := out.(obj); ok {
		m["counts"] = counts
	}
	return out, err
}

func (a *API) leak(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	raw, err := c.One(`SELECT `+leakCols+`, left(f.fingerprint, 16) AS fingerprint,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT o.id, o.code_host, o.repository_path, o.file_path, o.line_number, o.branch, o.detected_at, o.detection_status FROM {secret_finding} o WHERE o.tenant_id = f.tenant_id AND o.fingerprint = f.fingerprint AND o.id <> f.id ORDER BY o.detected_at DESC LIMIT 50) x) AS other_places,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT l.relation, l.to_type AS type, o.id, o.name, o.platform, o.type AS native_type, l.attributes FROM {credential} k JOIN {ispm_subject_links} l ON l.tenant_id = k.tenant_id AND l.from_id = k.principal_id AND l.relation IN ('can_reach','holds_role','reads_secret')
				JOIN {object_index} o ON o.id = l.to_id WHERE k.tenant_id = f.tenant_id AND k.fingerprint = f.fingerprint AND k.deleted_at IS NULL ORDER BY l.relation, o.name LIMIT 60) x) AS reach
		FROM {secret_finding} f WHERE f.tenant_id = $1 AND f.id = $2`, c.Tenant.ID, c.R.PathValue("id"))
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, web.Missing("LEAK_NOT_FOUND", "This entry does not exist any more")
	}
	out := obj{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	out["steps"] = []catalog.Step{}
	if k, ok := out["credential"].(obj); ok && k["gone"] == false {
		var rule string
		if err := c.DB.Pool.QueryRow(c, c.SQL("SELECT rule_id FROM {ispm_nhi_findings} WHERE tenant_id = $1 AND subject_id = $2 AND rule_category = 'storage' AND status <> 'resolved' ORDER BY risk_score DESC LIMIT 1"), c.Tenant.ID, k["id"]).Scan(&rule); err == nil {
			if out["steps"], err = a.guide(c, []string{rule}, k["id"].(string)); err != nil {
				return nil, err
			}
		} else if err != pgx.ErrNoRows {
			return nil, err
		}
	}
	return out, nil
}

func (a *API) actOnLeaks(c *web.Ctx) (any, error) {
	in, err := readAct(c)
	if err != nil {
		return nil, err
	}
	set := "decision = $3, decision_note = nullif($4, ''), decided_by = $5, decided_at = now()"
	decision := any(in.Action)
	switch in.Action {
	case "real":
	case "false_alarm", "accepted":
		if in.Note == "" {
			return nil, web.Bad("Write down why, so that nobody has to look at it again")
		}
	case "undecided":
		decision, set = nil, set+", detection_status = 'active', remediated_at = NULL"
	case "fixed":
		decision, set = "real", set+", detection_status = 'remediated', remediated_at = now()"
	default:
		return nil, web.Bad("action must be real, false_alarm, accepted, fixed or undecided")
	}
	n := 0
	err = c.DB.Tx(c, func(tx pgx.Tx) error {
		rows, err := tx.Query(c, c.SQL("UPDATE {secret_finding} SET "+set+" WHERE tenant_id = $1 AND id = ANY($2) RETURNING id, repository_path || ' ' || file_path"), c.Tenant.ID, in.IDs, decision, in.Note, c.User.Email)
		if err != nil {
			return err
		}
		type row struct{ ID, Name string }
		done, err := pgx.CollectRows(rows, pgx.RowToStructByPos[row])
		if err != nil {
			return err
		}
		n = len(done)
		for _, r := range done {
			if err := audit.Write(c, tx, c.DB.Registry, audit.By(c, "leak."+in.Action, "secret_finding", r.ID, r.Name, obj{"note": in.Note})); err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil && n > 0 {
		a.rescore(c)
	}
	return obj{"changed": n}, err
}

func (a *API) repositories(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, hosts := p.Page(), p.Text("search"), p.CSV("code_host")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "r.tenant_id = " + args.Add(c.Tenant.ID) + search(args, q, "r.path") + anyOf(args, "r.code_host", hosts)
	return list(c, pg, "r.id", "r.id, r.code_host, r.path, r.default_branch, r.is_private, r.last_scanned_at, left(r.last_commit, 10) AS last_commit, r.history_status, r.history_at, r.history_by, coalesce(x.open, 0) AS open, coalesce(x.total, 0) AS total",
		`{code_repository} r LEFT JOIN (SELECT repository_path, count(*) AS total, count(*) FILTER (WHERE detection_status = 'active' AND decision IS DISTINCT FROM 'false_alarm') AS open FROM {secret_finding} WHERE tenant_id = $1 GROUP BY 1) x ON x.repository_path = r.path WHERE `+w,
		"coalesce(x.open, 0) DESC, r.path, r.id", args)
}

// scanHistory asks the scanner to read every old commit of a repository. The
// scanner is a separate program; it takes queued repositories from the table.
func (a *API) scanHistory(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id := c.R.PathValue("id")
	var path string
	err := c.DB.Pool.QueryRow(c, c.SQL("SELECT path FROM {code_repository} WHERE tenant_id = $1 AND id = $2"), c.Tenant.ID, id).Scan(&path)
	if err == pgx.ErrNoRows {
		return nil, web.Missing("REPOSITORY_NOT_FOUND", "This repository is not connected any more")
	}
	if err != nil {
		return nil, err
	}
	return obj{"history_status": "queued"}, change(c, "repository.history_scan", "repository", id, path, nil, func(tx pgx.Tx) error {
		tag, err := tx.Exec(c, c.SQL("UPDATE {code_repository} SET history_status = 'queued', history_by = $2 WHERE id = $1 AND history_status NOT IN ('queued','running')"), id, c.User.Email)
		if err == nil && tag.RowsAffected() == 0 {
			return web.Refuse(409, "SCAN_RUNNING", "The history is waiting or being read already")
		}
		return err
	})
}
