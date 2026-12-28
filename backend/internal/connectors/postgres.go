package connectors

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/deepalgorithms/nhi/internal/ingest"
)

type postgres struct{ cfg *pgx.ConnConfig }

func newPostgres(t Target, secret string) (reader, error) {
	user, pass, err := pair(secret, "user:password")
	if err != nil {
		return nil, err
	}
	u, err := url.Parse(t.Endpoint)
	if err != nil {
		return nil, errors.New("the address could not be read")
	}
	// only the address is taken over; options in it could load files of this server
	q := url.Values{"sslmode": {"verify-full"}, "connect_timeout": {"10"}, "application_name": {"nhi-reader"}}
	if m := u.Query().Get("sslmode"); m == "require" || t.Private && m == "disable" {
		q.Set("sslmode", m)
	}
	clean := url.URL{Scheme: "postgres", Host: u.Host, Path: u.Path, RawQuery: q.Encode()}
	cfg, err := pgx.ParseConfig(clean.String())
	if err != nil {
		return nil, errors.New("the address could not be read")
	}
	cfg.User, cfg.Password, cfg.Fallbacks = user, pass, nil
	cfg.DialFunc = t.dialer().DialContext
	if cfg.TLSConfig != nil {
		own, err := t.tls()
		if err != nil {
			return nil, err
		}
		if own.RootCAs != nil {
			cfg.TLSConfig.RootCAs = own.RootCAs
		}
	}
	cfg.RuntimeParams["default_transaction_read_only"] = "on"
	cfg.RuntimeParams["statement_timeout"] = "60000"
	return &postgres{cfg}, nil
}

func (p *postgres) open(ctx context.Context) (*pgx.Conn, error) {
	c, err := pgx.ConnectConfig(ctx, p.cfg)
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		if pe.Code == "28P01" || pe.Code == "28000" {
			return nil, ErrSignIn
		}
		return nil, errors.New(pe.Message)
	}
	if err != nil {
		return nil, reach(err)
	}
	return c, nil
}

func (p *postgres) check(ctx context.Context) (string, error) {
	c, err := p.open(ctx)
	if err != nil {
		return "", err
	}
	defer c.Close(ctx)
	var v, u string
	if err := c.QueryRow(ctx, "SELECT current_setting('server_version'), current_user").Scan(&v, &u); err != nil {
		return "", err
	}
	return "PostgreSQL " + v + ", signed in as " + u, nil
}

