package api_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/catalog"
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
	numbersAgree(t, k, in, ola)
	doorIsTrue(t, k, schema)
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

// The number rows above the lists, the lines of the last month and the
// decisions on the home page all come from the same rows. They must agree.
func numbersAgree(t *testing.T, k *testkit.Kit, in, ola string) {
	t.Helper()
	num := func(m map[string]any, key string) int { v, _ := m[key].(float64); return int(v) }
	counts := func(tok, path string) (map[string]any, int) {
		a := k.Call(tok, "GET", path, nil)
		if a.Status != 200 {
			t.Fatalf("%s: %d %s", path, a.Status, a.Raw)
		}
		c, _ := a.Data["counts"].(map[string]any)
		page, _ := a.Data["pagination"].(map[string]any)
		return c, num(page, "total_count")
	}
	for path, parts := range map[string][]string{"/roles": {"admin", "unused", "failing"}, "/resources": {"sensitive", "public", "unowned"}, "/investigations": {"open", "contained", "closed"}} {
		c, rows := counts(in, path)
		if num(c, "total") == 0 || num(c, "total") != rows {
			t.Errorf("%s: %v for %d rows", path, c, rows)
		}
		for _, x := range parts {
			if _, there := c[x]; !there || num(c, x) > num(c, "total") {
				t.Errorf("%s: %s in %v", path, x, c)
			}
		}
		if c, _ := counts(ola, path); num(c, "total") != 0 {
			t.Errorf("%s: another company sees %v", path, c)
		}
	}
	if c, _ := counts(in, "/changes"); num(c, "total") == 0 || num(c, "created")+num(c, "modified")+num(c, "deleted")+num(c, "access") < num(c, "total") {
		t.Errorf("changes do not add up: %v", c)
	}

	days := []map[string]any{}
	list := func(tok, path string) {
		days = days[:0]
		var body struct{ Data []map[string]any }
		if err := json.Unmarshal(k.Call(tok, "GET", path, nil).Raw, &body); err != nil {
			t.Fatal(err)
		}
		days = append(days, body.Data...)
	}
	home := k.Call(in, "GET", "/home", nil).Data
	now, _ := home["counts"].(map[string]any)
	list(in, "/trends")
	if len(days) != 30 {
		t.Fatalf("%d days", len(days))
	}
	if last := days[29]; num(last, "identities") != num(now, "identities") || num(last, "credentials") != num(now, "credentials") || last["score"] == nil {
		t.Errorf("today is %v, the home page says %v", last, now)
	}
	if list(ola, "/trends"); num(days[29], "identities") != 0 || days[29]["score"] != nil {
		t.Errorf("another company sees %v", days[29])
	}
	if a := k.Call(in, "GET", "/trends?platform=nope", nil); a.Status == 500 {
		t.Errorf("an unknown platform breaks it: %s", a.Raw)
	}

	kinds := map[string]map[string]any{}
	todo, _ := home["todo"].([]any)
	for _, x := range todo {
		if m, ok := x.(map[string]any); ok && kinds[m["kind"].(string)] == nil {
			kinds[m["kind"].(string)] = m
		}
	}
	for _, x := range []string{"alert", "anomaly", "leak"} {
		if kinds[x] == nil {
			t.Fatalf("no %s to decide in %d things", x, len(todo))
		}
	}
	// what was decided is gone from the list
	for kind, act := range map[string][2]string{"alert": {"/alerts/actions", "acknowledge"}, "anomaly": {"/anomalies/actions", "expected"}, "leak": {"/exposure/actions", "false_alarm"}} {
		id := kinds[kind]["id"]
		if a := k.Call(in, "POST", act[0], map[string]any{"ids": []any{id}, "action": act[1], "note": "seen in a test"}); a.Status != 200 {
			t.Errorf("%s: %d %s", kind, a.Status, a.Raw)
		}
		rest, _ := k.Call(in, "GET", "/home", nil).Data["todo"].([]any)
		for _, x := range rest {
			if m := x.(map[string]any); m["kind"] == kind && m["id"] == id {
				t.Errorf("the %s is still there", kind)
			}
		}
	}
}

// doorIsTrue: the sign-in page shows one identity of the example per platform. Its scores and findings are the ones the checks gave.
func doorIsTrue(t *testing.T, k *testkit.Kit, schema string) {
	t.Helper()
	page, err := os.ReadFile("../../../frontend/src/components/showcase.tsx")
	if err != nil {
		t.Skip("the web app is not beside the service")
	}
	rows := regexp.MustCompile(`key: "(\w+)".*?name: "([^"]+)", type: "(\w+)".*?score: (\d+), grade: "(\w)", lost: \[(.*?)\], near:`).FindAllStringSubmatch(string(page), -1)
	if len(rows) != len(catalog.Platforms) {
		t.Fatalf("the sign-in page shows %d platforms of %d", len(rows), len(catalog.Platforms))
	}
	for _, r := range rows {
		var id, grade string
		var score float64
		if err := k.DB.Pool.QueryRow(t.Context(), fmt.Sprintf(`SELECT subject_id, grade, score::float8 FROM %s.ispm_subject_posture WHERE platform = $1 AND display_name = $2 AND principal_type = $3`, schema), r[1], r[2], r[3]).Scan(&id, &grade, &score); err != nil {
			t.Errorf("%s %s: %v", r[1], r[2], err)
			continue
		}
		if fmt.Sprintf("%.0f", score) != r[4] || grade != r[5] {
			t.Errorf("%s: the page says %s %s, the checks say %.0f %s", r[2], r[4], r[5], score, grade)
		}
		var lost string
		if err := k.DB.Pool.QueryRow(t.Context(), fmt.Sprintf(`SELECT coalesce(string_agg(format('["%%s", "%%s", %%s]', w.rule_name, c.severity, round(c.points_lost)), ', ' ORDER BY format('["%%s", "%%s", %%s]', w.rule_name, c.severity, round(c.points_lost)) COLLATE "C"), '')
			FROM %[1]s.ispm_subject_checks c JOIN %[1]s.ispm_rule_weights w USING (rule_id) WHERE c.subject_id = $1 AND c.points_lost > 0`, schema), id).Scan(&lost); err != nil {
			t.Fatal(err)
		}
		shown := regexp.MustCompile(`\[[^\]]*\]`).FindAllString(r[6], -1)
		slices.Sort(shown)
		if got := strings.Join(shown, ", "); got != lost {
			t.Errorf("%s: the page says %s, the checks say %s", r[2], got, lost)
		}
	}
}
