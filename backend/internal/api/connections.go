package api

import (
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/connectors"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// lastRead is when a connection was read to the end. A discovery service may
// say so only in the row of the run.
const lastRead = "greatest(n.last_full_sync, (SELECT max(r.finished_at) FROM {sync_run} r WHERE r.connection_id = n.id AND n.created_by IS NULL AND lower(r.status) IN ('complete','completed','success','succeeded')))"

const connectionCols = `n.id, n.platform, n.scope_type, n.scope_id, n.display_name, n.datacenter_location AS region, n.endpoint_url, n.credential_ref, n.capabilities, n.status, n.environment, n.settings, n.sync_interval_minutes, ` + lastRead + ` AS last_full_sync, n.last_error, n.last_checked_at, n.check_result, n.created_by, n.created_at,
	coalesce((n.settings->>'example')::boolean, false) AS is_example, n.created_by IS NULL AS read_elsewhere,
	(SELECT count(*) FROM {principal} p WHERE p.connection_id = n.id AND p.deleted_at IS NULL AND p.identity_class <> 'human') AS identities, (SELECT count(*) FROM {principal} p WHERE p.connection_id = n.id AND p.deleted_at IS NULL AND p.identity_class = 'human') AS people,
	(SELECT count(*) FROM {credential} k WHERE k.connection_id = n.id AND k.deleted_at IS NULL) AS credentials,
	(SELECT count(*) FROM {ispm_nhi_findings} f WHERE f.tenant_id = n.tenant_id AND f.connection_id = n.id AND f.status = 'open') AS open_findings,
	(SELECT round(avg(score), 1) FROM {ispm_subject_posture} s WHERE s.tenant_id = n.tenant_id AND s.connection_id = n.id) AS score,
	(SELECT row_to_json(x) FROM (SELECT r.id, r.status, r.run_type, r.started_at, r.finished_at, r.objects_seen, r.objects_written, r.objects_deleted, r.error_detail->>'message' AS error, r.requested_by FROM {sync_run} r WHERE r.connection_id = n.id ORDER BY r.started_at DESC LIMIT 1) x) AS last_run,
	(SELECT coalesce(json_agg(json_build_object('id', x.id, 'status', x.status, 'at', x.started_at) ORDER BY x.started_at), '[]') FROM (SELECT r.id, r.status, r.started_at FROM {sync_run} r WHERE r.connection_id = n.id ORDER BY r.started_at DESC LIMIT 14) x) AS recent,
	coalesce((SELECT s.one_click_enabled FROM {ispm_connection_settings} s WHERE s.tenant_id = n.tenant_id AND s.connection_id = n.id), false) AS one_click,
	CASE WHEN n.status <> 'suspended' AND n.created_by IS NOT NULL THEN (SELECT greatest(now(), max(r.started_at) + n.sync_interval_minutes * interval '1 minute') FROM {sync_run} r WHERE r.connection_id = n.id) END AS next_read`

// troubleFirst puts what needs somebody at the top.
const troubleFirst = "array_position(ARRAY['auth_failed','unreachable','error','degraded','active','suspended'], n.status::text), n.platform, lower(n.display_name), n.id"

var cannotRead = []string{"auth_failed", "unreachable", "error"}

// connections is the page of all of them. The numbers of the rows on the page
// are counted for those rows alone.
func (a *API) connections(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, platforms, status := p.Page(), p.Text("search"), p.CSV("platform"), p.Enum("status", "", "active", "degraded", "suspended", "bad")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	base := "n.tenant_id = " + args.Add(c.Tenant.ID) + " AND n.deleted_at IS NULL"
	w := base + search(args, q, "n.display_name", "n.scope_id", "n.environment") + anyOf(args, "n.platform", platforms) + anyOf(args, "n.status", map[string][]string{"bad": cannotRead, "active": {"active"}, "degraded": {"degraded"}, "suspended": {"suspended"}}[status])
	out := listSoon(c, pg, "n.id", connectionCols, "{platform_connection} n WHERE "+w, troubleFirst, args)
	args = &store.Args{List: args.List[:1]}
	return a.counted(c, out, `SELECT count(*) AS total, count(*) FILTER (WHERE status IN ('auth_failed','unreachable','error')) AS bad, count(*) FILTER (WHERE status = 'degraded') AS part, count(*) FILTER (WHERE status = 'suspended') AS paused, max(`+lastRead+`) AS last_read,
		(SELECT json_build_object('all', count(*), 'good', count(*) FILTER (WHERE lower(r.status) IN ('complete','completed','success','succeeded'))) FROM {sync_run} r WHERE r.tenant_id = $1 AND r.finished_at > now() - interval '7 days') AS reads,
		(SELECT count(*) FROM {principal} p WHERE p.tenant_id = $1 AND p.deleted_at IS NULL AND p.identity_class <> 'human') AS identities,
		(SELECT coalesce(json_agg(x), '[]') FROM (SELECT platform AS type, count(*) AS count FROM {platform_connection} n WHERE `+base+` GROUP BY 1 ORDER BY 2 DESC, 1) x) AS platforms FROM {platform_connection} n WHERE `+base, args)
}

// connectionNames is what the choices of the whole console need to know about
// the connections: what they are called and whether one is being read.
func (a *API) connectionNames(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	return c.List(`SELECT n.id, n.platform, n.display_name, n.scope_id, n.status, `+lastRead+` AS last_full_sync, coalesce((n.settings->>'example')::boolean, false) AS is_example, r.last_run, coalesce(p.n, 0) AS identities
		FROM {platform_connection} n LEFT JOIN LATERAL (SELECT json_build_object('id', r.id, 'status', r.status, 'finished_at', r.finished_at) AS last_run FROM {sync_run} r WHERE r.connection_id = n.id ORDER BY r.started_at DESC LIMIT 1) r ON true
		LEFT JOIN (SELECT connection_id, count(*) AS n FROM {principal} WHERE tenant_id = $1 AND deleted_at IS NULL AND identity_class <> 'human' GROUP BY 1) p ON p.connection_id = n.id
		WHERE n.tenant_id = $1 AND n.deleted_at IS NULL ORDER BY `+troubleFirst+` LIMIT 5000`, c.Tenant.ID)
}

func (a *API) connection(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	out, err := c.One("SELECT "+connectionCols+`, (SELECT s.required_approvals FROM {ispm_connection_settings} s WHERE s.tenant_id = n.tenant_id AND s.connection_id = n.id) AS required_approvals,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT r.id, r.status, r.run_type, r.started_at, r.finished_at, r.objects_seen, r.objects_written, r.objects_deleted, r.error_detail->>'message' AS error, r.requested_by, (SELECT count(*) FROM {object_change} o WHERE o.sync_run_id = r.id) AS changes
				FROM {sync_run} r WHERE r.connection_id = n.id ORDER BY r.started_at DESC LIMIT 30) x) AS runs,
			(SELECT coalesce(json_agg(x), '[]') FROM (SELECT o.kind, o.type, count(*) AS count FROM {object_index} o WHERE o.connection_id = n.id AND o.deleted_at IS NULL GROUP BY 1, 2 ORDER BY 3 DESC, 2) x) AS objects
		FROM {platform_connection} n WHERE n.tenant_id = $1 AND n.id = $2 AND n.deleted_at IS NULL`, c.Tenant.ID, c.R.PathValue("id"))
	if err == nil && out == nil {
		return nil, web.Missing("CONNECTION_NOT_FOUND", "This connection does not exist any more")
	}
	return out, err
}

type connectionInput struct {
	Platform    string          `json:"platform"`
	Scope       string          `json:"scope_id"`
	Name        *string         `json:"display_name"`
	Endpoint    *string         `json:"endpoint_url"`
	Secret      *string         `json:"credential_ref"`
	Region      *string         `json:"region"`
	Environment *string         `json:"environment"`
	Interval    *int            `json:"sync_interval_minutes"`
	Settings    *map[string]any `json:"settings"`
	Paused      *bool           `json:"paused"`
	Approvals   *map[string]int `json:"required_approvals"`
}

// checkConnectionInput refuses what could not work or would be unsafe. The
// secret itself never comes here, only the name of the place it is kept in,
// and only places that belong to this workspace.
func (a *API) checkConnectionInput(c *web.Ctx, p *catalog.Platform, in *connectionInput) error {
	for _, v := range []*string{in.Name, in.Endpoint, in.Secret, in.Region, in.Environment} {
		if v != nil {
			*v = strings.TrimSpace(*v)
		}
	}
	if in.Name != nil && (*in.Name == "" || len(*in.Name) > 255) {
		return web.Bad("Enter a name of at most 255 characters")
	}
	if in.Environment != nil && !oneOf(*in.Environment, "", "production", "staging", "development", "test") {
		return web.Bad("environment must be production, staging, development or test")
	}
	if in.Interval != nil && (*in.Interval < 15 || *in.Interval > 10_080) {
		return web.Bad("A sync can run at most every 15 minutes and at least once a week")
	}
	if in.Endpoint != nil {
		if p.Fixed {
			*in.Endpoint = p.Endpoint
		}
		if len(*in.Endpoint) > 512 {
			return web.Bad("The address is too long")
		}
		if err := connectors.CheckAddress(p.Key, *in.Endpoint, a.cfg.PrivateTargets || a.cfg.Dev); err != nil {
			return web.Bad("%s", err.Error())
		}
		if u, err := url.Parse(*in.Endpoint); err == nil && u.User != nil {
			if _, has := u.User.Password(); has {
				return web.Bad("Leave the password out of the address. It belongs into your secret store.")
			}
		}
	}
	if in.Secret != nil {
		if err := connectors.CheckRef(c.Tenant.Slug, *in.Secret); err != nil {
			return web.Bad("%s", err.Error())
		}
	}
	if in.Settings != nil {
		for k, v := range *in.Settings {
			if !oneOf(k, "regions", "namespaces", "databases", "ca_file", "vhosts") {
				return web.Bad("Unknown setting %q", k)
			}
			if len(fmt.Sprint(v)) > 2000 {
				return web.Bad("%s is too long", k)
			}
		}
		if f, ok := (*in.Settings)["ca_file"].(string); ok && f != "" {
			if err := connectors.CheckRef(c.Tenant.Slug, "file:"+f); err != nil {
				return web.Bad("%s", err.Error())
			}
		}
	}
	if in.Approvals != nil {
		for k, v := range *in.Approvals {
			if !oneOf(k, "low", "medium", "high") || v > 3 || v < 1 && (k != "low" || v < 0) {
				return web.Bad("Approvals are set for low, medium and high risk, between 1 and 3. Only one-click fixes of a low risk can do without")
			}
		}
	}
	return nil
}

func (a *API) addConnection(c *web.Ctx) (any, error) {
	if c.InExample() {
		return nil, web.InExample()
	}
	var in connectionInput
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	p := catalog.ByKey(in.Platform)
	if p == nil || catalog.OnlyCode(p.Key) {
		return nil, web.Bad("Choose a platform")
	}
	in.Scope = strings.TrimSpace(in.Scope)
	if in.Scope == "" || len(in.Scope) > 255 {
		return nil, web.Bad("%s is needed", p.ScopeLabel)
	}
	if in.Endpoint == nil {
		in.Endpoint = ptr("")
	}
	if in.Secret == nil {
		in.Secret = ptr("")
	}
	if in.Name == nil || *in.Name == "" {
		in.Name = ptr(p.Name)
	}
	if err := a.checkConnectionInput(c, p, &in); err != nil {
		return nil, err
	}
	if in.Settings == nil {
		in.Settings = &map[string]any{}
	}
	id := ids.New("con")
	err := change(c, "connection.added", "connection", id, *in.Name, obj{"platform": p.Key, "scope": in.Scope}, func(tx pgx.Tx) error {
		_, err := tx.Exec(c, c.SQL(`INSERT INTO {platform_connection} (id, tenant_id, platform, scope_type, scope_id, display_name, datacenter_location, endpoint_url, credential_ref, capabilities, status, environment, settings, sync_interval_minutes, created_by)
			VALUES ($1,$2,$3,$4,$5,$6,nullif($7,''),$8,$9,$10,'active',nullif($11,''),$12,coalesce($13,360),$14)`), id, c.Tenant.ID, p.Key, p.ScopeType, in.Scope, *in.Name, deref(in.Region), *in.Endpoint, *in.Secret, p.Reads, deref(in.Environment), *in.Settings, in.Interval, c.User.Email)
		if store.Unique(err) {
			return web.Refuse(409, "CONNECTION_EXISTS", "%s %s is connected already", p.ScopeLabel, in.Scope)
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(c, c.SQL("INSERT INTO {ispm_connection_settings} (tenant_id, connection_id, platform, updated_by) VALUES ($1,$2,$3,$4)"), c.Tenant.ID, id, p.Key, c.User.Email); err != nil {
			return err
		}
		return queue(c, tx, id)
	})
	if err == nil {
		a.Wake()
	}
	return obj{"id": id}, err
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// queue asks for a sync. Whoever reads the platform, this service or the
// separate collector, takes it from the table.
func queue(c *web.Ctx, tx pgx.Tx, connection string) error {
	_, err := tx.Exec(c, c.SQL("INSERT INTO {sync_run} (id, tenant_id, connection_id, run_type, object_classes, started_at, status, requested_by) VALUES ($1,$2,$3,'full',$4,now(),'queued',$5)"), ids.New("run"), c.Tenant.ID, connection, ingest.Classes, c.User.Email)
	if store.Unique(err) {
		return web.Refuse(409, "SYNC_RUNNING", "This connection is waiting for a sync or being read already")
	}
	return err
}

type savedConnection struct {
	Platform, Scope, Name, Endpoint, Ref, Status string
	Settings                                     map[string]any
	Elsewhere                                    bool // another service keeps it
}

func (a *API) saved(c *web.Ctx) (string, *savedConnection, error) {
	var s savedConnection
	id := c.R.PathValue("id")
	err := c.DB.Pool.QueryRow(c, c.SQL("SELECT platform, scope_id, display_name, endpoint_url, credential_ref, status, settings, created_by IS NULL FROM {platform_connection} WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL"), c.Tenant.ID, id).Scan(&s.Platform, &s.Scope, &s.Name, &s.Endpoint, &s.Ref, &s.Status, &s.Settings, &s.Elsewhere)
	if err == pgx.ErrNoRows {
		return id, nil, web.Missing("CONNECTION_NOT_FOUND", "This connection does not exist any more")
	}
	return id, &s, err
}

// errElsewhere is for a connection that was not added here. The service that
// keeps it reads it too, and two readers would delete each other's rows.
var errElsewhere = web.Refuse(409, "READ_ELSEWHERE", "Your discovery service keeps this connection and reads it. Change it there.")

var errExample = web.Refuse(409, "EXAMPLE_DATA", "This is example data. There is no real platform behind it, so there is nothing to read.")

func (a *API) changeConnection(c *web.Ctx) (any, error) {
	var in connectionInput
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	id, s, err := a.saved(c)
	if err != nil {
		return nil, err
	}
	if in.Platform != "" || in.Scope != "" {
		return nil, web.Bad("The platform and its %s cannot be changed. Connect it again instead.", "ID")
	}
	if s.Elsewhere && (in.Paused != nil || in.Endpoint != nil || in.Secret != nil || in.Interval != nil || in.Settings != nil) {
		return nil, errElsewhere
	}
	if err := a.checkConnectionInput(c, catalog.ByKey(s.Platform), &in); err != nil {
		return nil, err
	}
	if in.Settings != nil && s.Settings["example"] == true {
		(*in.Settings)["example"] = true
	}
	d := obj{}
	for k, v := range map[string]*string{"display_name": in.Name, "endpoint_url": in.Endpoint, "credential_ref": in.Secret, "environment": in.Environment, "region": in.Region} {
		if v != nil {
			d[k] = *v
		}
	}
	if in.Paused != nil {
		d["paused"] = *in.Paused
	}
	if in.Interval != nil {
		d["sync_interval_minutes"] = *in.Interval
	}
	if in.Approvals != nil {
		d["required_approvals"] = *in.Approvals
	}
	return obj{"id": id}, change(c, "connection.changed", "connection", id, s.Name, d, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, c.SQL(`UPDATE {platform_connection} SET display_name = coalesce($2, display_name), endpoint_url = coalesce($3, endpoint_url), credential_ref = coalesce($4, credential_ref),
				datacenter_location = CASE WHEN $5::text IS NULL THEN datacenter_location ELSE nullif($5, '') END, environment = CASE WHEN $6::text IS NULL THEN environment ELSE nullif($6, '') END, sync_interval_minutes = coalesce($7, sync_interval_minutes), settings = coalesce($8, settings),
				status = CASE WHEN $9::boolean IS NULL THEN status WHEN $9 THEN 'suspended' WHEN status = 'suspended' THEN 'active' ELSE status END, updated_at = now() WHERE id = $1`), id, in.Name, in.Endpoint, in.Secret, in.Region, in.Environment, in.Interval, in.Settings, in.Paused); err != nil {
			return err
		}
		if in.Approvals != nil {
			_, err := tx.Exec(c, c.SQL(`INSERT INTO {ispm_connection_settings} AS s (tenant_id, connection_id, platform, required_approvals, updated_by) VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (tenant_id, connection_id) DO UPDATE SET required_approvals = s.required_approvals || excluded.required_approvals, updated_by = excluded.updated_by, updated_at = now()`), c.Tenant.ID, id, s.Platform, *in.Approvals, c.User.Email)
			return err
		}
		return nil
	})
}

// dropConnection takes a connection away. What it found stays for the record
// but no longer counts: its identities are marked as gone.
func (a *API) dropConnection(c *web.Ctx) (any, error) {
	id, s, err := a.saved(c)
	if err != nil {
		return nil, err
	}
	if s.Elsewhere {
		return nil, errElsewhere
	}
	err = change(c, "connection.removed", "connection", id, s.Name, obj{"platform": s.Platform, "scope": s.Scope}, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, c.SQL("UPDATE {platform_connection} SET deleted_at = now(), status = 'suspended', updated_at = now() WHERE id = $1"), id); err != nil {
			return err
		}
		if _, err := tx.Exec(c, c.SQL("UPDATE {sync_run} SET status = 'failed', finished_at = now(), error_detail = '{\"message\": \"The connection was removed\"}' WHERE connection_id = $1 AND status IN ('queued','running')"), id); err != nil {
			return err
		}
		for _, t := range []string{"{principal}", "{credential}", "{access_role}", "{directory_group}", "{resource}"} {
			if _, err := tx.Exec(c, c.SQL("UPDATE "+t+" SET deleted_at = now() WHERE connection_id = $1 AND deleted_at IS NULL"), id); err != nil {
				return err
			}
		}
		_, err := tx.Exec(c, c.SQL("UPDATE {user_settings} SET selected_connection_ids = array_remove(selected_connection_ids, $1)"), id)
		return err
	})
	if err == nil {
		a.rescore(c)
	}
	return nil, err
}

