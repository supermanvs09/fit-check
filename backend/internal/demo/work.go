package demo

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/fixer"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

// visitor works in the console like anybody else, so that the example holds
// nothing the product could not have made itself.
type visitor struct {
	ctx   context.Context
	h     http.Handler
	token string
}

func (p *visitor) call(method, path string, body, out any) error {
	raw := []byte{}
	if body != nil {
		var err error
		if raw, err = json.Marshal(body); err != nil {
			return err
		}
	}
	r := httptest.NewRequestWithContext(p.ctx, method, "/api/v1"+path, bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	if p.token != "" {
		r.Header.Set("Authorization", "Bearer "+p.token)
	}
	w := httptest.NewRecorder()
	p.h.ServeHTTP(w, r)
	var env struct {
		Message string          `json:"message"`
		Data    json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		return fmt.Errorf("%s %s: %w", method, path, err)
	}
	if w.Code != 200 {
		return fmt.Errorf("%s %s: %d %s", method, path, w.Code, env.Message)
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(env.Data, out)
}

type page[T any] struct {
	Data []T `json:"data"`
}
type m = map[string]any

// Person is somebody who works at the example company.
type Person struct{ Email, Name, Role string }

// People have an account in the example, one with each role.
var People = []Person{{"elena.rossi@aster.example", "Elena Rossi", "admin"}, {"priya.nair@aster.example", "Priya Nair", "operator"},
	{"aisha.khan@aster.example", "Aisha Khan", "analyst"}, {"daniel.osei@aster.example", "Daniel Osei", "viewer"}}

// Work lets the people of the example use the console: they plan fixes,
// review each other, look into something odd and make reports.
func Work(ctx context.Context, db *store.DB, t *store.Tenant, h http.Handler, password string, now time.Time) error {
	in := func(name string) (*visitor, error) {
		p := &visitor{ctx: ctx, h: h}
		var s struct {
			Token string `json:"token"`
		}
		err := p.call("POST", "/login", m{"slug": t.Slug, "email": name + "@aster.example", "password": password}, &s)
		p.token = s.Token
		return p, err
	}
	elena, err := in("elena.rossi")
	if err != nil {
		return err
	}
	priya, err := in("priya.nair")
	if err != nil {
		return err
	}
	aisha, err := in("aisha.khan")
	if err != nil {
		return err
	}
	if err := past(ctx, db, t, aisha, now); err != nil {
		return err
	}

	type finding struct {
		ID      string `json:"id"`
		Rule    string `json:"rule_id"`
		Subject string `json:"subject_id"`
		Name    string `json:"subject_name"`
	}
	var list page[finding]
	if err := aisha.call("GET", "/posture/findings?severity=critical,high&page_size=100", nil, &list); err != nil {
		return err
	}
	used := map[string]bool{}
	pick := func(rule, subject string) []string { // this check on this subject, or the worst one left
		for _, exact := range []bool{true, false} {
			for _, f := range list.Data {
				if !used[f.Subject] && (!exact || f.Rule == rule && f.Name == subject) {
					used[f.Subject] = true
					return []string{f.ID}
				}
			}
		}
		return nil
	}
	day := 24 * time.Hour
	type created struct {
		Plans []struct {
			ID string `json:"id"`
		} `json:"plans"`
	}
	ago := map[string]time.Duration{}
	plan := func(by *visitor, rule, subject, reason, who string, due int, submit bool, old time.Duration) (string, error) {
		var out created
		body := m{"finding_ids": pick(rule, subject), "reason": reason, "submit": submit, "assigned_to": who + "@aster.example", "due_at": now.Truncate(day).Add(time.Duration(due) * day)}
		if err := by.call("POST", "/plans", body, &out); err != nil {
			return "", err
		}
		ago[out.Plans[0].ID] = old
		return out.Plans[0].ID, nil
	}
	act := func(p *visitor, id string, body m) error { return p.call("POST", "/plans/"+id+"/actions", body, nil) }

	first, err := plan(aisha, "K8S-100", "argocd-controller", "It only deploys into the namespaces of the shop. It does not need the rights of a cluster administrator for that.", "aisha.khan", 3, true, 2*day)
	if err != nil {
		return err
	}
	if err := act(priya, first, m{"action": "approve", "comment": "Agreed. Please do it outside of the Friday release."}); err != nil {
		return err
	}
	if err := act(aisha, first, m{"action": "step", "step": 0, "done": true}); err != nil {
		return err
	}
	if _, err := plan(aisha, "PG-100", "migrator", "It only runs database changes during a release. Ordinary write rights on its own tables are enough for that.", "aisha.khan", 5, true, 20*time.Hour); err != nil {
		return err
	}
	if _, err := plan(elena, "OKTA-100", "svc-okta-terraform", "It was made super administrator for the migration, which is finished.", "priya.nair", 9, true, 5*time.Hour); err != nil {
		return err
	}
	back, err := plan(aisha, "AWS-300", "partner-feed", "Limit who may take this role.", "aisha.khan", 12, true, 4*day)
	if err != nil {
		return err
	}
	if err := act(priya, back, m{"action": "reject", "comment": "The partner still uses this until the end of the month. Please name the date and tell them first."}); err != nil {
		return err
	}
	done, err := plan(aisha, "RMQ-100", "guest", "Every application has its own user by now. The same change was made in staging, where nothing broke.", "aisha.khan", 1, true, 3*day)
	if err != nil {
		return err
	}
	if err := act(priya, done, m{"action": "approve"}); err != nil {
		return err
	}
	if err := act(aisha, done, m{"action": "applied", "comment": "Done at noon. Waiting for the next sync."}); err != nil {
		return err
	}
	if _, err := plan(aisha, "AWS-100", "svc-terraform", "", "aisha.khan", 14, false, 2*time.Hour); err != nil {
		return err
	}

	// two that this service carries out itself: one is done and proved, one waits for a review
	for _, x := range []struct {
		rule, name, reason, who string
		old                     time.Duration
	}{{"K8S-601", "cart", "The shopping cart never talks to the cluster.", "aisha.khan", 0},
		{"AWS-400", "aster-customer-photos", "The photos are served through the website. Nobody needs to open the bucket itself.", "aisha.khan", 90 * time.Minute}} {
		var l page[finding]
		if err := aisha.call("GET", "/posture/findings?status=open&page_size=50&rule_id="+x.rule, nil, &l); err != nil {
			return err
		}
		for _, f := range l.Data {
			if f.Name != x.name {
				continue
			}
			var out created
			if err := aisha.call("POST", "/plans", m{"finding_ids": []string{f.ID}, "way": "one_click", "reason": x.reason, "submit": true, "assigned_to": x.who + "@aster.example"}, &out); err != nil {
				return err
			}
			ago[out.Plans[0].ID] = x.old
		}
	}
	for did := true; did; {
		var err error
		if did, _, err = fixer.RunOne(ctx, db, &config.Config{}, t); err != nil {
			return err
		}
	}
	if _, err := engine.Run(ctx, db, t, "one-click fix", time.Now()); err != nil {
		return err
	}

	// something odd is looked into
	type anomaly struct {
		ID        string `json:"id"`
		Principal string `json:"principal_id"`
		Name      string `json:"principal_name"`
		Severity  string `json:"severity"`
	}
	var odd page[anomaly]
	if err := aisha.call("GET", "/anomalies?status=new&page_size=50", nil, &odd); err != nil {
		return err
	}
	if len(odd.Data) > 0 {
		a := odd.Data[0]
		var inv struct {
			ID string `json:"id"`
		}
		if err := aisha.call("POST", "/investigations", m{"title": a.Name + " behaves unlike before", "severity": "high", "principal_ids": []string{a.Principal},
			"summary": "New calls from a network we have not seen before. We need to know whether a key left the company."}, &inv); err != nil {
			return err
		}
		for _, n := range []string{"Asked the owning team whether somebody is testing from outside. No answer yet.", "The address belongs to a hosting provider. None of our offices or partners use it."} {
			if err := aisha.call("POST", "/investigations/"+inv.ID+"/notes", m{"body": n}, nil); err != nil {
				return err
			}
		}
		var same []string
		for _, x := range odd.Data {
			if x.Principal == a.Principal && len(same) < 1 {
				same = append(same, x.ID)
			}
		}
		if err := aisha.call("POST", "/anomalies/actions", m{"ids": same, "action": "suspicious", "note": "Part of an investigation"}, nil); err != nil {
			return err
		}
		for _, x := range odd.Data {
			if x.Principal != a.Principal && x.Severity != "critical" {
				if err := aisha.call("POST", "/anomalies/actions", m{"ids": []string{x.ID}, "action": "expected", "note": "Planned work, confirmed by the team"}, nil); err != nil {
					return err
				}
				break
			}
		}
	}
	for _, r := range [][3]string{{"summary", "pdf", "Posture summary for the board"}, {"compliance", "pdf", ""}, {"findings", "xlsx", ""}} {
		if err := elena.call("POST", "/reports", m{"kind": r[0], "format": r[1], "title": r[2]}, nil); err != nil {
			return err
		}
	}

	// the work did not all happen in this second
	return db.Tx(ctx, func(tx pgx.Tx) error {
		for id, d := range ago {
			s := fmt.Sprintf("%d seconds", int(d.Seconds()))
			for _, q := range []string{
				"UPDATE {remediation_plans} SET created_at = created_at - $2::interval, submitted_at = submitted_at - $2::interval * 0.95 WHERE plan_id = $1",
				"UPDATE {remediation_events} SET at = at - $2::interval * CASE WHEN event IN ('created','submitted') THEN 0.95 ELSE 0.4 END WHERE plan_id = $1",
				"UPDATE {remediation_approvals} SET decided_at = decided_at - $2::interval * 0.4 WHERE plan_id = $1"} {
				if _, err := tx.Exec(ctx, t.Schema.SQL(q), id, s); err != nil {
					return err
				}
			}
		}
		if _, err := tx.Exec(ctx, t.Schema.SQL("UPDATE {investigation} SET created_at = created_at - interval '9 hours' WHERE tenant_id = $1"), t.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, t.Schema.SQL("UPDATE {investigation_note} n SET at = at - interval '1 hour' * (9 - 3 * (SELECT count(*) FROM {investigation_note} o WHERE o.investigation_id = n.investigation_id AND o.id < n.id)) WHERE tenant_id = $1"), t.ID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, t.Schema.SQL("UPDATE {report} SET created_at = created_at - interval '1 day' * (row_number_) FROM (SELECT id AS rid, row_number() OVER (ORDER BY created_at DESC) * 3 AS row_number_ FROM {report}) x WHERE id = rid AND tenant_id = $1"), t.ID)
		return err
	})
}

// past adds the plans of findings that were fixed in the last weeks.
func past(ctx context.Context, db *store.DB, t *store.Tenant, by *visitor, now time.Time) error {
	s := t.Schema
	rows, err := db.Pool.Query(ctx, s.SQL(`SELECT DISTINCT ON (f.subject_id) f.finding_id, f.rule_id, f.rule_name, f.platform, f.connection_id, f.subject_type, f.subject_id, f.subject_name, f.native_id, f.resolved_at, g.risk_level, g.steps, (SELECT w.fix_label FROM {ispm_rule_weights} w WHERE w.rule_id = f.rule_id)
		FROM {ispm_nhi_findings} f JOIN {remediation_guides} g ON g.rule_id = f.rule_id WHERE f.tenant_id = $1 AND f.status = 'resolved' AND f.resolved_at > $2::timestamptz - interval '21 days' AND f.severity IN ('critical','high') ORDER BY f.subject_id, f.resolved_at LIMIT 7`), t.ID, now)
	if err != nil {
		return err
	}
	type old struct {
		Finding, Rule, RuleName, Platform, Conn, Type, Subject, Name, Native string
		At                                                                   time.Time
		Risk                                                                 string
		Steps                                                                []map[string]any
		Fix                                                                  string
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[old])
	if err != nil {
		return err
	}
	for i := range list { // the steps as the product shows them, with the names of the object filled in
		var full struct {
			Steps []map[string]any `json:"steps"`
		}
		if err := by.call("GET", "/posture/findings/"+list[i].Finding, nil, &full); err != nil {
			return err
		}
		if len(full.Steps) > 0 {
			list[i].Steps = full.Steps
		}
	}
	return db.Tx(ctx, func(tx pgx.Tx) error {
		for i, f := range list {
			id := ids.New("pln")
			applied, made := f.At.Add(-5*time.Hour), f.At.Add(-time.Duration(40+i*9)*time.Hour)
			for _, st := range f.Steps {
				st["done_by"], st["done_at"] = "aisha.khan@aster.example", applied
			}
			if _, err := tx.Exec(ctx, s.SQL(`INSERT INTO {remediation_plans} (plan_id, tenant_id, platform, connection_id, subject_type, subject_id, subject_name, native_id, finding_ids, rule_ids, title, steps, risk_level, status, assigned_to, created_by, created_at, submitted_at, applied_by, applied_at, verified_at, updated_at)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,ARRAY[$9::text],ARRAY[$10::text],left($11,255),$12,$13,'verified','aisha.khan@aster.example','aisha.khan@aster.example',$14,$14,'aisha.khan@aster.example',$15,$16,$16)`),
				id, t.ID, f.Platform, f.Conn, f.Type, f.Subject, f.Name, f.Native, f.Finding, f.Rule, f.Name+": "+strings.ToLower(f.Fix[:1])+f.Fix[1:], f.Steps, f.Risk, made, applied, f.At); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, s.SQL("INSERT INTO {remediation_approvals} (tenant_id, plan_id, approver, decision, decided_at) VALUES ($1,$2,'priya.nair@aster.example','approved',$3)"), t.ID, id, made.Add(6*time.Hour)); err != nil {
				return err
			}
			for _, e := range []struct {
				name, who string
				at        time.Time
			}{{"submitted", "aisha.khan@aster.example", made}, {"approved", "priya.nair@aster.example", made.Add(6 * time.Hour)}, {"applied", "aisha.khan@aster.example", applied}, {"verified", "posture engine", f.At}} {
				if _, err := tx.Exec(ctx, s.SQL("INSERT INTO {remediation_events} (tenant_id, plan_id, event, actor, at) VALUES ($1,$2,$3,$4,$5)"), t.ID, id, e.name, e.who, e.at); err != nil {
					return err
				}
			}
		}
		return nil
	})
}
