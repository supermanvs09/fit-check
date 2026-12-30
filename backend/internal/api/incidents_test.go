package api_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

// Incidents of a company whose detection engine keeps them in a schema of
// their own, with other names for some columns, times kept as text, and no
// list of rules yet.
func TestIncidents(t *testing.T) {
	k := testkit.New(t)
	acme, birch := k.Tenant("acme"), k.Tenant("birch")
	k.User(acme, "ana@acme.example", "analyst")
	k.User(acme, "vera@acme.example", "viewer")
	k.User(acme, "olga@acme.example", "admin")
	k.User(birch, "bo@birch.example", "analyst")
	ana, olga, vera, bo := k.Login("acme", "ana@acme.example"), k.Login("acme", "olga@acme.example"), k.Login("acme", "vera@acme.example"), k.Login("birch", "bo@birch.example")
	if a := must(t, k.Call(ana, "GET", "/incidents", nil), 200, ""); a.Data["available"] != false {
		t.Errorf("without a detection engine: %s", a.Raw)
	}

	ad := acme.Schema.String() + "_active_directory"
	t.Cleanup(func() { k.DB.Pool.Exec(context.Background(), "DROP SCHEMA IF EXISTS "+ad+" CASCADE") })
	k.Exec("CREATE SCHEMA " + ad)
	k.Exec("CREATE TABLE " + ad + ".itdr_test_correlated_incidents (id text, incident_title text, severity text, status text, created_at text, last_activity timestamp, critical_activity_count int, merged_into_incident_id text, resolved_at text, resolved_by text)")
	k.Exec("INSERT INTO " + ad + `.itdr_test_correlated_incidents VALUES ('7','Tickets stolen','Critical','OPEN','2026-12-01T10:00:00Z','2026-12-01 12:00',2,NULL,NULL,NULL), ('8','Part of it','High','MERGED','2026-12-01T10:00:00Z','2026-12-01 12:00',1,'7',NULL,NULL),
		('9','Nothing much','Low','OPEN','no time','2026-12-01 12:00',0,NULL,NULL,NULL), ('10','Empty',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`)
	k.Exec("CREATE TABLE " + ad + ".itdr_test_alerts (id text, incident_id text, rule_id text, rule_name text, severity text, technique_id text, actor_name text, actor_email text, entities text, occurrence_count int, created_at timestamptz, last_seen timestamptz)")
	k.Exec("INSERT INTO " + ad + `.itdr_test_alerts VALUES ('a1','7','R1','Kerberoasting','Critical','T1558.003','S-1-5-21-1-2-3-44#svc-sql',NULL,'[{"type":"source_ip","value":"10.0.0.9"},{"type":"target_host","value":"DC01"},{"type":"source_host","value":"WS1"}]',3,now()-interval '3 hours',now()-interval '2 hours'),
		('a2','7','R1','Kerberoasting','High','T1558.003',NULL,'S-1-5-21-1-2-3-44#svc-sql','not json',2,now()-interval '1 hours',now()-interval '1 hours'),
		('a3','7','R2','Okta: many pushes','High','T1621','ci','ci@acme.example',NULL,1,now(),now()), ('a4',NULL,'R3','Step: opened a file','Low',NULL,'x',NULL,NULL,1,now(),now())`)
	k.Exec("CREATE TABLE " + ad + ".itdr_test_incident_mitigations (id text, incident_id text, action text, target text, status text)")
	k.Exec("INSERT INTO " + ad + ".itdr_test_incident_mitigations VALUES ('m1','7','DISABLE_ACCOUNT','svc-sql','EXECUTED'), ('m2','7','RESET_KRBTGT',NULL,'FAILED')")
	k.DB.ForgetIncidents(acme.Schema)

	l := must(t, k.Call(ana, "GET", "/incidents", nil), 200, "")
	if n := rows(l); len(n) != 2 || n[0].(m)["id"] != "7" || n[0].(m)["priority"] != "P1" || num(n[0].(m)["alerts"]) != 3 || num(n[0].(m)["actions"].(m)["done"]) != 1 {
		t.Fatalf("the list: %s", l.Raw)
	}
	if n := rows(must(t, k.Call(ana, "GET", "/incidents?view=minor", nil), 200, "")); len(n) != 1 || n[0].(m)["id"] != "9" {
		t.Errorf("incidents without a critical step: %v", n)
	}
	if a := must(t, k.Call(ana, "GET", "/incidents/8", nil), 200, ""); a.Data["merged_into"] != "7" {
		t.Errorf("a merged one: %s", a.Raw)
	}
	one := must(t, k.Call(ana, "GET", "/incidents/7", nil), 200, "")
	al, hops := one.Data["alerts"].([]any), one.Data["hops"].([]any)
	if len(al) != 3 || al[0].(m)["actor"] != "svc-sql" || al[0].(m)["stage"] != "credential_access" || al[0].(m)["entities"].(m)["ip"] != "10.0.0.9" || al[1].(m)["actor"] != "svc-sql" || al[2].(m)["platform"] != "okta" || strings.Contains(string(one.Raw), "S-1-5-21") {
		t.Errorf("the story: %s", one.Raw)
	}
	// the attack itself: twice the same is one step, and what it opens comes from the catalogue
	story, next := one.Data["story"].([]any), one.Data["next"].([]any)
	if len(story) != 2 || story[0].(m)["key"] != "ad.kerberoast" || len(story[0].(m)["alerts"].([]any)) != 2 || story[0].(m)["gain"] == "" || story[1].(m)["key"] != "okta.mfa" {
		t.Errorf("the attack: %v", story)
	}
	if h := story[0].(m)["holds"].([]any)[1].(m); h["state"] != "done" || h["by"] != "DISABLE_ACCOUNT: svc-sql" {
		t.Errorf("what holds it back: %v", h)
	}
	if len(next) != 3 || next[0].(m)["key"] != "okta.valid" || num(next[0].(m)["from"]) != 1 || next[0].(m)["state"] != "open" || next[2].(m)["key"] != "okta.apps" || len(next[0].(m)["then"].([]any)) != 2 {
		t.Errorf("what may come: %v", next)
	}
	if len(hops) != 1 || hops[0].(m)["source"] != "WS1" || hops[0].(m)["target"] != "DC01" {
		t.Errorf("machines: %v", hops)
	}
	// what the person looks at counts here too: the list, its numbers and the menu
	look := func(list string) {
		k.Exec(acme.Schema.SQL("INSERT INTO {user_settings} (user_id, selected_platforms) SELECT id, "+list+" FROM "+k.DB.Registry.SQL("{dashboard_user}")+" WHERE tenant_id = $1 AND email = 'ana@acme.example' ON CONFLICT (user_id) DO UPDATE SET selected_platforms = excluded.selected_platforms"), acme.ID)
	}
	for platform, want := range map[string]int{"okta": 1, "aws": 0} {
		look("ARRAY['" + platform + "']")
		l, home, fired := must(t, k.Call(ana, "GET", "/incidents", nil), 200, ""), must(t, k.Call(ana, "GET", "/home", nil), 200, ""), must(t, k.Call(ana, "GET", "/incidents/critical", nil), 200, "")
		if num(l.Data["counts"].(m)["open"]) != want || len(rows(l)) != want || num(home.Data["waiting"].(m)["incidents"]) != want || len(rows(fired)) != 0 {
			t.Errorf("only %s: %s", platform, l.Raw)
		}
	}
	look("'{}'")
	must(t, k.Call(ana, "GET", "/incidents/nope", nil), 404, "INCIDENT_NOT_FOUND")
	must(t, k.Call(bo, "GET", "/incidents/7", nil), 404, "INCIDENT_NOT_FOUND")
	for _, x := range []string{"/incidents/accounts?view=all", "/incidents/critical?stage=credential_access", "/incidents/rules?status=all"} {
		if a := must(t, k.Call(ana, "GET", x, nil), 200, ""); len(rows(a)) == 0 || strings.Contains(string(a.Raw), "S-1-5-21") || strings.Contains(string(a.Raw), "Step:") {
			t.Errorf("%s: %s", x, a.Raw)
		}
		if a := must(t, k.Call(bo, "GET", x, nil), 200, ""); len(rows(a)) != 0 {
			t.Errorf("%s shows another company", x)
		}
	}
	r := rows(must(t, k.Call(ana, "GET", "/incidents/rules", nil), 200, ""))[0].(m) // worked out from what fired: once for a rule and an account
	if r["rule_name"] != "Kerberoasting" || num(r["times"]) != 5 || r["severity"] != "critical" {
		t.Errorf("one rule: %v", r)
	}
	must(t, k.Call(ana, "GET", "/incidents/rules/"+r["id"].(string), nil), 200, "")
	must(t, k.Call(ana, "POST", "/incidents/rules/actions", m{"ids": []any{r["id"]}, "action": "close"}), 409, "NOT_SUPPORTED")

	act := func(tok string, body m) testkit.Answer {
		body["ids"] = []string{"7"}
		return k.Call(tok, "POST", "/incidents/actions", body)
	}
	must(t, act(vera, m{"action": "resolve"}), 403, "")
	must(t, act(bo, m{"action": "resolve"}), 404, "")
	must(t, act(ana, m{"action": "assign", "assigned_to": "bo@birch.example"}), 400, "")
	must(t, act(ana, m{"action": "assign", "assigned_to": "vera@acme.example"}), 200, "")
	must(t, act(ana, m{"action": "note", "note": "called the owner"}), 200, "")
	if n := rows(must(t, k.Call(vera, "GET", "/incidents?assigned=me", nil), 200, "")); len(n) != 1 {
		t.Errorf("assigned to vera: %v", n)
	}
	must(t, act(ana, m{"action": "resolve"}), 409, "MITIGATIONS_OPEN")
	must(t, k.Call(ana, "POST", "/incidents/7/steps/m1", m{"done": true, "note": "x"}), 409, "MITIGATION_DONE")
	must(t, k.Call(ana, "POST", "/incidents/7/steps/m2", m{"done": true}), 400, "")
	must(t, k.Call(bo, "POST", "/incidents/7/steps/m2", m{"done": true, "note": "x"}), 404, "")
	must(t, k.Call(ana, "POST", "/incidents/7/steps/m2", m{"done": true, "note": "reset twice on DC01"}), 200, "")
	must(t, k.Call(ana, "POST", "/incidents/7/steps/m2", m{"done": false}), 200, "")
	must(t, act(ana, m{"action": "resolve"}), 409, "MITIGATIONS_OPEN")

	// not required is for an administrator, and it holds nothing back
	must(t, k.Call(ana, "POST", "/incidents/7/steps/m2", m{"done": true, "not_required": true, "note": "no domain here"}), 403, "FORBIDDEN")
	must(t, k.Call(olga, "POST", "/incidents/7/steps/m2", m{"done": true, "not_required": true}), 400, "")
	must(t, k.Call(olga, "POST", "/incidents/7/steps/m2", m{"done": true, "not_required": true, "note": "no domain here"}), 200, "")
	if a := must(t, k.Call(vera, "GET", "/incidents/7", nil), 200, ""); num(a.Data["left"]) != 0 || a.Data["actions"].([]any)[0].(m)["by_hand"].(m)["not_required"] != true {
		t.Errorf("not required: %s", a.Raw)
	}
	must(t, k.Call(ana, "POST", "/incidents/7/steps/m2", m{"done": false}), 200, "")

	// the guided investigation
	must(t, k.Call(vera, "POST", "/incidents/7/guide/confirm", m{"done": true}), 403, "")
	must(t, k.Call(bo, "POST", "/incidents/7/guide/confirm", m{"done": true}), 404, "INCIDENT_NOT_FOUND")
	must(t, k.Call(ana, "POST", "/incidents/8/guide/confirm", m{"done": true}), 404, "INCIDENT_NOT_FOUND")
	must(t, k.Call(ana, "POST", "/incidents/7/guide/anything", m{"done": true}), 404, "STEP_NOT_FOUND")
	for _, x := range []m{{"done": true}, {"done": true}} {
		must(t, k.Call(ana, "POST", "/incidents/7/guide/confirm", x), 200, "")
	}
	must(t, k.Call(ana, "POST", "/incidents/7/guide/source", m{"done": true}), 200, "")
	must(t, k.Call(ana, "POST", "/incidents/7/guide/source", m{"done": false}), 200, "")
	if g := must(t, k.Call(vera, "GET", "/incidents/7", nil), 200, "").Data["guide"].([]any); len(g) != 1 || g[0].(m)["step"] != "confirm" || g[0].(m)["by"] != "ana@acme.example" {
		t.Errorf("ticked: %v", g)
	}

	// no attack: over here, untouched in the tables of the engine
	open := func() [4]int {
		l, home, who := must(t, k.Call(vera, "GET", "/incidents", nil), 200, ""), must(t, k.Call(vera, "GET", "/home", nil), 200, ""), must(t, k.Call(vera, "GET", "/incidents/accounts", nil), 200, "")
		return [4]int{len(rows(l)), num(l.Data["counts"].(m)["open"]), num(home.Data["waiting"].(m)["incidents"]), len(rows(who))}
	}
	must(t, act(vera, m{"action": "false_positive", "note": "a test"}), 403, "")
	must(t, act(bo, m{"action": "false_positive", "note": "a test"}), 404, "")
	must(t, act(ana, m{"action": "false_positive"}), 400, "")
	must(t, act(ana, m{"action": "reopen"}), 409, "NOT_FALSE_POSITIVE")
	was := open()
	must(t, act(ana, m{"action": "false_positive", "note": "a test of the red team"}), 200, "")
	if is := open(); is != [4]int{was[0] - 1, was[1] - 1, was[2] - 1, 0} {
		t.Errorf("open before %v, after %v", was, is)
	}
	if a := must(t, k.Call(vera, "GET", "/incidents/7", nil), 200, ""); a.Data["state"] != "resolved" || a.Data["status"] != "FALSE_POSITIVE" || a.Data["resolved_by"] != "ana@acme.example" || a.Data["false_positive"].(m)["reason"] != "a test of the red team" {
		t.Errorf("a false positive: %s", a.Raw)
	}
	if n := rows(must(t, k.Call(vera, "GET", "/incidents?view=resolved", nil), 200, "")); len(n) != 1 || n[0].(m)["false_positive"] == nil {
		t.Errorf("the resolved ones: %v", n)
	}
	for _, x := range []string{"false_positive", "resolve"} {
		must(t, act(ana, m{"action": x, "note": "again"}), 409, "INCIDENT_CLOSED")
	}
	must(t, k.Call(ana, "POST", "/incidents/7/steps/m2", m{"done": true, "note": "x"}), 409, "MITIGATION_DONE")
	if x := k.Text("SELECT status FROM " + ad + ".itdr_test_correlated_incidents WHERE id = '7'"); x != "OPEN" {
		t.Errorf("the engine's own incident was changed to %s", x)
	}
	must(t, act(ana, m{"action": "reopen"}), 200, "")
	if is := open(); is != was {
		t.Errorf("opened again: %v, was %v", is, was)
	}

	must(t, k.Call(ana, "POST", "/incidents/7/steps/m2", m{"done": true, "note": "reset twice on DC01"}), 200, "")
	must(t, act(ana, m{"action": "resolve"}), 200, "")
	must(t, act(ana, m{"action": "false_positive", "note": "late"}), 409, "INCIDENT_CLOSED")
	if x := k.Text("SELECT concat_ws(' ', status, resolved_by, left(resolved_at, 2)) FROM " + ad + ".itdr_test_correlated_incidents WHERE id = '7'"); x != "RESOLVED ana@acme.example 20" {
		t.Errorf("written: %s", x)
	}
	if x := k.Text("SELECT status FROM " + ad + ".itdr_test_incident_mitigations WHERE id = 'm2'"); x != "FAILED" {
		t.Errorf("the engine's own step was changed to %s", x)
	}
	must(t, act(ana, m{"action": "resolve"}), 409, "INCIDENT_CLOSED")

	// the engine's own list of rules
	if err := demo.IncidentTables(t.Context(), k.DB, birch.Schema); err != nil {
		t.Fatal(err)
	}
	b := birch.Schema
	for _, x := range [][2]string{{"mine", birch.ID}, {"theirs", acme.ID}} {
		k.Exec(b.SQL("INSERT INTO {itdr_findings} (finding_key, tenant_id, platform, subject_name, identity_class, rule_id, rule_name, severity, first_seen, last_seen, evidence) VALUES ($1,$2,'okta','ci','NHI','R9','Token made','High',now(),now(),'{}')"), x[0], x[1])
	}
	f := rows(must(t, k.Call(bo, "GET", "/incidents/rules", nil), 200, ""))
	if len(f) != 1 {
		t.Fatalf("%d findings, one of them belongs to another company", len(f))
	}
	id := f[0].(m)["id"].(string)
	other := k.Text(b.SQL("SELECT finding_id FROM {itdr_findings} WHERE finding_key = 'theirs'"))
	do := func(body m) testkit.Answer {
		body["ids"] = []string{id, other}
		return k.Call(bo, "POST", "/incidents/rules/actions", body)
	}
	must(t, do(m{"action": "accept"}), 400, "")
	for _, x := range []struct {
		body m
		want string
	}{{m{"action": "accept", "note": "known job"}, "accepted"}, {m{"action": "reopen"}, "open"}, {m{"action": "pause", "until": time.Now().AddDate(0, 0, 9)}, "paused"}, {m{"action": "reopen"}, "open"}, {m{"action": "assign", "assigned_to": "bo@birch.example"}, "open"}, {m{"action": "note", "note": "asked"}, "open"}, {m{"action": "close"}, "resolved"}} {
		if n := num(must(t, do(x.body), 200, "").Data["changed"]); n != 1 {
			t.Errorf("%v changed %d", x.body, n)
		}
		if a := must(t, k.Call(bo, "GET", "/incidents/rules/"+id, nil), 200, ""); a.Data["status"] != x.want {
			t.Errorf("%v: %v", x.body, a.Data["status"])
		}
	}
	if x := k.Text(b.SQL("SELECT status || coalesce(notes, '') FROM {itdr_findings} WHERE finding_key = 'theirs'")); x != "OPEN" {
		t.Errorf("another company's row was changed: %s", x)
	}
}
