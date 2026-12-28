package api_test

import (
	"testing"

	"github.com/deepalgorithms/nhi/internal/testkit"
)

// A list stops counting at some point, pages stay cheap however far somebody
// goes, and the numbers that are kept beside the rows agree with the rows.
func TestManyRows(t *testing.T) {
	k := testkit.New(t)
	acme, tok := workspace(k, "acme")
	s := acme.Schema
	page := func(path string) (map[string]any, []any) {
		t.Helper()
		a := k.Call(tok["admin"], "GET", path, nil)
		if a.Status != 200 {
			t.Fatalf("%s: %d %s", path, a.Status, a.Raw)
		}
		p, _ := a.Data["pagination"].(map[string]any)
		rows, _ := a.Data["data"].([]any)
		return p, rows
	}
	n := func(m map[string]any, key string) int { v, _ := m[key].(float64); return int(v) }

	k.Exec(s.SQL(`INSERT INTO {resource} (id, tenant_id, connection_id, platform, native_id, resource_type, display_name)
		SELECT 'res-many-' || i, $1, 'con-acme', 'aws', 'many/' || i, 'aws_s3_bucket', 'many-' || lpad(i::text, 5, '0') FROM generate_series(1, 10500) i`), acme.ID)
	p, rows := page("/resources?page_size=100&sort_by=display_name&sort_order=asc")
	if n(p, "total_count") != 10_000 || p["more"] != true || n(p, "total_pages") != 100 || len(rows) != 100 {
		t.Errorf("a very long list: %v with %d rows", p, len(rows))
	}
	if p, rows = page("/resources?page_size=100&page=100000"); len(rows) != 0 || n(p, "total_count") != 10_000 {
		t.Errorf("far behind the end: %v with %d rows", p, len(rows))
	}
	seen := map[string]bool{}
	for _, path := range []string{"/resources?search=many-000&page_size=40", "/resources?search=many-000&page_size=40&page=2", "/resources?search=many-000&page_size=40&page=3"} {
		p, rows = page(path)
		for _, r := range rows {
			seen[r.(map[string]any)["id"].(string)] = true
		}
	}
	if len(seen) != 99 || n(p, "total_count") != 99 || p["more"] != false {
		t.Errorf("three pages hold %d of 99, %v", len(seen), p)
	}

	// who holds a role and who is in a group is kept beside the row
	for _, x := range [][2]string{
		{"holders", "SELECT count(*) FROM {access_role} r WHERE holders <> (SELECT count(*) FROM {role_assignment} a WHERE a.role_id = r.id AND a.deleted_at IS NULL)"},
		{"members", "SELECT count(*) FROM {directory_group} g WHERE members <> (SELECT count(*) FROM {group_member} m WHERE m.group_id = g.id AND m.deleted_at IS NULL)"},
		{"reached_by", "SELECT count(*) FROM {resource} r WHERE reached_by <> (SELECT count(DISTINCT from_id) FROM {ispm_subject_links} l WHERE l.to_id = r.id AND l.relation = 'can_reach')"},
	} {
		if wrong := k.Int(s.SQL(x[1])); wrong != 0 {
			t.Errorf("%s is wrong for %d rows", x[0], wrong)
		}
	}
	if k.Int(s.SQL("SELECT sum(holders) FROM {access_role}")) == 0 || k.Int(s.SQL("SELECT sum(members) FROM {directory_group}")) == 0 {
		t.Error("nobody holds a role or is in a group")
	}

	// the days of the activity are counted by the database itself, once for each event
	event := s.SQL(`INSERT INTO {activity_event} (id, tenant_id, connection_id, platform, at, actor, service, action, result, is_write, source_ip, country)
		SELECT 'ev-' || i, $1, 'con-acme', 'aws', date_trunc('day', now()) - make_interval(days => i % 5) + interval '1 minute', 'bot', 's3', 'GetObject', CASE WHEN i % 4 = 0 THEN 'denied' ELSE 'success' END, false, '10.0.0.1', 'DE' FROM generate_series(1, 400) i ON CONFLICT DO NOTHING`)
	k.Exec(event, acme.ID)
	k.Exec(event, acme.ID)
	if a, b := k.Int(s.SQL("SELECT count(*) FROM {activity_event}")), k.Int(s.SQL("SELECT sum(total) FROM {activity_daily} WHERE kind = 'all'")); a != b || a < 400 {
		t.Errorf("%d events, %d counted", a, b)
	}
	sum := k.Call(tok["admin"], "GET", "/activity/summary?window=7d", nil).Data
	if n(sum, "total") < 400 || n(sum, "denied") < 100 || n(sum, "addresses") < 1 {
		t.Errorf("the summary of a week: %v", sum)
	}
}

// What somebody changes is there with the next request, also where an answer
// may come from memory.
func TestChangesShowAtOnce(t *testing.T) {
	k := testkit.New(t)
	_, tok := workspace(k, "acme")
	total := func(path string) float64 {
		c, _ := k.Call(tok["admin"], "GET", path, nil).Data["counts"].(map[string]any)
		v, _ := c["total"].(float64)
		return v
	}
	before := total("/connections")
	must(t, k.Call(tok["admin"], "POST", "/connections", m{"platform": "github", "scope_id": "acme-org", "display_name": "GitHub", "endpoint_url": "https://api.github.com", "credential_ref": "env:NHI_READER_ACME__GH"}), 200, "")
	if now := total("/connections"); now != before+1 {
		t.Errorf("%v connections before, %v after adding one", before, now)
	}
	users := total("/users")
	must(t, k.Call(tok["admin"], "POST", "/users", m{"email": "one@acme.example", "full_name": "One More", "role": "viewer", "password": "quiet-harbour-71"}), 200, "")
	if now := total("/users"); now != users+1 {
		t.Errorf("%v people before, %v after adding one", users, now)
	}
	rows, _ := k.Call(tok["admin"], "GET", "/users?search=one%20more", nil).Data["data"].([]any)
	if len(rows) != 1 {
		t.Errorf("%d people are called One More", len(rows))
	}
}
