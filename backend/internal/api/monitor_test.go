package api_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/monitor"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

func num(v any) int { f, _ := v.(float64); return int(f) }

// Everything the pages show from the tables of the NHI monitor, and that
// nothing is ever written to them.
func TestMonitor(t *testing.T) {
	k := testkit.New(t)
	acme, birch := k.Tenant("acme"), k.Tenant("birch")
	k.User(acme, "ana@acme.example", "analyst")
	k.User(birch, "bo@birch.example", "analyst")
	ana, bo := k.Login("acme", "ana@acme.example"), k.Login("birch", "bo@birch.example")

	// before the monitor works here
	if a := k.Call(ana, "GET", "/monitor", nil); a.Status != 200 || len(a.Data["connections"].([]any)) != 0 {
		t.Fatalf("without a monitor: %d %s", a.Status, a.Raw)
	}
	con, err := demo.Directory(t.Context(), k.DB, acme, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	s := acme.Schema
	print := func() string {
		out := ""
		for _, x := range []string{"events", "rules", "alerts", "alert_events", "baselines", "baseline_values", "baseline_decisions", "monitor_state"} {
			out += k.Text(s.SQL("SELECT count(*) || '-' || coalesce(sum(hashtextextended(x::text, 0)::numeric), 0) || ' ' FROM {" + x + "} x"))
		}
		return out
	}
	before := print()

	// freshness and sign-ins per day
	a := k.Call(ana, "GET", "/monitor?days=30", nil)
	c := a.Data["connections"].([]any)[0].(map[string]any)
	if c["running"] != true || c["id"] != con {
		t.Errorf("connection: %v", c)
	}
	in := 0
	for _, d := range a.Data["days"].([]any) {
		d := d.(map[string]any)
		in += num(d["apps"]) + num(d["apps_failed"]) + num(d["users"]) + num(d["users_failed"])
	}
	want := k.Int(s.SQL("SELECT count(*) FROM {events} WHERE category = 'authentication' AND (time AT TIME ZONE 'UTC')::date > (now() AT TIME ZONE 'UTC')::date - 30"))
	if in != want || want < 1000 {
		t.Errorf("sign-ins of 30 days: %d, stored %d", in, want)
	}

	// alerts: live ones, and those on trial only when asked for
	live := k.Int(s.SQL("SELECT count(*) FROM {alerts} WHERE mode = 'live'"))
	trial := k.Int(s.SQL("SELECT count(*) FROM {alerts} WHERE mode = 'shadow'"))
	total := func(path string) int {
		t.Helper()
		a := k.Call(ana, "GET", path, nil)
		if a.Status != 200 {
			t.Fatalf("%s: %d %s", path, a.Status, a.Raw)
		}
		return num(a.Data["pagination"].(map[string]any)["total_count"])
	}
	for path, n := range map[string]int{
		"/alerts?kind=anomaly,activity": live, "/alerts?mode=trial": trial, "/anomalies?mode=trial": trial,
		"/alerts?about=user&kind=anomaly,activity":         k.Int(s.SQL("SELECT count(*) FROM {alerts} WHERE mode = 'live' AND identity_class = 'human' AND principal_id IS NOT NULL")),
		"/alerts?about=app&kind=anomaly,activity":          k.Int(s.SQL("SELECT count(*) FROM {alerts} WHERE mode = 'live' AND identity_class = 'non_human' AND principal_id IS NOT NULL")),
		"/alerts?rule_id=HI-031":                           3,
		"/anomalies":                                       k.Int(s.SQL("SELECT count(*) FROM {alerts} a JOIN {rules} r USING (rule_id) WHERE a.mode = 'live' AND r.kind = 'baseline'")),
		"/anomalies/identities":                            k.Int(s.SQL("SELECT count(DISTINCT principal_id) FROM {alerts} a JOIN {rules} r USING (rule_id) WHERE a.mode = 'live' AND r.kind = 'baseline'")),
		"/anomalies/identities?about=user":                 k.Int(s.SQL("SELECT count(DISTINCT principal_id) FROM {alerts} a JOIN {rules} r USING (rule_id) WHERE a.mode = 'live' AND r.kind = 'baseline' AND a.identity_class = 'human'")),
		"/behaviour":                                       k.Int(s.SQL("SELECT count(*) FROM {baselines}")),
		"/behaviour?status=trial&about=app":                1,
		"/activity?service=Directory%20changes&window=60d": k.Int(s.SQL("SELECT count(*) FROM {events} WHERE category = 'change'")),
		"/activity?ip=139.180.21.0/24&window=30d":          2,
	} {
		if got := total(path); got != n {
			t.Errorf("%s: %d, want %d", path, got, n)
		}
	}

	// what is new stands beside what is usual
	kinds := map[string]map[string]any{}
	for _, r := range rows(k.Call(ana, "GET", "/anomalies?page_size=100", nil)) {
		r := r.(map[string]any)
		kinds[r["kind"].(string)] = r
	}
	for kind, signal := range map[string]string{"new_app": "app", "new_country": "country", "new_device": "device_os", "new_network": "asn", "new_resource": "resource"} {
		if x := kinds[kind]; x == nil || x["signal"] != signal || len(x["usual"].([]any)) == 0 {
			t.Errorf("%s: %v", kind, x)
		}
	}
	if x := kinds["new_network"]; x != nil && (x["observed"] != "M247 Europe" || x["usual"].([]any)[0].(map[string]any)["name"] != "GitHub") {
		t.Errorf("networks have no names: %v %v", x["observed"], x["usual"])
	}
	if x := kinds["unusual_hour"]; x == nil || len(x["by_hour"].([]any)) != 24 {
		t.Errorf("hours: %v", x)
	}

	// one alert with the events behind it
	id := k.Text(s.SQL("SELECT alert_id FROM {alerts} WHERE rule_id = 'HI-022'"))
	a = k.Call(ana, "GET", "/alerts/"+id, nil)
	if a.Status != 200 || len(a.Data["events"].([]any)) != 3 || a.Data["rule_about"] == nil || a.Data["evidence"] == nil {
		t.Errorf("alert: %d %s", a.Status, a.Raw)
	}
	if a := k.Call(bo, "GET", "/alerts/"+id, nil); a.Status != 404 {
		t.Errorf("another company reads the alert: %d", a.Status)
	}
	if a := k.Call(bo, "POST", "/alerts/actions", m{"ids": []string{id}, "action": "close"}); a.Status != 200 || num(a.Data["changed"]) != 0 {
		t.Errorf("another company closes the alert: %d %s", a.Status, a.Raw)
	}

	// one identity
	pid := k.Text(s.SQL("SELECT principal_id FROM {alerts} WHERE rule_id = 'NHI-021'"))
	a = k.Call(ana, "GET", "/behaviour/"+pid, nil)
	if a.Status != 200 || a.Data["source"] != "monitor" || a.Data["status"] != "ready" || len(a.Data["signals"].([]any)) < 4 || len(a.Data["hours"].([]any)) != 168 || len(a.Data["countries"].([]any)) != 1 {
		t.Errorf("behaviour: %d %.600s", a.Status, a.Raw)
	}
	if a := k.Call(ana, "GET", "/records/"+pid, nil); a.Status != 200 || len(a.Data["alerts"].([]any)) == 0 || a.Data["behaviour"] == nil {
		t.Errorf("record: %d %.400s", a.Status, a.Raw)
	}

	// decisions lie over the alert
	odd := k.Text(s.SQL("SELECT alert_id FROM {alerts} WHERE rule_id = 'HI-032'"))
	status := func(id string) string {
		a := k.Call(ana, "GET", "/alerts/"+id, nil)
		return fmt.Sprint(a.Data["status"], " ", a.Data["assigned_to"], " ", a.Data["closed_by"], " ", a.Data["note"])
	}
	for _, x := range []struct{ path, action, id, want string }{
		{"/anomalies/actions", "suspicious", odd, "open <nil> <nil> why"},
		{"/anomalies/actions", "expected", odd, "closed <nil> ana@acme.example why"},
		{"/anomalies/actions", "new", odd, "open <nil> <nil> why"},
		{"/alerts/actions", "acknowledge", id, "acknowledged ana@acme.example <nil> why"},
		{"/alerts/actions", "close", id, "closed ana@acme.example ana@acme.example why"},
		{"/alerts/actions", "reopen", id, "open ana@acme.example <nil> why"},
	} {
		if a := k.Call(ana, "POST", x.path, m{"ids": []string{x.id}, "action": x.action, "note": "why"}); a.Status != 200 || num(a.Data["changed"]) != 1 {
			t.Errorf("%s: %d %s", x.action, a.Status, a.Raw)
		}
		if got := status(x.id); got != x.want {
			t.Errorf("after %s: %q, want %q", x.action, got, x.want)
		}
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {alert_decision}")); n != 2 {
		t.Errorf("decisions: %d", n)
	}
	if a := k.Call(ana, "GET", "/home", nil); a.Status != 200 || num(a.Data["waiting"].(map[string]any)["alerts"]) < live {
		t.Errorf("home: %d %.300s", a.Status, a.Raw)
	}
	if print() != before {
		t.Error("something was written to the tables of the monitor")
	}

	// a day is counted again when more of it arrives, and never twice
	all := s.SQL("SELECT coalesce(sum(total), 0) FROM {activity_daily} WHERE kind = 'all'")
	n := k.Int(all)
	if n != k.Int(s.SQL("SELECT count(*) FROM {events}")) {
		t.Errorf("counted %d", n)
	}
	k.Exec(s.SQL("INSERT INTO {events} (event_id, connection_id, time, ingested_at, log_type, category, action, outcome, actor_name, ip) VALUES ('late', $1, now() - interval '3 days', now() + interval '1 minute', 'signin_user', 'authentication', 'sign_in', 'success', 'somebody', 'not an address')"), con)
	for range 2 {
		if _, err := monitor.Count(t.Context(), k.DB, acme); err != nil {
			t.Fatal(err)
		}
	}
	if got := k.Int(all); got != n+1 {
		t.Errorf("after one more event: %d, want %d", got, n+1)
	}
}
