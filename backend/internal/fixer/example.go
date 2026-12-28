package fixer

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

// pretend is the hand of the example company. There is no platform behind it,
// so it changes the stored picture the way the next read would have done, and
// says so in the log.
type pretend struct {
	tx     pgx.Tx
	s      store.Schema
	tenant string
}

func (p *pretend) exec(ctx context.Context, q string, args ...any) (int64, error) {
	t, err := p.tx.Exec(ctx, p.s.SQL(q), args...)
	return t.RowsAffected(), err
}

func (p *pretend) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	log("Example: nothing outside of this workspace is changed", "")
	var n int64
	var err error
	before := State{}
	switch j.Action {
	case "aws.deactivate_key":
		n, err = p.exec(ctx, "UPDATE {credential} SET status = 'inactive' WHERE tenant_id = $1 AND id = $2 AND status = 'active'", p.tenant, j.ID)
	case "aws.quarantine", "aws.deny_escalation", "aws.deny_pass_role":
		name, _ := policy(j)
		actions, targets := []string{"*"}, []string{"*"}
		if j.Action == "aws.deny_escalation" {
			actions = j.Actions
		} else if j.Action == "aws.deny_pass_role" {
			actions, targets = []string{"iam:PassRole"}, j.Targets
		}
		id := "ent-" + ids.Hash(j.ID, name)[:24]
		before["id"] = id
		n, err = p.exec(ctx, `INSERT INTO {entitlement} (id, tenant_id, principal_id, source_type, source_ref, effect, actions, target_resources) VALUES ($1,$2,$3,'aws_inline_policy',$4,'deny',$5,$6)
			ON CONFLICT (id) DO UPDATE SET deleted_at = NULL, actions = excluded.actions, target_resources = excluded.target_resources`, id, p.tenant, j.ID, name, actions, targets)
	case "aws.block_public_bucket":
		n, err = p.exec(ctx, "UPDATE {resource} SET is_public = false WHERE tenant_id = $1 AND id = $2 AND is_public", p.tenant, j.ID)
	case "aws.require_imdsv2":
		n, err = p.fact(ctx, j.ID, "imds_v2_required", true)
	case "kubernetes.no_token":
		n, err = p.fact(ctx, j.ID, "automount_token", false)
	case "entra.own_tenant_only":
		if err = p.tx.QueryRow(ctx, p.s.SQL("SELECT coalesce(raw_payload->>'sign_in_audience', '') FROM {principal} WHERE tenant_id = $1 AND id = $2"), p.tenant, j.ID).Scan(ptr(before, "was")); err == nil {
			n, err = p.fact(ctx, j.ID, "sign_in_audience", "AzureADMyOrg")
		}
	case "entra.disable_app", "entra.disable_user", "okta.suspend_user", "okta.deactivate_app":
		n, err = p.exec(ctx, "UPDATE {principal} SET is_enabled = false WHERE tenant_id = $1 AND id = $2 AND is_enabled", p.tenant, j.ID)
	case "entra.remove_secret", "okta.revoke_token", "vault.revoke_token", "kong.delete_key":
		n, err = p.exec(ctx, "UPDATE {credential} SET deleted_at = now() WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL", p.tenant, j.ID)
	case "postgres.no_superuser", "rabbitmq.no_admin":
		n, err = p.exec(ctx, "UPDATE {role_assignment} a SET deleted_at = now() FROM {access_role} r WHERE r.id = a.role_id AND r.is_admin AND a.tenant_id = $1 AND a.assignee_id = $2 AND a.assignee_type = 'principal' AND a.deleted_at IS NULL", p.tenant, j.ID)
		if err == nil && j.Platform == "postgres" {
			_, err = p.exec(ctx, "UPDATE {principal} SET is_privileged = false WHERE tenant_id = $1 AND id = $2", p.tenant, j.ID)
		}
	case "rabbitmq.delete_guest":
		if n, err = p.exec(ctx, "UPDATE {principal} SET deleted_at = now() WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL", p.tenant, j.ID); err == nil {
			_, err = p.exec(ctx, "UPDATE {credential} SET deleted_at = now() WHERE tenant_id = $1 AND principal_id = $2 AND deleted_at IS NULL", p.tenant, j.ID)
		}
	default:
		return unknown(j)
	}
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrSame
	}
	return keep(before)
}

// ptr lets a value be read straight into a state.
func ptr(s State, key string) *into { return &into{s, key} }

type into struct {
	s   State
	key string
}

func (i *into) Scan(v any) error { i.s[i.key] = v; return nil }

func (p *pretend) fact(ctx context.Context, id, key string, v any) (int64, error) {
	b, err := json.Marshal(v)
	if err != nil {
		return 0, err
	}
	return p.exec(ctx, "UPDATE {principal} SET raw_payload = jsonb_set(coalesce(raw_payload, '{}'), ARRAY[$3::text], $4::jsonb) WHERE tenant_id = $1 AND id = $2 AND raw_payload->$3::text IS DISTINCT FROM $4::jsonb", p.tenant, id, key, string(b))
}

func (p *pretend) undo(ctx context.Context, j Job, before State, log Trace) error {
	log("Example: nothing outside of this workspace is changed", "")
	var err error
	switch j.Action {
	case "aws.deactivate_key":
		_, err = p.exec(ctx, "UPDATE {credential} SET status = 'active' WHERE tenant_id = $1 AND id = $2", p.tenant, j.ID)
	case "aws.quarantine", "aws.deny_escalation", "aws.deny_pass_role":
		_, err = p.exec(ctx, "UPDATE {entitlement} SET deleted_at = now() WHERE tenant_id = $1 AND id = $2", p.tenant, before["id"])
	case "aws.block_public_bucket":
		_, err = p.exec(ctx, "UPDATE {resource} SET is_public = true WHERE tenant_id = $1 AND id = $2", p.tenant, j.ID)
	case "aws.require_imdsv2":
		_, err = p.fact(ctx, j.ID, "imds_v2_required", false)
	case "kubernetes.no_token":
		_, err = p.fact(ctx, j.ID, "automount_token", true)
	case "entra.own_tenant_only":
		_, err = p.fact(ctx, j.ID, "sign_in_audience", before["was"])
	case "entra.disable_app", "entra.disable_user", "okta.suspend_user", "okta.deactivate_app":
		_, err = p.exec(ctx, "UPDATE {principal} SET is_enabled = true WHERE tenant_id = $1 AND id = $2", p.tenant, j.ID)
	case "postgres.no_superuser", "rabbitmq.no_admin":
		_, err = p.exec(ctx, "UPDATE {role_assignment} a SET deleted_at = NULL FROM {access_role} r WHERE r.id = a.role_id AND r.is_admin AND a.tenant_id = $1 AND a.assignee_id = $2 AND a.assignee_type = 'principal'", p.tenant, j.ID)
	default:
		return errors.New("this change cannot be taken back")
	}
	return err
}
