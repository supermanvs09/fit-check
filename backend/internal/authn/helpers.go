package authn

import (
	"encoding/json"

	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

func registryList(c *web.Ctx, q string, args ...any) (json.RawMessage, error) {
	return store.JSONList(c, c.DB.Pool, c.DB.Registry.SQL(q), args...)
}

func isUnique(err error) bool { return store.Unique(err) }

func me(c *web.Ctx, idle int) (any, error) {
	var out map[string]any
	raw, err := store.JSONOne(c, c.DB.Pool, c.DB.Registry.SQL(`SELECT id, email, full_name, role, tenant_id, auth_method, mfa_enabled,
		must_change_password, last_login_at, created_at, password_changed_at FROM {dashboard_user} WHERE id = $1`), c.User.ID)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	out["role"], out["status"], out["capabilities"] = c.User.Role, "active", authz.Capabilities(c.User.Role)
	return map[string]any{"user": out, "workspace": map[string]any{"slug": c.Tenant.Slug, "name": c.Tenant.Name,
		"mfa_required": c.Tenant.Settings.MFARequired, "sso": c.Tenant.Settings.SSO != nil, "example": c.InExample(), "idle_minutes": idle, "created_at": c.Tenant.Created}}, nil
}

func registryOne(c *web.Ctx, q string, args ...any) (json.RawMessage, error) {
	return store.JSONOne(c, c.DB.Pool, c.DB.Registry.SQL(q), args...)
}
