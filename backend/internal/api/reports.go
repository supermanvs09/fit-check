package api

import (
	"encoding/json"
	"fmt"
	"math/big"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/report"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

type reportKind struct {
	Key     string           `json:"key"`
	Name    string           `json:"name"`
	About   string           `json:"about"`
	Formats []string         `json:"formats"`
	need    authz.Capability // on top of the right to make reports
}

var reportKinds = []reportKind{
	{Key: "summary", Name: "Posture summary", About: "The score, what pulls it down and what to fix first. For management and audits.", Formats: []string{"pdf", "xlsx"}},
	{Key: "findings", Name: "Open findings", About: "Every open finding with its severity, owner and fix.", Formats: []string{"pdf", "xlsx", "csv"}},
	{Key: "compliance", Name: "Compliance", About: "How the guardrails map to NIST, CIS, SOC 2, ISO 27001, PCI DSS and OWASP, and which requirements are not met.", Formats: []string{"pdf", "xlsx"}},
	{Key: "identities", Name: "Non-human identities", About: "The full inventory: owner, last use, privileges and score.", Formats: []string{"pdf", "xlsx", "csv"}},
	{Key: "credentials", Name: "Credentials", About: "Keys, tokens, secrets and certificates with age, last use and expiry.", Formats: []string{"pdf", "xlsx", "csv"}},
	{Key: "access", Name: "Privileged access", About: "Who holds administrator rights, and through which role.", Formats: []string{"pdf", "xlsx", "csv"}},
	{Key: "changes", Name: "Changes", About: "What was added, changed or removed in the last 30 days.", Formats: []string{"pdf", "xlsx", "csv"}},
	{Key: "exposure", Name: "Exposed secrets", About: "Secrets found in code, where they are and whether they still work.", Formats: []string{"pdf", "xlsx", "csv"}, need: authz.Exposure},
	{Key: "audit", Name: "Audit log", About: "Who did what in this product in the last 90 days, for auditors.", Formats: []string{"pdf", "xlsx", "csv"}, need: authz.AuditAll},
}

func (a *API) reports(c *web.Ctx) (any, error) {
	p := c.Params()
	pg := p.Page()
	if err := p.Err(); err != nil {
		return nil, err
	}
	kinds := []reportKind{}
	hidden := []string{}
	for _, k := range reportKinds {
		if k.need != "" && !c.Can(k.need) {
			hidden = append(hidden, k.Key)
			continue
		}
		kinds = append(kinds, k)
	}
	args := &store.Args{}
	out, err := list(c, pg, "r.id", "r.id, r.kind, r.title, r.platform, r.format, r.row_count, octet_length(r.file) AS size, r.created_by, r.created_at", "{report} r WHERE r.tenant_id = "+args.Add(c.Tenant.ID)+" AND r.kind <> ALL("+args.Add(hidden)+")", "r.created_at DESC, r.id", args)
	if m, ok := out.(obj); ok {
		m["kinds"] = kinds
	}
	return out, err
}

const tableMax = 50_000 // rows of a spreadsheet
const pagesMax = 1_500  // rows of a PDF; nobody reads more, and the note says how many there are

func (a *API) makeReport(c *web.Ctx) (any, error) {
	var in struct {
		Kind   string `json:"kind"`
		Format string `json:"format"`
		Title  string `json:"title"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	var kind *reportKind
	for i := range reportKinds {
		if reportKinds[i].Key == in.Kind {
			kind = &reportKinds[i]
		}
	}
	if kind == nil || kind.need != "" && !c.Can(kind.need) {
		return nil, web.Bad("Choose what the report is about")
	}
	if !oneOf(in.Format, kind.Formats...) {
		return nil, web.Bad("This report can be made as %s", strings.Join(kind.Formats, ", "))
	}
	s, err := a.scope(c, nil)
	if err != nil {
		return nil, err
	}
	platform, words, err := scopeWords(c, s)
	if err != nil {
		return nil, err
	}
	if in.Title = strings.TrimSpace(in.Title); in.Title == "" {
		in.Title = kind.Name
	}
	if len(in.Title) > 255 {
		return nil, web.Bad("The title can be at most 255 characters")
	}
	limit := tableMax
	if in.Format == "pdf" {
		limit = pagesMax
	}
	d := &report.Doc{Title: in.Title, About: kind.About, Workspace: c.Tenant.Name, Scope: words, By: c.User.Name, At: time.Now().UTC()}
	switch in.Kind {
	case "summary":
		err = a.summaryReport(c, s, d)
	case "compliance":
		err = a.complianceReport(c, s, d)
	default:
		err = a.tableReport(c, s, d, in.Kind, limit)
	}
	if err != nil {
		return nil, err
	}
	var file []byte
	switch in.Format {
	case "pdf":
		file, err = report.PDF(d)
	case "xlsx":
		file, err = report.XLSX(d)
	case "csv":
		file, err = report.CSV(d)
	}
	if err != nil {
		return nil, err
	}
	rows := 0
	for _, t := range d.Tables {
		rows += len(t.Rows)
	}
	id := ids.New("rep")
	return obj{"id": id, "format": in.Format, "title": in.Title, "size": len(file)}, change(c, "report.created", "report", id, in.Title, obj{"kind": in.Kind, "format": in.Format, "rows": rows}, func(tx pgx.Tx) error {
		_, err := tx.Exec(c, c.SQL("INSERT INTO {report} (id, tenant_id, kind, title, platform, format, row_count, file, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"), id, c.Tenant.ID, in.Kind, in.Title, platform, in.Format, rows, file, c.User.Email)
		return err
	})
}

// scopeWords says which part of the company a report covers.
func scopeWords(c *web.Ctx, s scope) (string, string, error) {
	switch {
	case len(s.picked.connections) > 0:
		var names []string
		err := c.DB.Pool.QueryRow(c, c.SQL("SELECT coalesce(array_agg(display_name ORDER BY display_name), '{}') FROM {platform_connection} WHERE tenant_id = $1 AND id = ANY($2)"), c.Tenant.ID, s.picked.connections).Scan(&names)
		if len(names) > 3 {
			return "some", fmt.Sprintf("%d connections", len(names)), err
		}
		return "some", strings.Join(names, ", "), err
	case len(s.picked.platforms) > 0:
		var names []string
		for _, p := range s.picked.platforms {
			if x := catalog.ByKey(p); x != nil {
				names = append(names, x.Name)
			}
		}
		if len(s.picked.platforms) == 1 {
			return s.picked.platforms[0], strings.Join(names, ", "), nil
		}
		return "some", strings.Join(names, ", "), nil
	}
	return "all", "all platforms", nil
}

func (a *API) readTable(c *web.Ctx, cols []report.Column, q string, args []any) ([][]any, error) {
	rows, err := c.DB.Pool.Query(c, c.SQL(q), args...)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) ([]any, error) {
		v, err := r.Values()
		for i := range v {
			v[i] = tidy(v[i])
		}
		return v[:min(len(v), len(cols))], err
	})
	return out, err
}

func tidy(v any) any {
	switch x := v.(type) {
	case pgtype.Numeric:
		if f, err := x.Float64Value(); err == nil && f.Valid {
			return f.Float64
		}
		return nil
	case *big.Int:
		return x.String()
	case []any:
		var l []string
		for _, s := range x {
			l = append(l, report.Text(s))
		}
		return strings.Join(l, ", ")
	}
	return v
}

type column = report.Column

func (a *API) tableReport(c *web.Ctx, s scope, d *report.Doc, kind string, limit int) error {
	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	var cols []column
	var from, sel, order string
	types := []int{} // columns that hold a platform or a native type
	switch kind {
	case "findings":
		cols = []column{{Name: "Severity", Width: 9}, {Name: "Finding", Width: 26}, {Name: "Name", Width: 24}, {Name: "Platform", Width: 12}, {Name: "Owner", Width: 13}, {Name: "What was seen", Width: 34}, {Name: "Fix", Width: 26}, {Name: "Open since", Width: 13}, {Name: "Guardrail", Width: 11}}
		sel, from = "initcap(f.severity), f.rule_name, f.subject_name, f.platform, p.owner_team, f.evidence->>'detail', (SELECT w.fix_label FROM {ispm_rule_weights} w WHERE w.rule_id = f.rule_id), f.first_seen, f.rule_id", "{ispm_nhi_findings} f LEFT JOIN {ispm_subject_posture} p ON p.tenant_id = f.tenant_id AND p.subject_type = f.subject_type AND p.subject_id = f.subject_id WHERE f.tenant_id = "+t+" AND f.status = 'open'"+s.where(args, "f.platform", "f.connection_id")
		order, types = "f.risk_score DESC, f.finding_id", []int{3}
	case "identities":
		cols = []column{{Name: "Name", Width: 28}, {Name: "Platform", Width: 12}, {Name: "Type", Width: 16}, {Name: "Connection", Width: 20}, {Name: "Owner", Width: 14}, {Name: "Environment", Width: 12}, {Name: "Privileged", Width: 10}, {Name: "Last used", Width: 13}, {Name: "First seen", Width: 13}, {Name: "Score", Width: 8, Right: true}}
		sel, from = "p.display_name, p.platform, p.platform || '/' || p.principal_type, n.display_name, p.owner_team, p.environment, p.is_privileged, p.last_active_at, p.first_seen, sp.score", "{principal} p JOIN {platform_connection} n ON n.id = p.connection_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = p.tenant_id AND sp.subject_id = p.id WHERE p.tenant_id = "+t+" AND p.deleted_at IS NULL AND p.identity_class <> 'human'"+s.where(args, "p.platform", "p.connection_id")
		order, types = "sp.score NULLS LAST, lower(p.display_name), p.id", []int{1, 2}
	case "credentials":
		cols = []column{{Name: "Name", Width: 24}, {Name: "Platform", Width: 12}, {Name: "Type", Width: 16}, {Name: "Belongs to", Width: 22}, {Name: "Owner", Width: 13}, {Name: "Created", Width: 13}, {Name: "Last used", Width: 13}, {Name: "Expires", Width: 13}, {Name: "Exposed", Width: 9}, {Name: "Score", Width: 8, Right: true}}
		sel, from = "coalesce(k.display_name, k.native_id), k.platform, k.platform || '/' || k.credential_type, p.display_name, coalesce(k.owner_team, p.owner_team), k.created_at_source, k.last_used_at, k.expires_at, k.is_exposed, sp.score", "{credential} k LEFT JOIN {principal} p ON p.id = k.principal_id LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = k.tenant_id AND sp.subject_id = k.id WHERE k.tenant_id = "+t+" AND k.deleted_at IS NULL"+s.where(args, "k.platform", "k.connection_id")
		order, types = "k.is_exposed DESC, k.expires_at NULLS LAST, k.id", []int{1, 2}
	case "access":
		cols = []column{{Name: "Name", Width: 26}, {Name: "Kind", Width: 10}, {Name: "Platform", Width: 12}, {Name: "Type", Width: 16}, {Name: "Owner", Width: 14}, {Name: "Administrator through", Width: 34}, {Name: "Last used", Width: 13}, {Name: "Score", Width: 8, Right: true}}
		sel = `p.display_name, CASE WHEN p.identity_class = 'human' THEN 'Person' ELSE 'Non-human' END, p.platform, p.platform || '/' || p.principal_type, p.owner_team,
			coalesce((SELECT string_agg(DISTINCT x.name, ', ') FROM (SELECT r.display_name AS name FROM {role_assignment} ra JOIN {access_role} r ON r.id = ra.role_id WHERE ra.deleted_at IS NULL AND r.is_admin AND (ra.assignee_type = 'principal' AND ra.assignee_id = p.id OR ra.assignee_type = 'group' AND ra.assignee_id IN (SELECT group_id FROM {group_member} gm WHERE gm.principal_id = p.id AND gm.deleted_at IS NULL))
				UNION ALL SELECT e.source_ref FROM {entitlement} e WHERE e.principal_id = p.id AND e.deleted_at IS NULL AND e.is_admin_grant) x), 'its own settings'), p.last_active_at, sp.score`
		from = "{principal} p LEFT JOIN {ispm_subject_posture} sp ON sp.tenant_id = p.tenant_id AND sp.subject_id = p.id WHERE p.tenant_id = " + t + " AND p.deleted_at IS NULL AND p.is_privileged" + s.where(args, "p.platform", "p.connection_id")
		order, types = "p.identity_class = 'human', p.platform, lower(p.display_name), p.id", []int{2, 3}
	case "changes":
		cols = []column{{Name: "When", Width: 15}, {Name: "Change", Width: 10}, {Name: "Name", Width: 28}, {Name: "What", Width: 14}, {Name: "Platform", Width: 12}, {Name: "Connection", Width: 20}, {Name: "Fields", Width: 34}, {Name: "By", Width: 20}}
		sel, from = "o.detected_at, initcap(CASE o.change_type WHEN 'created' THEN 'added' WHEN 'deleted' THEN 'removed' ELSE 'changed' END), o.display_name, initcap(replace(o.object_class, '_', ' ')), o.platform, n.display_name, (SELECT string_agg(f->>'field', ', ') FROM jsonb_array_elements(o.fields) f), o.actor", "{object_change} o JOIN {platform_connection} n ON n.id = o.connection_id WHERE o.tenant_id = "+t+" AND o.detected_at > now() - interval '30 days'"+s.where(args, "o.platform", "o.connection_id")
		order, types = "o.detected_at DESC, o.id DESC", []int{4}
	case "exposure":
		cols = []column{{Name: "Found", Width: 13}, {Name: "Secret", Width: 16}, {Name: "Repository", Width: 24}, {Name: "File", Width: 30}, {Name: "Line", Width: 7, Right: true}, {Name: "Still works", Width: 10}, {Name: "State", Width: 12}, {Name: "Belongs to", Width: 24}, {Name: "Committed by", Width: 24}}
		sel, from = `f.detected_at, replace(f.secret_type, '_', ' '), f.repository_path, f.file_path, f.line_number, CASE f.verification WHEN 'live' THEN 'Yes' WHEN 'dead' THEN 'No' WHEN 'unchecked' THEN 'Not tried' ELSE 'Unknown' END, CASE WHEN f.detection_status <> 'active' THEN 'Fixed' WHEN f.decision = 'real' THEN 'Confirmed' WHEN f.decision = 'false_alarm' THEN 'False alarm' WHEN f.decision = 'accepted' THEN 'Accepted' ELSE 'To review' END,
			(SELECT coalesce(p.display_name, k.display_name, k.native_id) FROM {credential} k LEFT JOIN {principal} p ON p.id = k.principal_id WHERE k.id = f.credential_id), f.committer_email`, "{all_leak} f WHERE f.lane IN ('likely','unsure') AND f.tenant_id = "+t
		order = "f.detected_at DESC, f.id"
		if !s.empty() {
			d.Scope = "all code repositories"
		}
	case "audit":
		cols = []column{{Name: "When", Width: 15}, {Name: "What", Width: 22}, {Name: "Person", Width: 28}, {Name: "On", Width: 34}, {Name: "Result", Width: 10}, {Name: "Address", Width: 16}}
		sel, from = "e.at, initcap(replace(replace(e.action, '.', ', '), '_', ' ')), e.actor_email, e.target_name, CASE e.outcome WHEN 'success' THEN 'Worked' ELSE 'Failed' END, host(e.ip)", c.DB.Registry.SQL("{audit_log} e WHERE e.tenant_id = "+t+" AND e.at >= now() - interval '90 days'")
		order = "e.at DESC, e.id DESC"
		if !s.empty() {
			d.Scope = "the whole workspace"
		}
	}
	var total int
	if err := c.DB.Pool.QueryRow(c, c.SQL("SELECT count(*) FROM "+from), args.List...).Scan(&total); err != nil {
		return err
	}
	rows, err := a.readTable(c, cols, "SELECT "+sel+" FROM "+from+" ORDER BY "+order+" LIMIT "+args.Add(limit), args.List)
	if err != nil {
		return err
	}
	for _, r := range rows {
		for _, i := range types {
			if v, ok := r[i].(string); ok {
				r[i] = typeWord(v)
			}
		}
	}
	d.Facts = []report.Fact{{Label: "Entries", Value: fmt.Sprint(total)}}
	table := report.Table{Columns: cols, Rows: rows}
	if total > len(rows) {
		table.Note = fmt.Sprintf("The first %d of %d entries. Make this report as a spreadsheet to get all of them.", len(rows), total)
	}
	d.Tables = []report.Table{table}
	return nil
}

func typeWord(v string) string {
	key, typ, ok := strings.Cut(v, "/")
	p := catalog.ByKey(key)
	switch {
	case p == nil:
		return v
	case !ok:
		return p.Short
	case p.Types[typ] != "":
		return p.Types[typ]
	}
	return strings.ReplaceAll(typ, "_", " ")
}

func rowsOf(v any) []obj {
	raw, _ := json.Marshal(v)
	var out []obj
	_ = json.Unmarshal(raw, &out)
	return out
}

func (a *API) summaryReport(c *web.Ctx, s scope, d *report.Doc) error {
	cur, err := a.current(c, s)
	if err != nil {
		return err
	}
	raw, _ := json.Marshal(cur)
	cur = obj{}
	if err := json.Unmarshal(raw, &cur); err != nil {
		return err
	}
	if v, ok := cur["score"].(float64); ok {
		d.Score, d.Band = &v, fmt.Sprint(cur["band"])
	}
	open := cur["open"].(obj)
	n := func(v any) string { return report.Text(v) }
	d.Facts = []report.Fact{{Label: "Identities and keys assessed", Value: n(cur["subjects"])}, {Label: "Open findings", Value: n(cur["total_findings"])}, {Label: "Critical findings", Value: n(open["critical"])}, {Label: "High findings", Value: n(open["high"])},
		{Label: "New in the last 7 days", Value: n(cur["new_last_7d"])}, {Label: "Fixed in the last 7 days", Value: n(cur["resolved_last_7d"])}}
	add := func(title, note string, cols []column, list any, row func(obj) []any) {
		t := report.Table{Title: title, Note: note, Columns: cols}
		for _, x := range rowsOf(list) {
			t.Rows = append(t.Rows, row(x))
		}
		d.Tables = append(d.Tables, t)
	}
	plat := func(x obj) any { return typeWord(fmt.Sprint(x["platform"])) }
	add("Fix these first", "Sorted by how much each fix raises the overall score.", []column{{Name: "What to do", Width: 40}, {Name: "Platform", Width: 14}, {Name: "Severity", Width: 10}, {Name: "Affected", Width: 9, Right: true}, {Name: "Score gain", Width: 10, Right: true}}, cur["wins"],
		func(x obj) []any { return []any{x["fix"], plat(x), title(x["severity"]), x["subjects"], x["gain"]} })
	add("By area", "", []column{{Name: "Area", Width: 40}, {Name: "Score", Width: 10, Right: true}, {Name: "Guardrails", Width: 10, Right: true}, {Name: "Not met", Width: 10, Right: true}}, cur["pillars"],
		func(x obj) []any { return []any{x["name"], x["score"], x["checks"], x["failed"]} })
	add("By connection", "", []column{{Name: "Connection", Width: 34}, {Name: "Platform", Width: 16}, {Name: "Assessed", Width: 10, Right: true}, {Name: "Not met", Width: 12, Right: true}, {Name: "Score", Width: 10, Right: true}}, cur["connections"],
		func(x obj) []any { return []any{x["name"], plat(x), x["subjects"], x["failed_checks"], x["score"]} })
	add("Weakest", "", []column{{Name: "Name", Width: 40}, {Name: "Platform", Width: 14}, {Name: "Kind", Width: 16}, {Name: "Not met", Width: 12, Right: true}, {Name: "Score", Width: 8, Right: true}}, cur["weakest"],
		func(x obj) []any {
			return []any{x["name"], plat(x), catalog.TypeName[fmt.Sprint(x["type"])][0], x["failed_checks"], x["score"]}
		})
	add("Guardrails that are not met", "", []column{{Name: "Guardrail", Width: 11}, {Name: "Problem", Width: 38}, {Name: "Platform", Width: 14}, {Name: "Severity", Width: 10}, {Name: "Not met", Width: 8, Right: true}, {Name: "Assessed", Width: 8, Right: true}}, cur["rules"],
		func(x obj) []any {
			return []any{x["rule_id"], x["name"], plat(x), title(x["severity"]), x["subjects"], x["evaluated"]}
		})
	add("Standards", "The share of guardrails that are met, out of those that support a requirement of the standard. This is not a certification.", []column{{Name: "Standard", Width: 34}, {Name: "Met", Width: 10, Right: true}, {Name: "Assessed", Width: 10, Right: true}, {Name: "Percent", Width: 10, Right: true}}, cur["frameworks"],
		func(x obj) []any { return []any{x["framework"], x["passed"], x["evaluated"], x["percent"]} })
	return nil
}

func title(v any) string {
	s := fmt.Sprint(v)
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

func (a *API) complianceReport(c *web.Ctx, s scope, d *report.Doc) error {
	args := &store.Args{}
	rows, err := c.DB.Pool.Query(c, c.SQL("SELECT x.rule_id, count(*) FILTER (WHERE x.status = 'fail')::int, count(*)::int FROM {ispm_subject_checks} x JOIN {ispm_subject_posture} p ON p.tenant_id = x.tenant_id AND p.subject_type = x.subject_type AND p.subject_id = x.subject_id WHERE x.tenant_id = "+args.Add(c.Tenant.ID)+" AND x.status IN ('pass','fail')"+s.where(args, "p.platform", "p.connection_id")+" GROUP BY 1"), args.List...)
	if err != nil {
		return err
	}
	type tally struct {
		failed, all int
		rules       map[string]bool
	}
	per := map[string]map[string]*tally{}
	var rule string
	var failed, all int
	if _, err := pgx.ForEachRow(rows, []any{&rule, &failed, &all}, func() error {
		def := catalog.RuleByID(rule)
		if def == nil {
			return nil
		}
		for _, tag := range def.Tags {
			f := engine.Framework(tag)
			if per[f] == nil {
				per[f] = map[string]*tally{}
			}
			t := per[f][tag]
			if t == nil {
				t = &tally{rules: map[string]bool{}}
				per[f][tag] = t
			}
			t.failed, t.all = t.failed+failed, t.all+all
			if failed > 0 {
				t.rules[def.Name] = true
			}
		}
		return nil
	}); err != nil {
		return err
	}
	met, total := 0, 0
	for _, f := range sortedKeys(per) {
		t := report.Table{Title: f, Columns: []column{{Name: "Requirement", Width: 16}, {Name: "State", Width: 11}, {Name: "Met", Width: 8, Right: true}, {Name: "Assessed", Width: 8, Right: true}, {Name: "What is missing", Width: 60}}}
		for _, tag := range sortedKeys(per[f]) {
			x := per[f][tag]
			total++
			state := "Met"
			if x.failed > 0 {
				state = "Not met"
			} else {
				met++
			}
			missing := sortedKeys(x.rules)
			sort.Strings(missing)
			t.Rows = append(t.Rows, []any{strings.TrimSpace(strings.TrimPrefix(tag, f)), state, x.all - x.failed, x.all, strings.Join(missing, "; ")})
		}
		d.Tables = append(d.Tables, t)
	}
	if len(d.Tables) == 0 {
		d.Tables = []report.Table{{Title: "Requirements", Columns: []column{{Name: "Requirement", Width: 1}}}}
	}
	d.Facts = []report.Fact{{Label: "Requirements with evidence", Value: fmt.Sprint(total)}, {Label: "Met", Value: fmt.Sprint(met)}, {Label: "Not met", Value: fmt.Sprint(total - met)}}
	d.About += " Only the part of a requirement that concerns non-human identities is assessed. This is not a certification."
	return nil
}

func (a *API) reportFile(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id := c.R.PathValue("id")
	var kind, name, format string
	var at time.Time
	var body []byte
	err := c.DB.Pool.QueryRow(c, c.SQL("SELECT kind, title, format, created_at, file FROM {report} WHERE tenant_id = $1 AND id = $2"), c.Tenant.ID, id).Scan(&kind, &name, &format, &at, &body)
	if err == pgx.ErrNoRows || kind == "exposure" && !c.Can(authz.Exposure) {
		return nil, web.Missing("REPORT_NOT_FOUND", "This report does not exist any more")
	}
	if err != nil {
		return nil, err
	}
	safe := strings.Trim(strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
			return r
		}
		return '-'
	}, strings.ToLower(name)), "-")
	if safe == "" {
		safe = kind
	}
	mime := map[string]string{"pdf": "application/pdf", "csv": "text/csv; charset=utf-8", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}[format]
	return &web.File{Name: safe + "-" + at.UTC().Format("2006-01-02") + "." + format, Type: mime, Body: body}, nil
}

func (a *API) dropReport(c *web.Ctx) (any, error) {
	id := c.R.PathValue("id")
	return nil, c.DB.Tx(c, func(tx pgx.Tx) error {
		var name string
		q := "DELETE FROM {report} WHERE tenant_id = $1 AND id = $2"
		if !c.Can(authz.Exposure) {
			q += " AND kind <> 'exposure'"
		}
		err := tx.QueryRow(c, c.SQL(q+" RETURNING title"), c.Tenant.ID, id).Scan(&name)
		if err == pgx.ErrNoRows {
			return web.Missing("REPORT_NOT_FOUND", "This report does not exist any more")
		}
		if err != nil {
			return err
		}
		return auditIn(c, tx, "report.deleted", "report", id, name, nil)
	})
}
