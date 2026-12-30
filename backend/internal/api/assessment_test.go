package api_test

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/api"
	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

const theCase = "/assessment/cases/c0000000aa"

// service stands in for the assessment service.
type service struct {
	*httptest.Server
	mu       sync.Mutex
	calls    []string // method, address and body
	onDelete func(http.ResponseWriter)
	answer   func(http.ResponseWriter, *http.Request) bool // instead of the usual answer
}

func (s *service) last() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.calls) == 0 {
		return ""
	}
	return s.calls[len(s.calls)-1]
}

func fakeService(t *testing.T) *service {
	s := &service{}
	s.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		s.mu.Lock()
		s.calls = append(s.calls, r.Method+" "+r.URL.RequestURI()+" "+string(b))
		answer, onDelete := s.answer, s.onDelete
		s.mu.Unlock()
		if answer != nil && answer(w, r) {
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == "DELETE" && onDelete != nil:
			onDelete(w)
		case r.URL.Path == "/api/cases":
			_, _ = io.WriteString(w, `{"id":"c0000000new","name":"x"}`)
		case strings.HasSuffix(r.URL.Path, "/export/case.xlsx"):
			w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
			_, _ = io.WriteString(w, "PK-xlsx")
		case strings.HasSuffix(r.URL.Path, "/admins") && r.Method == "GET":
			_, _ = io.WriteString(w, `{"admins":["root",""]}`)
		default:
			_, _ = io.WriteString(w, `{"ok":true}`)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

// asOrdinaryLogin serves the API with a database login that the row security
// applies to, like in a real installation. The login of the tests is above it.
func asOrdinaryLogin(k *testkit.Kit, service string, tenants ...*store.Tenant) {
	k.T.Helper()
	role := strings.ToLower(k.Cfg.RegistrySchema) + "_app"
	k.Exec("CREATE ROLE " + role + " NOLOGIN NOBYPASSRLS")
	k.T.Cleanup(func() {
		if _, err := k.DB.Pool.Exec(context.Background(), "DROP OWNED BY "+role+"; DROP ROLE "+role); err != nil {
			k.T.Error(err)
		}
	})
	schemas := []string{k.Cfg.RegistrySchema}
	for _, t := range tenants {
		schemas = append(schemas, t.Schema.String())
	}
	for _, s := range schemas {
		k.Exec("GRANT USAGE ON SCHEMA " + s + " TO " + role)
		k.Exec("GRANT ALL ON ALL TABLES IN SCHEMA " + s + " TO " + role)
		k.Exec("GRANT ALL ON ALL SEQUENCES IN SCHEMA " + s + " TO " + role)
	}
	cfg := *k.Cfg
	cfg.AssessmentURL = service
	u, err := url.Parse(cfg.DatabaseURL)
	if err != nil {
		k.T.Fatal(err)
	}
	q := u.Query()
	q.Set("role", role)
	u.RawQuery = q.Encode()
	cfg.DatabaseURL = u.String()
	db, err := store.Open(k.T.Context(), &cfg)
	if err != nil {
		k.T.Fatal(err)
	}
	k.T.Cleanup(db.Pool.Close)
	auth, err := authn.New(&cfg, db)
	if err != nil {
		k.T.Fatal(err)
	}
	k.H = api.New(&cfg, db, auth).Handler()
}

func pack(v any) []byte {
	var b bytes.Buffer
	z := zlib.NewWriter(&b)
	_ = json.NewEncoder(z).Encode(v)
	_ = z.Close()
	return b.Bytes()
}

func seedCases(k *testkit.Kit, t *store.Tenant, slug string) {
	k.T.Helper()
	if err := demo.CaseTables(k.T.Context(), k.DB, t.Schema); err != nil {
		k.T.Fatal(err)
	}
	do := func(q string, args ...any) { k.T.Helper(); k.Exec(t.Schema.SQL(q), args...) }
	if slug != "acme" {
		do("INSERT INTO {awsca_cases} (case_id, name, created) VALUES ('c0000000bb', 'case of birch', '2026-12-01T00:00:00Z')")
		do("INSERT INTO {awsca_events} (case_id, event_id, rowid, event_time, event_name, actor) VALUES ('c0000000bb', 'b1', 1, '2026-12-01T00:00:00Z', 'SecretOfBirch', 'b-user')")
		return
	}
	analysis, _ := json.Marshal(m{"ran_at": "2026-12-04T08:00:00Z", "verdict": "Compromised", "reasons": []string{"Data was read."}, "counts": m{"critical": 9}, "events_analyzed": 6, "rules": 120, "review_rev": 2,
		"story_impact":     m{"1": m{"level": "Severe", "items": []m{{"impact": "Data", "text": "One bucket was read"}}}},
		"story_assessment": m{"1": m{"verdict": "External compromise", "score": 97.5}}, "assessment_counts": m{"External compromise": 1}, "identity_risk": []m{{"identity": "111111111111:role/visitor", "total": 95}}})
	do("INSERT INTO {awsca_cases} (case_id, name, created, settings) VALUES ('c0000000aa', 'December', '2026-12-04T07:00:00Z', $1), ('c0000000ab', 'Empty', '2026-12-05T07:00:00Z', '{}')",
		m{"analysis": string(analysis), "review_rev": "2", "our_accounts": `[{"id":"111111111111","name":"Prod"}]`})
	do(`INSERT INTO {awsca_files} (case_id, id, parent_id, rel_path, size, sha256, kind, status, note, records, new_events, rejected, account, region) VALUES
		('c0000000aa', 1, NULL, 'logs.zip', 9000, 'aa', 'archive', 'parsed', NULL, NULL, 6, 0, NULL, NULL), ('c0000000aa', 2, 1, 'logs/1.json.gz', 4000, 'bb', 'cloudtrail_trail', 'parsed', NULL, 6, 6, 0, '111111111111', 'us-east-1'),
		('c0000000aa', 3, 1, 'logs/digest.json.gz', 900, 'cc', 'cloudtrail_digest', 'parsed', NULL, 0, 0, 0, '111111111111', 'us-east-1'), ('c0000000aa', 4, 1, 'logs/readme.txt', 10, 'dd', 'unknown', 'skipped', 'Not a log file', 0, 0, 0, NULL, NULL)`)
	do("INSERT INTO {awsca_digests} (case_id, file_id) VALUES ('c0000000aa', 3)")
	do("INSERT INTO {awsca_allowlist} (case_id, rule_id, actor, ip, note, created) VALUES ('c0000000aa', 'r-deny', '', '10.0.0.1', 'Scanner', '2026-12-04T09:00:00Z')")
	for i, e := range []struct {
		id, at, actor, name, src, ip, code, category, key, session string
		ro, sources                                                int
	}{
		{"e1", "2026-12-01T10:00:00Z", "user/ann", "ConsoleLogin", "signin", "192.0.2.1", "", "Management", "", "", 0, 1},
		{"e2", "2026-12-01T10:05:00Z", "user/ann", "CreateAccessKey", "iam", "192.0.2.1", "", "Management", "AKIA1", "", 0, 1},
		{"e3", "2026-12-01T10:06:00Z", "user/bo", "ListBuckets", "s3", "192.0.2.2", "AccessDenied", "Management", "", "", 1, 1},
		{"e4", "2026-12-03T09:00:00Z", "role/visitor", "GetObject", "s3", "192.0.2.66", "", "Data", "ASIA9", "sess1", 1, 3},
		{"e5", "2026-12-03T09:30:00Z", "role/visitor", "PutBucketPolicy", "s3", "192.0.2.66", "", "Management", "ASIA9", "sess1", 0, 1},
		{"e6", "2026-12-03T09:59:00Z", "user/ann", "DescribeInstances", "ec2", "192.0.2.1", "", "Management", "", "", 1, 1},
	} {
		var raw []byte
		if e.id != "e5" { // this one is put together from its columns
			raw = pack(m{"eventID": e.id, "eventName": e.name})
		}
		do(`INSERT INTO {awsca_events} (case_id, event_id, rowid, event_time, event_source, event_name, aws_region, source_ip, user_agent, error_code, read_only, event_category, recipient_account, ui_type, access_key_id, session_name, actor, partial, sources, file_id, raw)
			VALUES ('c0000000aa', $1, $2, $3, $4, $5, 'us-east-1', $6, 'aws-cli/2', nullif($7, ''), $8, $9, '111111111111', 'IAMUser', nullif($10, ''), nullif($11, ''), $12, 0, $13, 2, $14)`,
			e.id, i+1, e.at, e.src+".amazonaws.com", e.name, e.ip, e.code, e.ro, e.category, e.key, e.session, "111111111111:"+e.actor, e.sources, raw)
	}
	do(`INSERT INTO {awsca_findings} (case_id, id, rule_id, title, severity, sev, tactic, technique, actor, grp, first, last, count, confidence, attempted, summary, description, remediation, evidence, ips, keys, sessions, details, origin, story_id) VALUES
		('c0000000aa', 1, 'r-exfil', 'Bucket read', 'critical', 4, 'Exfiltration', 'T1530', '111111111111:role/visitor', 'bucket1', '2026-12-03T09:00:00Z', '2026-12-03T09:30:00Z', 2, 'Confirmed', 0, 's', 'd', 'End the sessions.', '["e4","e5"]', '["192.0.2.66"]', '["ASIA9"]', '["sess1"]', '{"n":1}', '111111111111:user/ann', 1),
		('c0000000aa', 2, 'r-key', 'Access key created', 'high', 3, 'Persistence', NULL, '111111111111:user/ann', 'AKIA1', '2026-12-01T10:05:00Z', '2026-12-01T10:05:00Z', 1, 'Probable', 0, 's', 'd', 'Ask.', '["e2"]', '[]', '[]', '[]', '{}', NULL, 1),
		('c0000000aa', 3, 'r-deny', 'Denied listing', 'low', 1, 'Discovery', NULL, '111111111111:user/bo', 'g', '2026-12-01T10:06:00Z', '2026-12-01T10:06:00Z', 1, 'Possible', 1, 's', 'd', 'None.', '["e3"]', '[]', '[]', '[]', '{}', NULL, NULL),
		('c0000000aa', 4, 'r-info', 'Sign-in', 'info', 0, 'Initial Access', NULL, '111111111111:user/ann', 'g4', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z', 1, 'Possible', 0, 's', 'd', 'None.', '["e1"]', '[]', '[]', '[]', '{}', NULL, NULL),
		('c0000000aa', 5, 'r-known', 'Known scanner', 'medium', 2, 'Discovery', NULL, '111111111111:user/bo', 'g5', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z', 1, 'Possible', 0, 's', 'd', 'None.', '[]', '[]', '[]', '[]', '{"review":{"note":"Scanner"}}', NULL, NULL)`)
	do("INSERT INTO {awsca_review} (case_id, fkey, status, note, updated) VALUES ('c0000000aa', 'r-deny|111111111111:user/bo|g', 'benign', 'Tests permissions', '2026-12-04T09:00:00Z')")
	do(`INSERT INTO {awsca_stories} (case_id, id, title, severity, label, tactics, origins, actors, ips, first, last, steps) VALUES ('c0000000aa', 1, 'Key theft', 'critical', 'Confirmed', '["Persistence"]', '[]', '["111111111111:user/ann"]', '["192.0.2.66"]', '2026-12-01T10:05:00Z', '2026-12-03T09:30:00Z', '[{"time":"2026-12-01T10:05:00Z","finding_id":2}]')`)
	do(`INSERT INTO {awsca_identities} (case_id, actor, kind, nature, ui_type, events, errors, ips, keys, sessions, services, findings, max_severity, origin) VALUES
		('c0000000aa', '111111111111:user/ann', 'IAM user', 'human', 'IAMUser', 3, 0, 1, 1, 0, 3, 1, 'high', NULL), ('c0000000aa', '111111111111:role/visitor', 'role session', 'non-human', 'AssumedRole', 2, 0, 1, 1, 1, 1, 1, 'critical', '111111111111:user/ann'),
		('c0000000aa', '111111111111:user/bo', 'IAM user', 'human', 'IAMUser', 1, 1, 1, 0, 0, 1, 0, NULL, NULL)`)
}

func TestInvestigationReads(t *testing.T) {
	k := testkit.New(t)
	a, tok := workspace(k, "acme")
	b, btok := workspace(k, "birch")
	c, ctok := workspace(k, "cedar")
	seedCases(k, a, "acme")
	seedCases(k, b, "birch")
	asOrdinaryLogin(k, "", a, b, c)
	if n := k.Int(a.Schema.SQL("SELECT count(*) FROM pg_policies WHERE schemaname = $1 AND tablename LIKE 'awsca_%'"), a.Schema.String()); n != 9 {
		t.Fatalf("%d policies", n)
	}
	get := func(path string) map[string]any {
		t.Helper()
		g := k.Call(tok["viewer"], "GET", path, nil)
		if g.Status != 200 {
			t.Fatalf("%s: %d %s", path, g.Status, g.Raw)
		}
		return g.Data
	}
	list := func(v any) []any { l, _ := v.([]any); return l }
	is := func(what string, got, want any) {
		t.Helper()
		g, _ := json.Marshal(got)
		w, _ := json.Marshal(want)
		if string(g) != string(w) {
			t.Errorf("%s: %s, want %s", what, g, w)
		}
	}

	// the list: only the caller's company, archives are not counted
	cases := list(get("/assessment/cases")["cases"])
	if len(cases) != 2 {
		t.Fatalf("%v", cases)
	}
	first := cases[1].(m)
	is("case", []any{first["id"], first["events"], first["files"], first["verdict"]}, []any{"c0000000aa", 6, 3, "Compromised"})
	is("without tables", k.Call(ctok["viewer"], "GET", "/assessment/cases", nil).Data, m{"cases": []any{}, "tables": false, "service": false, "review": false})
	for path, want := range map[string]int{"/assessment/cases/c0000000bb/summary": 404, "/assessment/cases/x'y/summary": 400, "/assessment/cases/*/events": 400, theCase + "/findings/99": 404, theCase + "/findings/x": 404, theCase + "/events/none": 404,
		theCase + "/events?range=2y": 400, theCase + "/events?from=yesterday": 400, theCase + "/events?file=x": 400, theCase + "/event-values?field=raw": 400} {
		if g := k.Call(tok["admin"], "GET", path, nil); g.Status != want {
			t.Errorf("%s: %d %s", path, g.Status, g.Raw)
		}
	}
	for _, p := range []string{"summary", "analysis", "findings", "findings/1", "identities", "events", "events/e1", "files", "settings"} {
		if g := k.Call(btok["admin"], "GET", theCase+"/"+p, nil); g.Status != 404 {
			t.Errorf("birch reads %s of acme: %d %s", p, g.Status, g.Raw)
		}
	}

	s := get(theCase + "/summary")
	is("summary", []any{s["events"], s["errors"], s["distinct_actors"], s["identities"], s["days_total"], s["digests"], s["gap_days"], s["pruned"]}, []any{6, 1, 3, 3, 3, 1, []string{"2026-12-02"}, false})
	is("account", list(s["accounts"])[0], m{"v": "111111111111", "n": 6, "name": "Prod"})
	is("top", list(s["top_actors"])[0], m{"v": "111111111111:user/ann", "n": 3})
	is("sources", s["by_source"], m{"trail": 6, "event_history": 1, "export": 0})

	an := get(theCase + "/analysis")
	is("analysis", []any{an["verdict"], an["stale"], an["review_pending"], an["cleared"], an["counts"]}, []any{"Compromised", false, false, 2, m{"critical": 1, "high": 1, "medium": 0, "low": 0, "info": 1}})
	st := list(an["stories"])[0].(m)
	is("story", []any{st["ips"], st["assessment"].(m)["verdict"], st["business_impact"].(m)["level"], len(list(st["steps"]))}, []any{[]string{"192.0.2.66"}, "External compromise", "Severe", 1})
	is("coverage", an["coverage"].(m)["level"], "partial")
	if g := k.Call(tok["viewer"], "GET", "/assessment/cases/c0000000ab/analysis", nil); g.Status != 200 || g.Data != nil {
		t.Errorf("no analysis yet: %d %s", g.Status, g.Raw)
	}

	for q, want := range map[string]string{"": "1,2,4", "min=low": "1,2", "min=critical": "1", "severity=high&min=critical": "2", "severity=medium": "", "status=cleared": "5,3", "status=all": "1,2,5,3,4", "q=access%20key": "2", "q=%25": "", "min=low&limit=1&offset=1": "2", "limit=5&offset=99999999999": ""} {
		d, got := get(theCase+"/findings?"+q), []string{}
		for _, f := range list(d["findings"]) {
			got = append(got, f.(m)["id"].(string))
		}
		if strings.Join(got, ",") != want {
			t.Errorf("findings?%s: %v, want %s", q, got, want)
		}
	}
	f := get(theCase + "/findings/1")
	is("finding", []any{f["evidence_total"], len(list(f["evidence_events"])), f["origin"], f["technique"], f["remediation"], f["cleared"]}, []any{2, 2, "111111111111:user/ann", "T1530", "End the sessions.", nil})
	is("cleared", get(theCase + "/findings/3")["cleared"], m{"note": "Tests permissions", "by": "a person, as expected", "at": "2026-12-04T09:00:00Z"})

	for q, want := range map[string]string{
		"": "e6,e5,e4,e3,e2,e1", "sort=time": "e1,e2,e3,e4,e5,e6", "actor=111111111111:user/ann": "e6,e2,e1", "not_actor=111111111111:user/ann": "e5,e4,e3", "errors=1": "e3", "writes=1": "e5,e2,e1", "range=1h": "e6,e5,e4",
		"from=2026-12-03": "e6,e5,e4", "to=2026-12-01": "e3,e2,e1", "from=2026-12-01T10:05:00Z&to=2026-12-01T10:06:00Z": "e3,e2", "finding=1": "e5,e4", "source=s3": "e5,e4,e3", "not_source=s3.amazonaws.com": "e6,e2,e1", "q=AKIA1": "e2",
		"file=2&limit=2&offset=4": "e2,e1", "session=sess1&region=us-east-1": "e5,e4", "not_error=AccessDenied&not_event_name=GetObject": "e6,e5,e2,e1", "hour=2026-12-03T09&sort=-actor": "e6,e5,e4", "sort=error": "e3,e1,e2,e4,e5,e6", "actor=nobody": "", "key=ASIA9&day=2026-12-03": "e5,e4",
	} {
		d, got := get(theCase+"/events?"+q), []string{}
		for _, e := range list(d["rows"]) {
			got = append(got, e.(m)["event_id"].(string))
		}
		if strings.Join(got, ",") != want {
			t.Errorf("events?%s: %v, want %s", q, got, want)
		}
		if !strings.Contains(q, "limit") && int(d["total"].(float64)) != len(got) {
			t.Errorf("events?%s: total %v", q, d["total"])
		}
	}
	is("values", get(theCase + "/event-values?field=actor&errors=1")["values"], []m{{"value": "111111111111:user/bo", "count": 1}})
	e := get(theCase + "/events/e4")
	is("event", []any{e["event"].(m)["eventName"], e["sources"], e["file"], e["findings"].([]any)[0].(m)["id"]}, []any{"GetObject", "Trail, Event history", "logs/1.json.gz", "1"})
	is("event from its columns", get(theCase + "/events/e5")["event"].(m)["eventName"], "PutBucketPolicy")

	fl := get(theCase + "/files")
	is("files", []any{fl["total"], fl["counts"], fl["sums"]}, []any{3, m{"parsed": 2, "skipped": 1}, m{"records": 6, "new_events": 6, "rejected": 0}})
	is("files by state", get(theCase + "/files?status=skipped")["total"], 1)
	id := get(theCase + "/identities")
	is("identities", []any{list(id["identities"])[0].(m)["actor"], list(id["identities"])[0].(m)["origin_known"], id["natures"], id["total"]}, []any{"111111111111:role/visitor", true, m{"human": 2, "non-human": 1}, 3})
	id = get(theCase + "/identities?nature=human&limit=1")
	is("identities, filtered", []any{len(list(id["identities"])), id["natures"], id["total"]}, []any{1, m{"human": 2, "non-human": 1}, 2})
	set := get(theCase + "/settings")
	is("settings", []any{set["accounts"], list(set["allowlist"])[0].(m)["ip"]}, []any{[]m{{"id": "111111111111", "name": "Prod", "events": 6}}, "10.0.0.1"})

	// without the service a case can be read, and nothing more
	is("progress", get(theCase + "/analyze/status")["state"], "idle")
	is("no service", get("/assessment/cases")["service"], false)
	if g := k.Call(tok["admin"], "POST", theCase+"/analyze", nil); g.Status != 503 || g.Error != "ASSESSMENT_SERVICE_NOT_CONFIGURED" {
		t.Errorf("%d %s", g.Status, g.Raw)
	}

	// most events were deleted after the analysis: the numbers of before stay
	k.Exec(a.Schema.SQL("DELETE FROM {awsca_events} WHERE event_id IN ('e1','e3','e6')"))
	k.Exec(a.Schema.SQL("UPDATE {awsca_cases} SET settings = settings || jsonb_build_object('pruned', $1::text) WHERE case_id = 'c0000000aa'"), `{"summary":{"events":350000,"errors":"?","top_ips":[{"v":"192.0.2.9","n":5}]}}`)
	s = get(theCase + "/summary")
	is("pruned", []any{s["pruned"], s["kept_events"], s["events"], s["errors"], s["top_ips"]}, []any{true, 3, 350000, 0, []m{{"v": "192.0.2.9", "n": 5}}})
	is("pruned is not stale", get(theCase + "/analysis")["stale"], false)
	k.Exec(a.Schema.SQL("DROP TABLE {awsca_review}"))
	if g := k.Call(tok["admin"], "GET", theCase+"/findings", nil); g.Status != 503 || g.Error != "ASSESSMENT_NOT_PROVISIONED" {
		t.Errorf("a table is missing: %d %s", g.Status, g.Raw)
	}
}

func TestInvestigationChanges(t *testing.T) {
	k := testkit.New(t)
	a, tok := workspace(k, "acme")
	b, btok := workspace(k, "birch")
	seedCases(k, a, "acme")
	seedCases(k, b, "birch")
	s := fakeService(t)
	asOrdinaryLogin(k, s.URL, a, b)

	type call struct {
		method, path string
		body         any
		want         string // what the service gets
	}
	name := a.Schema.String()
	long := strings.Repeat("x", 5000)
	good := []call{
		{"POST", "/assessment/cases", m{"name": " New "}, `POST /api/cases {"client":"` + name + `","name":"New"}`},
		{"POST", theCase + "/analyze", nil, "POST /api/cases/c0000000aa/analyze "},
		{"PUT", theCase + "/findings/1/review", m{"status": "benign", "note": "ok"}, `PUT /api/cases/c0000000aa/findings/1/review {"status":"benign","note":"ok"}`},
		{"PUT", theCase + "/accounts", m{"accounts": []m{{"id": "1", "name": "P"}}}, `PUT /api/cases/c0000000aa/accounts {"accounts":[{"id":"1","name":"P"}]}`},
		{"PUT", theCase + "/admins", m{"admins": []string{" ann "}}, `PUT /api/cases/c0000000aa/admins {"admins":["ann"]}`},
		{"POST", theCase + "/allowlist", m{"rule_id": "r", "note": "n"}, `POST /api/cases/c0000000aa/allowlist {"rule_id":"r","actor":"","ip":"","note":"n"}`},
		{"DELETE", theCase + "/allowlist/7", nil, "DELETE /api/cases/c0000000aa/allowlist/7 "},
		{"POST", theCase + "/uploads", m{"path": "a.gz", "size": 5}, `POST /api/cases/c0000000aa/uploads {"path":"a.gz","size":5}`},
		{"POST", theCase + "/uploads/ack", m{"upload_id": "u", "key": "k", "n": 1, "etag": "e"}, `POST /api/cases/c0000000aa/uploads/ack {"upload_id":"u","key":"k","n":1,"etag":"e"}`},
		{"GET", theCase + "/uploads/parts?upload_id=u%26x&key=k", nil, "GET /api/cases/c0000000aa/uploads/parts?key=k&upload_id=u%26x "},
		{"POST", theCase + "/uploads/complete", m{"upload_id": "u", "key": "k"}, `POST /api/cases/c0000000aa/uploads/complete {"upload_id":"u","key":"k"}`},
		{"POST", theCase + "/uploads/abort", m{"upload_id": "u", "key": "k"}, `POST /api/cases/c0000000aa/uploads/abort {"upload_id":"u","key":"k"}`},
	}
	for _, c := range good {
		if g := k.Call(tok["viewer"], c.method, c.path, c.body); g.Status != 403 {
			t.Errorf("a viewer may %s %s: %d", c.method, c.path, g.Status)
		}
		if strings.HasPrefix(c.path, theCase) {
			if g := k.Call(btok["admin"], c.method, c.path, c.body); g.Status != 404 {
				t.Errorf("birch may %s %s: %d", c.method, c.path, g.Status)
			}
		}
		g := k.Call(tok["analyst"], c.method, c.path, c.body)
		if got := s.last(); g.Status != 200 || got != c.want {
			t.Errorf("%s %s: %d %s\n got %s\nwant %s", c.method, c.path, g.Status, g.Raw, got, c.want)
		}
	}
	n := len(s.calls)
	for _, c := range []call{{"POST", "/assessment/cases", m{"name": " "}, ""}, {"POST", "/assessment/cases", m{"name": "x", "client": "somebody_else"}, ""}, {"PUT", theCase + "/findings/1/review", m{"status": "gone"}, ""}, {"PUT", theCase + "/findings/1/review", m{"status": "benign", "note": long}, ""}, {"PUT", theCase + "/accounts", m{"accounts": []m{{"id": ""}}}, ""},
		{"PUT", theCase + "/admins", m{"admins": []string{" "}}, ""}, {"POST", theCase + "/allowlist", m{"note": "all"}, ""}, {"DELETE", theCase + "/allowlist/x", nil, ""}, {"POST", theCase + "/uploads", m{"path": "", "size": 1}, ""}, {"POST", theCase + "/uploads/ack", m{"upload_id": "u", "key": "k", "n": 0}, ""}} {
		if g := k.Call(tok["admin"], c.method, c.path, c.body); g.Status != 400 {
			t.Errorf("%s %s %v: %d %s", c.method, c.path, c.body, g.Status, g.Raw)
		}
	}
	if g := k.Call(tok["admin"], "POST", theCase+"/uploads", m{"path": "a", "size": int64(6) << 30}); g.Status != 413 {
		t.Errorf("6 GB: %d %s", g.Status, g.Raw)
	}
	if len(s.calls) != n {
		t.Errorf("wrong input reached the service: %v", s.calls[n:])
	}
	if g := k.Call(tok["viewer"], "GET", theCase+"/admins", nil); fmt.Sprint(g.Data["admins"]) != "[root]" {
		t.Errorf("%s", g.Raw)
	}
	if g := k.Call(tok["viewer"], "GET", theCase+"/export/case.xlsx", nil); string(g.Raw) != "PK-xlsx" || !strings.Contains(g.Header.Get("Content-Disposition"), "case-c0000000aa-case.xlsx") {
		t.Errorf("%d %q %v", g.Status, g.Raw, g.Header)
	}
	if k.Call(tok["viewer"], "GET", theCase+"/export/passwd", nil).Status != 404 || k.Call(btok["admin"], "GET", theCase+"/export/report", nil).Status != 404 {
		t.Error("exports")
	}
	if got := k.Text(k.DB.Registry.SQL("SELECT string_agg(DISTINCT action, ' ' ORDER BY action) FROM {audit_log} WHERE tenant_id = $1 AND action LIKE 'case.%'"), a.ID); got != "case.accounts_named case.admins_saved case.analysed case.expected_added case.expected_removed case.exported case.logs_added case.opened case.reviewed" {
		t.Errorf("audit: %s", got)
	}

	// an upload is passed on as it is
	up := func(kind, body string) testkit.Answer {
		return k.Call(tok["analyst"], "POST", theCase+"/upload", body, "Content-Type", kind)
	}
	if g := up("multipart/form-data; boundary=x", "--x--"); g.Status != 200 || s.last() != "POST /api/cases/c0000000aa/upload --x--" {
		t.Errorf("%d %s: %s", g.Status, g.Raw, s.last())
	}
	if g := up("application/json", "{}"); g.Status != 400 {
		t.Errorf("%d", g.Status)
	}

	// what goes wrong there, in words for people
	for _, x := range []struct {
		status  int
		body    string
		want    int
		message string
	}{{409, `{"error":"an analysis is already running"}`, 409, "An analysis is already running."}, {500, `{"detail":"Traceback: password=hunter2"}`, 500, "The analysis service could not do this."}, {401, `{}`, 502, "cannot be reached"}, {502, "<html>nginx</html>", 502, "cannot be reached"}, {504, "", 504, "did not answer in time"}, {200, "<html>", 502, "cannot be reached"}} {
		s.mu.Lock()
		s.answer = func(w http.ResponseWriter, _ *http.Request) bool {
			w.WriteHeader(x.status)
			_, _ = io.WriteString(w, x.body)
			return true
		}
		s.mu.Unlock()
		if g := k.Call(tok["analyst"], "POST", theCase+"/analyze", nil); g.Status != x.want || !strings.Contains(g.Message, x.message) || strings.Contains(string(g.Raw), "hunter2") {
			t.Errorf("%d %s: %d %s", x.status, x.body, g.Status, g.Raw)
		}
	}
	s.mu.Lock()
	s.answer = nil
	s.mu.Unlock()

	// deleting waits for an upload, survives a gateway that gives up, and is written down once
	var tries atomic.Int32
	s.onDelete = func(w http.ResponseWriter) {
		switch tries.Add(1) {
		case 1:
			w.WriteHeader(409)
			_, _ = io.WriteString(w, `{"error":"a file is still being saved"}`)
		default:
			go func() {
				time.Sleep(200 * time.Millisecond)
				_, _ = k.DB.Pool.Exec(context.Background(), a.Schema.SQL("DELETE FROM {awsca_cases} WHERE case_id = 'c0000000aa'"))
			}()
			w.WriteHeader(504)
		}
	}
	if g := k.Call(tok["admin"], "DELETE", theCase, nil); g.Status != 200 || g.Data["state"] != "deleted" {
		t.Errorf("%d %s", g.Status, g.Raw)
	}
	if n := k.Int(k.DB.Registry.SQL("SELECT count(*) FROM {audit_log} WHERE action = 'case.deleted' AND target_name = 'December'")); n != 1 {
		t.Errorf("%d entries for the delete", n)
	}
	if g := k.Call(tok["admin"], "GET", theCase+"/summary", nil); g.Status != 404 {
		t.Errorf("%d", g.Status)
	}
}
