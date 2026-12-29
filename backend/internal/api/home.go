package api

import (
	"encoding/json"
	"sync"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

func auditIn(c *web.Ctx, tx pgx.Tx, action, kind, id, name string, details map[string]any) error {
	return audit.Write(c, tx, c.DB.Registry, audit.By(c, action, kind, id, name, details))
}

// home is the first page: how things are, what waits for a person, and what
// happened since yesterday.
func (a *API) home(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	if err := p.Err(); err != nil {
		return nil, err
	}
	// Nothing here needs the answer of something else, so all of it is asked at once.
	out := obj{}
	var mu sync.Mutex
	var jobs []func() error
	part := func(key string, f func() (any, error)) {
		jobs = append(jobs, func() error {
			v, err := f()
			mu.Lock()
			out[key] = v
			mu.Unlock()
			return err
		})
	}
	trend := soon(func() (any, error) { return a.trend(c, s, "30d") })
	jobs = append(jobs, func() error {
		cur, err := a.current(c, s)
		if err != nil {
			return err
		}
		posture := obj{}
		for _, k := range []string{"score", "grade", "band", "bands", "subjects", "open", "total_findings", "new_last_7d", "resolved_last_7d", "pillars", "computed_at"} {
			posture[k] = cur[k]
		}
		weakest, err := a.named(c, cur["weakest"])
		if err != nil {
			return err
		}
		posture["trend"], err = trend()
		mu.Lock()
		defer mu.Unlock()
		out["posture"], out["wins"], out["weakest"] = posture, cur["wins"], weakest
		return err
	})

	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	on := func(platform, conn string) string { return s.where(args, platform, conn) }
	see := func(yes bool) string {
		if yes {
			return ""
		}
		return " AND false"
	}
	sums, own := `SELECT p.*, k.*, (SELECT count(*) FROM {all_activity} e WHERE e.tenant_id = `+t+` AND e.at > now() - interval '24 hours'`+on("e.platform", "e.connection_id")+`) AS events_24h
		FROM (SELECT count(*) FILTER (WHERE m) AS identities, count(*) FILTER (WHERE m AND p.first_seen > now() - interval '30 days') AS identities_new, count(*) FILTER (WHERE NOT m) AS people, count(*) FILTER (WHERE m AND p.is_privileged) AS privileged,
				count(*) FILTER (WHERE m AND p.owner_team IS NULL) AS unowned, count(*) FILTER (WHERE m AND p.last_active_at < now() - interval '90 days') AS idle
			FROM {principal} p, LATERAL (SELECT p.identity_class <> 'human' AS m) y WHERE p.tenant_id = `+t+` AND p.deleted_at IS NULL`+on("p.platform", "p.connection_id")+`) p,
			(SELECT count(*) AS credentials, count(*) FILTER (WHERE k.expires_at BETWEEN now() AND now() + interval '30 days') AS expiring FROM {credential} k WHERE k.tenant_id = `+t+` AND k.deleted_at IS NULL`+on("k.platform", "k.connection_id")+`) k`, args.Copy()
	part("counts", func() (any, error) { return a.sum(c, sums, own) })

	args = &store.Args{}
	t, me := args.Add(c.Tenant.ID), args.Add(c.User.Email)
	// One list, sorted by how much each thing matters. rank: what waits for
	// this person comes before what anybody could do. Three of each kind are
	// always there, however many alerts there are.

	todo := `SELECT kind, id, title, detail, severity, platform, at, rank, type, subject_id, what, ref FROM (SELECT *, row_number() OVER (PARTITION BY kind ORDER BY array_position(ARRAY['critical','high','medium','low'], severity::text), at DESC, id) AS nth FROM (
			(SELECT 'plan_review' AS kind, r.plan_id AS id, r.title, 'Written by ' || r.created_by AS detail, r.risk_level AS severity, r.platform, r.submitted_at AS at, 0 AS rank, (SELECT o.type FROM {object_index} o WHERE o.id = r.subject_id LIMIT 1) AS type, r.subject_id, '' AS what, '' AS ref FROM {remediation_plans} r WHERE r.tenant_id = ` + t + ` AND r.status = 'in_review' AND r.created_by <> ` + me + `
				AND NOT EXISTS (SELECT 1 FROM {remediation_approvals} v WHERE v.plan_id = r.plan_id AND v.approver = ` + me + `)` + see(c.Can(authz.Approve)) + on("r.platform", "r.connection_id") + ` ORDER BY r.submitted_at LIMIT 8)
			UNION ALL (SELECT 'plan_apply', r.plan_id, r.title, CASE WHEN r.way = 'one_click' THEN 'The one-click fix stopped' WHEN r.due_at IS NULL THEN 'Approved, not carried out yet' ELSE 'Due ' || to_char(r.due_at, 'FMDD Mon') END, r.risk_level, r.platform, r.updated_at, 1, (SELECT o.type FROM {object_index} o WHERE o.id = r.subject_id LIMIT 1), r.subject_id, '', '' FROM {remediation_plans} r WHERE r.tenant_id = ` + t + ` AND r.status = 'approved' AND NOT EXISTS (SELECT 1 FROM {remediation_runs} u WHERE u.plan_id = r.plan_id AND u.status IN ('queued','running'))` + see(c.Can(authz.Write)) + on("r.platform", "r.connection_id") + ` ORDER BY r.due_at NULLS LAST LIMIT 8)
			UNION ALL (SELECT 'alert', l.id, l.title, l.detail, l.severity, l.platform, l.last_at, 2, (SELECT o.type FROM {object_index} o WHERE o.id = l.subject_id LIMIT 1), l.subject_id, l.kind, l.ref_id FROM {all_alert} l WHERE l.tenant_id = ` + t + ` AND l.status = 'open'` + on("l.platform", "l.connection_id") + ` ORDER BY array_position(ARRAY['critical','high','medium','low'], l.severity::text), l.last_at DESC LIMIT 12)
			UNION ALL (SELECT 'leak', f.id, f.secret_type || ' in ' || f.repository_path, f.file_path, f.severity, coalesce(f.code_host, ''), f.detected_at, 2, NULL, NULL, 'exposed_secret', '' FROM {all_leak} f WHERE f.tenant_id = ` + t + ` AND ` + leakViews["review"] + `
				AND NOT EXISTS (SELECT 1 FROM {all_alert} l WHERE l.kind = 'exposed_secret' AND l.ref_id = f.id AND l.status = 'open')` + see(c.Can(authz.Exposure) && s.empty()) + ` ORDER BY f.detected_at DESC LIMIT 4)
			UNION ALL (SELECT 'anomaly', x.id, x.title, x.observed, x.severity, x.platform, x.last_at, 2, p.principal_type, p.id, x.kind, '' FROM {all_anomaly} x JOIN {principal} p ON p.id = x.principal_id WHERE x.tenant_id = ` + t + ` AND x.status = 'new' AND x.source = 'own'
				AND NOT EXISTS (SELECT 1 FROM {all_alert} l WHERE l.kind = 'anomaly' AND l.subject_id = x.principal_id AND l.status = 'open')` + see(c.Can(authz.Write)) + on("p.platform", "p.connection_id") + ` ORDER BY x.last_at DESC LIMIT 4)
		) x) x ORDER BY (nth > 3 AND severity <> 'critical'), (kind IN ('alert','leak','anomaly') AND severity <> 'critical'), rank, array_position(ARRAY['critical','high','medium','low'], severity::text), at DESC, id LIMIT 20`
	mine := args.Copy()
	part("todo", func() (any, error) { return c.List(todo, mine.List...) })

	args = &store.Args{}
	t, me = args.Add(c.Tenant.ID), args.Add(c.User.Email)
	waiting := `SELECT
		(SELECT count(*) FROM {all_alert} l WHERE l.tenant_id = ` + t + ` AND l.status = 'open'` + on("l.platform", "l.connection_id") + `) AS alerts,
		(SELECT count(*) FROM {all_alert} l WHERE l.tenant_id = ` + t + ` AND l.status = 'open' AND l.severity = 'critical'` + on("l.platform", "l.connection_id") + `) AS critical_alerts,
		(SELECT count(*) FROM {remediation_plans} r WHERE r.tenant_id = ` + t + ` AND r.status = 'in_review' AND r.created_by <> ` + me + see(c.Can(authz.Approve)) + on("r.platform", "r.connection_id") + `) AS plans_review,
		(SELECT count(*) FROM {remediation_plans} r WHERE r.tenant_id = ` + t + ` AND r.status = 'approved' AND NOT EXISTS (SELECT 1 FROM {remediation_runs} u WHERE u.plan_id = r.plan_id AND u.status IN ('queued','running'))` + on("r.platform", "r.connection_id") + `) AS plans_apply,
		(SELECT count(*) FROM {remediation_plans} r WHERE r.tenant_id = ` + t + ` AND r.status IN ('draft','in_review','approved','applied','not_fixed')` + on("r.platform", "r.connection_id") + `) AS plans_open,
		(SELECT count(*) FROM {all_anomaly} x JOIN {principal} p ON p.id = x.principal_id WHERE x.tenant_id = ` + t + ` AND x.status = 'new'` + on("p.platform", "p.connection_id") + `) AS anomalies,
		(SELECT count(*) FROM {all_leak} f WHERE f.tenant_id = ` + t + ` AND ` + leakViews["review"] + see(c.Can(authz.Exposure)) + `) AS leaks,
		(SELECT count(*) FROM {investigation} i WHERE i.tenant_id = ` + t + ` AND i.status <> 'closed') AS investigations`
	part("waiting", func() (any, error) {
		raw, err := c.One(waiting, args.List...)
		if err != nil {
			return nil, err
		}
		out := obj{}
		if err := json.Unmarshal(raw, &out); err != nil {
			return nil, err
		}
		out["incidents"], err = a.openIncidents(c)
		return out, err
	})

	parts := map[string]func(*store.Args) string{
		"expiring": func(args *store.Args) string {
			return `SELECT k.id, coalesce(k.display_name, k.native_id) AS name, k.platform, k.credential_type AS type, k.expires_at, p.id AS holder_id, p.display_name AS holder, coalesce(k.owner_team, p.owner_team) AS owner_team FROM {credential} k LEFT JOIN {principal} p ON p.id = k.principal_id
				WHERE k.tenant_id = ` + args.Add(c.Tenant.ID) + ` AND k.deleted_at IS NULL AND k.expires_at BETWEEN now() AND now() + interval '30 days'` + s.where(args, "k.platform", "k.connection_id") + ` ORDER BY k.expires_at, k.id LIMIT 6`
		},
		"connections": func(args *store.Args) string {
			t := args.Add(c.Tenant.ID)
			// the ones in trouble, then the weakest: a person looks at a handful
			return `SELECT x.*, (SELECT count(*) FROM {principal} p WHERE p.connection_id = x.id AND p.deleted_at IS NULL AND p.identity_class <> 'human') AS identities FROM (SELECT n.id, n.display_name AS name, n.platform, n.status, ` + lastRead + ` AS last_full_sync, n.last_error, s.score,
					count(*) OVER () AS of, count(*) FILTER (WHERE n.status IN ('auth_failed','unreachable','error')) OVER () AS trouble
				FROM {platform_connection} n LEFT JOIN (SELECT connection_id, round(avg(score), 1) AS score FROM {ispm_subject_posture} WHERE tenant_id = ` + t + ` GROUP BY 1) s ON s.connection_id = n.id WHERE n.tenant_id = ` + t + ` AND n.deleted_at IS NULL` + s.where(args, "n.platform", "n.id") + `
				ORDER BY array_position(ARRAY['auth_failed','unreachable','error'], n.status::text), s.score NULLS LAST, n.platform, lower(n.display_name) LIMIT 12) x ORDER BY array_position(ARRAY['auth_failed','unreachable','error'], x.status::text), x.score NULLS LAST, x.platform, lower(x.name)`
		},
		"changes": func(args *store.Args) string {
			return `SELECT o.id, o.change_type, o.object_class, o.object_id, o.display_name AS name, o.platform, o.actor, o.detected_at AS at, (SELECT i.type FROM {object_index} i WHERE i.id = o.object_id LIMIT 1) AS type, (SELECT json_agg(f->>'field') FROM jsonb_array_elements(o.fields) f) AS fields
				FROM {object_change} o WHERE o.tenant_id = ` + args.Add(c.Tenant.ID) + s.where(args, "o.platform", "o.connection_id") + ` AND o.object_class IN ('principal','credential','access_role') ORDER BY o.detected_at DESC, o.id DESC LIMIT 7`
		},
	}
	for key, q := range parts {
		own := &store.Args{}
		sql := q(own)
		part(key, func() (any, error) { return c.List(sql, own.List...) })
	}
	part("apps", func() (any, error) {
		return a.keep(c, []any{"apps", s.key()}, func(c *web.Ctx) (any, error) { return a.sideBySide(c, s) })
	})
	return out, web.Together(jobs...)
}

// sideBySide is one row per connected platform with the few numbers that tell
// them apart, the weakest first. Calls are counted per day for two weeks, the
// quiet days included, so that every row has the same length.
func (a *API) sideBySide(c *web.Ctx, s scope) (any, error) {
	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	return c.List(`WITH n AS (SELECT n.platform, count(*) AS connections, count(*) FILTER (WHERE n.status IN ('auth_failed','unreachable','error')) AS trouble FROM {platform_connection} n WHERE n.tenant_id = `+t+` AND n.deleted_at IS NULL`+s.where(args, "n.platform", "n.id")+` GROUP BY 1),
			p AS (SELECT p.platform, count(*) AS identities, count(*) FILTER (WHERE p.is_privileged) AS privileged, count(*) FILTER (WHERE p.owner_team IS NULL) AS unowned FROM {principal} p WHERE p.tenant_id = `+t+` AND p.deleted_at IS NULL AND p.identity_class <> 'human'`+s.where(args, "p.platform", "p.connection_id")+` GROUP BY 1),
			f AS (SELECT f.platform, count(*) FILTER (WHERE f.severity = 'critical') AS critical, count(*) FILTER (WHERE f.severity = 'high') AS high, count(*) FILTER (WHERE f.severity = 'medium') AS medium, count(*) FILTER (WHERE f.severity = 'low') AS low FROM {ispm_nhi_findings} f WHERE f.tenant_id = `+t+` AND f.status = 'open'`+s.where(args, "f.platform", "f.connection_id")+` GROUP BY 1),
			s AS (SELECT s.platform, round(avg(s.score), 1) AS score FROM {ispm_subject_posture} s WHERE s.tenant_id = `+t+s.where(args, "s.platform", "s.connection_id")+` GROUP BY 1),
			d AS (SELECT e.platform, e.day, sum(e.total)::bigint AS n FROM {activity_daily} e WHERE e.tenant_id = `+t+` AND e.kind = 'all' AND e.day > current_date - 14`+s.where(args, "e.platform", "e.connection_id")+` GROUP BY 1, 2)
		SELECT n.platform, n.connections, n.trouble, coalesce(p.identities, 0) AS identities, coalesce(p.privileged, 0) AS privileged, coalesce(p.unowned, 0) AS unowned, s.score,
			json_build_object('critical', coalesce(f.critical, 0), 'high', coalesce(f.high, 0), 'medium', coalesce(f.medium, 0), 'low', coalesce(f.low, 0)) AS open,
			(SELECT json_agg(coalesce(d.n, 0) ORDER BY g.day) FROM generate_series(current_date - 13, current_date, interval '1 day') g(day) LEFT JOIN d ON d.platform = n.platform AND d.day = g.day::date) AS calls
		FROM n LEFT JOIN p USING (platform) LEFT JOIN f USING (platform) LEFT JOIN s USING (platform) ORDER BY s.score NULLS LAST, n.platform`, args.List...)
}

// named adds what the platform itself calls each of these things: the stored
// summary knows only "access key", the page wants the icon of the service.
func (a *API) named(c *web.Ctx, list any) (any, error) {
	raw, err := json.Marshal(list) // it comes from the stored summary, or was just worked out for a few connections
	if err != nil {
		return nil, err
	}
	var rows []any
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil, err
	}
	ids := []string{}
	for _, r := range rows {
		if m, ok := r.(map[string]any); ok {
			id, _ := m["id"].(string)
			ids = append(ids, id)
		}
	}
	types := map[string]string{}
	found, err := c.DB.Pool.Query(c, c.SQL(`SELECT id, type FROM {object_index} WHERE id = ANY($1)`), pgx.QueryExecModeExec, ids)
	if err != nil {
		return nil, err
	}
	var id, typ string
	if _, err := pgx.ForEachRow(found, []any{&id, &typ}, func() error { types[id] = typ; return nil }); err != nil {
		return nil, err
	}
	for _, r := range rows {
		if m, ok := r.(map[string]any); ok && types[m["id"].(string)] != "" {
			m["type"] = types[m["id"].(string)]
		}
	}
	return rows, nil
}

