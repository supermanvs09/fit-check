package setup_test

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/setup"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/testkit"
	"github.com/deepalgorithms/nhi/internal/worker"
)

// A schema that a discovery service and the NHI monitor fill already: the
// workspace on top of it shows their rows, scores them, and never reads the
// platform a second time.
func TestOnTopOfExistingData(t *testing.T) {
	k := testkit.New(t)
	raw, err := os.ReadFile("../store/testdata/draft.sql")
	if err != nil {
		t.Fatal(err)
	}
	name := "td_" + strings.ToLower(ids.New("x")[2:14])
	s, err := store.NewSchema(name)
	if err != nil {
		t.Fatal(err)
	}
	k.Exec("CREATE SCHEMA " + name)
	defer k.Exec("DROP SCHEMA " + name + " CASCADE")
	k.Exec(strings.ReplaceAll(string(raw), "acme_app", name))
	if err := demo.MonitorTables(t.Context(), k.DB, s); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		"INSERT INTO {platform_connection} (id, tenant_id, platform, scope_type, scope_id, display_name, endpoint_url, credential_ref, capabilities) VALUES ('pc-1','t0001','entra','tenant','t0001','Our tenant','https://graph.microsoft.com','vault:x','{}')",
		"INSERT INTO {sync_run} (id, connection_id, run_type, object_classes, started_at, finished_at, status) VALUES ('r','pc-1','full',ARRAY['principal'],now()-interval '3 days',now()-interval '3 days','complete')",
		`INSERT INTO {principal} (id, tenant_id, connection_id, platform, native_id, resource_path, principal_type, identity_class, class_confidence, class_method, nhi_subtype, display_name, directory_source, first_seen, last_seen, last_active_at, last_sync_run_id, content_hash, raw_payload) VALUES
			('app','t0001','pc-1','entra','o1','/o1','service_principal','non_human',1,'monitor','service_principal','billing-bot','entra',now()-interval '200 days',now(),now()-interval '1 day','r','x','{}'),
			('ana','t0001','pc-1','entra','o2','/o2','user','human',1,'monitor','user','ana@acme.example','entra',now()-interval '200 days',now(),now(),'r','x','{}')`,
		"INSERT INTO {rules} (rule_id, title, identity_class, kind, default_severity) VALUES ('HI-1','First use of an application','human','baseline','low'), ('NHI-1','Permission granted to an app','non_human','rule','high')",
		"INSERT INTO {alerts} (alert_id, connection_id, rule_id, principal_id, identity_class, severity, mode, title, first_seen, last_seen, evidence) VALUES ('NHI-1-a','pc-1','NHI-1','app','non_human','high','live','A permission was granted',now(),now(),NULL), ('HI-1-a','pc-1','HI-1','ana','human','low','live','ana opened Miro',now(),now(),'{\"kind\":\"baseline\",\"score\":0.4,\"value\":\"Miro\",\"normal\":[{\"value\":\"Microsoft Teams\",\"days\":1}]}')",
		"INSERT INTO {events} (event_id, connection_id, time, log_type, category, principal_id, actor_name, action, outcome) VALUES ('e1','pc-1',now(),'signin_user','authentication','ana','ana@acme.example','sign_in','success')",
		"INSERT INTO {baselines} (principal_id, connection_id, identity_class, state, last_scored_at) VALUES ('ana','pc-1','human','shadow',now())",
		"INSERT INTO {monitor_state} VALUES ('pc-1', now())",
	} {
		k.Exec(s.SQL(q))
	}
	ten, err := setup.Tenant(t.Context(), k.DB, "acme", "Acme", name, store.TenantSettings{})
	if err != nil {
		t.Fatal(err)
	}
	if ten.ID != "t0001" {
		t.Fatalf("the workspace has the id %s and would see nothing", ten.ID)
	}
	if err := worker.New(k.Cfg, k.DB).Round(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {sync_run}")); n != 1 {
		t.Errorf("%d syncs of a connection that somebody else reads", n-1)
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {ispm_subject_posture} WHERE subject_id = 'app' AND subject_type = 'service_principal'")); n != 1 {
		t.Error("the app was not scored")
	}
	k.User(ten, "ana@acme.example", "admin")
	tok := k.Login("acme", "ana@acme.example")
	for _, p := range []string{"/home", "/identities", "/alerts", "/alerts/NHI-1-a", "/anomalies", "/anomalies/identities", "/behaviour", "/behaviour/ana", "/activity", "/activity/summary", "/monitor", "/records/app", "/posture/overview", "/posture/subjects", "/connections"} {
		if a := k.Call(tok, "GET", p, nil); a.Status != 200 || strings.Contains(string(a.Raw), `"total_count":0`) {
			t.Errorf("%s: %d %.300s", p, a.Status, a.Raw)
		}
	}
	if a := k.Call(tok, "POST", "/connections/pc-1/sync", nil); a.Status != 409 || a.Error != "READ_ELSEWHERE" {
		t.Errorf("sync: %d %s", a.Status, a.Raw)
	}
	var out bytes.Buffer
	if err := setup.Check(t.Context(), k.DB, ten, &out); err != nil {
		t.Fatal(err)
	}
	if x := out.String(); strings.Contains(x, "ERROR") || strings.Contains(x, "MISSING") || !strings.Contains(x, "credentials (from discovery)") {
		t.Errorf("check:\n%s", x)
	}
	t.Log(out.String())
}
