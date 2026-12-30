package store_test

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

// The schema the company started from has to be brought up to date without
// losing a row, and the result has to be the same as a new one.
func TestUpgradeOfTheDraftSchema(t *testing.T) {
	k := testkit.New(t)
	fresh := k.Tenant("fresh")
	raw, err := os.ReadFile("testdata/draft.sql")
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
	for _, q := range []string{
		"INSERT INTO {platform_connection} (id, tenant_id, platform, scope_type, scope_id, display_name, endpoint_url, credential_ref, capabilities) VALUES ('c1','t1','aws','account','111122223333','Prod','https://sts','vault:x','{}')",
		"INSERT INTO {sync_run} (id, connection_id, run_type, object_classes, started_at, status) VALUES ('r1','c1','full',ARRAY['principal'],now(),'complete')",
		"INSERT INTO {principal} (id, tenant_id, connection_id, platform, native_id, resource_path, principal_type, class_confidence, class_method, nhi_subtype, display_name, directory_source, first_seen, last_seen, last_sync_run_id, content_hash, raw_payload) VALUES ('p1','t1','c1','aws','arn:x','/x','aws_iam_role',1,'type','service','deploy','iam',now(),now(),'r1','x','{}')",
		"INSERT INTO {credential} (id, tenant_id, principal_id, credential_type, native_id, secret_store) VALUES ('k1','t1','p1','aws_access_key','AKIA','aws_iam')",
	} {
		k.Exec(s.SQL(q))
	}
	if _, err := k.DB.MigrateTenant(t.Context(), s); err != nil {
		t.Fatal(err)
	}
	if got := k.Text(s.SQL("SELECT platform || '/' || connection_id FROM {credential} WHERE id = 'k1'")); got != "aws/c1" {
		t.Errorf("the credential was not linked to its platform: %q", got)
	}
	if got := k.Text(s.SQL("SELECT tenant_id FROM {sync_run} WHERE id = 'r1'")); got != "t1" {
		t.Errorf("the sync run has no tenant: %q", got)
	}
	// the same tables and columns, types and defaults
	const cols = `SELECT string_agg(table_name || '.' || column_name || ' ' || udt_name || ' ' || is_nullable, E'\n' ORDER BY table_name, column_name) FROM information_schema.columns WHERE table_schema = $1`
	a, b := strings.Split(k.Text(cols, fresh.Schema.String()), "\n"), strings.Split(k.Text(cols, name), "\n")
	in := func(l []string) map[string]bool {
		m := map[string]bool{}
		for _, x := range l {
			m[x] = true
		}
		return m
	}
	am, bm := in(a), in(b)
	for x := range am {
		if !bm[x] {
			t.Errorf("only in a new schema: %s", x)
		}
	}
	for x := range bm {
		if !am[x] {
			t.Errorf("only in the upgraded one: %s", x)
		}
	}
	if done, err := k.DB.MigrateTenant(t.Context(), s); err != nil || len(done) != 0 {
		t.Errorf("a second run applied %v, %v", done, err)
	}
}

