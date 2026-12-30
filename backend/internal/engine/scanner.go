package engine

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
)

// The company's own posture scanner (its ISPM engine) may have scored some
// platforms already. Those are not scored a second time here: two scores for
// one identity would help nobody. What the scanner wrote is taken over into
// the tables of this service, in the words this service uses, and every page
// then shows it like its own results. See internal/store/posture.go.

// ScannerMark tells one state of the scanner's tables from the next. It is
// empty where there is no scanner or where it has not finished a scan.
func ScannerMark(ctx context.Context, q store.Querier, s store.Schema, tenant string) (string, error) {
	if !s.Scanned() {
		return "", nil
	}
	var mark string
	err := q.QueryRow(ctx, s.SQL(`SELECT coalesce((SELECT scan_id::text || ' ' || completed_at::text FROM {scanner_ispm_scan_history} WHERE tenant_id = $1 AND completed_at IS NOT NULL AND upper(status) IN ('COMPLETED','COMPLETE','PARTIAL','SUCCESS') ORDER BY completed_at DESC LIMIT 1), '')
		|| coalesce((SELECT ' ' || max(computed_at)::text FROM {scanner_ispm_subject_posture} WHERE tenant_id = $1), '')`), tenant).Scan(&mark)
	return mark, err
}

// ScannerNews reports whether the scanner has written since the last take-over.
func ScannerNews(ctx context.Context, q store.Querier, s store.Schema, tenant string) (bool, error) {
	mark, err := ScannerMark(ctx, q, s, tenant)
	if err != nil || mark == "" {
		return false, err
	}
	var last string
	err = q.QueryRow(ctx, s.SQL("SELECT mark FROM {scanner_seen} WHERE tenant_id = $1"), tenant).Scan(&last)
	if errors.Is(err, pgx.ErrNoRows) {
		err = nil
	}
	return last != mark, err
}

// ourCategory finds the category of this service that means the same as one of
// the scanner.
func ourCategory(code string) string {
	c := strings.Trim(strings.NewReplacer(" ", "_", "-", "_", "/", "_", "&", "and").Replace(strings.ToLower(code)), "_")
	if catalog.PillarOf(c) != "" {
		return c
	}
	for _, m := range [][2]string{
		{"attack", "admin_rights"}, {"escalat", "admin_rights"}, {"admin", "admin_rights"}, {"unused", "unused_rights"}, {"permission", "broad_rights"}, {"privilege", "broad_rights"}, {"access_control", "broad_rights"},
		{"federat", "federation"}, {"trust", "outside_trust"}, {"cross", "outside_trust"}, {"external", "outside_trust"}, {"expir", "expiry"}, {"credential", "rotation"}, {"rotat", "rotation"}, {"secret", "storage"},
		{"exposure", "public_access"}, {"public", "public_access"}, {"behav", "shared_identity"}, {"anomal", "shared_identity"}, {"lifecycle", "inactivity"}, {"dormant", "inactivity"}, {"govern", "ownership"}, {"owner", "ownership"},
		{"mfa", "sign_in"}, {"sign", "sign_in"},
	} {
		if strings.Contains(c, m[0]) {
			return m[1]
		}
	}
	return "defaults"
}

// theirState and theirLevel turn the scanner's words into the ones used here.
const (
	theirState = `CASE upper(coalesce(f.status, 'OPEN')) WHEN 'ACCEPTED' THEN 'accepted' WHEN 'SUPPRESSED' THEN 'suppressed' WHEN 'RESOLVED' THEN 'resolved' ELSE 'open' END`
	theirLevel = `CASE WHEN lower(%) IN ('critical','high','medium','low') THEN lower(%) ELSE 'low' END`
)

func level(col string) string { return strings.ReplaceAll(theirLevel, "%", col) }

// category reads the category of this service for a column of the scanner.
func category(col string) string {
	return "coalesce((SELECT m.ours FROM their_category m WHERE m.code = coalesce(" + col + ", '')), 'defaults')"
}

// TheirConnections finds the connection of discovery (ours) for each one the
// scanner names (theirs). It writes the number of the account or the name of
// the cluster there (external_account_id); earlier versions wrote the id of
// the connection. $1 is the company.
const TheirConnections = `SELECT DISTINCT ON (theirs) theirs, ours, platform FROM (
	SELECT id::text AS theirs, id AS ours, platform, 0 AS rank, created_at FROM {platform_connection} WHERE tenant_id = $1
	UNION ALL SELECT to_jsonb(n)->>'external_account_id', id, platform, 1, created_at FROM {platform_connection} n WHERE tenant_id = $1) x WHERE theirs <> '' ORDER BY theirs, rank, created_at DESC, ours`

