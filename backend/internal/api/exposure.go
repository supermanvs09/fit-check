package api

import (
	"crypto/md5"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// Secrets that a scanner found in source code. Where they come from and which
// list each of them is on is worked out in internal/store/secrets.go.

const leakCols = `f.id, f.scanner_name, f.code_host, f.repository_path, f.file_path, f.line_number, f.branch, f.commit_hash, f.committer_email, f.author, f.secret_type, f.category, f.severity, f.redacted, f.verification, f.in_history, f.confidence, f.detection_status, f.detected_at, f.remediated_at, f.decision, f.decision_note, f.decided_by, f.decided_at, f.lane, f.places,
	(SELECT row_to_json(x) FROM (SELECT k.id, coalesce(k.display_name, k.native_id) AS name, k.platform, k.credential_type AS type, k.deleted_at IS NOT NULL AS gone, coalesce(k.fingerprint = f.fingerprint, false) AS sure, p.id AS holder_id, p.display_name AS holder_name, p.is_privileged AS holder_privileged
		FROM {credential} k LEFT JOIN {principal} p ON p.id = k.principal_id WHERE k.id = f.credential_id) x) AS credential`

const leakMore = `, f.detector, f.noise, f.recommended_action, f.url, f.line_preview, f.commit_message, f.committed_at, f.files_changed, f.additions, f.deletions, f.repo_visibility, f.repo_stars, f.repo_forks`

// What waits for a decision are the secrets the scanner is sure about and
// those it is not. What it took for something else has a list of its own:
// now and then there is a real one among them.
var leakViews = map[string]string{
	"review":    "f.detection_status = 'active' AND f.decision IS NULL AND f.lane IN ('likely','unsure')",
	"confirmed": "f.detection_status = 'active' AND f.decision = 'real'",
	"fixed":     "f.detection_status <> 'active'",
	"dismissed": "f.detection_status = 'active' AND (f.decision IN ('false_alarm','accepted') OR (f.decision IS NULL AND f.lane = 'hidden'))",
	"filtered":  "f.detection_status = 'active' AND f.decision IS NULL AND f.lane IN ('repeated','noise','unlikely')",
}

func (a *API) exposure(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q := p.Page(), p.Text("search")
	view := p.Enum("view", "review", "confirmed", "fixed", "dismissed", "filtered")
	hosts, repos, kinds, state := p.CSV("code_host"), p.CSV("repository"), p.CSV("detector"), p.CSVOf("verification", "live", "dead", "unknown", "unchecked")
	lanes, sev, old := p.CSVOf("lane", "likely", "unsure", "repeated", "noise", "unlikely", "hidden"), p.CSVOf("severity", "critical", "high", "medium", "low"), p.Bool("history")
	if err := p.Err(); err != nil {
		return nil, err
	}
	table := "{all_leak}"
	if old != nil && *old {
		table = "{deep_leak}"
	}
	// The history is counted next to the code: its tab says how much there is.
	sums := []string{}
	for _, v := range []string{"review", "confirmed", "fixed", "dismissed", "filtered"} {
		sums = append(sums, "count(*) FILTER (WHERE "+leakViews[v]+") AS "+v)
	}
	counts := a.sumSoon(c, "SELECT "+strings.Join(sums, ", ")+`, count(*) FILTER (WHERE f.lane = 'unsure' AND `+leakViews["review"]+`) AS unsure, count(*) FILTER (WHERE f.detection_status = 'active' AND f.verification = 'live' AND f.decision IS DISTINCT FROM 'false_alarm' AND f.lane <> 'hidden') AS live,
		count(DISTINCT f.fingerprint) FILTER (WHERE `+leakViews["review"]+` OR `+leakViews["confirmed"]+`) AS secrets, count(DISTINCT f.repository_path) FILTER (WHERE `+leakViews["review"]+` OR `+leakViews["confirmed"]+`) AS repositories FROM `+table+` f WHERE f.tenant_id = $1`, &store.Args{List: []any{c.Tenant.ID}})
	args := &store.Args{}
	w := "f.tenant_id = " + args.Add(c.Tenant.ID) + " AND " + leakViews[view] + search(args, q, "f.repository_path", "f.file_path", "replace(f.detector, '_', ' ')", "f.committer_email") + anyOf(args, "f.code_host", hosts) + anyOf(args, "f.repository_path", repos) +
		anyOf(args, "f.detector", kinds) + anyOf(args, "f.verification", state) + anyOf(args, "f.lane", lanes) + anyOf(args, "f.severity", sev)
	out, err := list(c, pg, "f.id", leakCols, table+" f WHERE "+w,
		"(f.verification = 'live') DESC, (f.lane = 'unsure'), array_position(ARRAY['critical','high','medium','low'], f.severity), f.detected_at DESC NULLS LAST, f.id", args)
	out, err = with(out, err, "counts", counts)
	if m, ok := out.(obj); ok && err == nil {
		m["scanner"] = c.Tenant.Schema.Secrets()
	}
	return out, err
}

func leakTable(id string) string {
	if strings.HasPrefix(id, "deep-") {
		return "{deep_leak}"
	}
	return "{all_leak}"
}

func (a *API) leak(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id := c.R.PathValue("id")
	table := leakTable(id)
	raw, err := c.One(`WITH f AS MATERIALIZED (SELECT * FROM `+table+` f WHERE f.tenant_id = $1 AND f.id = $2)
		SELECT `+leakCols+leakMore+`,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT o.id, o.code_host, o.repository_path, o.file_path, o.line_number, o.branch, o.commit_hash, o.author, o.committer_email, o.detected_at, o.detection_status, o.decision FROM `+table+` o WHERE o.tenant_id = $1 AND o.fingerprint = f.fingerprint AND o.id <> f.id ORDER BY o.detected_at DESC LIMIT 50) x) AS other_places,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT l.relation, l.to_type AS type, o.id, o.name, o.platform, o.type AS native_type, l.attributes FROM {credential} k JOIN {ispm_subject_links} l ON l.tenant_id = k.tenant_id AND l.from_id = k.principal_id AND l.relation IN ('can_reach','holds_role','reads_secret')
				JOIN {object_index} o ON o.id = l.to_id WHERE k.id = f.credential_id AND k.deleted_at IS NULL ORDER BY l.relation, o.name LIMIT 60) x) AS reach
		FROM f`, c.Tenant.ID, id)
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
	out["can_hide"] = c.Tenant.Schema.Secrets()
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
	switch in.Action {
	case "false_alarm", "accepted":
		if in.Note == "" {
			return nil, web.Bad("Write down why, so that nobody has to look at it again")
		}
	case "real", "undecided", "fixed":
	default:
		return nil, web.Bad("action must be real, false_alarm, accepted, fixed or undecided")
	}
	if in.Hide && in.Action != "false_alarm" {
		return nil, web.Bad("Only a false alarm can be hidden")
	}
	n := 0
	err = c.DB.Tx(c, func(tx pgx.Tx) error {
		var done []leakRow
		var err error
		if c.Tenant.Schema.Secrets() {
			done, err = decideScanned(c, tx, in)
		} else {
			done, err = decideOwn(c, tx, in)
		}
		if err != nil {
			return err
		}
		n = len(done)
		for _, r := range done {
			if err := audit.Write(c, tx, c.DB.Registry, audit.By(c, "leak."+in.Action, "secret_finding", r.ID, r.Name, obj{"note": in.Note, "hidden": in.Hide})); err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil && in.Hide {
		err = c.DB.LookNow(c, c.Tenant.Schema) // the allowlist may be new
	}
	if err == nil && n > 0 {
		a.rescore(c)
	}
	return obj{"changed": n}, err
}

type leakRow struct{ ID, Name string }

func decideOwn(c *web.Ctx, tx pgx.Tx, in act) ([]leakRow, error) {
	if in.Hide {
		return nil, web.Bad("Your scanner has no list to hide it on")
	}
	set, decision := "decision = $3, decision_note = nullif($4, ''), decided_by = $5, decided_at = now()", any(in.Action)
	switch in.Action {
	case "undecided":
		decision, set = nil, set+", detection_status = 'active', remediated_at = NULL"
	case "fixed":
		decision, set = "real", set+", detection_status = 'remediated', remediated_at = now()"
	}
	rows, err := tx.Query(c, c.SQL("UPDATE {secret_finding} SET "+set+" WHERE tenant_id = $1 AND id = ANY($2) RETURNING id, repository_path || ' ' || file_path"), c.Tenant.ID, in.IDs, decision, in.Note, c.User.Email)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[leakRow])
}

// The allowlist of the dashboard, as the scanner makes it when it needs it.
const allowlistTable = `CREATE TABLE IF NOT EXISTS {secscan_allowlist_dashboard} (client_id varchar(200) NOT NULL, file_path varchar(1000) NOT NULL, detector varchar(200) NOT NULL, redacted varchar(500) NOT NULL,
	reason varchar(1000) NOT NULL DEFAULT '', dismissed_by varchar(200) NOT NULL DEFAULT '', dismissed_at varchar(50) NOT NULL, PRIMARY KEY (client_id, file_path, detector, redacted))`

// decideScanned writes an answer where the scanner keeps it: real_secret or
// false_positive, by whom and when. It learns from these, so nothing else may
// stand there. What was done about a real one is kept beside it.
func decideScanned(c *web.Ctx, tx pgx.Tx, in act) ([]leakRow, error) {
	answer := any("real_secret")
	switch in.Action {
	case "false_alarm":
		answer = "false_positive"
	case "undecided":
		answer = nil
	}
	hidden := c.Tenant.Schema.Has(store.Allowlist)
	if in.Hide && !hidden {
		if _, err := tx.Exec(c, c.SQL(allowlistTable)); err != nil {
			return nil, fmt.Errorf("making the allowlist: %w", err)
		}
		hidden = true
	}
	var done []leakRow
	for _, t := range []struct{ table, key string }{{"{secscan_findings}", "sec-"}, {"{secscan_deep_findings}", "deep-"}} {
		if !slices.ContainsFunc(in.IDs, func(id string) bool { return strings.HasPrefix(id, t.key) }) || !c.Tenant.Schema.Has(strings.Trim(t.table, "{}")) {
			continue
		}
		mine := " FROM " + t.table + " f JOIN " + store.Accounts + " a ON a.client_id = f.client_id AND a.platform = " + store.CodeHost + " WHERE a.tenant_id = $1 AND '" + t.key + "' || md5(f.finding_id) = ANY($2)"
		rows, err := tx.Query(c, c.SQL("SELECT f.finding_id, f.repository || ' ' || f.file_path"+mine+" FOR UPDATE OF f"), c.Tenant.ID, in.IDs)
		if err != nil {
			return nil, err
		}
		found, err := pgx.CollectRows(rows, pgx.RowToStructByPos[leakRow])
		if err != nil {
			return nil, err
		}
		ids := make([]string, len(found))
		for i, f := range found {
			ids[i] = f.ID
		}
		now := time.Now().UTC().Format(time.RFC3339)
		if _, err := tx.Exec(c, c.SQL("UPDATE "+t.table+" SET analyst_decision = $2::text, analyst_decided_at = CASE WHEN $2::text IS NULL THEN NULL ELSE $3 END, analyst_decided_by = CASE WHEN $2::text IS NULL THEN NULL ELSE $4 END WHERE finding_id = ANY($1)"), ids, answer, now, c.User.Email); err != nil {
			return nil, err
		}
		if in.Action == "undecided" {
			if _, err := tx.Exec(c, c.SQL("DELETE FROM {leak_decision} WHERE finding_id = ANY($1)"), ids); err != nil {
				return nil, err
			}
			if hidden {
				if _, err := tx.Exec(c, c.SQL("DELETE FROM {secscan_allowlist_dashboard} l USING "+t.table+" f WHERE f.finding_id = ANY($1) AND l.client_id = f.client_id AND l.file_path = f.file_path AND l.detector = f.detector AND l.redacted = f.redacted"), ids); err != nil {
					return nil, err
				}
			}
		} else {
			var outcome any
			if in.Action == "fixed" || in.Action == "accepted" {
				outcome = in.Action
			}
			if _, err := tx.Exec(c, c.SQL(`INSERT INTO {leak_decision} (finding_id, tenant_id, outcome, note, decided_by) SELECT x, $2, $3, $4, $5 FROM unnest($1::text[]) x
				ON CONFLICT (finding_id) DO UPDATE SET outcome = excluded.outcome, note = excluded.note, decided_by = excluded.decided_by, decided_at = now()`), ids, c.Tenant.ID, outcome, in.Note, c.User.Email); err != nil {
				return nil, err
			}
		}
		if in.Hide {
			if _, err := tx.Exec(c, c.SQL(`INSERT INTO {secscan_allowlist_dashboard} (client_id, file_path, detector, redacted, reason, dismissed_by, dismissed_at) SELECT DISTINCT ON (1, 2, 3, 4) f.client_id, f.file_path, f.detector, f.redacted, left($2, 1000), left($3, 200), $4 FROM `+t.table+` f WHERE f.finding_id = ANY($1) AND length(f.redacted) <= 500
				ON CONFLICT (client_id, file_path, detector, redacted) DO UPDATE SET reason = excluded.reason, dismissed_by = excluded.dismissed_by, dismissed_at = excluded.dismissed_at`), ids, in.Note, c.User.Email, now); err != nil {
				return nil, err
			}
		}
		for _, f := range found {
			done = append(done, leakRow{leakID(t.key, f.ID), f.Name})
		}
	}
	return done, nil
}

func (a *API) repositories(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, hosts, state := p.Page(), p.Text("search"), p.CSV("code_host"), p.CSVOf("history", "none", "queued", "running", "done", "failed")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "r.tenant_id = " + args.Add(c.Tenant.ID) + search(args, q, "r.path") + anyOf(args, "r.code_host", hosts) + anyOf(args, "r.history_status", state)
	counts := a.sumSoon(c, "SELECT count(*) AS total, count(*) FILTER (WHERE r.history_status = 'done') AS searched, count(*) FILTER (WHERE r.last_scanned_at IS NULL) AS never, max(r.last_scanned_at) AS last FROM {all_repository} r WHERE r.tenant_id = $1", &store.Args{List: []any{c.Tenant.ID}})
	out, err := list(c, pg, "", "r.*, coalesce(x.open, 0) AS open, coalesce(x.total, 0) AS total, coalesce(x.live, 0) AS live",
		`{all_repository} r LEFT JOIN (SELECT f.code_host, f.repository_path, count(*) FILTER (WHERE f.lane <> 'hidden') AS total, count(*) FILTER (WHERE `+leakViews["review"]+` OR `+leakViews["confirmed"]+`) AS open, count(*) FILTER (WHERE f.verification = 'live' AND (`+leakViews["review"]+` OR `+leakViews["confirmed"]+`)) AS live FROM {all_leak} f WHERE f.tenant_id = $1 GROUP BY 1, 2) x ON x.repository_path = r.path AND x.code_host = r.code_host WHERE `+w,
		"coalesce(x.open, 0) DESC, r.path, r.id", args)
	return with(out, err, "counts", counts)
}

// scanHistory asks the scanner to read every old commit of a repository. The
// scanner is a separate program; it takes queued repositories from the table.
// The company's own secret scanner is asked in its console, not from here.
func (a *API) scanHistory(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	if c.Tenant.Schema.Secrets() {
		return nil, web.Refuse(409, "ASK_THE_SCANNER", "A walk through the history is started in your secret scanner")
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

func leakID(key, finding string) string { return key + md5of(finding) }

// md5of names a finding of the scanner as the database does. It is a name,
// not a protection: the scanner's own ids are longer than an address may be.
func md5of(s string) string { return fmt.Sprintf("%x", md5.Sum([]byte(s))) }
