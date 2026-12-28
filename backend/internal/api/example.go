package api

import (
	"context"
	"errors"
	"time"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/demo"
	"github.com/deepalgorithms/nhi/internal/example"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// The example company belongs to the caller's own workspace, also while they
// are looking at it.

func (a *API) example(c *web.Ctx) (any, error) {
	if err := c.Params().Err(); err != nil {
		return nil, err
	}
	home, err := c.DB.TenantByID(c, c.User.Home)
	if err != nil {
		return nil, err
	}
	t, err := example.Of(c, c.DB, c.User.Home)
	if err != nil || t == nil {
		return obj{"state": "none", "open": false, "home": home.Name}, err
	}
	x := t.Settings.Example
	return obj{"state": x.State, "done": x.Done, "days": x.Days, "made_at": t.Created, "open": c.InExample(), "home": home.Name}, nil
}

func (a *API) makeExample(c *web.Ctx) (any, error) {
	home, err := c.DB.TenantByID(c, c.User.Home)
	if err != nil {
		return nil, err
	}
	t, err := example.Make(c, c.DB, home)
	if errors.Is(err, example.ErrThere) {
		return obj{"state": "preparing"}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := a.exampleNote(c, "example.made"); err != nil {
		return nil, err
	}
	go func() { // goes on when the browser is closed
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		defer cancel()
		example.Fill(ctx, a.db, t, a.actExample)
	}()
	return obj{"state": "preparing"}, nil
}

// actExample lets the people of the example use this very API. The tokens they
// get are signed with a key that exists only here.
func (a *API) actExample(ctx context.Context, t *store.Tenant, password string) error {
	quiet := *a.cfg
	quiet.JWTSecret = []byte(ids.Secret(48))
	auth, err := authn.New(&quiet, a.db)
	if err != nil {
		return err
	}
	return demo.Work(ctx, a.db, t, New(&quiet, a.db, auth).Handler(), password, time.Now())
}

func (a *API) dropExample(c *web.Ctx) (any, error) {
	if err := a.auth.Look(c, ""); err != nil {
		return nil, err
	}
	if err := example.Remove(c, c.DB, c.User.Home); err != nil {
		return nil, err
	}
	return obj{"state": "none"}, a.exampleNote(c, "example.removed")
}

func (a *API) openExample(c *web.Ctx) (any, error) {
	t, err := example.Of(c, c.DB, c.User.Home)
	if err != nil {
		return nil, err
	}
	if t == nil || t.Settings.Example.State != "ready" {
		return nil, web.Refuse(409, "EXAMPLE_NOT_READY", "The example company is not ready yet")
	}
	return nil, a.auth.Look(c, t.ID)
}

func (a *API) closeExample(c *web.Ctx) (any, error) { return nil, a.auth.Look(c, "") }

func (a *API) exampleNote(c *web.Ctx, action string) error {
	e := audit.By(c, action, "workspace", c.User.Home, "", nil)
	e.TenantID = c.User.Home
	return audit.Write(c, c.DB.Pool, c.DB.Registry, e)
}
