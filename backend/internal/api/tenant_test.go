package api_test

import (
	"fmt"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/behaviour"
	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

func company(slug string, now, old time.Time) *ingest.Batch {
	return &ingest.Batch{
		Principals: []ingest.Principal{
			{Native: "role/admin", Name: slug + "-admin", Type: "aws_iam_role", Created: &old, Active: &now},
			{Native: "user/ci", Name: slug + "-ci", Type: "aws_iam_user", OwnerTeam: "Platform", Created: &old, Active: &now},
			{Native: "fn", Name: slug + "-fn", Type: "aws_lambda", OwnerTeam: "Platform", Created: &old, Active: &now},
			{Native: "user/ana", Name: slug + " Ana", Type: "aws_iam_user", Human: true, Created: &old, Active: &now}},
		Credentials:  []ingest.Credential{{Native: "AKIA" + slug, Name: "AKIA" + slug, Type: "aws_access_key", Principal: "user/ci", Store: "aws_iam", LongLived: true, Created: &old, Used: &now, Fingerprint: "print-" + slug}},
		Roles:        []ingest.Role{{Native: "r1", Name: slug + "-role", Type: "aws_managed_policy", Admin: true}},
		Groups:       []ingest.Group{{Native: "g1", Name: slug + "-group", Members: []string{"user/ana", "user/ci"}}},
		Assignments:  []ingest.Assignment{{Role: "r1", Group: "g1"}, {Role: "r1", Principal: "role/admin"}},
		Entitlements: []ingest.Entitlement{{Principal: "role/admin", Source: "aws_managed_policy", Ref: "AdministratorAccess", Actions: []string{"*"}, Target: []string{"*"}, Admin: true, Used: &now}},
		Bindings:     []ingest.Binding{{Principal: "role/admin", Type: "aws_workload_role", Workload: "fn", Kind: "aws_lambda", Used: &now}},
		Resources:    []ingest.Resource{{Native: "b1", Name: slug + "-bucket", Type: "aws_s3_bucket", Sensitivity: "restricted", Public: true}},
	}
}

// batchWithoutAdmin is acme after the fix.
func batchWithoutAdmin() *ingest.Batch {
	now := time.Now().UTC()
	b := company("acme", now, now.AddDate(-1, -2, 0))
	b.Entitlements, b.Assignments = nil, nil
	return b
}

// workspace makes one with something on every page: two connections, open
// findings, an alert, an odd behaviour, a leak and four accounts.
func workspace(k *testkit.Kit, slug string) (*store.Tenant, map[string]string) {
	t := k.Tenant(slug)
	tok := map[string]string{}
	for _, r := range []string{"admin", "operator", "analyst", "viewer"} {
		k.User(t, r+"@"+slug+".example", r)
		tok[r] = k.Login(slug, r+"@"+slug+".example")
	}
	now := time.Now().UTC().Add(-time.Hour)
	old := now.AddDate(-1, -2, 0)
	cid := "con-" + slug
	k.Connect(t, cid, "aws", "111122223333")
	k.Connect(t, "con-pg-"+slug, "postgres", "orders")
	b := company(slug, now, old)
	k.Sync(t, cid, "aws", b, true, now.Add(-time.Hour))
	pid := ingest.ObjectID(cid, "principal", "user/ci")
	err := k.DB.Tx(k.T.Context(), func(tx pgx.Tx) error {
		return behaviour.Add(k.T.Context(), tx, t, []behaviour.Event{{ID: "evt-" + slug, At: now, Platform: "aws", Connection: cid, Principal: pid, Actor: slug + "-ci", Service: "s3", Action: "s3:GetObject", Resource: "b1", Result: "success", IP: "203.0.113.9", Country: "IE"}})
	})
	if err != nil {
		k.T.Fatal(err)
	}
	s := t.Schema
	k.Exec(s.SQL(`INSERT INTO {behaviour_anomaly} (id, tenant_id, principal_id, platform, kind, severity, title, observed, expected, score, first_at, last_at, event_count, event_ids, dedupe_key, created_at)
		VALUES ($1,$2,$3,'aws','new_country','high',$4,'BR','IE',80,now(),now(),1,'{}','x',now())`), "anm-"+slug, t.ID, pid, slug+" did something new")
	k.Exec(s.SQL(`INSERT INTO {secret_finding} (id, tenant_id, scanner_name, fingerprint, repository_path, file_path, detection_status, detected_at, secret_type, severity, redacted, verification, commit_hash, committer_email)
		VALUES ($1,$2,'gitleaks',$3,$4,'a.sh','active',now(),'AWS access key','critical','••••','live','c0ffee12','dev@example.com')`), "sec-"+slug, t.ID, "print-"+slug, slug+"/web")
	k.Scan(t, now)
	return t, tok
}

func rows(a testkit.Answer) []any {
	if l, ok := a.Data["data"].([]any); ok {
		return l
	}
	return nil
}

// Nobody may see or change anything of another company, whatever they put
// into the address, the filters or the body.
func TestCompaniesCannotReachEachOther(t *testing.T) {
	k := testkit.New(t)
	a, atok := workspace(k, "acme")
	b, btok := workspace(k, "birch")
	ref := func(q string) string { return k.Text(a.Schema.SQL(q)) }
	plan := k.Call(atok["analyst"], "POST", "/plans", m{"finding_ids": []string{ref("SELECT min(finding_id) FROM {ispm_nhi_findings} WHERE status = 'open'")}, "submit": true})
	if plan.Status != 200 {
		t.Fatalf("%d %s", plan.Status, plan.Raw)
	}
	pid := ref("SELECT id FROM {principal} WHERE native_id = 'user/ci'")
	inv := k.Call(atok["analyst"], "POST", "/investigations", m{"title": "acme only", "severity": "high", "principal_ids": []string{pid}})
	rep := k.Call(atok["admin"], "POST", "/reports", m{"kind": "findings", "format": "csv"})
	if inv.Status != 200 || rep.Status != 200 {
		t.Fatalf("%s %s", inv.Raw, rep.Raw)
	}
	id := map[string]string{
		"/identities": pid, "/records": pid, "/credentials": ref("SELECT id FROM {credential}"), "/posture/findings": ref("SELECT min(finding_id) FROM {ispm_nhi_findings}"),
		"/plans": ref("SELECT plan_id FROM {remediation_plans}"), "/exposure": "sec-acme", "/behaviour": pid, "/investigations": ref("SELECT id FROM {investigation}"),
		"/reports": ref("SELECT id FROM {report}"), "/connections": "con-acme", "/users": k.Text(k.DB.Registry.SQL("SELECT id FROM {dashboard_user} WHERE email = 'viewer@acme.example'")),
		"/me/sessions": k.Text(k.DB.Registry.SQL("SELECT id FROM {user_session} WHERE tenant_id = $1 LIMIT 1"), a.ID),
	}
	src, _ := os.ReadFile("api.go")
	bodies := map[string]any{
		"PUT /records/{id}/owner": m{"owner_team": "Mine"}, "POST /plans/{id}/actions": m{"action": "approve"}, "PATCH /investigations/{id}": m{"title": "mine"},
		"POST /investigations/{id}/subjects": m{"principal_ids": []string{k.Text(b.Schema.SQL("SELECT min(id) FROM {principal}"))}}, "POST /investigations/{id}/notes": m{"kind": "note", "body": "hello"},
		"PATCH /connections/{id}": m{"display_name": "Mine"}, "PUT /connections/{id}/fixes": m{"enabled": true}, "PATCH /users/{id}": m{"role": "admin"},
	}
	n := 0
	for _, r := range regexp.MustCompile(`on\("(\w+) ((/[^"{]+)/\{id\}[^"]*)"`).FindAllStringSubmatch(string(src), -1) {
		own, ok := id[r[3]]
		if !ok { // checks and repositories have no id of their own here
			continue
		}
		n++
		who := "admin"
		if r[1]+" "+r[2] == "POST /plans/{id}/actions" {
			who = "operator"
		}
		got := k.Call(btok[who], r[1], strings.Replace(r[2], "{id}", own, 1), bodies[r[1]+" "+r[2]])
		if got.Status != 404 {
			t.Errorf("%s %s with an id of the other company: %d %s", r[1], r[2], got.Status, got.Raw)
		}
	}
	if n < 20 {
		t.Errorf("only %d addresses tried", n)
	}
	// ids and filters of the other company in lists and bodies
	for _, p := range []string{"/identities?connection_id=con-acme", "/posture/findings?connection_id=con-acme", "/activity?principal_id=" + pid, "/graph?focus=" + pid} {
		if got := k.Call(btok["admin"], "GET", p, nil); strings.Contains(string(got.Raw), "acme") || len(rows(got)) > 0 {
			t.Errorf("%s: %s", p, got.Raw)
		}
	}
	for p, body := range map[string]any{
		"/posture/findings/actions": m{"ids": []string{id["/posture/findings"]}, "action": "accept", "reason": "mine"}, "/alerts/actions": m{"ids": []string{ref("SELECT min(id) FROM {alert}")}, "action": "close"},
		"/exposure/actions": m{"ids": []string{"sec-acme"}, "action": "false_alarm", "note": "mine"}, "/anomalies/actions": m{"ids": []string{"anm-acme"}, "action": "expected"},
		"/plans": m{"finding_ids": []string{id["/posture/findings"]}}, "/fixes/preview": m{"finding_ids": []string{id["/posture/findings"]}}, "/investigations": m{"title": "x", "severity": "low", "principal_ids": []string{pid}},
	} {
		k.Call(btok["admin"], "POST", p, body)
		k.Call(btok["analyst"], "POST", p, body)
	}
	if x := ref("SELECT (SELECT count(*) FROM {alert} WHERE status <> 'open') || ' ' || (SELECT count(*) FROM {ispm_nhi_findings} WHERE status = 'accepted') || ' ' || (SELECT count(*) FROM {secret_finding} WHERE decision IS NOT NULL) || ' ' || (SELECT count(*) FROM {behaviour_anomaly} WHERE status <> 'new')"); x != "0 0 0 0" {
		t.Errorf("the other company was changed: %s", x)
	}
	// a claim that names the other tenant inside a header changes nothing
	if got := k.Call(btok["admin"], "GET", "/me", nil, "X-Tenant-ID", a.ID, "X-Tenant-Slug", "acme"); strings.Contains(string(got.Raw), "acme") {
		t.Errorf("%s", got.Raw)
	}
	// every page of birch, and never the word acme
	for _, p := range pages {
		if got := k.Call(btok["admin"], "GET", p, nil); got.Status != 200 || strings.Contains(string(got.Raw), "acme") {
			t.Errorf("%s: %d mentions the other company or fails", p, got.Status)
		}
	}
}

var pages = []string{"/me", "/users", "/people", "/audit", "/filters", "/home", "/trends", "/dashboard/overview", "/identities", "/credentials", "/roles", "/groups", "/resources", "/graph", "/graph/paths", "/changes", "/changes/days", "/changes/sets", "/search?q=a", "/posture/overview", "/posture/subjects", "/posture/findings", "/posture/findings/causes",
	"/posture/scans", "/trusted", "/alerts", "/plans", "/exposure", "/repositories", "/activity", "/activity/summary", "/behaviour", "/anomalies", "/investigations", "/reports", "/connections"}

// The schema is not the only wall: rows of another tenant inside the same
// schema stay invisible as well.
func TestEveryQueryAsksForTheTenant(t *testing.T) {
	k := testkit.New(t)
	a, tok := workspace(k, "acme")
	seen := 0
	for _, p := range pages {
		if strings.Contains(string(k.Call(tok["admin"], "GET", p, nil).Raw), "acme-") {
			seen++
		}
	}
	if seen < 12 {
		t.Fatalf("only %d pages show the data this test needs", seen)
	}
	k.Exec(fmt.Sprintf(`DO $$ DECLARE t text; BEGIN
		FOR t IN SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables x USING (table_schema, table_name)
			WHERE c.table_schema = '%s' AND c.column_name = 'tenant_id' AND x.table_type = 'BASE TABLE' AND c.is_generated = 'NEVER' LOOP
			EXECUTE format('UPDATE %s.%%I SET tenant_id = ''ten-other''', t); END LOOP; END $$`, a.Schema, a.Schema))
	for _, p := range pages {
		got := k.Call(tok["admin"], "GET", p, nil)
		if got.Status != 200 || strings.Contains(string(got.Raw), "acme-") || strings.Contains(string(got.Raw), "acme/") {
			t.Errorf("%s: %d %.300s", p, got.Status, got.Raw)
		}
	}
}
