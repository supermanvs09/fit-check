package api

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/fixer"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// ── one-click fix ───────────────────────────────────────────────────────
// A person asks, others approve, and then this service makes the change with
// an access that is kept apart from the one that reads. Everything it is going
// to do is worked out before the review and shown to the people who approve.

type quickChoice struct {
	ID     string     `json:"id"`
	Label  string     `json:"label"`
	UsedAt *time.Time `json:"used_at"`
}

// quickFix is what one click would do about one finding.
type quickFix struct {
	Finding   string        `json:"finding_id"`
	RuleName  string        `json:"rule_name"`
	SubjectID string        `json:"subject_id"`
	Subject   string        `json:"subject_name"`
	Type      string        `json:"type"`
	Platform  string        `json:"platform"`
	Conn      string        `json:"connection_id"`
	ConnName  string        `json:"connection_name"`
	Example   bool          `json:"is_example"`
	State     string        `json:"state"` // ready, off, by_hand, planned
	Why       string        `json:"why,omitempty"`
	Act       *fixer.Act    `json:"act"`
	Choices   []quickChoice `json:"choices,omitempty"`
	Chosen    string        `json:"chosen,omitempty"`
	Approvals int           `json:"approvals"`
}

var riskWords = []string{"low", "medium", "high"}

// cuts are the changes that switch something off that may still be in use.
var cuts = []string{"aws.deactivate_key", "aws.quarantine", "entra.remove_secret", "entra.disable_app", "entra.disable_user", "okta.suspend_user", "okta.deactivate_app", "okta.revoke_token", "vault.revoke_token", "kong.delete_key", "rabbitmq.delete_guest"}

// approvalsFor is how many people have to approve. Only the one-click fix of a
// low risk can be set to run without, and only by an administrator.
func approvalsFor(set map[string]int, risk, way string) int {
	n, ok := set[risk]
	if !ok {
		n = 1
	}
	if way == "one_click" && risk == "low" {
		return max(0, n)
	}
	return max(1, n)
}

func text(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	}
	return fmt.Sprint(v)
}

func names(v any) []string {
	out := []string{}
	if l, ok := v.([]any); ok {
		for _, x := range l {
			if s, ok := x.(string); ok {
				out = append(out, s)
			}
		}
	}
	return out
}

