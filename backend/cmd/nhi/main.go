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
	"syscall"
	"time"

	"github.com/deepalgorithms/nhi/internal/api"
	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/setup"
	"github.com/deepalgorithms/nhi/internal/store"
)

const usage = `nhi: non-human identity security for every platform

  nhi serve                                   run the API and the worker
  nhi migrate                                 add the tables of this service, once and after an update
                                              (-workspace acme for one company, -print to only read the SQL)
  nhi tenant add  -slug acme -name "Acme"     add a workspace (-schema for an existing one)
                                              (-tenant when the data there names more than one company)
  nhi tenant list
  nhi user add    -workspace acme -email a@b.c -role admin   (password from NHI_PASSWORD or the terminal)
  nhi scan        -workspace acme             run the posture engine now
  nhi check       -workspace acme             which page has its data, and what is missing
  nhi demo                                    add two workspaces with example data
  nhi health                                  ask the running service whether it is well

Settings are read from the environment and from the file .env, see .env.example.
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
	if err := config.File(".env"); err != nil {
		return err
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
	company := f.String("tenant", "", "id of the company in the data that is there already")
	work := f.String("workspace", "", "slug of the workspace")
	email := f.String("email", "", "email address")
	show := f.Bool("print", false, "write the SQL out and change nothing")
	role := f.String("role", "viewer", "admin, operator, analyst or viewer")
	if err := f.Parse(rest); err != nil {
		return err
	}
	switch cmd {
	case "serve":
		return serve(ctx, cfg, db)
	case "migrate":
		return migrate(ctx, db, *work, *show, os.Stdout)
	case "tenant add":
		if _, err := db.MigrateRegistry(ctx); err != nil {
			return err
		}
		t, err := setup.TenantAs(ctx, db, *company, *slug, *name, *schema, store.TenantSettings{})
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
		if err := setup.User(ctx, db, *work, *email, *name, *role, pw); err != nil {
			return err
		}
		fmt.Printf("%s can sign in to %s as %s\n", *email, *work, *role)
		return nil
	case "check":
		t, err := db.TenantBySlug(ctx, *work)
		if err != nil {
			return err
		}
		if t == nil {
			return fmt.Errorf("no workspace %q", *work)
		}
		return setup.Check(ctx, db, t, os.Stdout)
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

// companies are the workspaces a command is meant for: the named one, or all.
func companies(ctx context.Context, db *store.DB, slug string) ([]*store.Tenant, error) {
	list, err := db.Tenants(ctx)
	if store.MissingTable(err) && slug == "" {
		return nil, nil // an empty database
	}
	if err != nil || slug == "" {
		return list, err
	}
	for _, t := range list {
		if t.Slug == slug {
			return []*store.Tenant{t}, nil
		}
	}
	return nil, fmt.Errorf("no workspace %q", slug)
}

func migrate(ctx context.Context, db *store.DB, slug string, show bool, out io.Writer) error {
	// first of all: a wrong name must not change anything
	list, err := companies(ctx, db, slug)
	if err != nil {
		return err
	}
	if show {
		sql, err := db.Script(ctx, list)
		if err == nil {
			_, err = io.WriteString(out, sql)
		}
		return err
	}
	done, err := db.MigrateRegistry(ctx)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "%s: %d files applied\n", db.Registry, len(done))
	for _, t := range list {
		done, err := db.MigrateTenant(ctx, t.Schema)
		if err != nil {
			return fmt.Errorf("%s: %w", t.Slug, err)
		}
		if err := catalog.Seed(ctx, db, t.Schema); err != nil {
			return fmt.Errorf("%s: %w", t.Slug, err)
		}
		fmt.Fprintf(out, "%s: %d files applied, %d guardrails\n", t.Schema, len(done), len(catalog.Rules))
	}
	return nil
}

func addDemo(ctx context.Context, cfg *config.Config, db *store.DB) error {
	if _, err := db.MigrateRegistry(ctx); err != nil {
		return err
	}
	pw := os.Getenv("NHI_DEMO_PASSWORD")
	if pw == "" {
		pw = ids.Secret(12)
	}
	t, err := setup.Tenant(ctx, db, "aster", "Aster Retail", "", store.TenantSettings{Features: []string{"example"}, Example: &store.Example{State: "preparing"}})
	if err != nil {
		return err
	}
	fmt.Println("Playing ninety days at Aster Retail, this takes about half a minute:")
	if err := demo.Play(ctx, db, t, time.Now(), func(day int, sum *engine.Summary) {
		if day%15 == 0 {
			fmt.Printf("  day %3d: %d identities, score %.1f, %d open findings\n", day, sum.Subjects, sum.Score, sum.Open)
		}
	}); err != nil {
		return err
	}
	if _, err := db.Pool.Exec(ctx, db.Registry.SQL("UPDATE {tenant} SET settings = settings - 'example' WHERE tenant_id = $1"), t.ID); err != nil { // the worker may look after it from now on
		return err
	}
	if _, err := setup.Tenant(ctx, db, "aster-labs", "Aster Labs", "", store.TenantSettings{}); err != nil {
		return err
	}
	for _, u := range demo.People {
		if err := setup.User(ctx, db, "aster", u.Email, u.Name, u.Role, pw); err != nil {
			return err
		}
	}
	if err := setup.User(ctx, db, "aster-labs", demo.People[0].Email, demo.People[0].Name, "admin", pw); err != nil {
		return err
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
