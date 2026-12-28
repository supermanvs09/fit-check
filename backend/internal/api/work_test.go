package api_test

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

func must(t *testing.T, a testkit.Answer, status int, code string) testkit.Answer {
	t.Helper()
	if a.Status != status || code != "" && a.Error != code {
		t.Fatalf("%d %s, want %d %s", a.Status, a.Raw, status, code)
	}
	return a
}

// A fix from the finding to the proof: written by one person, approved by
// another, done on the platform, and proved by the next sync.
func TestAPlanFromDraftToProof(t *testing.T) {
	k := testkit.New(t)
	ten, tok := workspace(k, "acme")
	s := ten.Schema
	// two people have to approve what is risky here
	must(t, k.Call(tok["admin"], "PATCH", "/connections/con-acme", m{"required_approvals": m{"low": 1, "medium": 2, "high": 2}}), 200, "")
	k.User(ten, "second@acme.example", "admin")
	f := k.Text(s.SQL("SELECT finding_id FROM {ispm_nhi_findings} WHERE rule_id = 'AWS-100' AND status = 'open' AND subject_name = 'acme-admin'"))
	must(t, k.Call(tok["operator"], "POST", "/plans", m{"finding_ids": []string{f}}), 403, "FORBIDDEN")
	must(t, k.Call(tok["admin"], "POST", "/plans", m{"finding_ids": []string{f}, "reason": "too many rights", "submit": true}), 200, "")
	must(t, k.Call(tok["admin"], "POST", "/plans", m{"finding_ids": []string{f}}), 409, "ALREADY_PLANNED")
	id := k.Text(s.SQL("SELECT plan_id FROM {remediation_plans}"))
	act := func(who string, b m) testkit.Answer { return k.Call(tok[who], "POST", "/plans/"+id+"/actions", b) }
	must(t, act("admin", m{"action": "approve"}), 409, "OWN_PLAN")
	must(t, act("analyst", m{"action": "approve"}), 403, "FORBIDDEN")
	must(t, act("analyst", m{"action": "applied"}), 409, "WRONG_STATE")
	must(t, act("operator", m{"action": "reject"}), 400, "")
	if a := must(t, act("operator", m{"action": "approve"}), 200, ""); a.Data["status"] != "in_review" {
		t.Errorf("one of two approvals gave %v", a.Data["status"])
	}
	must(t, act("operator", m{"action": "approve"}), 409, "ALREADY_REVIEWED")
	tok["second"] = k.Login("acme", "second@acme.example")
	if a := must(t, act("second", m{"action": "approve"}), 200, ""); a.Data["status"] != "approved" {
		t.Errorf("both approvals gave %v", a.Data["status"])
	}
	must(t, act("analyst", m{"action": "step", "step": 0, "done": true}), 200, "")
	must(t, act("analyst", m{"action": "applied"}), 200, "")

	status := func() string { return k.Text(s.SQL("SELECT status FROM {remediation_plans}")) }
	k.Scan(ten, time.Now().UTC()) // no sync since: proves nothing
	if status() != "applied" {
		t.Fatalf("%s without a new sync", status())
	}
	b := batchWithoutAdmin()
	k.Sync(ten, "con-acme", "aws", b, true, time.Now().UTC().Add(time.Second))
	k.Scan(ten, time.Now().UTC().Add(2*time.Second))
	if status() != "verified" {
		t.Errorf("%s after a sync without the problem", status())
	}
	if n := k.Int(k.DB.Registry.SQL("SELECT count(*) FROM {audit_log} WHERE action LIKE 'plan.%'")); n < 5 {
		t.Errorf("%d audit entries", n)
	}
}

