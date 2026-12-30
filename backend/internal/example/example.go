// Package example keeps the example company of a workspace: a workspace of its
// own, with its own schema, that shows every page with invented data. Nothing
// of it is ever stored beside real data, and removing it drops the schema.
package example

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/setup"
	"github.com/deepalgorithms/nhi/internal/store"
)

const (
	days    = 92 // ninety days, today, and what the people did
	patient = 2 * time.Minute
)

// ErrThere means that there is an example already, or one is on its way.
var ErrThere = errors.New("the example company exists already")

// Of is the example company of a workspace, nil when there is none.
func Of(ctx context.Context, db *store.DB, home string) (*store.Tenant, error) {
	var id string
	err := db.Pool.QueryRow(ctx, db.Registry.SQL("SELECT tenant_id FROM {tenant} WHERE slug = $1"), slug(home)).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	t, err := db.TenantByID(ctx, id)
	if err != nil || t == nil || t.Settings.Example == nil || t.Settings.Example.Of != home {
		return nil, err
	}
	if x := t.Settings.Example; x.State == "preparing" && time.Since(x.At) > patient {
		x.State = "failed" // whoever prepared it has stopped
	}
	return t, nil
}

func slug(home string) string { return "example-" + ids.Hash("example", home)[:16] }

// Make adds the workspace and returns at once; fill does the work. A failed
// one is replaced.
func Make(ctx context.Context, db *store.DB, home *store.Tenant) (*store.Tenant, error) {
	old, err := Of(ctx, db, home.ID)
	if err != nil {
		return nil, err
	}
	if old != nil {
		if old.Settings.Example.State != "failed" {
			return nil, ErrThere
		}
		if err := Remove(ctx, db, home.ID); err != nil {
			return nil, err
		}
	}
	t, err := setup.Tenant(ctx, db, slug(home.ID), "Aster Retail", "x_"+ids.Hash("example", home.ID)[:24], store.TenantSettings{
		Features: []string{"example"}, Example: &store.Example{Of: home.ID, State: "preparing", Days: days, At: time.Now()}})
	if err != nil {
		if again, _ := Of(ctx, db, home.ID); again != nil { // two people pressed the button
			return nil, ErrThere
		}
		return nil, err
	}
	return t, nil
}

// Work is what the people of the example do once its ninety days are played.
type Work func(ctx context.Context, t *store.Tenant, password string) error

// Fill plays the example company into its workspace. It takes about half a
// minute and says in the registry how far it is.
func Fill(ctx context.Context, db *store.DB, t *store.Tenant, work Work) {
	at := *t.Settings.Example
	say := func(state string, done int) {
		at.State, at.Done, at.At = state, done, time.Now()
		if _, err := db.Pool.Exec(ctx, db.Registry.SQL("UPDATE {tenant} SET settings = jsonb_set(settings, ARRAY['example'], $2), updated_at = now() WHERE tenant_id = $1"), t.ID, at); err != nil {
			slog.Error("example", "err", err)
		}
	}
	err := func() error {
		if err := demo.Play(ctx, db, t, time.Now(), func(day int, _ *engine.Summary) {
			if day%3 == 0 {
				say("preparing", day+91)
			}
		}); err != nil {
			return err
		}
		// They sign in once, to do their work, and never again.
		pw := ids.Secret(24)
		for _, p := range demo.People {
			if err := setup.User(ctx, db, t.Slug, p.Email, p.Name, p.Role, pw); err != nil {
				return err
			}
		}
		err := work(ctx, t, pw)
		_, off := db.Pool.Exec(ctx, db.Registry.SQL("UPDATE {dashboard_user} SET password_hash = NULL WHERE tenant_id = $1"), t.ID)
		return errors.Join(err, off)
	}()
	if err != nil {
		slog.Error("example company", "err", err)
		say("failed", at.Done)
		return
	}
	say("ready", days)
}

// Remove drops the example company of a workspace with all its data.
func Remove(ctx context.Context, db *store.DB, home string) error {
	t, err := Of(ctx, db, home)
	if err != nil || t == nil {
		return err
	}
	drop := func(tx pgx.Tx) error {
		// The name comes from the registry, from a row that says it is an example.
		if _, err := tx.Exec(ctx, "DROP SCHEMA IF EXISTS "+t.Schema.String()+" CASCADE"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, db.Registry.SQL("DELETE FROM {schema_migration} WHERE scope = $1"), t.Schema.String()); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, db.Registry.SQL("DELETE FROM {tenant} WHERE tenant_id = $1"), t.ID)
		return err
	}
	// While it is still being filled, the two can wait for each other, and the
	// database then ends one of them.
	for try := 1; ; try++ {
		var locked *pgconn.PgError
		if err = db.Tx(ctx, drop); try == 5 || !errors.As(err, &locked) || locked.Code != "40P01" {
			return err
		}
	}
}
