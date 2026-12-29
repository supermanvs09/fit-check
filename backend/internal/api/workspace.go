package api

import (
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/web"
)

// workspace is the page about the workspace itself: what it is called, how
// people sign in, and what an administrator should look after. It holds
// numbers of people, never who they are.
func (a *API) workspace(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	reg := c.DB.Registry
	var total, active, admins, second, password, quiet, locked int
	var conns, bad, part, paused, known, strangers, off, rules, oneClick int
	if err := web.Together(func() error {
		return c.DB.Pool.QueryRow(c, reg.SQL(`SELECT count(*), count(*) FILTER (WHERE is_active), count(*) FILTER (WHERE is_active AND role = 'admin'),
			count(*) FILTER (WHERE is_active AND (mfa_enabled OR auth_method <> 'local_password')), count(*) FILTER (WHERE is_active AND auth_method = 'local_password' AND NOT mfa_enabled),
			count(*) FILTER (WHERE is_active AND (last_login_at IS NULL OR last_login_at < now() - interval '30 days')), count(*) FILTER (WHERE locked_until > now())
		FROM {dashboard_user} WHERE tenant_id = $1`), c.Tenant.ID).Scan(&total, &active, &admins, &second, &password, &quiet, &locked)
	}, func() error {
		return c.DB.Pool.QueryRow(c, c.SQL(`SELECT n.total, n.bad, n.part, n.paused, (SELECT count(*) FROM {ispm_scope_registry} WHERE enabled),
			(SELECT count(*) FROM (SELECT DISTINCT l.platform, l.from_id FROM {ispm_subject_links} l WHERE l.tenant_id = $1 AND l.relation = 'can_assume' AND l.from_type = 'account' AND l.from_id <> '*'
				AND NOT EXISTS (SELECT 1 FROM {ispm_scope_registry} r WHERE r.platform = l.platform AND r.scope_id = l.from_id AND r.enabled)) x),
			(SELECT count(*) FROM {ispm_rule_weights} w WHERE NOT w.enabled AND w.platforms[1] = ANY(n.platforms)), (SELECT count(*) FROM {ispm_rule_weights} w WHERE w.platforms[1] = ANY(n.platforms)),
			(SELECT count(*) FROM {ispm_connection_settings} s JOIN {platform_connection} p ON p.id = s.connection_id WHERE s.tenant_id = $1 AND s.one_click_enabled AND p.deleted_at IS NULL)
		FROM (SELECT count(*) AS total, count(*) FILTER (WHERE status IN ('auth_failed','unreachable','error')) AS bad, count(*) FILTER (WHERE status = 'degraded') AS part, count(*) FILTER (WHERE status = 'suspended') AS paused,
			coalesce(array_agg(DISTINCT platform::text), '{}') AS platforms FROM {platform_connection} WHERE tenant_id = $1 AND deleted_at IS NULL) n`), c.Tenant.ID).
			Scan(&conns, &bad, &part, &paused, &known, &strangers, &off, &rules, &oneClick)
	}); err != nil {
		return nil, err
	}
	var sso any
	if s := c.Tenant.Settings.SSO; s != nil {
		sso = obj{"name": s.Name, "issuer": s.Issuer}
	}
	try, wait := authn.Lock()
	return obj{
		"id": c.Tenant.ID, "slug": c.Tenant.Slug, "name": c.Tenant.Name, "created_at": c.Tenant.Created, "example": c.InExample(),
		"mfa_required": c.Tenant.Settings.MFARequired, "sso": sso,
		"session":     obj{"idle_minutes": a.cfg.IdleMinutes, "max_hours": int(a.cfg.SessionMax.Hours())},
		"password":    obj{"min_length": authn.MinPassword, "tries": try, "lock_minutes": int(wait.Minutes())},
		"people":      obj{"total": total, "active": active, "admins": admins, "second_step": second, "password_only": password, "quiet": quiet, "locked": locked},
		"connections": obj{"total": conns, "bad": bad, "part": part, "paused": paused, "one_click": oneClick},
		"trusted":     obj{"known": known, "unknown": strangers},
		"guardrails":  obj{"total": rules, "off": off},
	}, nil
}

// changeWorkspace sets what an administrator may decide here. Everything else
// belongs to whoever runs the server.
func (a *API) changeWorkspace(c *web.Ctx) (any, error) {
	var in struct {
		Name *string `json:"name"`
		MFA  *bool   `json:"mfa_required"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if c.InExample() {
		return nil, web.InExample()
	}
	if in.Name == nil && in.MFA == nil {
		return nil, web.Bad("Nothing to change")
	}
	if in.Name != nil {
		if *in.Name = strings.TrimSpace(*in.Name); *in.Name == "" || len([]rune(*in.Name)) > 100 {
			return nil, web.Bad("Give the workspace a name of up to 100 characters")
		}
	}
	details := map[string]any{}
	if in.Name != nil && *in.Name != c.Tenant.Name {
		details["name"] = map[string]string{"from": c.Tenant.Name, "to": *in.Name}
	}
	if in.MFA != nil && *in.MFA != c.Tenant.Settings.MFARequired {
		details["mfa_required"] = map[string]bool{"from": c.Tenant.Settings.MFARequired, "to": *in.MFA}
	}
	if len(details) == 0 {
		return nil, nil
	}
	err := change(c, "workspace.changed", "workspace", c.Tenant.ID, c.Tenant.Name, details, func(tx pgx.Tx) error {
		_, err := tx.Exec(c, c.DB.Registry.SQL(`UPDATE {tenant} SET name = coalesce($2, name), settings = CASE WHEN $3::boolean IS NULL THEN settings ELSE jsonb_set(settings, ARRAY['mfa_required'], to_jsonb($3::boolean)) END, updated_at = now() WHERE tenant_id = $1`), c.Tenant.ID, in.Name, in.MFA)
		return err
	})
	if err == nil {
		a.auth.Forget(c.Tenant.ID)
	}
	return nil, err
}