// trends are the numbers at the top of the pages, for each of the last thirty
// days. Counts of objects come from when each was seen first and last; the rest
// is what the checks wrote down on that day, and is null where they did not run.
func (a *API) trends(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	// The engine keeps a line for everything and one per platform. Any other
	// choice has no history, and a wrong one must not be shown.
	platform, known := "all", len(s.Connections)+len(s.picked.connections) == 0
	switch both := append(append([]string{}, s.Platforms...), s.picked.platforms...); {
	case len(both) == 1:
		platform = both[0]
	case len(both) > 1:
		known = false
	}
	kept := ""
	if !known {
		kept = " AND false"
	}
	// Each table is read once: how many came on a day, how many went on a day.
	days := func(name, table, class, came, gone string) string {
		return name + ` AS MATERIALIZED (SELECT greatest(` + came + `::date, current_date - 29) AS came, ` + gone + `::date AS gone, ` + class + ` AS human, count(*) AS n FROM {` + table + `} o WHERE o.tenant_id = ` + t + s.where(args, "o.platform", "o.connection_id") + ` GROUP BY 1, 2, 3)`
	}
	there := func(name, extra string) string {
		return `(SELECT coalesce(sum(n), 0)::bigint FROM ` + name + ` WHERE came <= d::date AND (gone IS NULL OR gone > d::date)` + extra + `)`
	}
	q := `WITH ` + days("p", "principal", "o.identity_class = 'human'", "o.first_seen", "o.deleted_at") + `, ` + days("k", "credential", "false", "o.first_seen", "o.deleted_at") + `, ` + days("l", "alert", "false", "o.created_at", "o.closed_at") + `
		SELECT d::date AS date, ` + there("p", " AND NOT human") + ` AS identities, ` + there("p", " AND human") + ` AS people, ` + there("k", "") + ` AS credentials, ` + there("l", "") + ` AS alerts,
			x.fleet_score AS score, x.total_findings AS findings, x.critical_count AS critical, x.high_count AS high, (x.subjects_with->>'privileged')::int AS privileged, (x.subjects_with->>'no_owner')::int AS unowned,
			(x.subjects_with->>'inactive_90d')::int AS idle, (x.subjects_with->>'expiring_30d')::int AS expiring
		FROM generate_series(current_date - 29, current_date, interval '1 day') d
		LEFT JOIN {ispm_nhi_dashboard_cache} x ON x.tenant_id = ` + t + ` AND x.platform = ` + args.Add(platform) + ` AND x.snapshot_date = d::date` + kept + ` ORDER BY 1`
	return a.keep(c, []any{q, args.List}, func(c *web.Ctx) (any, error) { return c.List(q, args.List...) })
}
