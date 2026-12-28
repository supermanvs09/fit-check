package api_test

import (
	"testing"

	"github.com/deepalgorithms/nhi/internal/testkit"
)

func TestTheWorkspaceItself(t *testing.T) {
	k := testkit.New(t)
	acme, other := k.Tenant("acme"), k.Tenant("other")
	k.User(acme, "ana@acme.example", "admin")
	k.User(acme, "vic@acme.example", "viewer")
	k.User(other, "ola@other.example", "admin")
	ana, vic, ola := k.Login("acme", "ana@acme.example"), k.Login("acme", "vic@acme.example"), k.Login("other", "ola@other.example")
	d := must(t, k.Call(vic, "GET", "/workspace", nil), 200, "").Data
	if p := d["people"].(map[string]any); p["active"] != 2.0 || p["admins"] != 1.0 || p["password_only"] != 2.0 || d["mfa_required"] != false {
		t.Errorf("wrong numbers: %v", d)
	}
	must(t, k.Call(vic, "PATCH", "/workspace", m{"name": "Mine"}), 403, "FORBIDDEN")
	must(t, k.Call(ana, "PATCH", "/workspace", m{"name": "  "}), 400, "")
	must(t, k.Call(ana, "PATCH", "/workspace", m{}), 400, "")
	k.Exec(k.DB.Registry.SQL(`UPDATE {tenant} SET settings = '{"features": ["x"]}' WHERE slug = 'acme'`))
	must(t, k.Call(ana, "PATCH", "/workspace", m{"name": "Acme Ltd", "mfa_required": true}), 200, "")
	d = must(t, k.Call(ana, "GET", "/workspace", nil), 200, "").Data
	if d["name"] != "Acme Ltd" || d["mfa_required"] != true {
		t.Errorf("not saved: %v", d)
	}
	if x := k.Text(k.DB.Registry.SQL("SELECT settings->>'features' FROM {tenant} WHERE slug = 'acme'")); x != `["x"]` {
		t.Errorf("another setting was lost: %s", x)
	}
	if d := must(t, k.Call(ola, "GET", "/workspace", nil), 200, "").Data; d["name"] == "Acme Ltd" || d["mfa_required"] != false {
		t.Errorf("another workspace changed: %v", d)
	}
	if n := k.Int(k.DB.Registry.SQL("SELECT count(*) FROM {audit_log} WHERE action = 'workspace.changed' AND actor_email = 'ana@acme.example'")); n != 1 {
		t.Errorf("%d entries in the audit log", n)
	}
	// from now on nobody gets in without a second step
	must(t, k.Call("", "POST", "/login", m{"slug": "acme", "email": "vic@acme.example", "password": testkit.Password}), 401, "MFA_SETUP_REQUIRED")
}
