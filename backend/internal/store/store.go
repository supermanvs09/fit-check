// Package store is the database: the pool, the schema names and the migrations.
package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/migrations"
)

// Querier is a pool or a transaction.
type Querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// DB is the pool and the name of the registry schema.
type DB struct {
	Pool     *pgxpool.Pool
	Threats  *pgxpool.Pool // the database of the threat detection, nil if it is this one
	Registry Schema
}

// Schema is a checked schema name. It can only be made by NewSchema, so SQL
// built from it cannot carry anything else.
type Schema struct{ name string }

// NewSchema checks a schema name.
func NewSchema(name string) (Schema, error) {
	if !config.SafeIdentifier(name) {
		return Schema{}, fmt.Errorf("%q is not a valid schema name", name)
	}
	return Schema{name}, nil
}

func (s Schema) String() string { return s.name }

// SQL puts the schema in front of every table written as {table}:
// "SELECT * FROM {principal}" becomes "SELECT * FROM acme.principal". The few
// names of monitor.go stand for more than one table.
func (s Schema) SQL(q string) string {
	if s.name == "" {
		panic("store: query without a schema")
	}
	var b strings.Builder
	b.Grow(len(q) + 64)
	for i := 0; i < len(q); i++ {
		if q[i] == '{' {
			if j := strings.IndexByte(q[i:], '}'); j > 1 && tableName(q[i+1:i+j]) {
				if both, ok := s.combine(q[i+1 : i+j]); ok {
					b.WriteString(both)
					i += j
					continue
				}
				b.WriteString(s.name)
				b.WriteByte('.')
				b.WriteString(s.Table(q[i+1 : i+j]))
				i += j
				continue
			}
		}
		b.WriteByte(q[i])
	}
	return b.String()
}

func tableName(s string) bool {
	for _, c := range s {
		if (c < 'a' || c > 'z') && c != '_' {
			return false
		}
	}
	return s != ""
}

// Open connects to Postgres.
func Open(ctx context.Context, c *config.Config) (*DB, error) {
	pc, err := pgxpool.ParseConfig(c.DatabaseURL)
	if err != nil {
		return nil, errors.New("the address of the database could not be read")
	}
	if pc.MaxConns < 16 {
		pc.MaxConns = 16
	}
	pc.ConnConfig.RuntimeParams["statement_timeout"] = "25000"
	pc.ConnConfig.RuntimeParams["application_name"] = "nhi"
	// Compiling a query costs more than it saves: ours are short and there are many.
	pc.ConnConfig.RuntimeParams["jit"] = "off"
	// The database may be far away, and a new connection costs several trips to it.
	pc.MinConns = max(pc.MinConns, 6)
	pc.MinIdleConns = max(pc.MinIdleConns, 3)
	// The driver would try every connection that rested for a second before it is
	// used again, which is one more trip for nearly every press of a person.
	pc.ShouldPing = func(_ context.Context, p pgxpool.ShouldPingParams) bool { return p.IdleDuration > time.Minute }
	pool, err := pgxpool.NewWithConfig(ctx, pc)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("database not reachable: %w", err)
	}
	reg, err := NewSchema(c.RegistrySchema)
	if err != nil {
		return nil, err
	}
	d := &DB{Pool: pool, Registry: reg}
	if c.ThreatsURL != "" {
		tc, err := pgxpool.ParseConfig(c.ThreatsURL)
		if err != nil {
			return nil, errors.New("NHI_ITDR_DATABASE_URL could not be read")
		}
		tc.ConnConfig.RuntimeParams["statement_timeout"] = "25000"
		tc.ConnConfig.RuntimeParams["application_name"] = "nhi"
		tc.ConnConfig.RuntimeParams["jit"] = "off"
		if d.Threats, err = pgxpool.NewWithConfig(ctx, tc); err != nil {
			return nil, err
		}
		if err := d.Threats.Ping(ctx); err != nil {
			pool.Close()
			d.Threats.Close()
			return nil, fmt.Errorf("database of the threat detection not reachable: %w", err)
		}
	}
	return d, nil
}

