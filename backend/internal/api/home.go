package api

import (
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
	cur, err := a.current(c, s)
	if err != nil {
		return nil, err
	}
	posture := obj{}
	for _, k := range []string{"score", "grade", "band", "bands", "subjects", "open", "total_findings", "new_last_7d", "resolved_last_7d", "pillars", "computed_at"} {
		posture[k] = cur[k]
	}
	if posture["trend"], err = a.trend(c, s, "30d"); err != nil {
		return nil, err
	}
	out := obj{"posture": posture, "wins": cur["wins"], "weakest": cur["weakest"], "platforms": cur["native_types"]}

	args := &store.Args{}
	t := args.Add(c.Tenant.ID)
	on := func(platform, conn string) string { return s.where(args, platform, conn) }
	see := func(yes bool) string {
		if yes {
			return ""
		}
		return " AND false"
	}
	raw, err := c.One(`SELECT
		(SELECT count(*) FROM {principal} p WHERE p.tenant_id = `+t+` AND p.deleted_at IS NULL AND p.identity_class <> 'human'`+on("p.platform", "p.connection_id")+`) AS identities,
		(SELECT count(*) FROM {principal} p WHERE p.tenant_id = `+t+` AND p.deleted_at IS NULL AND p.identity_class <> 'human' AND p.first_seen > now() - interval '30 days'`+on("p.platform", "p.connection_id")+`) AS identities_new,
		(SELECT count(*) FROM {principal} p WHERE p.tenant_id = `+t+` AND p.deleted_at IS NULL AND p.identity_class = 'human'`+on("p.platform", "p.connection_id")+`) AS people,
		(SELECT count(*) FROM {principal} p WHERE p.tenant_id = `+t+` AND p.deleted_at IS NULL AND p.identity_class <> 'human' AND p.is_privileged`+on("p.platform", "p.connection_id")+`) AS privileged,
		(SELECT count(*) FROM {principal} p WHERE p.tenant_id = `+t+` AND p.deleted_at IS NULL AND p.identity_class <> 'human' AND p.owner_team IS NULL`+on("p.platform", "p.connection_id")+`) AS unowned,
		(SELECT count(*) FROM {principal} p WHERE p.tenant_id = `+t+` AND p.deleted_at IS NULL AND p.identity_class <> 'human' AND p.last_active_at < now() - interval '90 days'`+on("p.platform", "p.connection_id")+`) AS idle,
		(SELECT count(*) FROM {credential} k WHERE k.tenant_id = `+t+` AND k.deleted_at IS NULL`+on("k.platform", "k.connection_id")+`) AS credentials,
		(SELECT count(*) FROM {credential} k WHERE k.tenant_id = `+t+` AND k.deleted_at IS NULL AND k.expires_at BETWEEN now() AND now() + interval '30 days'`+on("k.platform", "k.connection_id")+`) AS expiring,
		(SELECT count(*) FROM {activity_event} e WHERE e.tenant_id = `+t+` AND e.at > now() - interval '24 hours'`+on("e.platform", "e.connection_id")+`) AS events_24h`, args.List...)
	if err != nil {
		return nil, err
	}
	out["counts"] = raw

	args = &store.Args{}
	t, me := args.Add(c.Tenant.ID), args.Add(c.User.Email)
	// One list, sorted by how much each thing matters. rank: what waits for
	// this person comes before what anybody could do.

	out["todo"], err = c.List(`SELECT * FROM (
			(SELECT 'plan_review' AS kind, r.plan_id AS id, r.title, 'Written by ' || r.created_by AS detail, r.risk_level AS severity, r.platform, r.submitted_at AS at, 0 AS rank, (SELECT o.type FROM {object_index} o WHERE o.id = r.subject_id LIMIT 1) AS type, r.subject_id FROM {remediation_plans} r WHERE r.tenant_id = `+t+` AND r.status = 'in_review' AND r.created_by <> `+me+`
				AND NOT EXISTS (SELECT 1 FROM {remediation_approvals} v WHERE v.plan_id = r.plan_id AND v.approver = `+me+`)`+see(c.Can(authz.Approve))+on("r.platform", "r.connection_id")+` ORDER BY r.submitted_at LIMIT 8)
			UNION ALL (SELECT 'plan_apply', r.plan_id, r.title, CASE WHEN r.due_at IS NULL THEN 'Approved, not carried out yet' ELSE 'Due ' || to_char(r.due_at, 'FMDD Mon') END, r.risk_level, r.platform, r.updated_at, 1, (SELECT o.type FROM {object_index} o WHERE o.id = r.subject_id LIMIT 1), r.subject_id FROM {remediation_plans} r WHERE r.tenant_id = `+t+` AND r.status = 'approved'`+see(c.Can(authz.Write))+on("r.platform", "r.connection_id")+` ORDER BY r.due_at NULLS LAST LIMIT 8)
			UNION ALL (SELECT 'alert', l.id, l.title, l.detail, l.severity, l.platform, l.created_at, 2, (SELECT o.type FROM {object_index} o WHERE o.id = l.subject_id LIMIT 1), l.subject_id FROM {alert} l WHERE l.tenant_id = `+t+` AND l.status = 'open'`+on("l.platform", "l.connection_id")+` ORDER BY array_position(ARRAY['critical','high','medium','low'], l.severity::text), l.created_at DESC LIMIT 12)
		) x ORDER BY (kind = 'alert' AND severity <> 'critical'), rank, array_position(ARRAY['critical','high','medium','low'], severity::text), at DESC LIMIT 12`, args.List...)
	if err != nil {
		return nil, err
	}

	args = &store.Args{}
	t, me = args.Add(c.Tenant.ID), args.Add(c.User.Email)
	out["waiting"], err = c.One(`SELECT
		(SELECT count(*) FROM {alert} l WHERE l.tenant_id = `+t+` AND l.status = 'open'`+on("l.platform", "l.connection_id")+`) AS alerts,
		(SELECT count(*) FROM {alert} l WHERE l.tenant_id = `+t+` AND l.status = 'open' AND l.severity = 'critical'`+on("l.platform", "l.connection_id")+`) AS critical_alerts,
		(SELECT count(*) FROM {remediation_plans} r WHERE r.tenant_id = `+t+` AND r.status = 'in_review' AND r.created_by <> `+me+see(c.Can(authz.Approve))+on("r.platform", "r.connection_id")+`) AS plans_review,
		(SELECT count(*) FROM {remediation_plans} r WHERE r.tenant_id = `+t+` AND r.status = 'approved'`+on("r.platform", "r.connection_id")+`) AS plans_apply,
		(SELECT count(*) FROM {remediation_plans} r WHERE r.tenant_id = `+t+` AND r.status IN ('draft','in_review','approved','applied','not_fixed')`+on("r.platform", "r.connection_id")+`) AS plans_open,
		(SELECT count(*) FROM {behaviour_anomaly} x JOIN {principal} p ON p.id = x.principal_id WHERE x.tenant_id = `+t+` AND x.status = 'new'`+on("p.platform", "p.connection_id")+`) AS anomalies,
		(SELECT count(*) FROM {secret_finding} f WHERE f.tenant_id = `+t+` AND f.detection_status = 'active' AND f.decision IS NULL`+see(c.Can(authz.Exposure))+`) AS leaks,
		(SELECT count(*) FROM {investigation} i WHERE i.tenant_id = `+t+` AND i.status <> 'closed') AS investigations`, args.List...)
	if err != nil {
		return nil, err
	}

	for key, q := range map[string]func(*store.Args) string{
		"expiring": func(args *store.Args) string {
			return `SELECT k.id, coalesce(k.display_name, k.native_id) AS name, k.platform, k.credential_type AS type, k.expires_at, p.id AS holder_id, p.display_name AS holder, coalesce(k.owner_team, p.owner_team) AS owner_team FROM {credential} k LEFT JOIN {principal} p ON p.id = k.principal_id
				WHERE k.tenant_id = ` + args.Add(c.Tenant.ID) + ` AND k.deleted_at IS NULL AND k.expires_at BETWEEN now() AND now() + interval '30 days'` + s.where(args, "k.platform", "k.connection_id") + ` ORDER BY k.expires_at, k.id LIMIT 6`
		},
		"connections": func(args *store.Args) string {
			return `SELECT n.id, n.display_name AS name, n.platform, n.status, n.last_full_sync, n.last_error, (SELECT round(avg(score), 1) FROM {ispm_subject_posture} x WHERE x.tenant_id = n.tenant_id AND x.connection_id = n.id) AS score, (SELECT count(*) FROM {principal} p WHERE p.connection_id = n.id AND p.deleted_at IS NULL AND p.identity_class <> 'human') AS identities
				FROM {platform_connection} n WHERE n.tenant_id = ` + args.Add(c.Tenant.ID) + ` AND n.deleted_at IS NULL` + s.where(args, "n.platform", "n.id") + ` ORDER BY array_position(ARRAY['auth_failed','degraded'], n.status::text), n.platform, lower(n.display_name)`
		},
		"changes": func(args *store.Args) string {
			return `SELECT o.id, o.change_type, o.object_class, o.object_id, o.display_name AS name, o.platform, o.actor, o.detected_at AS at, (SELECT i.type FROM {object_index} i WHERE i.id = o.object_id LIMIT 1) AS type, (SELECT json_agg(f->>'field') FROM jsonb_array_elements(o.fields) f) AS fields
				FROM {object_change} o WHERE o.tenant_id = ` + args.Add(c.Tenant.ID) + s.where(args, "o.platform", "o.connection_id") + ` AND o.object_class IN ('principal','credential','access_role') ORDER BY o.detected_at DESC, o.id DESC LIMIT 7`
		},
		"calls": func(args *store.Args) string {
			return `SELECT d::date AS date, count(e.id) AS total, count(e.id) FILTER (WHERE e.result = 'denied') AS denied FROM generate_series(current_date - 13, current_date, interval '1 day') d LEFT JOIN {activity_event} e ON e.tenant_id = ` + args.Add(c.Tenant.ID) + ` AND e.at >= d AND e.at < d + interval '1 day'` + s.where(args, "e.platform", "e.connection_id") + ` GROUP BY 1 ORDER BY 1`
		},
	} {
		args := &store.Args{}
		q := q(args)
		if out[key], err = c.List(q, args.List...); err != nil {
			return nil, err
		}
	}
	return out, nil
}