func TestDecisionsOfEveryPage(t *testing.T) {
	k := testkit.New(t)
	ten, tok := workspace(k, "acme")
	s := ten.Schema
	an := func(method, path string, body any) testkit.Answer { return k.Call(tok["analyst"], method, path, body) }
	f := k.Text(s.SQL("SELECT finding_id FROM {ispm_nhi_findings} WHERE status = 'open' AND severity = 'high' ORDER BY finding_id"))
	sid := k.Text(s.SQL("SELECT subject_id FROM {ispm_nhi_findings} WHERE finding_id = $1"), f)
	k.API.Rescore = func(*store.Tenant) { k.Scan(ten, time.Now().UTC()) } // what the worker does
	pid := k.Text(s.SQL("SELECT id FROM {principal} WHERE native_id = 'user/ci'"))
	score := func() string {
		return k.Text(s.SQL("SELECT score::text FROM {ispm_subject_posture} WHERE subject_id = $1"), sid)
	}

	must(t, an("POST", "/posture/findings/actions", m{"ids": []string{f}, "action": "accept"}), 400, "")
	was := score()
	must(t, an("POST", "/posture/findings/actions", m{"ids": []string{f}, "action": "accept", "reason": "known"}), 200, "")
	if score() == was {
		t.Errorf("accepting a finding left the score at %s", was)
	}
	must(t, an("POST", "/posture/findings/actions", m{"ids": []string{f}, "action": "reopen"}), 200, "")
	if score() != was {
		t.Errorf("reopened: %s, was %s", score(), was)
	}
	must(t, an("POST", "/posture/findings/actions", m{"ids": []string{f}, "action": "pause", "until": time.Now().AddDate(0, 0, 7), "reason": "release week"}), 200, "")
	must(t, an("POST", "/posture/findings/actions", m{"ids": []string{f}, "action": "reopen"}), 200, "")
	must(t, an("POST", "/posture/findings/actions", m{"ids": []string{f}, "action": "assign", "assigned_to": "viewer@acme.example"}), 200, "")
	must(t, an("POST", "/posture/findings/actions", m{"ids": []string{f}, "action": "assign", "assigned_to": "stranger@else.example"}), 400, "")

	alert := k.Text(s.SQL("SELECT min(id) FROM {alert}"))
	for _, x := range []string{"acknowledge", "close", "reopen"} {
		must(t, an("POST", "/alerts/actions", m{"ids": []string{alert}, "action": x}), 200, "")
	}
	must(t, an("POST", "/alerts/actions", m{"ids": []string{alert}, "action": "assign", "assigned_to": "analyst@acme.example"}), 200, "")
	must(t, an("POST", "/alerts/seen", nil), 200, "")
	for _, x := range []string{"expected", "suspicious", "new"} {
		must(t, an("POST", "/anomalies/actions", m{"ids": []string{"anm-acme"}, "action": x}), 200, "")
	}
	ad := func(method, path string, body any) testkit.Answer { return k.Call(tok["admin"], method, path, body) }
	must(t, ad("POST", "/exposure/actions", m{"ids": []string{"sec-acme"}, "action": "false_alarm"}), 400, "")
	for _, x := range []string{"false_alarm", "accepted", "real", "undecided", "fixed"} {
		must(t, ad("POST", "/exposure/actions", m{"ids": []string{"sec-acme"}, "action": x, "note": "seen"}), 200, "")
	}

	// owner, trusted accounts, checks, settings
	must(t, an("PUT", "/records/"+sid+"/owner", m{"owner_team": "Payments", "owner_contact": "pay@acme.example"}), 200, "")
	if a := must(t, an("GET", "/records/"+sid, nil), 200, ""); !strings.Contains(string(a.Raw), "Payments") {
		t.Error("the owner was not saved")
	}
	must(t, ad("PUT", "/trusted", m{"platform": "aws", "scope_id": "555010000001", "scope_type": "vendor", "scope_name": "Datadog"}), 200, "")
	must(t, ad("DELETE", "/trusted/aws/555010000001", nil), 200, "")
	must(t, ad("PATCH", "/posture/checks/AWS-200", m{"enabled": false}), 400, "")
	must(t, ad("PATCH", "/posture/checks/AWS-200", m{"enabled": false, "reason": "short-lived keys only"}), 200, "")
	k.Scan(ten, time.Now().UTC())
	if n := k.Int(s.SQL("SELECT count(*) FROM {ispm_nhi_findings} WHERE rule_id = 'AWS-200' AND status = 'open'")); n != 0 {
		t.Errorf("%d findings of a check that is off", n)
	}
	must(t, ad("PATCH", "/posture/checks/AWS-200", m{"enabled": true}), 200, "")
	must(t, an("PUT", "/settings", m{"selected_platforms": []string{"postgres"}}), 200, "")
	if a := must(t, an("GET", "/identities", nil), 200, ""); len(rows(a)) != 0 {
		t.Error("the choice in the header is ignored")
	}
	must(t, an("PUT", "/settings", m{"selected_platforms": []string{"mainframe"}}), 400, "INVALID_SETTING_VALUE")
	must(t, an("PUT", "/settings", m{"selected_platforms": []string{}}), 200, "")
	must(t, an("POST", "/posture/scan", nil), 200, "")

	// an investigation
	a := must(t, an("POST", "/investigations", m{"title": "odd country", "severity": "high", "principal_ids": []string{pid}}), 200, "")
	inv := "/investigations/" + a.Data["id"].(string)
	must(t, an("POST", inv+"/notes", m{"kind": "note", "body": "asked the team"}), 200, "")
	must(t, an("PATCH", inv, m{"status": "closed"}), 400, "")
	must(t, an("PATCH", inv, m{"status": "closed", "verdict": "harmless"}), 200, "")

	// people
	must(t, ad("POST", "/users", m{"email": "new@acme.example", "full_name": "New Person", "role": "viewer", "password": "quiet-harbour-71"}), 200, "")
	must(t, ad("POST", "/users", m{"email": "new@acme.example", "full_name": "New Person", "role": "viewer", "password": "quiet-harbour-71"}), 409, "USER_EXISTS")
	must(t, k.Call(tok["viewer"], "POST", "/me/password", m{"current_password": testkit.Password, "new_password": "another-long-one-9"}), 200, "")
	must(t, k.Call("", "POST", "/login", m{"slug": "acme", "email": "viewer@acme.example", "password": testkit.Password}), 401, "")
	must(t, k.Call("", "POST", "/login", m{"slug": "acme", "email": "viewer@acme.example", "password": "another-long-one-9"}), 200, "")
}