// Starting the service must not touch a company that nobody has prepared, and
// looking at the SQL must not change anything.
func TestOnlyPreparedCompanies(t *testing.T) {
	k := testkit.New(t)
	ctx := t.Context()
	done := k.Tenant("prepared")
	raw, err := os.ReadFile("testdata/draft.sql")
	if err != nil {
		t.Fatal(err)
	}
	name := "tw_" + strings.ToLower(ids.New("x")[2:14])
	k.Exec("CREATE SCHEMA " + name)
	t.Cleanup(func() { // the context of the test has ended by then
		if _, err := k.DB.Pool.Exec(context.Background(), "DROP SCHEMA "+name+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	k.Exec(strings.ReplaceAll(string(raw), "acme_app", name))
	if err := k.DB.AddTenant(ctx, "waits", "waits", "Waits", name, store.TenantSettings{}); err != nil {
		t.Fatal(err)
	}
	state := func() int {
		return k.Int("SELECT count(*) FROM information_schema.columns WHERE table_schema = '" + name + "'")
	}
	before := state()
	list, err := k.DB.Tenants(ctx)
	if err != nil {
		t.Fatal(err)
	}
	split := func() (r, w []string) {
		ready, waiting, err := k.DB.Prepared(ctx, list)
		if err != nil {
			t.Fatal(err)
		}
		for _, x := range ready {
			r = append(r, x.Slug)
		}
		for _, x := range waiting {
			w = append(w, x.Slug)
		}
		return
	}
	if r, w := split(); len(r) != 1 || r[0] != done.Slug || len(w) != 1 || w[0] != "waits" {
		t.Errorf("ready %v, waiting %v", r, w)
	}
	sql, err := k.DB.Script(ctx, list)
	if err != nil || !strings.Contains(sql, name+".console_remediation_plans") || strings.Contains(sql, "{{") {
		t.Errorf("the SQL to read: %v, %d characters", err, len(sql))
	}
	if n := state(); n != before {
		t.Errorf("reading the SQL changed the schema: %d columns, then %d", before, n)
	}
	for _, x := range list {
		if x.Slug == "waits" {
			if _, err := k.DB.MigrateTenant(ctx, x.Schema); err != nil {
				t.Fatal(err)
			}
		}
	}
	if r, w := split(); len(r) != 2 || len(w) != 0 {
		t.Errorf("afterwards ready %v, waiting %v", r, w)
	}
}

// Until January 2027 our own fixes had the names the remediator of the company
// uses now. They move to their new names with everything in them.
func TestOldNamesOfTheFixes(t *testing.T) {
	k := testkit.New(t)
	s, all := k.Tenant("renamed").Schema, []string{"guides", "plans", "approvals", "events", "runs"}
	k.Exec(s.SQL("INSERT INTO {remediation_guides} (rule_id, title) VALUES ('X-1','kept')"))
	for _, x := range all {
		k.Exec("ALTER TABLE " + s.String() + ".console_remediation_" + x + " RENAME TO remediation_" + x)
	}
	for _, i := range strings.Fields(k.Text("SELECT coalesce(string_agg(indexname, ' '), '') FROM pg_indexes WHERE schemaname = $1 AND indexname ~ 'console_rem_'", s.String())) {
		k.Exec("ALTER INDEX " + s.String() + "." + i + " RENAME TO " + strings.Replace(i, "console_rem_", "rem_", 1))
	}
	k.Exec(k.DB.Registry.SQL("UPDATE {schema_migration} SET checksum = 'old' WHERE scope = $1"), s.String())
	if _, err := k.DB.MigrateTenant(t.Context(), s); err != nil {
		t.Fatal(err)
	}
	if got := k.Text(s.SQL("SELECT title FROM {remediation_guides} WHERE rule_id = 'X-1'")); got != "kept" {
		t.Errorf("the guide was lost: %q", got)
	}
	if n := k.Int("SELECT count(*) FROM information_schema.tables WHERE table_schema = $1 AND table_name ~ '^remediation_'", s.String()); n != 0 {
		t.Errorf("%d tables still have the old name", n)
	}
	if n := k.Int("SELECT count(*) FROM pg_indexes WHERE schemaname = $1 AND indexname ~ '^(idx_)?rem_'", s.String()); n != 0 {
		t.Errorf("%d indexes still have the old name", n)
	}
	// what the remediator of the company makes afterwards is left alone
	k.Exec("CREATE TABLE " + s.String() + ".remediation_plans (id uuid PRIMARY KEY, note text)")
	k.Exec(k.DB.Registry.SQL("UPDATE {schema_migration} SET checksum = 'old' WHERE scope = $1"), s.String())
	if _, err := k.DB.MigrateTenant(t.Context(), s); err != nil {
		t.Fatal(err)
	}
	if n := k.Int("SELECT count(*) FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'remediation_plans'", s.String()); n != 2 {
		t.Errorf("the table of the company was changed: %d columns", n)
	}
}