// quicks works out what one click would do about each finding. choices names
// the credential when there is more than one to choose from.
func (a *API) quicks(c *web.Ctx, findings []string, choices map[string]string) ([]*quickFix, error) {
	rows, err := c.DB.Pool.Query(c, c.SQL(`SELECT f.finding_id, f.rule_id, f.rule_name, f.subject_id, f.subject_name, f.principal_type, f.platform, f.connection_id, n.display_name, n.scope_id, coalesce((n.settings->>'example')::boolean, false), f.status, f.native_id, f.evidence,
			coalesce(s.one_click_enabled, false), coalesce(s.allowed_actions, '{}'), coalesce(s.required_approvals, '{}'),
			coalesce(p.raw_payload, '{}'), coalesce(p.region, k.region, r.region, ''), coalesce(p.last_active_at, k.last_used_at), coalesce(h.native_id, ''), coalesce(h.display_name, ''), k.expires_at,
			EXISTS (SELECT 1 FROM {remediation_plans} x WHERE x.finding_ids @> ARRAY[f.finding_id::text] AND x.status NOT IN ('cancelled','rejected','verified','not_fixed','undone'))
		FROM {ispm_nhi_findings} f JOIN {platform_connection} n ON n.id = f.connection_id LEFT JOIN {ispm_connection_settings} s ON s.tenant_id = f.tenant_id AND s.connection_id = f.connection_id
			LEFT JOIN {principal} p ON p.id = f.subject_id LEFT JOIN {credential} k ON k.id = f.subject_id LEFT JOIN {resource} r ON r.id = f.subject_id LEFT JOIN {principal} h ON h.id = k.principal_id
		WHERE f.tenant_id = $1 AND f.finding_id = ANY($2) ORDER BY f.risk_score DESC, f.finding_id`), c.Tenant.ID, findings)
	if err != nil {
		return nil, err
	}
	type item struct {
		*quickFix
		rule, scope, status, native, region, owner, ownerName string
		evidence, facts                                       map[string]any
		on, planned                                           bool
		allowed                                               []string
		approvals                                             map[string]int
		used, ends                                            *time.Time
	}
	var items []item
	for rows.Next() {
		x := item{quickFix: &quickFix{}}
		if err := rows.Scan(&x.Finding, &x.rule, &x.RuleName, &x.SubjectID, &x.Subject, &x.Type, &x.Platform, &x.Conn, &x.ConnName, &x.scope, &x.Example, &x.status, &x.native, &x.evidence, &x.on, &x.allowed, &x.approvals, &x.facts, &x.region, &x.used, &x.owner, &x.ownerName, &x.ends, &x.planned); err != nil {
			rows.Close()
			return nil, err
		}
		items = append(items, x)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := []*quickFix{}
	for _, x := range items {
		out = append(out, x.quickFix)
		q := catalog.QuickFor(x.rule, x.Type)
		by := func(state, why string) { x.State, x.Why = state, why }
		if x.status != "open" {
			by("closed", "It is not open any more.")
			continue
		}
		if q == nil {
			by("by_hand", "This needs a decision that only a person can make. The guided fix has the steps.")
			if len(catalog.QuicksOf(x.Platform)) == 0 {
				by("by_hand", "Nothing on "+catalog.ByKey(x.Platform).Name+" can be changed from here. The guided fix has the steps.")
			}
			continue
		}
		j := fixer.Job{Action: q.Key, Platform: x.Platform, ID: x.SubjectID, Native: x.native, Name: x.Subject, Type: x.Type, Region: x.region, Scope: x.scope, Owner: x.owner, OwnerName: x.ownerName}
		act := &fixer.Act{Title: q.Name, Findings: []string{x.Finding}, Stops: q.Stops, Undo: q.Undo, Risk: q.Risk, UsedAt: x.used}
		say := func(label, before, after string) {
			act.Changes = append(act.Changes, fixer.Change{Label: label, Before: before, After: after})
		}
		if strings.Contains(x.native, ":role/aws-service-role/") || strings.Contains(x.native, ":role/aws-reserved/") {
			by("by_hand", "AWS manages this role itself. It can only be changed where it comes from.")
			continue
		}
		switch q.Key {
		case "aws.deactivate_key":
			if x.Type == "aws_iam_user" { // two keys: the one that was used least lately, unless a person chose
				keys, err := a.activeKeys(c, x.SubjectID)
				if err != nil {
					return nil, err
				}
				if len(keys) < 2 {
					by("closed", "There is only one active key by now. The next read will close this.")
					continue
				}
				i := max(0, slices.IndexFunc(keys, func(k quickChoice) bool { return k.ID == choices[x.Finding] }))
				x.Choices, x.Chosen = keys, keys[i].ID
				j.Owner, j.OwnerName, j.ID, j.Native, j.Name, j.Type = x.native, x.Subject, keys[i].ID, keys[i].Label, keys[i].Label, "aws_access_key"
				act.UsedAt = keys[i].UsedAt
			}
			say(j.Native, "Active", "Inactive")
		case "aws.quarantine":
			say("What it may do", "What its policies allow", "Nothing")
			say("Its policies", "As they are", "As they are, with NHI-Quarantine beside them")
		case "aws.deny_escalation":
			j.Actions = names(x.evidence["actions"])
			if len(j.Actions) == 0 {
				by("by_hand", "The actions are not known.")
				continue
			}
			for _, v := range j.Actions {
				say(v, "Allowed", "Denied")
			}
		case "aws.deny_pass_role":
			strong := names(x.evidence["stronger"])
			if len(strong) == 0 {
				by("by_hand", "It can hand on every role, but none is known to be stronger. Name the roles it needs instead.")
				continue
			}
			r, err := c.DB.Pool.Query(c, c.SQL("SELECT native_id FROM {principal} WHERE tenant_id = $1 AND connection_id = $2 AND principal_type = 'aws_iam_role' AND display_name = ANY($3) AND deleted_at IS NULL ORDER BY array_position($3, display_name::text)"), c.Tenant.ID, x.Conn, strong)
			if err != nil {
				return nil, err
			}
			if j.Targets, err = pgx.CollectRows(r, pgx.RowTo[string]); err != nil {
				return nil, err
			}
			if n := len(strings.Join(j.Targets, `","`)); len(j.Targets) == 0 || n > 9000 || x.Type == "aws_iam_user" && n > 1800 {
				by("by_hand", "There are too many stronger roles for one policy. Name the roles it needs instead.")
				continue
			}
			for _, v := range strong {
				say(v, "Can be handed on", "Cannot be handed on")
			}
		case "aws.block_public_bucket":
			say("Open to the internet", "Yes", "No")
		case "aws.require_imdsv2":
			say("HttpTokens", "optional", "required")
		case "entra.own_tenant_only":
			say("Sign-in audience", text(x.facts["sign_in_audience"]), "AzureADMyOrg")
		case "entra.remove_secret":
			say(x.Subject, map[bool]string{true: "Expired", false: "Works"}[x.ends != nil && x.ends.Before(time.Now())], "Removed")
		case "entra.disable_app", "entra.disable_user", "okta.suspend_user", "okta.deactivate_app":
			say("Sign-in", "Allowed", "Switched off")
		case "kubernetes.no_token":
			say("automountServiceAccountToken", "true", "false")
		case "postgres.no_superuser":
			for _, v := range names(x.evidence["comes_from"]) {
				if v != "SUPERUSER" {
					act = nil
					break
				}
			}
			if act == nil {
				by("by_hand", "It is an administrator through a role it belongs to. Take it out of that role instead.")
				continue
			}
			say("SUPERUSER, CREATEROLE and BYPASSRLS", "What it has now", "None of them")
		case "vault.revoke_token", "okta.revoke_token":
			say(x.Subject, "Works", "Revoked")
		case "rabbitmq.no_admin":
			say("Administrator tag", "Yes", "No")
		case "rabbitmq.delete_guest":
			say("The user guest", "Can sign in", "Deleted")
		case "kong.delete_key":
			say(x.Subject, "Works", "Deleted")
		}
		if act.UsedAt != nil && time.Since(*act.UsedAt) < 30*24*time.Hour && slices.Contains(cuts, q.Key) {
			act.Risk = "high" // somebody notices when this stops
		}
		act.Job = j
		x.Act, x.State, x.Approvals = act, "ready", approvalsFor(x.approvals, act.Risk, "one_click")
		switch {
		case x.planned:
			by("planned", "There is a fix for this already.")
		case !x.on:
			by("off", "The one-click fix is not set up for this connection.")
		case !slices.Contains(x.allowed, q.Key):
			by("off", "This change is switched off for this connection.")
		}
	}
	return out, nil
}

func (a *API) activeKeys(c *web.Ctx, user string) ([]quickChoice, error) {
	rows, err := c.DB.Pool.Query(c, c.SQL("SELECT id, native_id, last_used_at FROM {credential} WHERE tenant_id = $1 AND principal_id = $2 AND credential_type = 'aws_access_key' AND status = 'active' AND deleted_at IS NULL ORDER BY last_used_at NULLS FIRST, id"), c.Tenant.ID, user)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[quickChoice])
}