func (a *API) target(c *web.Ctx, platform, endpoint, scope, ref string, set map[string]any) connectors.Target {
	return connectors.Target{Platform: platform, Endpoint: endpoint, Scope: scope, Ref: ref, Workspace: c.Tenant.Slug, SecretDir: a.cfg.SecretDir, Private: a.cfg.PrivateTargets || a.cfg.Dev, Settings: set}
}

// checkDraft tries a connection before it is saved.
func (a *API) checkDraft(c *web.Ctx) (any, error) {
	var in connectionInput
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	p := catalog.ByKey(in.Platform)
	if p == nil || catalog.OnlyCode(p.Key) {
		return nil, web.Bad("Choose a platform")
	}
	if in.Endpoint == nil || in.Secret == nil {
		return nil, web.Bad("The address and the name of the secret are needed")
	}
	if err := a.checkConnectionInput(c, p, &in); err != nil {
		return nil, err
	}
	set := map[string]any{}
	if in.Settings != nil {
		set = *in.Settings
	}
	return obj{"steps": connectors.Check(c, a.target(c, p.Key, *in.Endpoint, in.Scope, *in.Secret, set)), "at": time.Now()}, nil
}

func (a *API) checkConnection(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id, s, err := a.saved(c)
	if err != nil {
		return nil, err
	}
	if s.Settings["example"] == true {
		return nil, errExample
	}
	steps := connectors.Check(c, a.target(c, s.Platform, s.Endpoint, s.Scope, s.Ref, s.Settings))
	if _, err := c.DB.Pool.Exec(c, c.SQL("UPDATE {platform_connection} SET last_checked_at = now(), check_result = $2 WHERE id = $1"), id, steps); err != nil {
		return nil, err
	}
	return obj{"steps": steps, "at": time.Now()}, audit.Write(c, c.DB.Pool, c.DB.Registry, audit.By(c, "connection.checked", "connection", id, s.Name, nil))
}

func (a *API) syncNow(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	id, s, err := a.saved(c)
	if err != nil {
		return nil, err
	}
	if s.Settings["example"] == true {
		return nil, errExample
	}
	if s.Elsewhere {
		return nil, errElsewhere
	}
	if s.Status == "suspended" {
		return nil, web.Refuse(409, "CONNECTION_PAUSED", "This connection is paused. Resume it first.")
	}
	if err := change(c, "connection.sync_requested", "connection", id, s.Name, nil, func(tx pgx.Tx) error { return queue(c, tx, id) }); err != nil {
		return nil, err
	}
	a.Wake()
	return obj{"status": "queued", "reads_itself": catalog.ByKey(s.Platform).Collect}, nil
}
