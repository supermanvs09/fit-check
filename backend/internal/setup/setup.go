// Package setup makes workspaces and their first accounts.
package setup

import (
	"context"
	"fmt"
	"strings"

	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

// Tenant adds a workspace with its own schema and its checks.
func Tenant(ctx context.Context, db *store.DB, slug, name, schema string, set store.TenantSettings) (*store.Tenant, error) {
	slug = strings.ToLower(strings.TrimSpace(slug))
	if slug == "" || name == "" {
		return nil, fmt.Errorf("-slug and -name are needed")
	}
	if schema == "" {
		schema = "t_" + strings.ReplaceAll(slug, "-", "_")
	}
	s, err := store.NewSchema(schema)
	if err != nil {
		return nil, err
	}
	if s == db.Registry {
		return nil, fmt.Errorf("%s is the registry", s)
	}
	if _, err := db.Pool.Exec(ctx, db.Registry.SQL("INSERT INTO {tenant} (tenant_id, slug, name, db_name, settings) VALUES ($1,$2,$3,$4,$5)"), ids.New("ten"), slug, name, schema, set); err != nil {
		if store.Unique(err) {
			return nil, fmt.Errorf("the workspace %s or the schema %s exists already", slug, schema)
		}
		return nil, err
	}
	t, err := db.TenantBySlug(ctx, slug)
	if err != nil {
		return nil, err
	}
	if _, err := db.MigrateTenant(ctx, s); err != nil {
		return nil, err
	}
	return t, catalog.Seed(ctx, db, s)
}

// User adds an account that signs in with a password.
func User(ctx context.Context, db *store.DB, slug, email, name, role, password string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	t, err := db.TenantBySlug(ctx, slug)
	if err != nil {
		return err
	}
	switch {
	case t == nil:
		return fmt.Errorf("no workspace %q", slug)
	case !strings.Contains(email, "@"):
		return fmt.Errorf("-email is needed")
	case !authz.Known(role):
		return fmt.Errorf("unknown role %q", role)
	}
	if err := authn.CheckNewPassword(password, email); err != nil {
		return err
	}
	_, err = db.Pool.Exec(ctx, db.Registry.SQL("INSERT INTO {dashboard_user} (id, tenant_id, email, full_name, password_hash, role, created_by) VALUES ($1,$2,$3,$4,$5,$6,'command line')"),
		ids.New("usr"), t.ID, email, name, authn.HashPassword(password), role)
	if store.Unique(err) {
		return fmt.Errorf("%s has an account in %s already", email, slug)
	}
	return err
}