func (a *API) previewFixes(c *web.Ctx) (any, error) {
	var in struct {
		Findings []string          `json:"finding_ids"`
		Choices  map[string]string `json:"choices"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if len(in.Findings) == 0 || len(in.Findings) > 100 {
		return nil, web.Bad("Choose between 1 and 100 findings")
	}
	l, err := a.quicks(c, in.Findings, in.Choices)
	return obj{"fixes": l}, err
}

// quickSQL is the part of a query that says whether a finding can be fixed
// with one click right now. The table has few rows: one for each control and
// type there is a change for.
var quickSQL = func() string {
	v := []string{}
	for _, m := range catalog.QuickMatches {
		v = append(v, fmt.Sprintf("('%s','%s','%s')", m.Rule, m.Type, m.Key)) // constants of this program
	}
	return `EXISTS (SELECT 1 FROM {ispm_connection_settings} qs JOIN (VALUES ` + strings.Join(v, ",") + `) q(rule, type, action) ON q.action = ANY(qs.allowed_actions) WHERE qs.tenant_id = f.tenant_id AND qs.connection_id = f.connection_id AND qs.one_click_enabled AND q.rule = f.rule_id AND q.type = f.principal_type)`
}()

// ── the access for it ───────────────────────────────────────────────────

func (a *API) fixAccess(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id, s, err := a.saved(c)
	if err != nil {
		return nil, err
	}
	return a.readAccess(c, id, s)
}

func (a *API) readAccess(c *web.Ctx, id string, s *savedConnection) (any, error) {
	var on bool
	var ref, by *string
	var allowed []string
	var at, checked *time.Time
	var steps json.RawMessage
	approvals := map[string]int{}
	err := c.DB.Pool.QueryRow(c, c.SQL("SELECT one_click_enabled, remediation_ref, allowed_actions, required_approvals, remediation_checked_at, remediation_check, updated_by, updated_at FROM {ispm_connection_settings} WHERE tenant_id = $1 AND connection_id = $2"), c.Tenant.ID, id).Scan(&on, &ref, &allowed, &approvals, &checked, &steps, &by, &at)
	if err != nil && err != pgx.ErrNoRows {
		return nil, err
	}
	counts, err := c.List(`SELECT f.rule_id, f.principal_type AS type, count(*) AS n FROM {ispm_nhi_findings} f WHERE f.tenant_id = $1 AND f.connection_id = $2 AND f.status = 'open' GROUP BY 1, 2`, c.Tenant.ID, id)
	if err != nil {
		return nil, err
	}
	var open []struct {
		Rule string `json:"rule_id"`
		Type string `json:"type"`
		N    int    `json:"n"`
	}
	if err := json.Unmarshal(counts, &open); err != nil {
		return nil, err
	}
	actions, keys := []obj{}, []string{}
	for _, q := range catalog.QuicksOf(s.Platform) {
		n := 0
		for _, o := range open {
			if x := catalog.QuickFor(o.Rule, o.Type); x != nil && x.Key == q.Key {
				n += o.N
			}
		}
		keys = append(keys, q.Key)
		actions = append(actions, obj{"key": q.Key, "name": q.Name, "about": q.About, "stops": q.Stops, "undo": q.Undo, "risk_level": q.Risk, "needs": q.Needs, "allowed": slices.Contains(allowed, q.Key), "open_findings": n})
	}
	pick := allowed
	if len(pick) == 0 {
		pick = keys
	}
	need := obj{}
	for _, r := range riskWords {
		need[r] = approvalsFor(approvals, r, "one_click")
	}
	return obj{"supported": len(actions) > 0, "enabled": on, "ref": deref(ref), "actions": actions, "required_approvals": need, "checked_at": checked, "check": steps, "updated_by": by, "updated_at": at, "is_example": s.Settings["example"] == true,
		"setup": fixer.SetupFor(s.Platform, s.Scope, fixer.ExternalID(c.Tenant.ID, id), c.Tenant.Slug, pick)}, nil
}

func (a *API) saveAccess(c *web.Ctx) (any, error) {
	var in struct {
		Enabled *bool     `json:"enabled"`
		Ref     *string   `json:"ref"`
		Allowed *[]string `json:"allowed_actions"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	id, s, err := a.saved(c)
	if err != nil {
		return nil, err
	}
	known := []string{}
	for _, q := range catalog.QuicksOf(s.Platform) {
		known = append(known, q.Key)
	}
	if len(known) == 0 {
		return nil, web.Refuse(409, "NOT_SUPPORTED", "Nothing on %s can be changed from here", catalog.ByKey(s.Platform).Name)
	}
	example := s.Settings["example"] == true
	if in.Allowed != nil {
		for _, k := range *in.Allowed {
			if !slices.Contains(known, k) {
				return nil, web.Bad("Unknown change %q", k)
			}
		}
	}
	if in.Ref != nil {
		if example {
			return nil, web.Refuse(409, "EXAMPLE_DATA", "This is example data. There is no real platform behind it, so it needs no access.")
		}
		if *in.Ref = strings.TrimSpace(*in.Ref); *in.Ref != "" {
			if err := fixer.CheckRef(s.Platform, c.Tenant.Slug, s.Scope, *in.Ref, s.Ref); err != nil {
				return nil, web.Bad("%s", err.Error())
			}
		}
	}
	d := obj{}
	if in.Enabled != nil {
		d["one_click"] = *in.Enabled
	}
	if in.Ref != nil {
		d["access"] = *in.Ref
	}
	if in.Allowed != nil {
		d["allowed_actions"] = *in.Allowed
	}
	err = change(c, "connection.one_click_changed", "connection", id, s.Name, d, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, c.SQL("INSERT INTO {ispm_connection_settings} (tenant_id, connection_id, platform, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING"), c.Tenant.ID, id, s.Platform, c.User.Email); err != nil {
			return err
		}
		// a new access is a new question: it has to be tried before it is used
		if _, err := tx.Exec(c, c.SQL(`UPDATE {ispm_connection_settings} SET one_click_enabled = CASE WHEN $3::varchar IS DISTINCT FROM remediation_ref AND $3::varchar IS NOT NULL THEN false ELSE one_click_enabled END,
				remediation_checked_at = CASE WHEN $3::varchar IS DISTINCT FROM remediation_ref AND $3::varchar IS NOT NULL THEN NULL ELSE remediation_checked_at END, remediation_check = CASE WHEN $3::varchar IS DISTINCT FROM remediation_ref AND $3::varchar IS NOT NULL THEN NULL ELSE remediation_check END,
				remediation_ref = CASE WHEN $3::varchar IS NULL THEN remediation_ref ELSE nullif($3, '') END, allowed_actions = coalesce($4, allowed_actions), updated_by = $5, updated_at = now() WHERE tenant_id = $1 AND connection_id = $2`), c.Tenant.ID, id, in.Ref, in.Allowed, c.User.Email); err != nil {
			return err
		}
		if in.Enabled == nil {
			return nil
		}
		if *in.Enabled && !example {
			var steps []connStep
			var ref *string
			if err := tx.QueryRow(c, c.SQL("SELECT remediation_ref, coalesce(remediation_check, '[]') FROM {ispm_connection_settings} WHERE tenant_id = $1 AND connection_id = $2"), c.Tenant.ID, id).Scan(&ref, &steps); err != nil {
				return err
			}
			if ref == nil || len(steps) == 0 || slices.ContainsFunc(steps, func(s connStep) bool { return !s.OK }) {
				return web.Refuse(409, "ACCESS_NOT_CHECKED", "Test the access first. Every step has to be fine.")
			}
		}
		// nothing chosen means everything the platform offers, the first time it is switched on
		_, err := tx.Exec(c, c.SQL("UPDATE {ispm_connection_settings} SET one_click_enabled = $3, allowed_actions = CASE WHEN $3 AND $5 AND cardinality(allowed_actions) = 0 THEN $4 ELSE allowed_actions END WHERE tenant_id = $1 AND connection_id = $2"), c.Tenant.ID, id, *in.Enabled, known, in.Allowed == nil)
		return err
	})
	if err != nil {
		return nil, err
	}
	return a.readAccess(c, id, s)
}

