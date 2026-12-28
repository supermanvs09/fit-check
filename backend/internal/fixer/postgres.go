package fixer

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/connectors"
)

type database struct{ t connectors.Target }

type powers struct{ Super, CreateRole, BypassRLS bool }

func (p powers) none() bool { return !p.Super && !p.CreateRole && !p.BypassRLS }

func (d *database) check(ctx context.Context) []connectors.Step {
	c, err := d.t.Database(ctx)
	if err != nil {
		return []connectors.Step{failed("Signing in works", err)}
	}
	defer c.Close(context.WithoutCancel(ctx))
	var who string
	var super bool
	if err := c.QueryRow(ctx, "SELECT rolname, rolsuper FROM pg_roles WHERE rolname = current_user").Scan(&who, &super); err != nil {
		return []connectors.Step{failed("Signing in works", err)}
	}
	out := []connectors.Step{{Title: "Signing in works", OK: true, Detail: "As " + who}}
	if !super {
		return append(out, failed("It may change roles", fmt.Errorf("%s is no superuser, and only a superuser can take SUPERUSER away from a role", who)))
	}
	return append(out, connectors.Step{Title: "It may change roles", OK: true})
}

func (d *database) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	if j.Action != "postgres.no_superuser" {
		return unknown(j)
	}
	c, err := d.t.Database(ctx)
	if err != nil {
		return err
	}
	defer c.Close(context.WithoutCancel(ctx))
	// in one transaction, so that two people cannot take the last superuser away together
	return pgx.BeginFunc(ctx, c, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext('nhi-fixer'))"); err != nil {
			return err
		}
		var me bool
		var p powers
		var others int
		err := tx.QueryRow(ctx, `SELECT rolname = current_user, rolsuper, rolcreaterole, rolbypassrls, (SELECT count(*) FROM pg_roles o WHERE o.rolsuper AND o.rolcanlogin AND o.rolname <> $1) FROM pg_roles WHERE rolname = $1`, j.Native).Scan(&me, &p.Super, &p.CreateRole, &p.BypassRLS, &others)
		if errors.Is(err, pgx.ErrNoRows) {
			return errors.New("the role does not exist any more")
		}
		if err != nil {
			return err
		}
		log("Read the attributes of the role", "")
		switch {
		case p.none():
			return ErrSame
		case me:
			return errors.New("this is the role the fix signs in with. Give the one-click fix another one first")
		case p.Super && others == 0:
			return errors.New("it is the only superuser that can sign in. Make another one first")
		}
		if err := keep(State{"super": p.Super, "create_role": p.CreateRole, "bypass_rls": p.BypassRLS}); err != nil {
			return err
		}
		return alter(ctx, tx, j.Native, []string{"NOSUPERUSER", "NOCREATEROLE", "NOBYPASSRLS"}, log)
	})
}

func alter(ctx context.Context, tx pgx.Tx, role string, what []string, log Trace) error {
	q := "ALTER ROLE " + pgx.Identifier{role}.Sanitize() + " " + strings.Join(what, " ")
	if _, err := tx.Exec(ctx, q); err != nil {
		return err
	}
	log(q, "")
	return nil
}

func (d *database) undo(ctx context.Context, j Job, before State, log Trace) error {
	var what []string
	for k, v := range map[string]string{"super": "SUPERUSER", "create_role": "CREATEROLE", "bypass_rls": "BYPASSRLS"} {
		if before[k] == true {
			what = append(what, v)
		}
	}
	if len(what) == 0 {
		return errors.New("what was there before is not known")
	}
	c, err := d.t.Database(ctx)
	if err != nil {
		return err
	}
	defer c.Close(context.WithoutCancel(ctx))
	return pgx.BeginFunc(ctx, c, func(tx pgx.Tx) error { return alter(ctx, tx, j.Native, what, log) })
}
