package fixer_test

import (
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/fixer"
	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/testkit"
)

// Every change also works in the example, and what can be taken back leaves
// the example as it was.
func TestEveryChangeInTheExample(t *testing.T) {
	k := testkit.New(t)
	ten := k.Tenant("acme")
	s := ten.Schema
	k.Connect(ten, "con", "aws", "111122223333")
	now := time.Now().UTC().Add(-time.Hour)
	k.Sync(ten, "con", "aws", &ingest.Batch{
		Principals:  []ingest.Principal{{Native: "p", Name: "p", Type: "aws_iam_user", Created: &now}},
		Credentials: []ingest.Credential{{Native: "c", Name: "c", Type: "aws_access_key", Principal: "p", Store: "aws_iam", Created: &now}},
		Roles:       []ingest.Role{{Native: "r", Name: "r", Type: "aws_managed_policy", Admin: true}},
		Assignments: []ingest.Assignment{{Role: "r", Principal: "p"}},
		Resources:   []ingest.Resource{{Native: "b", Name: "b", Type: "aws_s3_bucket", Public: true}},
	}, true, now)
	k.Exec(s.SQL(`UPDATE {principal} SET raw_payload = '{"automount_token": true, "imds_v2_required": false, "sign_in_audience": "AzureADMultipleOrgs"}'`))
	look := func(tx pgx.Tx) (x string) {
		if err := tx.QueryRow(t.Context(), s.SQL(`SELECT concat_ws(' | ', (SELECT concat_ws(' ', is_enabled, raw_payload, deleted_at IS NULL) FROM {principal}), (SELECT concat_ws(' ', status, deleted_at IS NULL) FROM {credential}), (SELECT is_public FROM {resource}),
			(SELECT count(*) FROM {role_assignment} WHERE deleted_at IS NULL), (SELECT count(*) FROM {entitlement} WHERE deleted_at IS NULL))`)).Scan(&x); err != nil {
			t.Fatal(err)
		}
		return
	}
	for _, q := range catalog.Quicks {
		kind := "principal"
		if slices.Contains([]string{"aws.deactivate_key", "entra.remove_secret", "okta.revoke_token", "vault.revoke_token", "kong.delete_key"}, q.Key) {
			kind = "credential"
		} else if q.Key == "aws.block_public_bucket" {
			kind = "resource"
		}
		j := fixer.Job{Action: q.Key, Platform: q.Platform, ID: k.Text(s.SQL("SELECT id FROM {" + kind + "}")), Actions: []string{"iam:PutRolePolicy"}, Targets: []string{"arn:x"}}
		for _, undo := range []bool{false, true} {
			if undo && q.Undo == "" {
				continue
			}
			tx, err := k.DB.Pool.Begin(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			before := look(tx)
			if err := fixer.Pretend(t.Context(), tx, s, ten.ID, j, undo); err != nil {
				t.Errorf("%s: %v", q.Key, err)
			} else if after := look(tx); (after == before) != undo {
				t.Errorf("%s, taken back %v: %s, then %s", q.Key, undo, before, after)
			}
			_ = tx.Rollback(t.Context())
		}
	}
}