type connStep struct {
	Title  string `json:"title"`
	OK     bool   `json:"ok"`
	Detail string `json:"detail,omitempty"`
}

func (a *API) checkAccess(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id, s, err := a.saved(c)
	if err != nil {
		return nil, err
	}
	if s.Settings["example"] == true {
		return nil, web.Refuse(409, "EXAMPLE_DATA", "This is example data. There is no real platform behind it, so there is nothing to test.")
	}
	var ref *string
	if err := c.DB.Pool.QueryRow(c, c.SQL("SELECT remediation_ref FROM {ispm_connection_settings} WHERE tenant_id = $1 AND connection_id = $2"), c.Tenant.ID, id).Scan(&ref); err != nil && err != pgx.ErrNoRows {
		return nil, err
	}
	if ref == nil {
		return nil, web.Bad("Enter the access first")
	}
	steps := fixer.Check(c, fixer.Target(a.cfg, c.Tenant, id, s.Platform, s.Endpoint, s.Scope, *ref, s.Settings))
	if err := change(c, "connection.one_click_checked", "connection", id, s.Name, obj{"ok": fixer.OK(steps)}, func(tx pgx.Tx) error {
		// an access that stopped working also stops the fixes
		_, err := tx.Exec(c, c.SQL("UPDATE {ispm_connection_settings} SET remediation_check = $3, remediation_checked_at = now(), one_click_enabled = one_click_enabled AND $4 WHERE tenant_id = $1 AND connection_id = $2 AND remediation_ref = $5"), c.Tenant.ID, id, steps, fixer.OK(steps), *ref)
		return err
	}); err != nil {
		return nil, err
	}
	return a.readAccess(c, id, s)
}

