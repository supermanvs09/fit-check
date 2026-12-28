package api_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/fixer"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

// A fix that this service carries out itself, from the question to the proof
// and back again.
func TestAOneClickFix(t *testing.T) {
	k := testkit.New(t)
	ten, tok := workspace(k, "acme")
	_, other := workspace(k, "globex")
	s := ten.Schema
	k.Exec(s.SQL("UPDATE {platform_connection} SET settings = '{\"example\": true}' WHERE id = 'con-acme'"))
	find := func(rule string) string {
		return k.Text(s.SQL("SELECT finding_id FROM {ispm_nhi_findings} WHERE rule_id = $1 AND status = 'open' ORDER BY subject_name LIMIT 1"), rule)
	}
	bucket := find("AWS-400")
	first := func(a testkit.Answer) map[string]any {
		l, _ := must(t, a, 200, "").Data["fixes"].([]any)
		if len(l) == 0 {
			t.Fatalf("no answer: %s", a.Raw)
		}
		return l[0].(map[string]any)
	}
	preview := func() map[string]any {
		return first(k.Call(tok["analyst"], "POST", "/fixes/preview", m{"finding_ids": []string{bucket}}))
	}
	if x := preview(); x["state"] != "off" {
		t.Errorf("ready before anybody switched it on: %v", x)
	}
	must(t, k.Call(tok["analyst"], "POST", "/plans", m{"finding_ids": []string{bucket}, "way": "one_click"}), 409, "NOT_ONE_CLICK")

	// only an administrator switches it on, and only for changes that exist
	must(t, k.Call(tok["operator"], "PUT", "/connections/con-acme/fixes", m{"enabled": true}), 403, "FORBIDDEN")
	must(t, k.Call(tok["admin"], "PUT", "/connections/con-acme/fixes", m{"allowed_actions": []string{"aws.delete_everything"}}), 400, "")
	if a := must(t, k.Call(tok["admin"], "PUT", "/connections/con-acme/fixes", m{"enabled": true}), 200, ""); a.Data["enabled"] != true {
		t.Errorf("%s", a.Raw)
	}
	must(t, k.Call(tok["admin"], "PATCH", "/connections/con-acme", m{"required_approvals": m{"low": 0, "medium": 0, "high": 1}}), 400, "")
	must(t, k.Call(tok["admin"], "PATCH", "/connections/con-acme", m{"required_approvals": m{"low": 0, "medium": 1, "high": 1}}), 200, "")
	if x := preview(); x["state"] != "ready" || x["approvals"] != 1.0 {
		t.Errorf("%v", x)
	}
	if a := k.Call(tok["viewer"], "GET", "/posture/findings?one_click=true", nil); len(rows(a)) == 0 || strings.Contains(string(a.Raw), `"one_click":false`) {
		t.Errorf("the list does not know what one click can do: %.300s", a.Raw)
	}
	if l := must(t, k.Call(other["admin"], "POST", "/fixes/preview", m{"finding_ids": []string{bucket}}), 200, "").Data["fixes"].([]any); len(l) != 0 {
		t.Error("another company sees the finding")
	}

	a := must(t, k.Call(tok["admin"], "POST", "/plans", m{"finding_ids": []string{bucket}, "way": "one_click", "reason": "not public", "submit": true}), 200, "")
	id := a.Data["plans"].([]any)[0].(map[string]any)["id"].(string)
	act := func(who, what string) testkit.Answer {
		return k.Call(tok[who], "POST", "/plans/"+id+"/actions", m{"action": what, "comment": "because"})
	}
	run := func(want bool) {
		t.Helper()
		did, _, err := fixer.RunOne(t.Context(), k.DB, k.Cfg, ten)
		if err != nil || did != want {
			t.Fatalf("ran: %v %v", did, err)
		}
	}
	at := time.Now().UTC()
	scan := func() string {
		at = at.Add(2 * time.Second)
		k.Scan(ten, at)
		return k.Text(s.SQL("SELECT status FROM {remediation_plans} WHERE plan_id = $1"), id)
	}
	public := func() string { return k.Text(s.SQL("SELECT is_public::text FROM {resource}")) }

	run(false) // not before it is approved
	must(t, act("admin", "approve"), 409, "OWN_PLAN")
	must(t, act("analyst", "run"), 409, "WRONG_STATE")
	must(t, act("operator", "approve"), 200, "")
	must(t, act("analyst", "applied"), 409, "ONE_CLICK")
	must(t, act("analyst", "run"), 409, "RUN_BUSY")
	must(t, act("analyst", "undo"), 409, "NO_UNDO")
	run(true)
	run(false)
	if public() != "false" {
		t.Error("the bucket is still open")
	}
	if x := scan(); x != "verified" {
		t.Errorf("%s after a read without the problem", x)
	}
	p := must(t, k.Call(tok["viewer"], "GET", "/plans/"+id, nil), 200, "")
	if p.Data["can_undo"] != false { // a viewer may not
		t.Errorf("%s", p.Raw)
	}
	runs := p.Data["runs"].([]any)
	if len(runs) != 1 || strings.Contains(string(p.Raw), `"before":{`) {
		t.Errorf("%s", p.Raw)
	}
	must(t, act("viewer", "undo"), 403, "FORBIDDEN")
	must(t, act("operator", "undo"), 200, "")
	run(true)
	if public() != "true" {
		t.Error("the undo did nothing")
	}
	if x := scan(); x != "undone" {
		t.Errorf("%s after the undo", x)
	}
	must(t, act("analyst", "undo"), 409, "")
	if n := k.Int(s.SQL("SELECT count(*) FROM {ispm_nhi_findings} WHERE rule_id = 'AWS-400' AND status = 'open'")); n != 1 {
		t.Errorf("%d findings after the undo", n)
	}

	// approved, but switched off before it ran
	a = must(t, k.Call(tok["admin"], "POST", "/plans", m{"finding_ids": []string{find("AWS-400")}, "way": "one_click", "submit": true}), 200, "")
	id = a.Data["plans"].([]any)[0].(map[string]any)["id"].(string)
	must(t, act("operator", "approve"), 200, "")
	must(t, k.Call(tok["admin"], "PUT", "/connections/con-acme/fixes", m{"allowed_actions": []string{"aws.require_imdsv2"}}), 200, "")
	run(true)
	if public() != "true" {
		t.Error("it changed something that was not allowed any more")
	}
	if x := k.Text(s.SQL("SELECT status || ' ' || error FROM {remediation_runs} WHERE plan_id = $1"), id); !strings.HasPrefix(x, "failed") || !strings.Contains(x, "switched off") {
		t.Error(x)
	}
	// a run whose worker died is not repeated by itself
	must(t, k.Call(tok["admin"], "PUT", "/connections/con-acme/fixes", m{"allowed_actions": []string{"aws.block_public_bucket"}}), 200, "")
	must(t, act("analyst", "run"), 200, "")
	k.Exec(s.SQL("UPDATE {remediation_runs} SET status = 'running', locked_until = now() - interval '1 second' WHERE status = 'queued'"))
	run(false)
	if public() != "true" {
		t.Error("a broken run was repeated")
	}
	must(t, act("analyst", "by_hand"), 200, "")
	must(t, act("analyst", "run"), 409, "NOT_ONE_CLICK")
	must(t, act("analyst", "applied"), 200, "")

	if n := k.Int(k.DB.Registry.SQL("SELECT count(*) FROM {audit_log} WHERE action IN ('plan.ran','plan.undone','plan.fix_failed','connection.one_click_changed')")); n < 5 {
		t.Errorf("%d audit entries", n)
	}
}

