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
	// the threat detection has no tables here, and that is said for its four parts, for
	// Threat investigation, whose tables the assessment service makes, and for nothing else
	x := out.String()
	_, last, _ := strings.Cut(x, "Incident management\n")
	if strings.Contains(x, "ERROR") || strings.Count(x, "MISSING") != 5 || strings.Count(last, "MISSING") != 5 || !strings.Contains(x, "credentials (from discovery)") {
		t.Errorf("check:\n%s", x)
	}
	t.Log(out.String())
}

// The schema as it really is: discovery, monitor and the company's own posture
// scanner fill it. Nothing of theirs may be changed, and all of it is shown.
func TestOnTopOfTheRealSchema(t *testing.T) {
	k := testkit.New(t)
	raw, err := os.ReadFile("../store/testdata/company.sql")
	if err != nil {
		t.Fatal(err)
	}
	name := "tr_" + strings.ToLower(ids.New("x")[2:14])
	s, err := store.NewSchema(name)
	if err != nil {
		t.Fatal(err)
	}
	k.Exec("CREATE SCHEMA " + name)
	defer k.Exec("DROP SCHEMA " + name + " CASCADE")
	k.Exec(strings.ReplaceAll(string(raw), "acme_app", name))
	shape := func() string {
		var v string
		if err := k.DB.Pool.QueryRow(t.Context(), `SELECT string_agg(c.table_name || '.' || c.column_name || ' ' || c.data_type || c.is_nullable, ',' ORDER BY c.table_name, c.column_name) FROM information_schema.columns c WHERE table_schema = $1 AND (table_name LIKE 'ispm%' OR table_name LIKE 'remediation%' OR table_name LIKE 'itdr%' OR table_name = ANY($2))`, name, append([]string{"baseline_decisions"}, store.MonitorTables...)).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	before := shape()
	const scan, one, two, three = "7e57ab1e-0000-4000-8000-000000000001", "7e57ab1e-0000-4000-8000-0000000000f1", "7e57ab1e-0000-4000-8000-0000000000f2", "7e57ab1e-0000-4000-8000-0000000000f3"
	for _, q := range []string{
		"INSERT INTO {platform_connection} (id, tenant_id, platform, display_name, external_account_id) VALUES ('pc-e','t0001','entra','Our tenant','t-1'), ('pc-a','t0001','aws','prod-payments','123456789012')",
		"INSERT INTO {sync_run} (id, connection_id, run_type, object_classes, started_at, finished_at, status) VALUES ('r','pc-e','full',ARRAY['principal'],now()-interval '1 hour',now()-interval '1 hour','complete'), ('r2','pc-a','full',ARRAY['principal'],now()-interval '1 hour',now()-interval '1 hour','complete')",
		`INSERT INTO {principal} (id, tenant_id, connection_id, platform, native_id, resource_path, principal_type, identity_class, class_confidence, class_method, nhi_subtype, display_name, directory_source, first_seen, last_seen, last_active_at, last_sync_run_id, content_hash, raw_payload) VALUES
			('app','t0001','pc-e','entra','o1','/o1','service_principal','non_human',1,'monitor','service_principal','billing-bot','entra',now()-interval '200 days',now(),now()-interval '1 day','r','x','{}'),
			('ana','t0001','pc-e','entra','o2','/o2','user','human',1,'monitor','user','ana@acme.example','entra',now()-interval '200 days',now(),now(),'r','x','{}'),
			('rol','t0001','pc-a','aws','arn:aws:iam::123456789012:role/deploy','/','aws_iam_role','non_human',1,'rule','role','deploy','aws_iam',now()-interval '200 days',now(),now(),'r2','x','{}')`,
		"INSERT INTO {credential} (id, tenant_id, principal_id, credential_type, native_id, secret_store) VALUES ('key','t0001','rol','aws_access_key','AKIA','aws')",
		"INSERT INTO {entitlement} (id, tenant_id, principal_id, source_type, source_ref, effect, actions, target_resources, is_admin_grant) VALUES ('ent','t0001','rol','aws_managed_policy','AdministratorAccess','allow','{*}','{*}',true)",
		"INSERT INTO {rules} (rule_id, source, title, identity_class, kind, default_severity) VALUES ('HI-1','monitor','First use of an application','human','baseline','low')",
		"INSERT INTO {alerts} (alert_id, tenant_id, connection_id, rule_id, principal_id, identity_class, severity, mode, title, first_seen, last_seen, evidence) VALUES ('HI-1-a','t0001','pc-e','HI-1','ana','human','low','live','ana opened Miro',now(),now(),'{\"kind\":\"baseline\",\"score\":0.4,\"value\":\"Miro\"}')",
		"INSERT INTO {events} (event_id, native_event_id, tenant_id, identity_class, connection_id, time, log_type, category, principal_id, actor_name, action, outcome) VALUES ('e1','n1','t0001','human','pc-e',now(),'signin_user','authentication','ana','ana@acme.example','sign_in','success')",
		"INSERT INTO {baselines} (principal_id, tenant_id, connection_id, identity_class, model, state, last_scored_at) VALUES ('ana','t0001','pc-e','human','v1','shadow',now())",
		"INSERT INTO {monitor_state} (connection_id, identity_class, tenant_id) VALUES ('pc-e','human','t0001'), ('pc-e','non_human','t0001')",

		"INSERT INTO {ispm_pillars} (pillar_code, pillar_name) VALUES ('LEAST_PRIVILEGE','Least privilege')",
		"INSERT INTO {ispm_categories} (category_code, category_name, weight, enabled, pillar_code) VALUES ('excessive_permissions','Excessive permissions',1,true,'LEAST_PRIVILEGE'), ('credential_hygiene','Credential hygiene',1,true,'LEAST_PRIVILEGE')",
		"INSERT INTO {ispm_rule_weights} (rule_id, rule_name, category_code, rule_weight, severity, enabled, penalty_points, platforms) VALUES ('IAM-01','Role has administrator rights','excessive_permissions',1,'CRITICAL',true,40,ARRAY['aws']), ('IAM-06','Old key','credential_hygiene',1,'HIGH',true,20,ARRAY['aws'])",
		"INSERT INTO {ispm_scan_history} (scan_id, tenant_id, started_at, completed_at, status) VALUES ('" + scan + "','t0001',now()-interval '1 hour',now()-interval '1 hour','COMPLETED')",
		`INSERT INTO {ispm_nhi_findings} (finding_id, tenant_id, connection_id, rule_id, rule_name, rule_category, severity, subject_id, subject_name, principal_type, title, status, finding_key, platform, subject_type, risk_score) VALUES
			('` + one + `','t0001','123456789012','IAM-01','Role has administrator rights','excessive_permissions','CRITICAL','rol','deploy','aws_iam_role','deploy has administrator rights','OPEN','k1','aws','role',90),
			('` + two + `','t0001','123456789012','IAM-06','Old key','credential_hygiene','HIGH','key','AKIA','aws_access_key','A key is too old','ACCEPTED','k2','aws','access_key',50),
			('` + three + `','t0001','pc-gone','IAM-06','Old key','credential_hygiene','HIGH','other','other','aws_access_key','Of an unknown account','OPEN','k3','aws','access_key',50)`,
		"INSERT INTO {ispm_finding_history} (id, finding_id, action, old_value, new_value) VALUES (gen_random_uuid(),'" + two + "','ACCEPTED','OPEN','ACCEPTED')",
		"INSERT INTO {ispm_subject_checks} (tenant_id, subject_id, rule_id, connection_id, status, severity, category_code, penalty_points, points_lost, finding_id, subject_type) VALUES ('t0001','rol','IAM-01','123456789012','FAIL','CRITICAL','excessive_permissions',40,40,'" + one + "','role'), ('t0001','rol','IAM-06','123456789012','PASS','HIGH','credential_hygiene',20,0,NULL,'role'), ('t0001','key','IAM-06','123456789012','FAIL','HIGH','credential_hygiene',20,0,'" + two + "','access_key')",
		"INSERT INTO {ispm_subject_posture} (tenant_id, subject_id, display_name, principal_type, connection_id, score, band, grade, points_lost, checks_evaluated, checks_failed, failed_critical, subject_type, drop_reasons) VALUES ('t0001','rol','deploy','aws_iam_role','123456789012',60,'POOR','D',40,2,1,1,'role',ARRAY['lost']), ('t0001','key','AKIA','aws_access_key','123456789012',100,'HEALTHY','A',0,1,0,0,'access_key',NULL), ('t0001','other','other','aws_access_key','pc-gone',10,'CRITICAL','F',0,1,0,0,'access_key',NULL)",
		"INSERT INTO {ispm_subject_posture_daily} (tenant_id, subject_id, snapshot_date, score, band, subject_type) VALUES ('t0001','rol',current_date-7,85,'FAIR','role')",
		"INSERT INTO {ispm_nhi_dashboard_cache} (tenant_id, snapshot_date, fleet_score, subjects_scored) VALUES ('t0001',current_date-7,90,2)",
		"INSERT INTO {ispm_posture_snapshots} (tenant_id, captured_at, scan_id, fleet_score, subjects_scored) VALUES ('t0001',now()-interval '7 days','" + scan + "',90,2)",
		"INSERT INTO {itdr_correlated_incidents} (incident_id, tenant_id, title, priority, critical_activity_count, entities) VALUES ('I1','t0001','Tickets of the directory stolen','P1',1,'[]'), ('I2','t0001','Many pushes','P3',0,'[]')",
		"INSERT INTO {itdr_alerts} (alert_id, tenant_id, session_id, rule_id, rule_name, category_id, severity, mitre_id, actor_name, entities, incident_id, is_step, key_stolen_by, key_stolen_at, key_theft_ip) VALUES ('A1','t0001','S','AD-1','Kerberoasting','credential_attacks','HIGH','T1558.003,T1110','svc-sql','[{\"type\":\"source_ip\",\"value\":\"10.0.0.9\"}]','I1',false,'eve','2026-12-01 10:00+00','10.0.0.7'), ('A2','t0001','S','okta_push_01','Many pushes','okta','MEDIUM','T1621','ana@acme.example','[]','I1',false,NULL,NULL,NULL), ('A3','t0001','S','AD-9','File opened','x','LOW',NULL,'svc-sql','[]','I1',true,NULL,NULL,NULL)",
		"INSERT INTO {itdr_incident_mitigations} (incident_id, technique_id, technique_key, action, label, mode, targets, status, result) VALUES ('I1',7,'k','DISABLE_ACCOUNT','Disable the account','AUTO','[{\"type\":\"account\",\"value\":\"svc-sql\"}]','EXECUTED','{\"ok\":true}'), ('I1',8,'k2','RESET','Reset the password','MANUAL','[\"svc-sql\",\"svc-web\"]','PENDING',NULL)",
		"INSERT INTO {itdr_incident_activity} (incident_id, kind, title, actor) VALUES ('I1','NOTIFICATION','Critical alert raised','engine')",
		"INSERT INTO {itdr_incident_relations} (relation_id, tenant_id, incident_a, incident_b, shared_key) VALUES ('R1','t0001','I1','I2','ip:10.0.0.9')",
		"INSERT INTO " + name + ".remediation_plans (plan_id, tenant_id, platform, connection_id, action_type, target_type, target_native_id, risk_level, mode, status, created_by) VALUES (gen_random_uuid(),gen_random_uuid(),'aws','123456789012','scope_policy','role','arn:x','HIGH','ONE_CLICK','DRY_RUN','policy')",
		"INSERT INTO {ispm_subject_links} (tenant_id, connection_id, from_type, from_id, relation, to_type, to_id) VALUES ('t0001','123456789012','role','rol','owns_credential','access_key','key')",
	} {
		k.Exec(s.SQL(q))
	}
	ten, err := setup.Tenant(t.Context(), k.DB, "real", "Real", name, store.TenantSettings{})
	if err != nil {
		t.Fatal(err)
	}
	if after := shape(); after != before {
		t.Error("the tables of the monitor or the scanner were changed")
	}
	w := worker.New(k.Cfg, k.DB)
	if err := w.Round(t.Context()); err != nil {
		t.Fatal(err)
	}
	for what, q := range map[string]string{
		"the role has the score of the scanner":      "SELECT count(*) FROM {ispm_subject_posture} WHERE subject_id = 'rol' AND score = 60 AND band = 'poor' AND score_change_7d = -25 AND pillar_scores->'access'->>'score' = '0.0'",
		"the app is scored here":                     "SELECT count(*) FROM {ispm_subject_posture} WHERE subject_id = 'app' AND platform = 'entra'",
		"the finding is open":                        "SELECT count(*) FROM {ispm_nhi_findings} WHERE finding_id = '" + one + "' AND status = 'open' AND severity = 'critical' AND rule_category = 'broad_rights'",
		"the decision of before is kept":             "SELECT count(*) FROM {ispm_nhi_findings} WHERE finding_id = '" + two + "' AND status = 'accepted'",
		"no second finding about the same role":      "SELECT count(*) FROM {ispm_nhi_findings} WHERE subject_id = 'rol'",
		"its past is there":                          "SELECT count(*) FROM {ispm_nhi_dashboard_cache} WHERE platform = 'all' AND snapshot_date = current_date - 7 AND fleet_score = 90",
		"who uses what":                              "SELECT count(*) FROM {ispm_subject_links} WHERE from_id = 'rol'",
		"the name of the account":                    "SELECT count(*) FROM {platform_connection} WHERE scope_id = '123456789012'",
		"the key belongs to an account":              "SELECT count(*) FROM {credential} WHERE connection_id = 'pc-a' AND platform = 'aws'",
		"the monitor's sign-in is counted only once": "SELECT total FROM {activity_daily} WHERE kind = 'all'",
	} {
		if n := k.Int(s.SQL(q)); n != 1 {
			t.Errorf("%s: %d", what, n)
		}
	}
	k.User(ten, "ana@acme.example", "admin")
	tok := k.Login("real", "ana@acme.example")
	for _, p := range []string{"/home", "/identities", "/credentials", "/alerts", "/anomalies/identities", "/behaviour", "/behaviour/ana", "/activity", "/activity/summary", "/monitor", "/records/rol", "/records/app", "/posture/overview", "/posture/subjects", "/posture/checks", "/posture/checks/IAM-01", "/connections", "/connections/pc-a",
		"/posture/findings", "/posture/findings/" + one, "/posture/scans", "/search?q=deploy", "/records/rol/links", "/trusted", "/users", "/graph?focus=rol&depth=2", "/graph", "/trends", "/filters", "/dashboard/overview", "/roles", "/groups", "/resources", "/changes", "/plans", "/assessment/cases", "/reports", "/settings", "/exposure", "/repositories", "/connections/pc-a/fixes", "/incidents", "/incidents/I1", "/incidents/rules", "/incidents/accounts", "/incidents/critical"} {
		if a := k.Call(tok, "GET", p, nil); a.Status != 200 {
			t.Errorf("%s: %d %.300s", p, a.Status, a.Raw)
		}
	}
	if a := k.Call(tok, "GET", "/connections/pc-a", nil); strings.Contains(string(a.Raw), `"last_full_sync":null`) || !strings.Contains(string(a.Raw), `"read_elsewhere":true`) {
		t.Errorf("a connection that discovery read: %.900s", a.Raw)
	}
	for _, m := range []string{"DELETE", "PATCH"} {
		if a := k.Call(tok, m, "/connections/pc-a", map[string]any{"paused": true}); a.Status != 409 {
			t.Errorf("%s of a connection of the discovery service: %d", m, a.Status)
		}
	}
	// a fix of this service, next to those of the company's remediator
	if a := k.Call(tok, "POST", "/plans", map[string]any{"finding_ids": []string{one}, "title": "Take the rights away", "reason": "too many"}); a.Status != 201 && a.Status != 200 {
		t.Errorf("a new fix: %d %s", a.Status, a.Raw)
	}
	if n := k.Int("SELECT count(*) FROM " + name + ".remediation_plans"); n != 1 {
		t.Errorf("the table of the company's remediator holds %d plans", n)
	}
	if a := k.Call(tok, "POST", "/posture/findings/actions", map[string]any{"ids": []string{one}, "action": "accept", "reason": "break glass role"}); a.Status != 200 {
		t.Errorf("accept: %d %s", a.Status, a.Raw)
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {scanner_ispm_nhi_findings} f JOIN {scanner_ispm_finding_history} h USING (finding_id) WHERE f.finding_id = '" + one + "' AND f.status = 'ACCEPTED' AND f.accepted_reason = 'break glass role' AND h.new_value = 'ACCEPTED' AND h.actor = 'ana@acme.example'")); n != 1 {
		t.Error("the scanner was not told about the decision")
	}
	// incidents in the columns the detection engine really has
	one1 := k.Call(tok, "GET", "/incidents/I1", nil)
	for _, want := range []string{`"mitre_id":"T1558.003"`, `"platform":"okta"`, `With a key that eve took from 10.0.0.7 on 1 Dec 2026 10:00 UTC`, `"name":"Disable the account"`, `svc-sql, svc-web`, `"text":"Critical alert raised"`, `ip:10.0.0.9`} {
		if !strings.Contains(string(one1.Raw), want) {
			t.Errorf("the incident does not say %s: %d %s", want, one1.Status, one1.Raw)
		}
	}
	if strings.Contains(string(one1.Raw), `{\"ok\"`) {
		t.Error("the raw result of a mitigation is shown")
	}
	// a second scan that finds the role in order
	k.Exec(s.SQL("UPDATE {scanner_ispm_nhi_findings} SET status = 'RESOLVED', resolved_at = now() WHERE finding_id = '" + one + "'"))
	k.Exec(s.SQL("INSERT INTO {scanner_ispm_scan_history} (scan_id, tenant_id, started_at, completed_at, status) VALUES (gen_random_uuid(),'t0001',now(),now(),'COMPLETED')"))
	if err := w.Round(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {ispm_nhi_findings} WHERE finding_id = '" + one + "' AND status = 'resolved'")); n != 1 {
		t.Error("the second scan was not taken over")
	}
	var out bytes.Buffer
	if err := setup.Check(t.Context(), k.DB, ten, &out); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out.String(), "ERROR") {
		t.Error(out.String())
	}
}