// ── running it ──────────────────────────────────────────────────────────

// start queues a run of a plan inside the transaction that decided about it.
func (a *API) start(c *web.Ctx, tx pgx.Tx, plan, kind string, steps []fixer.Step) error {
	err := fixer.Queue(c, tx, c.Tenant.Schema, c.Tenant.ID, plan, kind, c.User.Email, steps)
	if store.Unique(err) {
		return web.Refuse(409, "RUN_BUSY", "This fix is being carried out right now")
	}
	return err
}

// lastRun is the newest run of a plan that is over.
func lastRun(c *web.Ctx, tx pgx.Tx, plan string) (kind, status string, steps []fixer.Step, err error) {
	err = tx.QueryRow(c, c.SQL("SELECT kind, status, steps FROM {remediation_runs} WHERE tenant_id = $1 AND plan_id = $2 AND status IN ('done','failed') ORDER BY requested_at DESC, run_id DESC LIMIT 1"), c.Tenant.ID, plan).Scan(&kind, &status, &steps)
	if err == pgx.ErrNoRows {
		err = nil
	}
	return
}

// idle stops a run that waits and refuses while one is under way.
func idle(c *web.Ctx, tx pgx.Tx, plan string) error {
	if _, err := tx.Exec(c, c.SQL("UPDATE {remediation_runs} SET status = 'cancelled', finished_at = now() WHERE plan_id = $1 AND status = 'queued'"), plan); err != nil {
		return err
	}
	var busy bool
	if err := tx.QueryRow(c, c.SQL("SELECT EXISTS (SELECT 1 FROM {remediation_runs} WHERE plan_id = $1 AND status = 'running')"), plan).Scan(&busy); err != nil {
		return err
	}
	if busy {
		return web.Refuse(409, "RUN_BUSY", "This fix is being carried out right now")
	}
	return nil
}

// readRuns adds what the page of a fix has to know about its runs. What was
// there before stays here: it is only needed to put it back.
func (a *API) readRuns(c *web.Ctx, out obj) error {
	b, _ := json.Marshal(out["acts"])
	var acts []fixer.Act
	if err := json.Unmarshal(b, &acts); err != nil {
		return err
	}
	runs, _ := out["runs"].([]any)
	out["can_undo"] = false
	for i, x := range runs {
		r := x.(obj)
		b, _ := json.Marshal(r["steps"])
		var steps []fixer.Step
		if err := json.Unmarshal(b, &steps); err != nil {
			return err
		}
		over := r["status"] == "done" || r["status"] == "failed"
		if i == 0 && over && (r["kind"] == "fix" || r["status"] == "failed") && oneOf(text(out["status"]), "approved", "applied", "verified", "not_fixed") {
			out["can_undo"] = fixer.CanUndo(acts, steps) && (c.Can(authz.Write) || c.Can(authz.Approve))
		}
		for k := range steps {
			steps[k].Before = nil
		}
		r["steps"] = steps
	}
	return nil
}