// takeOver brings in what the scanner found since the last time and marks its
// connections, so that they are not evaluated here.
func (r *runner) takeOver() error {
	mark, err := ScannerMark(r.ctx, r.tx, r.s, r.tenant)
	if err != nil || mark == "" {
		return err
	}
	// Results of a connection that discovery does not list cannot be shown:
	// nobody could say what they belong to. "nhi check" names them.
	var conns []string
	if err := errors.Join(r.exec("CREATE TEMP TABLE their_connection (theirs text PRIMARY KEY, ours text, platform text) ON COMMIT DROP"), r.exec("INSERT INTO their_connection "+TheirConnections, r.tenant)); err != nil {
		return err
	}
	if err := each(r.ctx, r.tx, r.sql("SELECT DISTINCT c.ours FROM {scanner_ispm_subject_posture} p JOIN their_connection c ON c.theirs = p.connection_id WHERE p.tenant_id = $1"), []any{r.tenant}, func(x pgx.Rows) error {
		var id string
		if err := x.Scan(&id); err != nil {
			return err
		}
		if c := r.w.conns[id]; c != nil {
			c.Evaluate, c.Scanner = false, true
			conns = append(conns, id)
		}
		return nil
	}); err != nil || len(conns) == 0 {
		return err
	}
	news, err := ScannerNews(r.ctx, r.tx, r.s, r.tenant)
	if err != nil || !news {
		return err
	}
	if err := r.theirCategories(); err != nil {
		return err
	}
	for _, q := range []string{
		// its guardrails
		`INSERT INTO {ispm_rule_weights} (rule_id, rule_name, severity, category_code, description, penalty_points, check_title, fix_label, enabled, platforms, subject_types, source)
			SELECT w.rule_id, w.rule_name, ` + level("w.severity") + `, ` + category("w.category_code") + `, coalesce(w.description, ''), coalesce(w.penalty_points, 0), coalesce(nullif(w.check_title, ''), w.rule_name), coalesce(w.fix_label, ''), w.enabled, w.platforms, coalesce(w.subject_types, '{}'), 'scanner'
			FROM {scanner_ispm_rule_weights} w WHERE $1::text IS NOT NULL AND $2::text[] IS NOT NULL
			ON CONFLICT (rule_id) DO UPDATE SET rule_name = excluded.rule_name, severity = excluded.severity, category_code = excluded.category_code, description = excluded.description, penalty_points = excluded.penalty_points,
				check_title = excluded.check_title, fix_label = excluded.fix_label, enabled = excluded.enabled, platforms = excluded.platforms, subject_types = excluded.subject_types, updated_at = now() WHERE {ispm_rule_weights}.source = 'scanner'`,

		// its findings; the ones of an earlier run of our own are over
		`INSERT INTO {ispm_nhi_findings} (finding_id, tenant_id, platform, connection_id, scope_id, rule_id, rule_name, rule_category, severity, subject_type, subject_id, subject_name, principal_type, native_id, affected_subjects, affected_count, title, description,
				evidence, risk_explanation, remediation, status, first_seen, last_seen, resolved_at, scan_count, last_scan_id, assigned_to, notes, accepted_reason, suppressed_until, finding_key, compliance_tags, risk_score, identity_class, created_at, updated_at)
			SELECT f.finding_id::text, f.tenant_id, c.platform, c.ours, coalesce(f.scope_id, ''), f.rule_id, coalesce(f.rule_name, f.title, f.rule_id), ` + category("f.rule_category") + `, ` + level("f.severity") + `, ` + theirType("f.subject_type", "f.principal_type") + `, left(coalesce(f.subject_id, ''), 64), coalesce(f.subject_name, f.native_id, f.subject_id, ''),
				coalesce(f.principal_type, ''), left(coalesce(f.native_id, ''), 1024), CASE WHEN jsonb_typeof(f.affected_subjects) = 'array' THEN f.affected_subjects ELSE '[]' END, f.affected_count, coalesce(f.title, f.rule_name, f.rule_id), coalesce(f.description, ''),
				CASE WHEN jsonb_typeof(f.evidence) = 'object' THEN f.evidence ELSE '{}' END, coalesce(f.risk_explanation, ''), coalesce(f.remediation, ''), ` + theirState + `, f.first_seen, f.last_seen, f.resolved_at, f.scan_count, coalesce(f.last_scan_id::text, ''), f.assigned_to, f.notes, f.accepted_reason, f.suppressed_until,
				f.finding_key, f.compliance_tags, f.risk_score, CASE WHEN upper(f.identity_class) IN ('HUMAN','HI') THEN 'HUMAN' ELSE 'NHI' END, f.created_at, f.updated_at
			FROM {scanner_ispm_nhi_findings} f JOIN their_connection c ON c.theirs = f.connection_id WHERE f.tenant_id = $1 AND c.ours = ANY($2)
			ON CONFLICT (finding_id) DO UPDATE SET scope_id = excluded.scope_id, rule_name = excluded.rule_name, rule_category = excluded.rule_category, severity = excluded.severity, subject_name = excluded.subject_name, native_id = excluded.native_id, affected_subjects = excluded.affected_subjects,
				affected_count = excluded.affected_count, title = excluded.title, description = excluded.description, evidence = excluded.evidence, risk_explanation = excluded.risk_explanation, remediation = excluded.remediation, status = excluded.status, first_seen = excluded.first_seen, last_seen = excluded.last_seen,
				resolved_at = excluded.resolved_at, scan_count = excluded.scan_count, last_scan_id = excluded.last_scan_id, assigned_to = excluded.assigned_to, notes = excluded.notes, accepted_reason = excluded.accepted_reason, suppressed_until = excluded.suppressed_until, compliance_tags = excluded.compliance_tags,
				risk_score = excluded.risk_score, updated_at = excluded.updated_at`,
		`UPDATE {ispm_nhi_findings} o SET status = 'resolved', resolved_at = now(), updated_at = now() WHERE o.tenant_id = $1 AND o.connection_id = ANY($2) AND o.status <> 'resolved'
			AND NOT EXISTS (SELECT 1 FROM {scanner_ispm_nhi_findings} f WHERE f.finding_id::text = o.finding_id)`,
		`DELETE FROM {ispm_finding_history} h USING {scanner_ispm_nhi_findings} f JOIN their_connection c ON c.theirs = f.connection_id WHERE h.finding_id = f.finding_id::text AND f.tenant_id = $1 AND c.ours = ANY($2)`,
		`INSERT INTO {ispm_finding_history} (tenant_id, finding_id, old_status, new_status, changed_by, reason, created_at)
			SELECT f.tenant_id, f.finding_id::text, CASE WHEN upper(h.old_value) IN ('OPEN','ACCEPTED','SUPPRESSED','RESOLVED') THEN lower(h.old_value) END, CASE WHEN upper(h.new_value) IN ('OPEN','ACCEPTED','SUPPRESSED','RESOLVED') THEN lower(h.new_value) ELSE 'open' END, h.actor, coalesce(h.reason, ''), h.created_at
			FROM {scanner_ispm_finding_history} h JOIN {scanner_ispm_nhi_findings} f USING (finding_id) JOIN their_connection c ON c.theirs = f.connection_id WHERE f.tenant_id = $1 AND c.ours = ANY($2) AND (h.old_value IS NULL OR upper(h.old_value) IN ('','OPEN','ACCEPTED','SUPPRESSED','RESOLVED')) AND upper(h.new_value) IN ('OPEN','ACCEPTED','SUPPRESSED','RESOLVED') ORDER BY h.created_at`,

		// each guardrail for each identity
		`DELETE FROM {ispm_subject_checks} WHERE tenant_id = $1 AND connection_id = ANY($2)`,
		`INSERT INTO {ispm_subject_checks} (tenant_id, platform, connection_id, subject_type, subject_id, rule_id, status, severity, category_code, pillar_code, penalty_points, points_lost, finding_id, detail, failing_since, last_evaluated_at, last_scan_id, identity_class, inherited_from_type, inherited_from_id)
			SELECT k.tenant_id, c.platform, c.ours, ` + theirType("k.subject_type", "''") + `, k.subject_id, k.rule_id, CASE WHEN upper(k.status) LIKE 'FAIL%' THEN CASE WHEN upper(f.status) IN ('ACCEPTED','SUPPRESSED') THEN 'accepted' ELSE 'fail' END WHEN upper(k.status) LIKE 'PASS%' OR upper(k.status) = 'COVERED' THEN 'pass' WHEN upper(k.status) = 'ACCEPTED' THEN 'accepted' ELSE 'no_data' END,
				` + level("k.severity") + `, m.ours, m.pillar, k.penalty_points, k.points_lost, k.finding_id::text, coalesce(k.detail, ''), k.failing_since, k.last_evaluated_at, coalesce(k.last_scan_id::text, ''), CASE WHEN upper(k.identity_class) IN ('HUMAN','HI') THEN 'HUMAN' ELSE 'NHI' END, k.inherited_from_type, left(k.inherited_from_id, 64)
			FROM {scanner_ispm_subject_checks} k JOIN their_connection c ON c.theirs = k.connection_id JOIN their_category m ON m.code = coalesce(k.category_code, '') LEFT JOIN {scanner_ispm_nhi_findings} f ON f.finding_id = k.finding_id WHERE k.tenant_id = $1 AND c.ours = ANY($2) AND length(k.subject_id) <= 64
			ON CONFLICT DO NOTHING`,

		// the score of each identity
		`DELETE FROM {ispm_subject_posture} WHERE tenant_id = $1 AND connection_id = ANY($2)`,
		`INSERT INTO {ispm_subject_posture} (tenant_id, platform, connection_id, scope_id, scope_name, subject_type, subject_id, native_id, display_name, principal_type, functional_class, owner_team, is_enabled, is_privileged, created_at_source, last_active_at, expires_at, linked_count, attributes, score, band, grade, points_lost,
				checks_evaluated, checks_failed, failed_critical, failed_high, failed_medium, failed_low, weakest_pillar, pillar_scores, why_this_score, previous_score, score_change, drop_alert, drop_alert_at, drop_from_score, drop_to_score, drop_reasons, drop_ack_by, drop_ack_at, last_scan_id, computed_at, scored_scan_id, scored_at)
			SELECT p.tenant_id, c.platform, c.ours, coalesce(p.scope_id, ''), coalesce(p.scope_name, ''), ` + theirType("p.subject_type", "p.principal_type") + `, p.subject_id, left(coalesce(p.native_id, ''), 1024), coalesce(p.display_name, p.native_id, p.subject_id), coalesce(p.principal_type, ''), left(coalesce(p.functional_class, ''), 32), p.owner_team, coalesce(p.is_enabled, true),
				coalesce(p.is_privileged, false), p.created_at_source, p.last_active_at, p.expires_at, p.linked_count, CASE WHEN jsonb_typeof(p.attributes) = 'object' THEN p.attributes ELSE '{}' END, p.score, lower(p.band), trim(p.grade), p.points_lost, p.checks_evaluated, p.checks_failed, p.failed_critical, p.failed_high, p.failed_medium, p.failed_low,
				(SELECT x.pillar FROM (` + pillarsOf + `) x WHERE x.failed > 0 ORDER BY x.score, x.pillar LIMIT 1), coalesce((SELECT jsonb_object_agg(x.pillar, jsonb_build_object('score', x.score, 'checks', x.checks, 'failed', x.failed, 'lost', x.lost)) FROM (` + pillarsOf + `) x), '{}'),
				coalesce(p.why_this_score, ''), p.previous_score, p.score_change, p.drop_alert, p.drop_alert_at, p.drop_from_score, p.drop_to_score, coalesce(to_jsonb(p.drop_reasons), '[]'), p.drop_ack_by, p.drop_ack_at, coalesce(p.last_scan_id::text, ''), p.computed_at, p.scored_scan_id::text, p.scored_at
			FROM {scanner_ispm_subject_posture} p JOIN their_connection c ON c.theirs = p.connection_id WHERE p.tenant_id = $1 AND c.ours = ANY($2) AND upper(p.identity_class) NOT IN ('HUMAN','HI') AND length(p.subject_id) <= 64
			ON CONFLICT DO NOTHING`,

		// how the scores moved
		`INSERT INTO {ispm_subject_posture_daily} (tenant_id, platform, subject_type, subject_id, snapshot_date, score, band, checks_failed, points_lost, last_scan_id)
			SELECT d.tenant_id, p.platform, p.subject_type, d.subject_id, d.snapshot_date, d.score, lower(d.band), d.checks_failed, d.points_lost, coalesce(d.last_scan_id::text, '')
			FROM {scanner_ispm_subject_posture_daily} d JOIN {ispm_subject_posture} p ON p.tenant_id = d.tenant_id AND p.subject_id = d.subject_id AND ` + theirType("d.subject_type", "p.principal_type") + ` = p.subject_type WHERE d.tenant_id = $1 AND p.connection_id = ANY($2)
				AND d.snapshot_date > coalesce((SELECT taken_at::date - 2 FROM {scanner_seen} WHERE tenant_id = $1), '-infinity')
			ON CONFLICT (tenant_id, subject_type, subject_id, snapshot_date) DO UPDATE SET score = excluded.score, band = excluded.band, checks_failed = excluded.checks_failed, points_lost = excluded.points_lost`,
		`INSERT INTO {ispm_subject_posture_hourly} (tenant_id, platform, subject_type, subject_id, captured_at, scan_id, score, band, checks_failed, points_lost)
			SELECT d.tenant_id, p.platform, p.subject_type, d.subject_id, d.captured_at, coalesce(d.scan_id::text, ''), d.score, lower(d.band), d.checks_failed, d.points_lost
			FROM {scanner_ispm_subject_posture_hourly} d JOIN {ispm_subject_posture} p ON p.tenant_id = d.tenant_id AND p.subject_id = d.subject_id AND ` + theirType("d.subject_type", "p.principal_type") + ` = p.subject_type WHERE d.tenant_id = $1 AND p.connection_id = ANY($2) AND d.captured_at > now() - interval '8 days'
			ON CONFLICT DO NOTHING`,
		`WITH d AS (SELECT snapshot_date, lower(platform) AS platform, computed_at, fleet_score, coalesce(subjects_scored, 0) AS n, coalesce(band_healthy, 0) AS healthy, coalesce(band_fair, 0) AS fair, coalesce(band_poor, 0) AS poor, coalesce(band_critical, 0) AS critical, total_findings, critical_count, high_count, medium_count, low_count
				FROM {scanner_ispm_nhi_dashboard_cache} WHERE tenant_id = $1 AND $2::text[] IS NOT NULL AND upper(identity_class) = 'NHI' AND lower(platform) <> 'all' AND fleet_score IS NOT NULL AND snapshot_date < current_date),
			e AS (SELECT * FROM d UNION ALL SELECT snapshot_date, 'all', max(computed_at), round(sum(fleet_score * greatest(n, 1)) / sum(greatest(n, 1)), 1), sum(n)::int, sum(healthy)::int, sum(fair)::int, sum(poor)::int, sum(critical)::int, sum(total_findings)::int, sum(critical_count)::int, sum(high_count)::int, sum(medium_count)::int, sum(low_count)::int FROM d GROUP BY 1)
			INSERT INTO {ispm_nhi_dashboard_cache} (tenant_id, snapshot_date, identity_class, platform, computed_at, last_scan_id, total_subjects, subjects_scored, total_findings, critical_count, high_count, medium_count, low_count, fleet_score, band_healthy, band_fair, band_poor, band_critical)
			SELECT $1, snapshot_date, 'NHI', platform, computed_at, 'scanner', n, n, total_findings, critical_count, high_count, medium_count, low_count, fleet_score, healthy, fair, poor, critical FROM e ON CONFLICT DO NOTHING`,
		`WITH d AS (SELECT captured_at, lower(platform) AS platform, scan_id::text AS scan, fleet_score, coalesce(subjects_scored, 0) AS n, coalesce(band_healthy, 0) AS healthy, coalesce(band_fair, 0) AS fair, coalesce(band_poor, 0) AS poor, coalesce(band_critical, 0) AS critical, coalesce(open_findings, 0) AS open
				FROM {scanner_ispm_posture_snapshots} WHERE tenant_id = $1 AND $2::text[] IS NOT NULL AND upper(identity_class) = 'NHI' AND lower(platform) <> 'all' AND fleet_score IS NOT NULL AND NOT EXISTS (SELECT 1 FROM {scanner_seen} WHERE tenant_id = $1)),
			e AS (SELECT * FROM d UNION ALL SELECT captured_at, 'all', min(scan), round(sum(fleet_score * greatest(n, 1)) / sum(greatest(n, 1)), 1), sum(n)::int, sum(healthy)::int, sum(fair)::int, sum(poor)::int, sum(critical)::int, sum(open)::int FROM d GROUP BY 1)
			INSERT INTO {ispm_posture_snapshots} (tenant_id, platform, identity_class, captured_at, scan_id, fleet_score, subjects_scored, band_healthy, band_fair, band_poor, band_critical, open_findings)
			SELECT $1, platform, 'NHI', captured_at, scan, fleet_score, n, healthy, fair, poor, critical, open FROM e ON CONFLICT DO NOTHING`,

		// who uses what
		`DELETE FROM {ispm_subject_links} WHERE tenant_id = $1 AND connection_id = ANY($2)`,
		`INSERT INTO {ispm_subject_links} (tenant_id, platform, connection_id, from_type, from_id, relation, to_type, to_id, to_native_id, scope, sessions, first_used_at, last_used_at, attributes, last_scan_id, updated_at)
			SELECT l.tenant_id, c.platform, c.ours, l.from_type, l.from_id, lower(l.relation), l.to_type, l.to_id, l.to_native_id, l.scope, coalesce(l.sessions, 0), l.first_used_at, l.last_used_at, CASE WHEN jsonb_typeof(l.attributes) = 'object' THEN l.attributes ELSE '{}' END, coalesce(l.last_scan_id::text, ''), l.updated_at
			FROM {scanner_ispm_subject_links} l JOIN their_connection c ON c.theirs = l.connection_id WHERE l.tenant_id = $1 AND c.ours = ANY($2) AND length(l.from_id) <= 512 AND length(l.to_id) <= 512
				AND lower(l.relation) IN ('uses_role','can_assume','holds_role','member_of','owns_credential','reads_secret','uses_certificate','federates_from','owned_by','can_reach')
			ON CONFLICT DO NOTHING`,
		`DELETE FROM {ispm_rule_evaluations} WHERE tenant_id = $1 AND connection_id = ANY($2)`,
		`INSERT INTO {ispm_rule_evaluations} (tenant_id, identity_class, platform, connection_id, subject_type, rule_id, evaluated, failed, last_scan_id)
			SELECT k.tenant_id, 'NHI', k.platform, k.connection_id, k.subject_type, k.rule_id, count(*), count(*) FILTER (WHERE k.status = 'fail'), max(k.last_scan_id) FROM {ispm_subject_checks} k WHERE k.tenant_id = $1 AND k.connection_id = ANY($2) AND k.status <> 'no_data' AND k.inherited_key = '' GROUP BY 1, 3, 4, 5, 6`,
	} {
		if err := r.exec(q, r.tenant, conns); err != nil {
			return errors.Join(errors.New("results of the posture scanner: "+strings.Join(strings.Fields(q)[:4], " ")), err)
		}
	}
	return r.exec("INSERT INTO {scanner_seen} (tenant_id, mark) VALUES ($1,$2) ON CONFLICT (tenant_id) DO UPDATE SET mark = excluded.mark, taken_at = now()", r.tenant, mark)
}

