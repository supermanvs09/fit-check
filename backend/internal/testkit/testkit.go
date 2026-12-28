// Package testkit gives a test its own workspaces in a real Postgres, set
// with NHI_TEST_DATABASE_URL. Everything it makes is dropped afterwards.
package testkit

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/api"
	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/store"
)

// Password of every account Kit makes.
const Password = "orchard-lantern-42"

// Kit is one test's database.
type Kit struct {
	T    *testing.T
	Cfg  *config.Config
	DB   *store.DB
	Auth *authn.Service
	API  *api.API
	H    http.Handler
	hash string
}

// New makes a registry of its own.
func New(t *testing.T) *Kit {
	t.Helper()
	url := os.Getenv("NHI_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("NHI_TEST_DATABASE_URL is not set")
	}
	slog.SetDefault(slog.New(slog.NewTextHandler(io.Discard, nil)))
	cfg := &config.Config{DatabaseURL: url, RegistrySchema: "tr_" + strings.ToLower(ids.Secret(8)), JWTSecret: []byte(ids.Secret(48)), FieldKey: []byte(ids.Secret(48))[:32],
		AccessTTL: 15 * time.Minute, RefreshTTL: time.Hour, SessionMax: 24 * time.Hour, InsecureCookie: true, PublicURL: "http://localhost", SecretDir: t.TempDir()}
	cfg.RegistrySchema = strings.NewReplacer("-", "_").Replace(cfg.RegistrySchema)
	db, err := store.Open(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	k := &Kit{T: t, Cfg: cfg, DB: db, hash: authn.HashPassword(Password)}
	t.Cleanup(func() {
		k.drop(cfg.RegistrySchema)
		db.Pool.Close()
	})
	if _, err := db.MigrateRegistry(t.Context()); err != nil {
		t.Fatal(err)
	}
	if k.Auth, err = authn.New(cfg, db); err != nil {
		t.Fatal(err)
	}
	k.API = api.New(cfg, db, k.Auth)
	k.H = k.API.Handler()
	return k
}

func (k *Kit) drop(schema string) {
	if _, err := k.DB.Pool.Exec(context.Background(), "DROP SCHEMA IF EXISTS "+schema+" CASCADE"); err != nil {
		k.T.Error(err)
	}
}

// Tenant adds a workspace.
func (k *Kit) Tenant(slug string) *store.Tenant {
	k.T.Helper()
	schema := k.Cfg.RegistrySchema + "_" + strings.ReplaceAll(slug, "-", "_")
	s, err := store.NewSchema(schema)
	if err != nil {
		k.T.Fatal(err)
	}
	k.Exec(k.DB.Registry.SQL("INSERT INTO {tenant} (tenant_id, slug, name, db_name, settings) VALUES ($1,$2,$2,$3,'{}')"), ids.New("ten"), slug, schema)
	k.T.Cleanup(func() { k.drop(schema) })
	if _, err := k.DB.MigrateTenant(k.T.Context(), s); err != nil {
		k.T.Fatal(err)
	}
	if err := catalog.Seed(k.T.Context(), k.DB, s); err != nil {
		k.T.Fatal(err)
	}
	t, err := k.DB.TenantBySlug(k.T.Context(), slug)
	if err != nil {
		k.T.Fatal(err)
	}
	return t
}

// User adds an account.
func (k *Kit) User(t *store.Tenant, email, role string) {
	k.T.Helper()
	k.Exec(k.DB.Registry.SQL("INSERT INTO {dashboard_user} (id, tenant_id, email, full_name, password_hash, role, created_by) VALUES ($1,$2,$3,$3,$4,$5,'test')"), ids.New("usr"), t.ID, email, k.hash, role)
}

// Exec runs one statement.
func (k *Kit) Exec(q string, args ...any) {
	k.T.Helper()
	if _, err := k.DB.Pool.Exec(k.T.Context(), q, args...); err != nil {
		k.T.Fatalf("%s: %v", q, err)
	}
}

// Int reads one number.
func (k *Kit) Int(q string, args ...any) int {
	k.T.Helper()
	var n int
	if err := k.DB.Pool.QueryRow(k.T.Context(), q, args...).Scan(&n); err != nil {
		k.T.Fatalf("%s: %v", q, err)
	}
	return n
}

// Text reads one value.
func (k *Kit) Text(q string, args ...any) string {
	k.T.Helper()
	var s *string
	if err := k.DB.Pool.QueryRow(k.T.Context(), q, args...).Scan(&s); err != nil {
		k.T.Fatalf("%s: %v", q, err)
	}
	if s == nil {
		return ""
	}
	return *s
}

// Connect adds a connection.
func (k *Kit) Connect(t *store.Tenant, id, platform, scope string) {
	k.T.Helper()
	p := catalog.ByKey(platform)
	k.Exec(t.Schema.SQL("INSERT INTO {platform_connection} (id, tenant_id, platform, scope_type, scope_id, display_name, endpoint_url, credential_ref, capabilities, status, settings, created_by) VALUES ($1,$2,$3,$4,$5,$1,'https://example.test','env:X','{}','active','{}','test')"), id, t.ID, platform, p.ScopeType, scope)
	k.Exec(t.Schema.SQL("INSERT INTO {ispm_connection_settings} (tenant_id, connection_id, platform, updated_by) VALUES ($1,$2,$3,'test')"), t.ID, id, platform)
}

// Sync stores a batch as a finished run.
func (k *Kit) Sync(t *store.Tenant, conn, platform string, b *ingest.Batch, complete bool, at time.Time) ingest.Result {
	k.T.Helper()
	run, err := ingest.Start(k.T.Context(), k.DB, t, conn, "test", at)
	if err != nil {
		k.T.Fatal(err)
	}
	res, err := ingest.Apply(k.T.Context(), k.DB, ingest.Run{ID: run, Tenant: t, Connection: conn, Platform: platform, At: at, Complete: complete}, b)
	if err != nil {
		k.T.Fatal(err)
	}
	status := "complete"
	if !complete {
		status = "partial"
	}
	if err := ingest.Finish(k.T.Context(), k.DB, t, run, status, res, ingest.Problem{}, at.Add(time.Second)); err != nil {
		k.T.Fatal(err)
	}
	return res
}

// Scan runs the engine.
func (k *Kit) Scan(t *store.Tenant, at time.Time) *engine.Summary {
	k.T.Helper()
	s, err := engine.Run(k.T.Context(), k.DB, t, "test", at)
	if err != nil {
		k.T.Fatal(err)
	}
	return s
}

// Answer of a call.
type Answer struct {
	Status  int
	Success bool           `json:"success"`
	Message string         `json:"message"`
	Error   string         `json:"error"`
	Data    map[string]any `json:"-"`
	Raw     []byte
	Header  http.Header
}

// Call sends a request to the API. The token may be empty.
func (k *Kit) Call(token, method, path string, body any, head ...string) Answer {
	k.T.Helper()
	raw := []byte{}
	switch b := body.(type) {
	case nil:
	case string:
		raw = []byte(b)
	default:
		raw, _ = json.Marshal(b)
	}
	r := httptest.NewRequestWithContext(k.T.Context(), method, "/api/v1"+path, bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	for i := 0; i+1 < len(head); i += 2 {
		r.Header.Set(head[i], head[i+1])
	}
	w := httptest.NewRecorder()
	k.H.ServeHTTP(w, r)
	a := Answer{Status: w.Code, Raw: w.Body.Bytes(), Header: w.Header()}
	_ = json.Unmarshal(a.Raw, &a)
	var d struct {
		Data any `json:"data"`
	}
	_ = json.Unmarshal(a.Raw, &d)
	a.Data, _ = d.Data.(map[string]any)
	return a
}

// Login signs in and returns the token.
func (k *Kit) Login(slug, email string) string {
	k.T.Helper()
	a := k.Call("", "POST", "/login", map[string]string{"slug": slug, "email": email, "password": Password})
	if a.Status != 200 {
		k.T.Fatalf("login of %s: %d %s", email, a.Status, a.Raw)
	}
	return a.Data["token"].(string)
}

// Cookie is the refresh cookie an answer sets.
func (a Answer) Cookie() string {
	c, _, _ := strings.Cut(a.Header.Get("Set-Cookie"), ";")
	return c
}