// Copy is what was collected until now, for a query that runs while more is added.
func (a *Args) Copy() *Args { return &Args{List: append([]any{}, a.List...)} }

// Args collects bind parameters. Values never reach the SQL text.
type Args struct{ List []any }

// Add keeps v and returns its placeholder.
func (a *Args) Add(v any) string {
	a.List = append(a.List, v)
	return fmt.Sprintf("$%d", len(a.List))
}

// Direct sends a query that only reads together with its values. Preparing it
// first would cost one more trip to the database, on every connection anew.
func Direct(args []any) []any { return append([]any{pgx.QueryExecModeExec}, args...) }

// List and One wrap a query so that it answers with one JSON value: all rows
// as an array, or the first one as an object.
func List(sql string) string {
	return "SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (" + sql + ") t"
}

// One is List for the first row alone.
func One(sql string) string { return "SELECT row_to_json(t) FROM (" + sql + ") t LIMIT 1" }

// JSONList runs a query and returns its rows as a JSON array of objects.
func JSONList(ctx context.Context, q Querier, sql string, args ...any) (json.RawMessage, error) {
	var out json.RawMessage
	err := q.QueryRow(ctx, List(sql), Direct(args)...).Scan(&out)
	return out, err
}

// JSONOne runs a query and returns its first row as a JSON object, or nil.
func JSONOne(ctx context.Context, q Querier, sql string, args ...any) (json.RawMessage, error) {
	var out json.RawMessage
	err := q.QueryRow(ctx, One(sql), Direct(args)...).Scan(&out)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return out, err
}

// MissingTable reports whether the error says that a table or column is not
// there: the tenant's schema has not been migrated.
func MissingTable(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && (pe.Code == "42P01" || pe.Code == "42703" || pe.Code == "3F000")
}

// Unique reports whether the error is a broken unique rule.
func Unique(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == "23505"
}

// Tx runs f in a transaction.
func (d *DB) Tx(ctx context.Context, f func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, d.Pool, f)
}

// MigrateRegistry brings the registry schema up to date.
func (d *DB) MigrateRegistry(ctx context.Context) ([]string, error) {
	return d.migrate(ctx, "registry", "registry", d.Registry)
}

// MigrateTenant brings one tenant's schema up to date.
func (d *DB) MigrateTenant(ctx context.Context, s Schema) ([]string, error) {
	return d.migrate(ctx, "tenant", s.name, s)
}

// Prepared leaves out the companies whose schema has not been migrated. This
// service does nothing in those, not even reading in the background.
func (d *DB) Prepared(ctx context.Context, list []*Tenant) (ready, waiting []*Tenant, err error) {
	files, err := fs.Glob(migrations.Files, "tenant/*.sql")
	if err != nil {
		return nil, nil, err
	}
	var done []string
	err = d.Pool.QueryRow(ctx, d.Registry.SQL("SELECT coalesce(array_agg(scope), '{}') FROM (SELECT scope FROM {schema_migration} WHERE name = ANY($1) GROUP BY scope HAVING count(*) = $2) x"), files, len(files)).Scan(&done)
	if err != nil && !MissingTable(err) {
		return nil, nil, err
	}
	for _, t := range list {
		if slices.Contains(done, t.Schema.name) {
			ready = append(ready, t)
		} else {
			waiting = append(waiting, t)
		}
	}
	return ready, waiting, nil
}

// change is one file of the migrations, written out for one schema.
type change struct{ file, sum, sql string }