// theirType is the subject type here. The scanner leaves it empty for rows it
// wrote before it knew more than one platform.
func theirType(col, native string) string {
	return `CASE WHEN lower(coalesce(` + col + `, '')) IN ('human','user','person') THEN 'person' WHEN coalesce(` + col + `, '') <> '' THEN lower(` + col + `) WHEN ` + native + ` = 'aws_iam_user' THEN 'service_account' ELSE 'role' END`
}

// pillarsOf adds up the pillars of one identity from its guardrails, in the
// pillars of this service.
var pillarsOf = `SELECT q.pillar_code AS pillar, count(*) AS checks, count(*) FILTER (WHERE q.status = 'fail') AS failed, sum(q.points_lost) AS lost, round(greatest(0, 100 * (1 - sum(q.points_lost) / nullif(sum(q.penalty_points), 0))), 1) AS score
	FROM {ispm_subject_checks} q WHERE q.tenant_id = p.tenant_id AND q.subject_id = p.subject_id AND q.status <> 'no_data' GROUP BY 1 HAVING sum(q.penalty_points) > 0`

// theirCategories writes down which category here stands for each one there.
func (r *runner) theirCategories() error {
	var codes, ours, pillars []string
	if err := each(r.ctx, r.tx, r.sql(`SELECT DISTINCT code FROM (SELECT category_code::text AS code FROM {scanner_ispm_categories} UNION SELECT rule_category FROM {scanner_ispm_nhi_findings} UNION SELECT category_code FROM {scanner_ispm_subject_checks} UNION SELECT '') x WHERE code IS NOT NULL`), nil, func(x pgx.Rows) error {
		var c string
		err := x.Scan(&c)
		o := ourCategory(c)
		codes, ours, pillars = append(codes, c), append(ours, o), append(pillars, catalog.PillarOf(o))
		return err
	}); err != nil {
		return err
	}
	return errors.Join(
		r.exec("CREATE TEMP TABLE their_category (code text PRIMARY KEY, ours text, pillar text) ON COMMIT DROP"),
		r.exec("INSERT INTO their_category SELECT * FROM unnest($1::text[], $2::text[], $3::text[])", codes, ours, pillars))
}
