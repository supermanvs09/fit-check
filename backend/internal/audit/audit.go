// Package audit writes who did what. A row can be added, never changed.
package audit

import (
	"context"
	"net/netip"

	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// Entry is one line of the audit log.
type Entry struct {
	TenantID, ActorID, ActorEmail    string
	Action                           string // identity.owner_set
	TargetType, TargetID, TargetName string
	Outcome                          string // success, failure
	IP                               *netip.Addr
	Details                          map[string]any
}

// Write adds an entry. Use the transaction of the change it describes, so
// that neither exists without the other.
func Write(ctx context.Context, q store.Querier, reg store.Schema, e Entry) error {
	if e.Outcome == "" {
		e.Outcome = "success"
	}
	if e.Details == nil {
		e.Details = map[string]any{}
	}
	_, err := q.Exec(ctx, reg.SQL(`INSERT INTO {audit_log}
		(tenant_id, actor_id, actor_email, action, target_type, target_id, target_name, outcome, ip, details)
		VALUES (nullif($1,''), nullif($2,''), left($3,255), $4, $5, left($6,512), left($7,512), $8, $9, $10)`),
		e.TenantID, e.ActorID, e.ActorEmail, e.Action, e.TargetType, e.TargetID, e.TargetName, e.Outcome, e.IP, e.Details)
	return err
}

// By is an entry filled in with the caller of a request.
func By(c *web.Ctx, action, targetType, targetID, targetName string, details map[string]any) Entry {
	return Entry{TenantID: c.Tenant.ID, ActorID: c.User.ID, ActorEmail: c.User.Email, Action: action,
		TargetType: targetType, TargetID: targetID, TargetName: targetName, IP: c.IP(), Details: details}
}
