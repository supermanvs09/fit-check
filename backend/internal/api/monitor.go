package api

import (
	"time"

	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// quiet is how old the last check of the monitor may be. It checks every five
// minutes even when nothing happens.
const quiet = 10 * time.Minute

// monitor tells how fresh the numbers of the NHI monitor are and what they add
// up to: sign-ins per day for apps and for people, and how far it has learned.
func (a *API) monitor(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	days := p.Int("days", 30, 90)
	if err := p.Err(); err != nil {
		return nil, err
	}
	if !c.Tenant.Schema.Monitored() {
		return obj{"connections": []any{}, "days": []any{}, "states": []any{}}, nil
	}
	listing := func(sql string, args ...any) answer { return soon(func() (any, error) { return c.List(sql, args...) }) }
	args := &store.Args{}
	on := "c.tenant_id = " + args.Add(c.Tenant.ID) + " AND c.deleted_at IS NULL" + s.where(args, "c.platform", "c.id")
	late := args.Add(quiet)
	conns := listing(`SELECT c.id, c.display_name AS name, c.platform, least(m.at, now()) AS checked_at, m.at > now() - `+late+`::interval AS running, s.stored_to AS stored_at, (SELECT max(e.time) FROM {events} e WHERE e.connection_id = c.id AND e.time > now() - interval '7 days') AS newest_at
		FROM {platform_connection} c JOIN (SELECT connection_id, max(updated_at) AS at FROM {monitor_state} GROUP BY 1) m ON m.connection_id = c.id LEFT JOIN {monitor_seen} s ON s.connection_id = c.id WHERE `+on+` ORDER BY lower(c.display_name)`, args.List...)
	args = &store.Args{}
	t, n := args.Add(c.Tenant.ID), args.Add(days)
	rows := listing(`SELECT g.d::date AS date, coalesce(sum(d.total - d.denied - d.errors) FILTER (WHERE d.name = 'App sign-ins'), 0)::bigint AS apps, coalesce(sum(d.denied + d.errors) FILTER (WHERE d.name = 'App sign-ins'), 0)::bigint AS apps_failed,
			coalesce(sum(d.total - d.denied - d.errors) FILTER (WHERE d.name = 'User sign-ins'), 0)::bigint AS users, coalesce(sum(d.denied + d.errors) FILTER (WHERE d.name = 'User sign-ins'), 0)::bigint AS users_failed, coalesce(sum(d.total) FILTER (WHERE d.name = 'Directory changes'), 0)::bigint AS changes
		FROM generate_series((now() AT TIME ZONE 'UTC')::date - `+n+`::int + 1, (now() AT TIME ZONE 'UTC')::date, interval '1 day') g(d) LEFT JOIN {activity_daily} d ON d.tenant_id = `+t+` AND d.kind = 'service' AND d.day = g.d::date AND d.connection_id IN (SELECT connection_id FROM {monitor_state})`+s.where(args, "d.platform", "d.connection_id")+`
		GROUP BY 1 ORDER BY 1`, args.List...)
	args = &store.Args{}
	states := listing(`SELECT CASE WHEN b.identity_class = 'human' THEN 'user' ELSE 'app' END AS about, CASE b.state WHEN 'active' THEN 'ready' WHEN 'shadow' THEN 'trial' ELSE 'learning' END AS status, count(*) AS count
		FROM {baselines} b JOIN {platform_connection} c ON c.id = b.connection_id WHERE c.tenant_id = `+args.Add(c.Tenant.ID)+s.where(args, "c.platform", "c.id")+` GROUP BY 1, 2 ORDER BY 1, 2`, args.List...)
	out := obj{}
	for key, f := range map[string]answer{"connections": conns, "days": rows, "states": states} {
		if out[key], err = f(); err != nil {
			return nil, err
		}
	}
	return out, nil
}