func TestReportsAreRealFiles(t *testing.T) {
	k := testkit.New(t)
	_, tok := workspace(k, "acme")
	for _, kind := range []string{"summary", "findings", "compliance", "identities", "credentials", "access", "changes", "exposure"} {
		for _, format := range []string{"pdf", "xlsx", "csv"} {
			a := k.Call(tok["admin"], "POST", "/reports", m{"kind": kind, "format": format})
			if a.Status == 400 && strings.Contains(a.Message, "can be made as") {
				continue
			}
			must(t, a, 200, "")
			file := k.Call(tok["admin"], "GET", "/reports/"+a.Data["id"].(string)+"/file", nil)
			ok := false
			switch format {
			case "pdf":
				ok = bytes.HasPrefix(file.Raw, []byte("%PDF-")) && bytes.Contains(file.Raw[len(file.Raw)-32:], []byte("%%EOF"))
			case "xlsx":
				_, err := zip.NewReader(bytes.NewReader(file.Raw), int64(len(file.Raw)))
				ok = err == nil
			case "csv":
				ok = bytes.Contains(file.Raw, []byte(","))
			}
			if !ok || !strings.Contains(file.Header.Get("Content-Disposition"), "attachment") {
				t.Errorf("%s as %s is no such file", kind, format)
			}
		}
	}
	must(t, k.Call(tok["analyst"], "POST", "/reports", m{"kind": "exposure", "format": "csv"}), 400, "")
}

func TestConnectionInputIsChecked(t *testing.T) {
	k := testkit.New(t)
	_, tok := workspace(k, "acme")
	add := func(b m) testkit.Answer { return k.Call(tok["admin"], "POST", "/connections", b) }
	good := func() m {
		return m{"platform": "kubernetes", "scope_id": "prod-1", "display_name": "Prod", "endpoint_url": "https://k8s.example.com", "credential_ref": "env:NHI_READER_ACME__K8S"}
	}
	for name, change := range map[string]m{
		"another workspace's secret": {"credential_ref": "env:NHI_READER_BIRCH__K8S"}, "any variable of the server": {"credential_ref": "env:NHI_JWT_SECRET"},
		"the secret itself": {"credential_ref": "eyJhbGciOi.secret"}, "a path out of its folder": {"credential_ref": "file:../../etc/passwd"},
		"this machine": {"endpoint_url": "https://127.0.0.1:6443"}, "the metadata service": {"endpoint_url": "http://169.254.169.254/latest"},
		"a password in the address": {"endpoint_url": "https://me:pw@k8s.example.com"}, "an unknown platform": {"platform": "mainframe"}, "a file address": {"endpoint_url": "file:///etc/passwd"},
	} {
		b := good()
		for key, v := range change {
			b[key] = v
		}
		if a := add(b); a.Status != 400 {
			t.Errorf("%s: %d %s", name, a.Status, a.Raw)
		}
	}
	must(t, add(good()), 200, "")
	must(t, add(good()), 409, "CONNECTION_EXISTS")
	if a := k.Call(tok["viewer"], "GET", "/connections", nil); strings.Contains(string(a.Raw), "NHI_READER") {
		t.Log("the name of the secret is visible to viewers; it is a name, not a value")
	}
}

func TestUnknownParametersAreRefused(t *testing.T) {
	k := testkit.New(t)
	_, tok := workspace(k, "acme")
	for _, p := range []string{"/identities?nope=1", "/identities?page_size=1000", "/identities?page=0", "/identities?sort_by=password", "/credentials?limit=5", "/posture/findings?severity=huge", "/me?x=1"} {
		if a := k.Call(tok["admin"], "GET", p, nil); a.Status != 400 {
			t.Errorf("%s: %d", p, a.Status)
		}
	}
	if a := k.Call(tok["analyst"], "POST", "/alerts/actions", `{"ids":["x"],"action":"close","extra":1}`); a.Status != 400 {
		t.Errorf("an unknown field: %d", a.Status)
	}
}