// A real connection needs an access of its own, and it has to work.
func TestAccessForOneClick(t *testing.T) {
	k := testkit.New(t)
	k.Cfg.PrivateTargets = true
	ten, tok := workspace(k, "acme")
	deleted := 0
	kong := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Kong-Admin-Token") != "good" {
			w.WriteHeader(401)
			return
		}
		if r.Method == http.MethodDelete {
			deleted++
			w.WriteHeader(204)
			return
		}
		_, _ = w.Write([]byte(`{"data":[],"user":{"name":"nhi-fixer"}}`))
	}))
	defer kong.Close()
	k.Connect(ten, "gw", "kong", "default")
	s := ten.Schema
	k.Exec(s.SQL("UPDATE {platform_connection} SET endpoint_url = $1, credential_ref = 'env:NHI_READER_ACME__KONG' WHERE id = 'gw'"), kong.URL)
	put := func(b m) testkit.Answer { return k.Call(tok["admin"], "PUT", "/connections/gw/fixes", b) }

	must(t, put(m{"enabled": true}), 409, "ACCESS_NOT_CHECKED")
	for _, bad := range []string{"env:NHI_READER_ACME__KONG", "env:NHI_FIXER_GLOBEX__KONG", "env:PATH", "plain-secret"} {
		must(t, put(m{"ref": bad}), 400, "")
	}
	must(t, k.Call(tok["admin"], "PUT", "/connections/con-acme/fixes", m{"ref": "arn:aws:iam::999999999999:role/nhi-fixer"}), 400, "")
	must(t, put(m{"ref": "env:NHI_FIXER_ACME__KONG"}), 200, "")
	t.Setenv("NHI_FIXER_ACME__KONG", "bad")
	if a := must(t, k.Call(tok["admin"], "POST", "/connections/gw/fixes/check", nil), 200, ""); strings.Contains(string(a.Raw), `"bad"`) {
		t.Errorf("%s", a.Raw)
	}
	must(t, put(m{"enabled": true}), 409, "ACCESS_NOT_CHECKED")
	t.Setenv("NHI_FIXER_ACME__KONG", "good")
	must(t, k.Call(tok["admin"], "POST", "/connections/gw/fixes/check", nil), 200, "")
	if a := must(t, put(m{"enabled": true}), 200, ""); a.Data["enabled"] != true {
		t.Errorf("%s", a.Raw)
	}
	if a := must(t, put(m{"ref": "env:NHI_FIXER_ACME__KONG2"}), 200, ""); a.Data["enabled"] != false {
		t.Error("a new access is used without a test")
	}
	if deleted != 0 {
		t.Error("the test changed something")
	}
	a := must(t, k.Call(tok["viewer"], "GET", "/connections/con-acme/fixes", nil), 200, "")
	if !strings.Contains(string(a.Raw), fixer.ExternalID(ten.ID, "con-acme")) {
		t.Error("the template has no external ID")
	}
	must(t, k.Call(tok["admin"], "GET", "/connections/nope/fixes", nil), 404, "")
}
