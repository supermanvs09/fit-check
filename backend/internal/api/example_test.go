package api_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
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
	numbersAgree(t, k, in, ola)
	for _, c := range [][2]string{{"/connections", `{"platform":"aws","scope_id":"1"}`}, {"/users", `{"email":"x@y.example","role":"viewer","password":"a-long-enough-one"}`}} {
		if a := k.Call(in, "POST", c[0], c[1]); a.Status != 409 || a.Error != "EXAMPLE_WORKSPACE" {
			t.Errorf("%s in the example: %d %s", c[0], a.Status, a.Raw)
		}
	}
	exampleCases(t, k, in, ola)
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

// The three cases of the example can be read and decided on, but nothing can be
// uploaded to them: the example has no assessment service.
func exampleCases(t *testing.T, k *testkit.Kit, in, ola string) {
	t.Helper()
	list := k.Call(in, "GET", "/assessment/cases", nil)
	cases, _ := list.Data["cases"].([]any)
	if len(cases) != 3 || list.Data["service"] != false || list.Data["review"] != true {
		t.Fatalf("%s", list.Raw)
	}
	verdicts := ""
	for _, x := range cases {
		c := x.(map[string]any)
		at := "/assessment/cases/" + c["id"].(string)
		for _, p := range []string{"/summary", "/analysis", "/findings", "/identities", "/events", "/files", "/settings", "/admins", "/event-values?field=day"} {
			if a := k.Call(in, "GET", at+p, nil); a.Status != 200 {
				t.Errorf("%s: %d %s", at+p, a.Status, a.Raw)
			}
			if a := k.Call(ola, "GET", at+p, nil); a.Status != 404 {
				t.Errorf("another company reads %s: %d", at+p, a.Status)
			}
		}
		if c["verdict"] == nil {
			continue
		}
		verdicts += c["verdict"].(string) + ","
		if c["verdict"] != "Compromised" {
			continue
		}
		open := func() float64 { return k.Call(in, "GET", at+"/findings?min=low", nil).Data["total"].(float64) }
		n := open()
		for _, s := range []struct {
			method, path string
			body         any
			status       int
			left         float64
		}{
			{"PUT", "/findings/1/review", m{"status": "benign", "note": "a test"}, 200, n - 1}, {"PUT", "/findings/1/review", m{"status": "open"}, 200, n}, {"PUT", "/findings/999/review", m{"status": "open"}, 404, n},
			{"POST", "/allowlist", m{"ip": "192.0.2.8", "note": "ours"}, 200, n}, {"PUT", "/accounts", m{"accounts": []m{{"id": "111122223333", "name": "renamed"}}}, 200, n}, {"PUT", "/admins", m{"admins": []string{"root"}}, 200, n},
			{"POST", "/analyze", nil, 409, n}, {"DELETE", "", nil, 409, n}, {"GET", "/export/report", nil, 409, n},
		} {
			if a := k.Call(in, s.method, at+s.path, s.body); a.Status != s.status {
				t.Errorf("%s %s: %d %s", s.method, s.path, a.Status, a.Raw)
			}
			if got := open(); got != s.left {
				t.Errorf("after %s %s %v findings are open, not %v", s.method, s.path, got, s.left)
			}
		}
		set := k.Call(in, "GET", at+"/settings", nil).Data
		if l := set["allowlist"].([]any); len(l) != 3 || l[2].(map[string]any)["ip"] != "192.0.2.8" || !strings.Contains(string(k.Call(in, "GET", at+"/settings", nil).Raw), "renamed") {
			t.Errorf("%v", set)
		} else if a := k.Call(in, "DELETE", at+"/allowlist/"+l[2].(map[string]any)["id"].(string), nil); a.Status != 200 {
			t.Errorf("%d %s", a.Status, a.Raw)
		}
		if a := k.Call(in, "GET", at+"/admins", nil); !strings.Contains(string(a.Raw), "root") {
			t.Errorf("%s", a.Raw)
		}
	}
	if verdicts != "Compromised,Needs review," {
		t.Errorf("%s", verdicts)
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
	for path, parts := range map[string][]string{"/roles": {"admin", "unused", "failing"}, "/resources": {"sensitive", "public", "unowned"}} {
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
	changesAgree(t, k, in, ola)
	pathsAreReal(t, k, in, ola)
	causesAgree(t, k, in, ola)

	// every square of the grid on Posture opens exactly as many findings as it says
	for _, scope := range []string{"", "platform=aws&"} {
		areas, all := k.Call(in, "GET", "/posture/overview?"+scope, nil).Data["areas"].([]any), 0
		for _, x := range areas {
			for _, s := range []string{"critical", "high", "medium", "low"} {
				n := num(x.(map[string]any), s)
				all += n
				if _, rows := counts(in, "/posture/findings?"+scope+"status=open&severity="+s+"&pillar="+x.(map[string]any)["pillar"].(string)); rows != n {
					t.Errorf("%v %s says %d, the list has %d", x, s, n, rows)
				}
			}
		}
		if _, rows := counts(in, "/posture/findings?"+scope+"status=open"); rows != all || all == 0 {
			t.Errorf("the grid has %d findings, the list %d", all, rows)
		}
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

func rowsAt(t *testing.T, k *testkit.Kit, tok, path string) []map[string]any {
	t.Helper()
	a := k.Call(tok, "GET", path, nil)
	if a.Status != 200 {
		t.Fatalf("%s: %d %s", path, a.Status, a.Raw)
	}
	list, _ := a.Data["data"].([]any)
	out := make([]map[string]any, len(list))
	for i, x := range list {
		out[i], _ = x.(map[string]any)
	}
	return out
}

// The days, the sets and the single changes are three views of the same rows.
func changesAgree(t *testing.T, k *testkit.Kit, in, ola string) {
	t.Helper()
	num := func(m map[string]any, key string) int { v, _ := m[key].(float64); return int(v) }
	a := k.Call(in, "GET", "/changes/days?days=30", nil)
	c, _ := a.Data["counts"].(map[string]any)
	sum := map[string]int{}
	days, _ := a.Data["days"].([]any)
	for _, d := range days {
		for _, e := range []string{"more", "less", "object", "care"} {
			sum[e] += num(d.(map[string]any), e)
		}
	}
	if len(days) != 30 || num(c, "total") == 0 || sum["more"] != num(c, "more") || sum["less"] != num(c, "less") || sum["more"]+sum["less"]+sum["object"]+sum["care"] != num(c, "total") {
		t.Errorf("the days say %v, the counts %v", sum, c)
	}
	n := 0
	sets := rowsAt(t, k, in, "/changes/sets?days=30&page_size=100")
	for _, x := range sets {
		n += num(x, "n")
	}
	if n != num(c, "total") {
		t.Errorf("%d changes in the sets, %v in the counts", n, c)
	}
	for _, x := range rowsAt(t, k, in, "/changes/sets?days=30&effect=more") {
		if x["effect"] != "more" {
			t.Errorf("asked for more access, got %v", x["effect"])
		}
	}
	// every set opens, also from any clock, and never for somebody else
	one := fmt.Sprintf("/changes/sets/%d", num(sets[0], "id"))
	if got := k.Call(in, "GET", one+"?tz=Asia/Kolkata", nil); got.Status != 200 {
		t.Errorf("%s: %d %s", one, got.Status, got.Raw)
	}
	if got := k.Call(ola, "GET", one, nil); got.Status != 404 {
		t.Errorf("another company opens %s: %d", one, got.Status)
	}
	if got := k.Call(in, "GET", "/changes/days?tz=Mars/Base", nil); got.Status != 400 {
		t.Errorf("a clock that does not exist: %d", got.Status)
	}
	if rows := rowsAt(t, k, ola, "/changes/sets?days=30"); len(rows) != 0 {
		t.Errorf("another company sees %d sets", len(rows))
	}
}

// A dangerous path starts with something open and ends with a right that is
// really there. It is gone as soon as its finding is closed.
func pathsAreReal(t *testing.T, k *testkit.Kit, in, ola string) {
	t.Helper()
	list := rowsAt(t, k, in, "/graph/paths")
	if len(list) < 6 {
		t.Fatalf("%d paths", len(list))
	}
	seen := map[string]bool{}
	for _, x := range list {
		steps, _ := x["steps"].([]any)
		if len(steps) < 2 || seen[x["id"].(string)] || (x["finding_id"] == "" && x["incident_id"] == "") {
			t.Errorf("not a path: %v", x)
			continue
		}
		seen[x["id"].(string)] = true
		for i, s := range steps {
			s := s.(map[string]any)
			if (i > 0) != (s["how"] != "") || s["name"] == "" {
				t.Errorf("%v: step %d is %v", x["id"], i, s)
			}
			if id, _ := s["id"].(string); id != "" && s["kind"] != "incident" {
				if got := k.Call(in, "GET", "/graph?focus="+id, nil); got.Status != 200 {
					t.Errorf("%s cannot be opened: %d", id, got.Status)
				}
			}
		}
		if id := x["finding_id"].(string); id != "" {
			if f := k.Call(in, "GET", "/posture/findings/"+id, nil); f.Data["status"] != "open" {
				t.Errorf("starts with a finding that is %v", f.Data["status"])
			}
		}
	}
	first := list[0]["steps"].([]any)
	if last := first[len(first)-1].(map[string]any); first[0].(map[string]any)["name"] != "aster-retail/web" || last["name"] != "Every secret" || list[0]["incident_id"] != "INC-2040" {
		t.Errorf("the leaked key that is in use should come first: %v", list[0])
	}
	for _, x := range rowsAt(t, k, in, "/graph/paths?platform=aws") {
		for _, s := range x["steps"].([]any) {
			if p := s.(map[string]any)["platform"]; p != "" && p != "aws" {
				t.Errorf("asked for AWS, got %v", p)
			}
		}
	}
	// several starts at once: all of them stand at the beginning, nobody who could use them is there, and a stranger's id is left out
	var starts []string
	for _, x := range rowsAt(t, k, in, "/identities?page_size=3") {
		starts = append(starts, x["id"].(string))
	}
	g := k.Call(in, "GET", "/graph?focus="+starts[0]+"&also="+starts[1]+","+starts[2]+",somebody-else&way=out", nil)
	at := map[string]float64{}
	nodes, _ := g.Data["nodes"].([]any)
	for _, n := range nodes {
		n := n.(map[string]any)
		at[n["id"].(string)] = n["depth"].(float64)
		if n["depth"].(float64) < 0 {
			t.Errorf("way=out shows who can use it: %v", n)
		}
	}
	if d, ok := at["somebody-else"]; ok || at[starts[0]]+at[starts[1]]+at[starts[2]] != 0 || len(at) < 3 {
		t.Errorf("several starts: %v %v", at, d)
	}
	if got := k.Call(in, "GET", "/graph?focus="+starts[0]+"&way=sideways", nil); got.Status != 400 {
		t.Errorf("a way that does not exist: %d", got.Status)
	}
	if l := rowsAt(t, k, ola, "/graph/paths"); len(l) != 0 {
		t.Errorf("another company sees %d paths", len(l))
	}
}

// The findings by cause add up to the findings one by one.
func causesAgree(t *testing.T, k *testkit.Kit, in, ola string) {
	t.Helper()
	page := func(m map[string]any) int {
		p, _ := m["pagination"].(map[string]any)
		v, _ := p["total_count"].(float64)
		return int(v)
	}
	n, all := 0, rowsAt(t, k, in, "/posture/findings/causes?page_size=100")
	for _, x := range all {
		n += int(x["n"].(float64))
	}
	if want := page(k.Call(in, "GET", "/posture/findings", nil).Data); n != want || n == 0 {
		t.Errorf("%d findings by cause, %d one by one", n, want)
	}
	name := all[0]["name"].(string)
	if got := page(k.Call(in, "GET", "/posture/findings?cause="+url.QueryEscape(name), nil).Data); got != int(all[0]["n"].(float64)) {
		t.Errorf("%q: %d behind %v", name, got, all[0]["n"])
	}
	if l := rowsAt(t, k, ola, "/posture/findings/causes"); len(l) != 0 {
		t.Errorf("another company sees %d causes", len(l))
	}
}
