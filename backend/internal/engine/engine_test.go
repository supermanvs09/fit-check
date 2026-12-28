package engine_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

var day0 = time.Now().UTC().Truncate(time.Second).Add(-48 * time.Hour)

func when(days int) *time.Time { t := day0.AddDate(0, 0, days); return &t }

// company is a role with administrator rights that four functions use, and a
// key that is too old.
func company() *ingest.Batch {
	b := &ingest.Batch{Principals: []ingest.Principal{{Native: "role/admin", Name: "admin", Type: "aws_iam_role", OwnerTeam: "Platform", Created: when(-30), Active: when(0)},
		{Native: "user/ci", Name: "ci", Type: "aws_iam_user", OwnerTeam: "Platform", Created: when(-400), Active: when(0)}},
		Entitlements: []ingest.Entitlement{{Principal: "role/admin", Source: "aws_managed_policy", Ref: "AdministratorAccess", Actions: []string{"*"}, Target: []string{"*"}, Admin: true, Used: when(0)}},
		Credentials:  []ingest.Credential{{Native: "AKIA1", Name: "AKIA1", Type: "aws_access_key", Principal: "user/ci", Store: "aws_iam", LongLived: true, Created: when(-400), Used: when(0)}}}
	for i := range 4 {
		n := fmt.Sprintf("lambda/fn-%d", i)
		b.Principals = append(b.Principals, ingest.Principal{Native: n, Name: n, Type: "aws_lambda", OwnerTeam: "Platform", Created: when(-30), Active: when(0)})
		b.Bindings = append(b.Bindings, ingest.Binding{Principal: "role/admin", Type: "aws_workload_role", Workload: n, Kind: "aws_lambda", Used: when(0)})
	}
	return b
}

func TestOneFindingForARoleUsedByFourApplications(t *testing.T) {
	k := testkit.New(t)
	ten := k.Tenant("acme")
	k.Connect(ten, "aws1", "aws", "111122223333")
	k.Sync(ten, "aws1", "aws", company(), true, day0)
	k.Scan(ten, day0.Add(time.Minute))
	s := ten.Schema
	const f = "FROM {ispm_nhi_findings} WHERE rule_id = 'AWS-100'"
	if n := k.Int(s.SQL("SELECT count(*) " + f)); n != 1 {
		t.Fatalf("%d findings, want 1", n)
	}
	if n := k.Int(s.SQL("SELECT jsonb_array_length(affected_subjects) " + f)); n != 4 {
		t.Errorf("%d affected subjects, want 4", n)
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {ispm_subject_checks} WHERE rule_id = 'AWS-100' AND status = 'fail' AND inherited_key <> ''")); n != 4 {
		t.Errorf("%d inherited rows, want 4", n)
	}
}

// What a complete sync no longer finds is gone, and its findings with it.
func TestAMissingCredentialResolvesItsFindings(t *testing.T) {
	k := testkit.New(t)
	ten := k.Tenant("acme")
	k.Connect(ten, "aws1", "aws", "111122223333")
	k.Sync(ten, "aws1", "aws", company(), true, day0)
	k.Scan(ten, day0.Add(time.Minute))
	open := ten.Schema.SQL("SELECT count(*) FROM {ispm_nhi_findings} WHERE subject_id = (SELECT id FROM {credential} WHERE native_id = 'AKIA1') AND status = 'open'")
	before := k.Int(open)
	if before == 0 {
		t.Fatal("the old key has no findings")
	}
	b := company()
	b.Credentials = nil
	if r := k.Sync(ten, "aws1", "aws", b, true, day0.Add(time.Hour)); r.Deleted != 1 {
		t.Errorf("%d objects marked as gone, want 1", r.Deleted)
	}
	sum := k.Scan(ten, day0.Add(61*time.Minute))
	if n := k.Int(open); n != 0 {
		t.Errorf("%d findings of the deleted key are still open", n)
	}
	if sum.Resolved != before {
		t.Errorf("%d resolved, want %d", sum.Resolved, before)
	}
	// and it comes back as the same object
	k.Sync(ten, "aws1", "aws", company(), true, day0.Add(2*time.Hour))
	k.Scan(ten, day0.Add(121*time.Minute))
	if n := k.Int(open); n != before {
		t.Errorf("%d findings after the key came back, want %d", n, before)
	}
	if n := k.Int(ten.Schema.SQL("SELECT count(*) FROM {credential}")); n != 1 {
		t.Errorf("%d credential rows, want 1", n)
	}
}

