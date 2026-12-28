package api_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/testkit"
)

// The example company opens inside the session of a person, is kept in a
// workspace of its own, and leaves nothing behind.
func TestExampleCompany(t *testing.T) {
	if testing.Short() {
		t.Skip("plays ninety days")
	}
	k := testkit.New(t)
	acme, other := k.Tenant("acme"), k.Tenant("other")
	k.User(acme, "ana@acme.example", "admin")
	k.User(acme, "vic@acme.example", "viewer")
	k.User(other, "ola@other.example", "admin")
	door := k.Call("", "POST", "/login", map[string]string{"slug": "acme", "email": "ana@acme.example", "password": testkit.Password})
	ana, vic, ola := door.Data["token"].(string), k.Login("acme", "vic@acme.example"), k.Login("other", "ola@other.example")

	if a := k.Call(vic, "POST", "/example", nil); a.Status != 403 {
		t.Errorf("a viewer made the example: %d", a.Status)
	}
	if a := k.Call(ana, "POST", "/example/open", nil); a.Status != 409 {
		t.Errorf("opened before it exists: %d", a.Status)
	}
	if a := k.Call(ana, "POST", "/example", nil); a.Status != 200 {
		t.Fatalf("not made: %d %s", a.Status, a.Message)
	}
	if a := k.Call(ana, "POST", "/example", nil); a.Status != 200 || a.Data["state"] != "preparing" {
		t.Errorf("pressing twice: %d %s", a.Status, a.Raw)
	}
	state := func(tok string) string { s, _ := k.Call(tok, "GET", "/example", nil).Data["state"].(string); return s }
	for end := time.Now().Add(3 * time.Minute); state(ana) != "ready"; time.Sleep(300 * time.Millisecond) {
		if s := state(ana); s == "failed" || time.Now().After(end) {
			t.Fatalf("the example is %q", s)
		}
	}
	schema := k.Text(k.DB.Registry.SQL("SELECT db_name FROM {tenant} WHERE settings->'example'->>'of' = $1"), acme.ID)
	t.Cleanup(func() { // the context of the test has ended by then
		if _, err := k.DB.Pool.Exec(context.Background(), "DROP SCHEMA IF EXISTS "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	})

	if s := state(ola); s != "none" {
		t.Errorf("another company sees %q", s)
	}
	if a := k.Call(ola, "POST", "/example/open", nil); a.Status != 409 {
		t.Errorf("another company opened it: %d", a.Status)
	}
	if a := k.Call(ana, "POST", "/example/open", nil); a.Status != 200 {
		t.Fatalf("not opened: %d %s", a.Status, a.Message)
	}
	// the old token names the other workspace, so it stops working and is renewed
	if a := k.Call(ana, "GET", "/me", nil); a.Status != 401 {
		t.Errorf("the old token still works: %d", a.Status)
	}
	in := k.Call("", "POST", "/refresh", nil, "Cookie", door.Cookie()).Data["token"].(string)
	me := k.Call(in, "GET", "/me", nil)
	if w, _ := me.Data["workspace"].(map[string]any); w["example"] != true || !strings.Contains(string(me.Raw), "ana@acme.example") {
		t.Errorf("not in the example: %s", me.Raw)
	}
	list := k.Call(in, "GET", "/identities", nil)
	if n, _ := list.Data["counts"].(map[string]any); n["total"] == nil || n["total"].(float64) < 50 {
		t.Errorf("the example is empty: %.200s", list.Raw)
	}
	for _, c := range [][2]string{{"/connections", `{"platform":"aws","scope_id":"1"}`}, {"/users", `{"email":"x@y.example","role":"viewer","password":"a-long-enough-one"}`}} {
		if a := k.Call(in, "POST", c[0], c[1]); a.Status != 409 || a.Error != "EXAMPLE_WORKSPACE" {
			t.Errorf("%s in the example: %d %s", c[0], a.Status, a.Raw)
		}
	}
	// the real workspace has not got a single row of it
	if n := k.Int(acme.Schema.SQL("SELECT (SELECT count(*) FROM {principal}) + (SELECT count(*) FROM {platform_connection}) + (SELECT count(*) FROM {alert})")); n != 0 {
		t.Errorf("%d rows of the example are in the real workspace", n)
	}
	if n := k.Int(k.DB.Registry.SQL("SELECT count(*) FROM {dashboard_user} u JOIN {tenant} t USING (tenant_id) WHERE t.db_name = $1 AND u.password_hash IS NOT NULL"), schema); n != 0 {
		t.Errorf("%d people of the example can sign in", n)
	}
	if a := k.Call(in, "DELETE", "/example", nil); a.Status != 200 {
		t.Fatalf("not removed: %d %s", a.Status, a.Message)
	}
	if n := k.Int("SELECT count(*) FROM information_schema.schemata WHERE schema_name = $1", schema); n != 0 {
		t.Error("the schema is still there")
	}
	back := k.Login("acme", "ana@acme.example")
	if w, _ := k.Call(back, "GET", "/me", nil).Data["workspace"].(map[string]any); w["slug"] != "acme" {
		t.Errorf("not back home: %v", w)
	}
}