func (d *DB) changes(ctx context.Context, dir string, s Schema) ([]change, error) {
	files, err := fs.Glob(migrations.Files, dir+"/*.sql")
	if err != nil {
		return nil, err
	}
	sort.Strings(files)
	names := []string{"{{registry}}", d.Registry.name}
	if dir == "tenant" {
		if err := d.LookNow(ctx, s); err != nil {
			return nil, err
		}
		names = append(names, "{{foreign}}", fmt.Sprint(s.Scanned()))
		if s.Scanned() {
			names = append(names, "ispm_", ownPosture+"ispm_") // tables and indexes, see posture.go
		}
	}
	r := strings.NewReplacer(append(names, "{{schema}}", s.name)...)
	var out []change
	for _, f := range files {
		raw, err := migrations.Files.ReadFile(f)
		if err != nil {
			return nil, err
		}
		out = append(out, change{f, ids.Hash(string(raw)), r.Replace(string(raw))})
	}
	return out, nil
}

// Script is the SQL of the migrations as it would run, to be read first.
func (d *DB) Script(ctx context.Context, list []*Tenant) (string, error) {
	var b strings.Builder
	add := func(dir string, s Schema) error {
		all, err := d.changes(ctx, dir, s)
		for _, c := range all {
			fmt.Fprintf(&b, "-- %s, for the schema %s\n%s\n\n", c.file, s.name, strings.TrimSpace(c.sql))
		}
		return err
	}
	if err := add("registry", d.Registry); err != nil {
		return "", err
	}
	for _, t := range list {
		if err := add("tenant", t.Schema); err != nil {
			return "", err
		}
	}
	return b.String(), nil
}

func (d *DB) migrate(ctx context.Context, dir, scope string, s Schema) ([]string, error) {
	files, err := d.changes(ctx, dir, s)
	if err != nil {
		return nil, err
	}
	var done []string
	err = d.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SET LOCAL statement_timeout = 0"); err != nil {
			return err
		}
		// two servers starting together must not run the same file twice
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "nhi-migrate-"+scope); err != nil {
			return err
		}
		applied := map[string]string{}
		rows, err := tx.Query(ctx, "SELECT to_regclass($1) IS NOT NULL", d.Registry.name+".schema_migration")
		if err != nil {
			return err
		}
		known := false
		for rows.Next() {
			if err := rows.Scan(&known); err != nil {
				return err
			}
		}
		rows.Close()
		if known {
			rows, err := tx.Query(ctx, d.Registry.SQL("SELECT name, checksum FROM {schema_migration} WHERE scope = $1"), scope)
			if err != nil {
				return err
			}
			for rows.Next() {
				var n, c string
				if err := rows.Scan(&n, &c); err != nil {
					return err
				}
				applied[n] = c
			}
			rows.Close()
		}
		for _, f := range files {
			if applied[f.file] == f.sum {
				continue
			}
			if _, err := tx.Exec(ctx, f.sql); err != nil {
				return fmt.Errorf("%s: %w", f.file, err)
			}
			if _, err := tx.Exec(ctx, d.Registry.SQL(`INSERT INTO {schema_migration} (scope, name, checksum) VALUES ($1,$2,$3)
				ON CONFLICT (scope, name) DO UPDATE SET checksum = excluded.checksum, applied_at = now()`), scope, f.file, f.sum); err != nil {
				return err
			}
			done = append(done, f.file)
		}
		return nil
	})
	return done, err
}

// Tenant is one row of the registry.
type Tenant struct {
	ID       string
	Slug     string
	Name     string
	Status   string
	Schema   Schema
	Settings TenantSettings
	Created  time.Time
}

// TenantSettings is what tenant.settings may hold.
type TenantSettings struct {
	MFARequired bool         `json:"mfa_required"`
	SSO         *SSOSettings `json:"sso,omitempty"`
	Features    []string     `json:"features,omitempty"`
	Example     *Example     `json:"example,omitempty"`
	// Where the threat detection keeps this company, if it is not one of the
	// names that are tried, and the id it knows the company by.
	IncidentSchema string `json:"itdr_schema,omitempty"`
	IncidentTenant string `json:"itdr_tenant_id,omitempty"`
}