// A sync that could not read everything proves nothing about what it missed.
func TestAPartialSyncLeavesResultsAlone(t *testing.T) {
	k := testkit.New(t)
	ten := k.Tenant("acme")
	k.Connect(ten, "aws1", "aws", "111122223333")
	k.Sync(ten, "aws1", "aws", company(), true, day0)
	first := k.Scan(ten, day0.Add(time.Minute))
	state := ten.Schema.SQL("SELECT string_agg(finding_id || status || coalesce(resolved_at::text,''), ',' ORDER BY finding_id) FROM {ispm_nhi_findings}")
	was := k.Text(state)
	if r := k.Sync(ten, "aws1", "aws", &ingest.Batch{}, false, day0.Add(time.Hour)); r.Deleted != 0 {
		t.Fatalf("a partial sync marked %d objects as gone", r.Deleted)
	}
	second := k.Scan(ten, day0.Add(61*time.Minute))
	if now := k.Text(state); now != was {
		t.Errorf("the findings changed")
	}
	if first.Score != second.Score || second.New != 0 || second.Resolved != 0 {
		t.Errorf("before %+v, after %+v", first, second)
	}
}

// The same facts give the same result, and a second scan adds nothing.
func TestScanTwiceIsTheSame(t *testing.T) {
	k := testkit.New(t)
	ten := k.Tenant("acme")
	k.Connect(ten, "aws1", "aws", "111122223333")
	k.Sync(ten, "aws1", "aws", company(), true, day0)
	a := k.Scan(ten, day0.Add(time.Minute))
	b := k.Scan(ten, day0.Add(2*time.Minute))
	if a.New == 0 || b.New != 0 || a.Score != b.Score || a.Open != b.Open {
		t.Errorf("first %+v, second %+v", a, b)
	}
}

// The numbers beside the score link to lists of the inventory, so they have
// to count what those lists show.
func TestCountsMeanTheSameAsTheInventory(t *testing.T) {
	k := testkit.New(t)
	ten := k.Tenant("acme")
	k.Connect(ten, "aws1", "aws", "111122223333")
	b := company()
	b.Principals = append(b.Principals, ingest.Principal{Native: "user/root-ci", Name: "root-ci", Type: "aws_iam_user", Privileged: true, Created: when(-400), Active: when(-200)})
	b.Credentials = append(b.Credentials, ingest.Credential{Native: "AKIA2", Name: "AKIA2", Type: "aws_access_key", Principal: "user/root-ci", Store: "aws_iam", Created: when(-400), Used: when(-200)})
	k.Sync(ten, "aws1", "aws", b, true, day0)
	k.Scan(ten, day0.Add(time.Minute))
	var admins, unowned, idle, wantAdmins, wantUnowned, wantIdle int
	if err := k.DB.Pool.QueryRow(t.Context(), ten.Schema.SQL(`SELECT (subjects_with->>'privileged')::int, (subjects_with->>'no_owner')::int, (subjects_with->>'inactive_90d')::int,
			(SELECT count(*) FROM {principal} WHERE is_privileged), (SELECT count(*) FROM {principal} WHERE owner_team IS NULL), (SELECT count(*) FROM {principal} WHERE last_active_at < now() - interval '90 days')
		FROM {ispm_nhi_dashboard_cache} WHERE platform = 'all'`)).Scan(&admins, &unowned, &idle, &wantAdmins, &wantUnowned, &wantIdle); err != nil {
		t.Fatal(err)
	}
	if admins != wantAdmins || unowned != wantUnowned || idle != wantIdle || admins != 2 || unowned != 1 || idle != 1 {
		t.Errorf("score page %d %d %d, inventory %d %d %d", admins, unowned, idle, wantAdmins, wantUnowned, wantIdle)
	}
}
