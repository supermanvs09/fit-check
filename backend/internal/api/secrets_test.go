package api_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

// The tables of the secret scanner: which list a finding is on, that no
// company sees one of another, and that an answer goes back in the scanner's
// own words and touches nothing else.
func TestSecretScanner(t *testing.T) {
	k := testkit.New(t)
	acme, birch := k.Tenant("acme"), k.Tenant("birch")
	k.User(acme, "ana@acme.example", "admin")
	k.User(birch, "bo@birch.example", "admin")
	ana, bo := k.Login("acme", "ana@acme.example"), k.Login("birch", "bo@birch.example")
	for _, x := range []*store.Tenant{acme, birch} {
		if err := demo.SecretTables(t.Context(), k.DB, x.Schema); err != nil {
			t.Fatal(err)
		}
	}
	k.Connect(acme, "con-acme", "github", "acme-org")
	k.Connect(birch, "con-birch", "github", "birch-org")
	s := acme.Schema
	add := func(s store.Schema, table, id, client string, more m) {
		t.Helper()
		row := m{"finding_id": id, "client_id": client, "repository": "acme-org/shop", "branch": "refs/heads/main", "commit_id": "c-" + id, "author": "Ana Lima <Ana@acme.example>", "created_at": "2026-12-01T10:00:00Z", "detector": "stripe_key", "severity": "high",
			"file_path": id + ".txt", "line_number": 3, "redacted": "sk_l****" + id, "verification_status": "UNSUPPORTED", "risk_tier": "HIGH", "recommended_action": "NOTIFY_SOC", "platform": "github", "value_fingerprint": "print-" + id}
		for c, v := range more {
			row[c] = v
		}
		var cols, marks []string
		var args []any
		for c, v := range row {
			cols, args = append(cols, c), append(args, v)
			marks = append(marks, fmt.Sprintf("$%d", len(args)))
		}
		k.Exec(s.SQL("INSERT INTO {"+table+"} ("+strings.Join(cols, ",")+") VALUES ("+strings.Join(marks, ",")+")"), args...)
	}
	fp := "secscan_findings"
	add(s, fp, "plain", "acme-org", m{"ml_features": "INTERNAL-NUMBERS", "verification_status": "ACTIVE"}) // the models never looked at it
	add(s, fp, "sure", "acme-org", m{"ml_decision": "REAL_SECRET", "ml_score": 0.9})
	add(s, fp, "halfsure", "acme-org", m{"ml_decision": "REAL_SECRET", "ml_score": 0.3})
	add(s, fp, "maybe", "acme-org", m{"ml_decision": "FALSE_POSITIVE", "ml_score": 0.25})
	add(s, fp, "no", "acme-org", m{"ml_decision": "FALSE_POSITIVE", "ml_score": 0.1})
	add(s, fp, "generic", "acme-org", m{"detector": "generic_api_key", "ml_decision": "REAL_SECRET", "ml_score": 0.9, "ml_veto_score": 0.45})
	add(s, fp, "genericnull", "acme-org", m{"detector": "generic_api_key", "ml_decision": "REAL_SECRET", "ml_score": 0.9})
	add(s, fp, "vetoed", "acme-org", m{"detector": "generic_api_key", "ml_veto_score": 0.1})
	add(s, fp, "storage", "acme-org", m{"detector": "azure_storage_connection_string", "ml_veto_score": 0.1})
	add(s, fp, "broad", "acme-org", m{"detector": "token_broad"})
	add(s, fp, "broadsure", "acme-org", m{"detector": "token_broad", "ml_decision": "REAL_SECRET", "ml_score": 0.97, "ml_veto_score": 0.4})
	add(s, fp, "sum", "acme-org", m{"noise_flags": "other, integrity_hash"})
	add(s, fp, "othertag", "acme-org", m{"noise_flags": "other"})
	for i := range 3 {
		add(s, fp, fmt.Sprint("copy", i), "acme-org", m{"commit_id": "same", "value_fingerprint": "same"})
		add(s, fp, fmt.Sprint("key", i), "acme-org", m{"commit_id": "same", "value_fingerprint": "pem", "detector": "private_key"})
	}
	for i := range 2 {
		add(s, fp, fmt.Sprint("twice", i), "acme-org", m{"commit_id": "two", "value_fingerprint": "two"})
	}
	add(s, fp, "stranger", "birch-org", nil) // in the wrong place: no connection of acme has this name
	add(s, "secscan_deep_findings", "old@main", "acme-org", m{"commit_authored_at": "1700000000 +0530"})
	add(birch.Schema, fp, "theirs", "birch-org", nil)

	type row = map[string]any
	lanes := func(view, more string) string {
		t.Helper()
		out := []string{}
		for _, x := range rows(must(t, k.Call(ana, "GET", "/exposure?page_size=100&view="+view+more, nil), 200, "")) {
			out = append(out, strings.TrimSuffix(x.(row)["file_path"].(string), ".txt")+"="+x.(row)["lane"].(string))
		}
		slices.Sort(out)
		return strings.Join(out, " ")
	}
	same := func(name, got, want string) {
		t.Helper()
		if got != want {
			t.Errorf("%s:\n got %s\nwant %s", name, got, want)
		}
	}
	same("to decide", lanes("review", ""), "broadsure=likely generic=unsure genericnull=likely halfsure=unsure key0=likely key1=likely key2=likely maybe=unsure othertag=likely plain=likely storage=likely sure=likely twice0=likely twice1=likely")
	same("filtered out", lanes("filtered", ""), "broad=unlikely copy0=repeated copy1=repeated copy2=repeated no=unlikely sum=noise vetoed=unlikely")
	same("one reason", lanes("filtered", "&lane=noise"), "sum=noise")
	same("history", lanes("review", "&history=true"), "old@main=likely")

	id := func(name string) string {
		return k.Text(s.SQL("SELECT id FROM {all_leak} f WHERE file_path = $1 UNION ALL SELECT id FROM {deep_leak} f WHERE file_path = $1"), name+".txt")
	}
	a := must(t, k.Call(ana, "GET", "/exposure/"+id("plain"), nil), 200, "")
	if strings.Contains(string(a.Raw), "INTERNAL-NUMBERS") || a.Data["branch"] != "main" || a.Data["committer_email"] != "ana@acme.example" || a.Data["verification"] != "live" || a.Data["secret_type"] != "Stripe key" {
		t.Errorf("one finding: %s", a.Raw)
	}
	if n := num(must(t, k.Call(ana, "GET", "/exposure/"+id("copy0"), nil), 200, "").Data["places"]); n != 3 {
		t.Errorf("%d places of a value that is there three times", n)
	}

	// another company
	must(t, k.Call(bo, "GET", "/exposure/"+id("plain"), nil), 404, "LEAK_NOT_FOUND")
	act := func(name, action string, more m) testkit.Answer {
		body := m{"ids": []string{id(name)}, "action": action, "note": "looked at it"}
		for x, v := range more {
			body[x] = v
		}
		return k.Call(ana, "POST", "/exposure/actions", body)
	}
	if n := num(must(t, k.Call(bo, "POST", "/exposure/actions", m{"ids": []string{id("plain")}, "action": "real"}), 200, "").Data["changed"]); n != 0 {
		t.Error("a company answered for another one")
	}
	if b := must(t, k.Call(bo, "GET", "/exposure", nil), 200, ""); len(rows(b)) != 1 {
		t.Errorf("birch sees %d", len(rows(b)))
	}

	// answers: two words for the scanner, and the rest beside it
	answer := func(name string) string {
		return k.Text(s.SQL("SELECT concat_ws(' ', analyst_decision, analyst_decided_by, left(analyst_decided_at, 2)) FROM (SELECT * FROM {secscan_findings} UNION ALL SELECT * FROM {secscan_deep_findings}) x WHERE file_path = $1"), name+".txt")
	}
	rest := s.SQL("SELECT md5(string_agg((to_jsonb(x) - 'analyst_decision' - 'analyst_decided_at' - 'analyst_decided_by')::text, '' ORDER BY finding_id)) FROM {secscan_findings} x")
	before := k.Text(rest)
	for _, x := range []struct{ name, action, says, view string }{{"plain", "real", "real_secret", "confirmed"}, {"sure", "fixed", "real_secret", "fixed"}, {"no", "accepted", "real_secret", "dismissed"}, {"maybe", "false_alarm", "false_positive", "dismissed"}, {"old@main", "real", "real_secret", "confirmed"}} {
		must(t, act(x.name, x.action, nil), 200, "")
		same(x.action, answer(x.name), x.says+" ana@acme.example 20")
		more := ""
		if x.name == "old@main" {
			more = "&history=true"
		}
		if got := lanes(x.view, more); !strings.Contains(got, x.name+"=") {
			t.Errorf("%s is not under %s: %s", x.name, x.view, got)
		}
		must(t, act(x.name, "undecided", nil), 200, "")
		same("taken back", answer(x.name), "")
	}
	if k.Text(rest) != before {
		t.Error("something else of the scanner was changed")
	}

	// hidden wherever it is found again in that file, and shown again
	must(t, act("sure", "real", m{"hide": true}), 400, "")
	must(t, act("sure", "false_alarm", m{"hide": true}), 200, "")
	add(s, fp, "again", "acme-org", m{"file_path": "sure.txt", "redacted": "sk_l****sure"})
	same("hidden", lanes("dismissed", ""), "sure=hidden sure=hidden")
	k.Exec(s.SQL("DELETE FROM {secscan_findings} WHERE finding_id = 'again'"))
	must(t, act("sure", "undecided", nil), 200, "")
	if got := lanes("review", ""); !strings.Contains(got, "sure=likely") {
		t.Errorf("not shown again: %s", got)
	}

	// repositories
	k.Exec(s.SQL("INSERT INTO {secscan_ledger_github} VALUES ('acme-org','acme-org/shop','github','abc','2026-12-02T10:00:00Z',NULL,NULL), ('acme-org','acme-org/shop:next','github','abd','2026-12-02T11:00:00Z','abe','2026-12-02T12:00:00Z'), ('birch-org','birch-org/x','github','abd','not a time',NULL,NULL)"))
	k.Exec(s.SQL("INSERT INTO {secscan_deepscan_github} VALUES ('acme-org','acme-org/shop','github','2026-12-02T10:00:00Z',NULL,NULL,NULL,NULL,NULL)"))
	r := rows(must(t, k.Call(ana, "GET", "/repositories", nil), 200, ""))
	if len(r) != 1 || r[0].(row)["path"] != "acme-org/shop" || r[0].(row)["history_status"] != "running" || r[0].(row)["waiting"] != true || len(r[0].(row)["branches"].([]any)) != 2 {
		t.Errorf("repositories: %v", r)
	}
	must(t, k.Call(ana, "POST", "/repositories/"+r[0].(row)["id"].(string)+"/history", nil), 409, "ASK_THE_SCANNER")
}