// Example marks the workspace that holds the example company of another one.
type Example struct {
	Of    string    `json:"of"`    // the workspace it was made for
	State string    `json:"state"` // preparing, ready, failed
	Done  int       `json:"done"`  // days played, of Days
	Days  int       `json:"days"`
	At    time.Time `json:"at"` // when State or Done last changed
}

// SSOSettings is the company's sign-in provider. The client secret is kept
// outside and only named here.
type SSOSettings struct {
	Type      string `json:"type"` // oidc
	Name      string `json:"name"`
	Issuer    string `json:"issuer"`
	ClientID  string `json:"client_id"`
	SecretRef string `json:"secret_ref"`
}

// Another service may have made the registry, and left empty what it did not need.
const tenantCols = "tenant_id, slug, name, coalesce(status, 'active'), coalesce(db_name, ''), coalesce(settings, '{}'::jsonb), created_at"

func scanTenant(row pgx.Row) (*Tenant, error) {
	var t Tenant
	var db string
	var settings []byte
	if err := row.Scan(&t.ID, &t.Slug, &t.Name, &t.Status, &db, &settings, &t.Created); err != nil {
		return nil, err
	}
	s, err := NewSchema(db)
	if err != nil {
		return nil, err
	}
	t.Schema = s
	if err := json.Unmarshal(settings, &t.Settings); err != nil {
		return nil, fmt.Errorf("tenant %s: settings: %w", t.ID, err)
	}
	return &t, nil
}

// TenantBySlug finds a tenant by its workspace name; nil when there is none.
func (d *DB) TenantBySlug(ctx context.Context, slug string) (*Tenant, error) {
	return d.looked(ctx)(scanTenant(d.Pool.QueryRow(ctx, d.Registry.SQL("SELECT "+tenantCols+" FROM {tenant} WHERE slug = $1"), slug)))
}

// TenantByID finds a tenant by id; nil when there is none.
func (d *DB) TenantByID(ctx context.Context, id string) (*Tenant, error) {
	return d.looked(ctx)(scanTenant(d.Pool.QueryRow(ctx, d.Registry.SQL("SELECT "+tenantCols+" FROM {tenant} WHERE tenant_id = $1"), id)))
}

// AddTenant writes a new row into the registry. Some registries count their
// rows with a column of their own, id, which then holds the same id.
func (d *DB) AddTenant(ctx context.Context, id, slug, name, schema string, set TenantSettings) error {
	var own bool
	if err := d.Pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'tenant' AND column_name = 'id')", d.Registry.name).Scan(&own); err != nil {
		return err
	}
	q := "INSERT INTO {tenant} (tenant_id, slug, name, db_name, settings) VALUES ($1,$2,$3,$4,$5)"
	if own {
		q = "INSERT INTO {tenant} (id, tenant_id, slug, name, db_name, settings) VALUES ($1,$1,$2,$3,$4,$5)"
	}
	_, err := d.Pool.Exec(ctx, d.Registry.SQL(q), id, slug, name, schema, set)
	return err
}

// Tenants lists every tenant that is in use.
func (d *DB) Tenants(ctx context.Context) ([]*Tenant, error) {
	rows, err := d.Pool.Query(ctx, d.Registry.SQL("SELECT "+tenantCols+" FROM {tenant} WHERE coalesce(status, 'active') = 'active' AND db_name IS NOT NULL ORDER BY slug"))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*Tenant
	for rows.Next() {
		t, err := scanTenant(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	rows.Close()
	for _, t := range out {
		if err := d.Look(ctx, t.Schema); err != nil {
			return nil, err
		}
	}
	return out, rows.Err()
}

// looked also checks whether the monitor works in the schema of the tenant.
func (d *DB) looked(ctx context.Context) func(*Tenant, error) (*Tenant, error) {
	return func(t *Tenant, err error) (*Tenant, error) {
		if t, err = noRows(t, err); t == nil || err != nil {
			return t, err
		}
		return t, d.Look(ctx, t.Schema)
	}
}

func noRows[T any](v *T, err error) (*T, error) {
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return v, err
}