func (p *postgres) read(ctx context.Context, out *Result) error {
	c, err := p.open(ctx)
	if err != nil {
		return err
	}
	defer c.Close(ctx)
	b := out.Batch

	// the kind of password hash is only shown to superusers; the hash itself is never asked for
	hash, limited := map[string]string{}, map[string]bool{}
	rows, err := c.Query(ctx, "SELECT rolname, CASE WHEN rolpassword LIKE 'md5%' THEN 'md5' WHEN rolpassword LIKE 'SCRAM%' THEN 'scram-sha-256' ELSE '' END FROM pg_authid")
	if err == nil {
		var n, h string
		_, err = pgx.ForEachRow(rows, []any{&n, &h}, func() error { hash[n] = h; return nil })
	}
	seesHash := err == nil

	active := map[string]time.Time{}
	if rows, err = c.Query(ctx, "SELECT usename::text, max(coalesce(state_change, backend_start)) FROM pg_stat_activity WHERE usename IS NOT NULL GROUP BY 1"); err == nil {
		var n string
		var t *time.Time
		_, err = pgx.ForEachRow(rows, []any{&n, &t}, func() error {
			if t != nil {
				active[n] = *t
			}
			return nil
		})
	}
	if err != nil {
		out.skip("Sessions", errors.New("the reader is not a member of pg_monitor"))
	}

	// pg_hba: a role is limited when no rule that fits it accepts every address
	seesRules := false
	open := map[string]bool{}
	if rows, err = c.Query(ctx, "SELECT coalesce(user_name, '{}'), coalesce(address, '') FROM pg_hba_file_rules WHERE error IS NULL AND auth_method <> 'reject' AND type LIKE 'host%'"); err == nil {
		var users []string
		var addr string
		if _, err = pgx.ForEachRow(rows, []any{&users, &addr}, func() error {
			if addr == "all" || addr == "0.0.0.0" || addr == "::" {
				for _, u := range users {
					open[u] = true
				}
			}
			return nil
		}); err == nil {
			seesRules = true
		}
	}

	type role struct {
		Name                                       string
		Super, CreateRole, CreateDB, Login, Bypass bool
		Until                                      *time.Time
	}
	rows, err = c.Query(ctx, "SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolbypassrls, CASE WHEN isfinite(rolvaliduntil) THEN rolvaliduntil END FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%' ORDER BY 1")
	if err != nil {
		return err
	}
	roles, err := pgx.CollectRows(rows, pgx.RowToStructByPos[role])
	if err != nil {
		return err
	}
	login := map[string]bool{}
	attr := map[string]bool{}
	give := func(name, to string, admin bool, actions ...string) {
		if !attr[name] {
			attr[name] = true
			b.Roles = append(b.Roles, ingest.Role{Native: "attribute:" + name, Name: name, Type: "pg_group_role", Admin: admin, Builtin: true})
			b.Entitlements = append(b.Entitlements, ingest.Entitlement{Role: "attribute:" + name, Source: "pg_grant", Ref: "Attribute " + name, Actions: actions, Target: []string{"*"}, Admin: admin})
		}
		b.Assignments = append(b.Assignments, ingest.Assignment{Role: "attribute:" + name, Principal: to})
	}
	for _, r := range roles {
		if !r.Login {
			b.Roles = append(b.Roles, ingest.Role{Native: r.Name, Name: r.Name, Type: "pg_group_role", Admin: r.Super})
			continue
		}
		login[r.Name] = true
		facts := ingest.Facts{}
		if seesRules {
			limited[r.Name] = !open["all"] && !open[r.Name]
			facts["network_limited"] = limited[r.Name]
		}
		x := ingest.Principal{Native: r.Name, Name: r.Name, Type: "pg_role", Confidence: .8, Method: "platform_type", Source: "pg_authid", Facts: facts}
		if t, ok := active[r.Name]; ok {
			x.Active = &t
		}
		b.Principals = append(b.Principals, x)
		if !seesHash || hash[r.Name] != "" {
			k := ingest.Credential{Native: r.Name, Name: r.Name + " password", Type: "pg_password", Principal: r.Name, Store: "pg_authid", Expires: r.Until, LongLived: r.Until == nil, Facts: ingest.Facts{}}
			if seesHash {
				k.Facts["password_hash"] = hash[r.Name]
			}
			b.Credentials = append(b.Credentials, k)
		}
		if r.Super {
			give("SUPERUSER", r.Name, true, "*")
		} else if r.CreateRole {
			give("CREATEROLE", r.Name, false, "CREATEROLE")
		}
	}

	rows, err = c.Query(ctx, "SELECT g.rolname, m.rolname, g.rolcanlogin FROM pg_auth_members a JOIN pg_roles g ON g.oid = a.roleid JOIN pg_roles m ON m.oid = a.member WHERE m.rolcanlogin ORDER BY 1, 2")
	if err != nil {
		return err
	}
	var group, member string
	var also bool
	built := map[string]bool{}
	if _, err := pgx.ForEachRow(rows, []any{&group, &member, &also}, func() error {
		if !login[member] || also { // a membership in another login role is rare, and that role is an identity itself
			return nil
		}
		if strings.HasPrefix(group, "pg_") && !built[group] {
			built[group] = true
			b.Roles = append(b.Roles, ingest.Role{Native: group, Name: group, Type: "pg_group_role", Builtin: true})
		}
		b.Assignments = append(b.Assignments, ingest.Assignment{Role: group, Principal: member})
		return nil
	}); err != nil {
		return err
	}

	// grants on tables, one line per role, schema and set of rights
	rows, err = c.Query(ctx, `SELECT coalesce(g.rolname, 'PUBLIC'), coalesce(g.rolcanlogin, false), n.nspname, array_agg(DISTINCT a.privilege_type ORDER BY a.privilege_type), array_agg(DISTINCT n.nspname || '.' || c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
			CROSS JOIN LATERAL aclexplode(c.relacl) a LEFT JOIN pg_roles g ON g.oid = a.grantee
		WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg\_%' AND c.relkind IN ('r','v','m','p','f') AND a.grantee <> c.relowner GROUP BY 1, 2, 3 ORDER BY 1, 3`)
	if err != nil {
		return err
	}
	var name, schema string
	var canLogin bool
	var rights, tables []string
	if _, err := pgx.ForEachRow(rows, []any{&name, &canLogin, &schema, &rights, &tables}, func() error {
		if name == "PUBLIC" || strings.HasPrefix(name, "pg_") {
			return nil
		}
		e := ingest.Entitlement{Source: "pg_grant", Ref: "Grants in " + schema, Actions: append([]string{}, rights...), Target: append([]string{}, tables[:min(len(tables), 200)]...)}
		if canLogin {
			e.Principal = name
		} else {
			e.Role = name
		}
		b.Entitlements = append(b.Entitlements, e)
		return nil
	}); err != nil {
		return err
	}
	// owners can do everything with what they own
	rows, err = c.Query(ctx, `SELECT r.rolname, r.rolcanlogin, array_agg(n.nspname || '.' || c.relname ORDER BY 1) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_roles r ON r.oid = c.relowner
		WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg\_%' AND c.relkind IN ('r','v','m','p','f') AND NOT r.rolsuper GROUP BY 1, 2`)
	if err != nil {
		return err
	}
	if _, err := pgx.ForEachRow(rows, []any{&name, &canLogin, &tables}, func() error {
		e := ingest.Entitlement{Source: "pg_grant", Ref: "Owner", Actions: []string{"ALL"}, Target: append([]string{}, tables[:min(len(tables), 200)]...)}
		if canLogin {
			e.Principal = name
		} else {
			e.Role = name
		}
		b.Entitlements = append(b.Entitlements, e)
		return nil
	}); err != nil {
		return err
	}

	rows, err = c.Query(ctx, "SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema' ORDER BY 1")
	if err != nil {
		return err
	}
	_, err = pgx.ForEachRow(rows, []any{&name}, func() error {
		b.Resources = append(b.Resources, ingest.Resource{Native: name + ".*", Name: name, Type: "pg_schema", Sensitivity: "internal"})
		return nil
	})
	return err
}
