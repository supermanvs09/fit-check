// Command nhi is the whole service: the API server, the worker and the tools
// to set it up.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/deepalgorithms/nhi/internal/api"
	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

const usage = `nhi: non-human identity security for every platform

  nhi serve                                   run the API and the worker
  nhi migrate                                 create or update all schemas
  nhi tenant add  -slug acme -name "Acme"     add a workspace (-schema for an existing one)
  nhi tenant list
  nhi user add    -workspace acme -email a@b.c -role admin   (password from NHI_PASSWORD or the terminal)
  nhi scan        -workspace acme             run the posture engine now
  nhi demo                                    add two workspaces with example data
  nhi health                                  ask the running service whether it is well

Settings are read from the environment, see .env.example.
`

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 0 {
		fmt.Print(usage)
		return nil
	}
	if args[0] == "health" {
		addr := os.Getenv("NHI_ADDR")
		if addr == "" {
			addr = ":8080"
		}
		return health(addr)
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stderr, nil)))
	db, err := store.Open(ctx, cfg)
	if err != nil {
		return err
	}
	defer db.Pool.Close()
	cmd := args[0]
	rest := args[1:]
	if (cmd == "tenant" || cmd == "user") && len(rest) > 0 {
		cmd, rest = cmd+" "+rest[0], rest[1:]
	}
	f := flag.NewFlagSet(cmd, flag.ContinueOnError)
	slug := f.String("slug", "", "short name in the address, for example acme")
	name := f.String("name", "", "name of the company or person")
	schema := f.String("schema", "", "data schema, made from the slug when empty")
	work := f.String("workspace", "", "slug of the workspace")
	email := f.String("email", "", "email address")
	role := f.String("role", "viewer", "admin, operator, analyst or viewer")
	if err := f.Parse(rest); err != nil {
		return err
	}
	switch cmd {
	case "serve":
		return serve(ctx, cfg, db)
	case "migrate":
		return migrate(ctx, db, os.Stdout)
	case "tenant add":
		if _, err := db.MigrateRegistry(ctx); err != nil {
			return err
		}
		t, err := addTenant(ctx, db, *slug, *name, *schema, store.TenantSettings{})
		if err == nil {
			fmt.Printf("workspace %s is ready, its data is in the schema %s\n", t.Slug, t.Schema)
		}
		return err
	case "tenant list":
		list, err := db.Tenants(ctx)
		for _, t := range list {
			fmt.Printf("%-24s %-32s %s\n", t.Slug, t.Name, t.Schema)
		}
		return err
	case "user add":
		pw := os.Getenv("NHI_PASSWORD")
		if pw == "" {
			fmt.Print("Password: ")
			if _, err := fmt.Scanln(&pw); err != nil {
				return err
			}
		}
		if err := addUser(ctx, db, *work, *email, *name, *role, pw); err != nil {
			return err
		}
		fmt.Printf("%s can sign in to %s as %s\n", *email, *work, *role)
		return nil
	case "scan":
		t, err := db.TenantBySlug(ctx, *work)
		if err != nil {
			return err
		}
		if t == nil {
			return fmt.Errorf("no workspace %q", *work)
		}
		sum, err := engine.Run(ctx, db, t, "command line", time.Now())
		if err == nil {
			fmt.Printf("%+v\n", *sum)
		}
		return err
	case "demo":
		return addDemo(ctx, cfg, db)
	}
	fmt.Print(usage)
	return fmt.Errorf("unknown command %q", cmd)
}

// health is what a container calls to learn whether its own server answers.
func health(addr string) error {
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	c := http.Client{Timeout: 4 * time.Second}
	res, err := c.Get("http://127.0.0.1:" + port + "/api/v1/health")
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("the service answered %s", res.Status)
	}
	return nil
}

func migrate(ctx context.Context, db *store.DB, out io.Writer) error {
	done, err := db.MigrateRegistry(ctx)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "%s: %d files applied\n", db.Registry, len(done))
	list, err := db.Tenants(ctx)
	if err != nil {
		return err
	}
	for _, t := range list {
		done, err := db.MigrateTenant(ctx, t.Schema)
		if err != nil {
			return fmt.Errorf("%s: %w", t.Slug, err)
		}
		if err := catalog.Seed(ctx, db, t.Schema); err != nil {
			return fmt.Errorf("%s: %w", t.Slug, err)
		}
		fmt.Fprintf(out, "%s: %d files applied, %d checks\n", t.Schema, len(done), len(catalog.Rules))
	}
	return nil
}

func addTenant(ctx context.Context, db *store.DB, slug, name, schema string, set store.TenantSettings) (*store.Tenant, error) {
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

func addUser(ctx context.Context, db *store.DB, slug, email, name, role, password string) error {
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

func addDemo(ctx context.Context, cfg *config.Config, db *store.DB) error {
	if _, err := db.MigrateRegistry(ctx); err != nil {
		return err
	}
	pw := os.Getenv("NHI_DEMO_PASSWORD")
	if pw == "" {
		pw = ids.Secret(12)
	}
	t, err := addTenant(ctx, db, "aster", "Aster Retail", "", store.TenantSettings{Features: []string{"example"}})
	if err != nil {
		return err
	}
	fmt.Println("Playing ninety days at Aster Retail, this takes about half a minute:")
	if err := demo.Play(ctx, db, t, time.Now(), os.Stdout); err != nil {
		return err
	}
	if _, err := addTenant(ctx, db, "aster-labs", "Aster Labs", "", store.TenantSettings{}); err != nil {
		return err
	}
	for _, u := range [][4]string{{"aster", "elena.rossi@aster.example", "Elena Rossi", "admin"}, {"aster", "priya.nair@aster.example", "Priya Nair", "operator"}, {"aster", "aisha.khan@aster.example", "Aisha Khan", "analyst"},
		{"aster", "daniel.osei@aster.example", "Daniel Osei", "viewer"}, {"aster-labs", "elena.rossi@aster.example", "Elena Rossi", "admin"}} {
		if err := addUser(ctx, db, u[0], u[1], u[2], u[3], pw); err != nil {
			return err
		}
	}
	quiet := *cfg // nothing of this run is kept, so any key will do
	quiet.JWTSecret, quiet.FieldKey = []byte(ids.Secret(48)), []byte(ids.Secret(48))[:32]
	auth, err := authn.New(&quiet, db)
	if err != nil {
		return err
	}
	if err := demo.Work(ctx, db, t, api.New(&quiet, db, auth).Handler(), pw, time.Now()); err != nil {
		return err
	}
	fmt.Printf("\nSign in as elena.rossi@aster.example (admin), priya.nair@ (operator), aisha.khan@ (analyst) or daniel.osei@ (viewer)\nPassword for all of them: %s\n", pw)
	return nil
}
