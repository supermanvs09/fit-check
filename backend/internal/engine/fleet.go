package engine

import (
	"context"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
)

type fleetSubject struct {
	id, platform, conn, connName, typ, name, native, nativeType string
	score, lost                                                 float64
	band                                                        string
	failed                                                      int
	pillars                                                     map[string]pillarScore
	enabled, privileged, owned                                  bool
	active, expires                                             *time.Time
}

type tally struct {
	platform                     string
	subs                         []fleetSubject
	rules                        map[string]*ruleTally
	open                         map[string]int
	newWeek, resolvedWeek, total int
	theirs                       map[string]*catalog.Rule // guardrails of the company's own scanner
	frame                        map[string][2]int
}

type ruleTally struct {
	failed, evaluated int
	subjects          map[string]float64 // subject -> points lost
}

func (t *tally) rule(id string) *catalog.Rule {
	if d := t.theirs[id]; d != nil {
		return d
	}
	return catalog.RuleByID(id)
}

func mean(sum float64, n int) any {
	if n == 0 {
		return nil
	}
	return round1(sum / float64(n))
}

// Framework is the name in front of the control number of a tag.
func Framework(tag string) string {
	for _, f := range []string{"NIST 800-53", "CIS Controls", "CIS Kubernetes", "CIS AWS", "SOC 2", "ISO 27001", "PCI DSS 4", "OWASP"} {
		if strings.HasPrefix(tag, f) {
			return f
		}
	}
	return tag
}

// tallies adds up the stored results: once for everything and once for each
// platform. With conns, only those connections count.
func tallies(ctx context.Context, tx pgx.Tx, s store.Schema, tenant string, conns, platforms []string, now time.Time) (map[string]*tally, error) {
	all := &tally{platform: "all"}
	by := map[string]*tally{"all": all}
	for _, p := range platforms {
		if by[p] == nil {
			by[p] = &tally{platform: p}
		}
	}
	for _, t := range by {
		t.rules, t.open, t.frame = map[string]*ruleTally{}, map[string]int{}, map[string][2]int{}
	}
	theirs := map[string]*catalog.Rule{}
	if err := each(ctx, tx, s.SQL("SELECT rule_id, rule_name, severity, category_code, fix_label, coalesce(platforms[1], '') FROM {ispm_rule_weights} WHERE source = 'scanner'"), nil, func(x pgx.Rows) error {
		d := &catalog.Rule{RiskLevel: "medium", Tags: []string{}}
		err := x.Scan(&d.ID, &d.Name, &d.Severity, &d.Category, &d.Fix, &d.Platform)
		theirs[d.ID] = d
		return err
	}); err != nil {
		return nil, err
	}
	for _, t := range by {
		t.theirs = theirs
	}
	into := func(platform string, f func(*tally)) {
		f(all)
		if t := by[platform]; t != nil {
			f(t)
		}
	}
	if err := each(ctx, tx, s.SQL(`SELECT subject_id, platform, connection_id, scope_name, subject_type, display_name, native_id, principal_type, score, points_lost, band, checks_failed, pillar_scores, is_enabled, is_privileged,
			owner_team IS NOT NULL, last_active_at, expires_at FROM {ispm_subject_posture} WHERE tenant_id = $1 AND ($2::text[] IS NULL OR connection_id = ANY($2)) ORDER BY score, subject_id`), []any{tenant, conns}, func(x pgx.Rows) error {
		var f fleetSubject
		if err := x.Scan(&f.id, &f.platform, &f.conn, &f.connName, &f.typ, &f.name, &f.native, &f.nativeType, &f.score, &f.lost, &f.band, &f.failed, &f.pillars, &f.enabled, &f.privileged, &f.owned, &f.active, &f.expires); err != nil {
			return err
		}
		into(f.platform, func(t *tally) { t.subs = append(t.subs, f) })
		return nil
	}); err != nil {
		return nil, err
	}
	if err := each(ctx, tx, s.SQL(`SELECT subject_id, platform, rule_id, status, points_lost, inherited_key = '' FROM {ispm_subject_checks} WHERE tenant_id = $1 AND ($2::text[] IS NULL OR connection_id = ANY($2)) AND status <> 'no_data'`), []any{tenant, conns}, func(x pgx.Rows) error {
		var id, platform, rule, status string
		var lost float64
		var own bool
		if err := x.Scan(&id, &platform, &rule, &status, &lost, &own); err != nil {
			return err
		}
		into(platform, func(t *tally) {
			rt := t.rules[rule]
			if rt == nil {
				rt = &ruleTally{subjects: map[string]float64{}}
				t.rules[rule] = rt
			}
			if own {
				rt.evaluated++
				if status == fail {
					rt.failed++
				}
				if def := t.rule(rule); def != nil {
					for _, tag := range def.Tags {
						f := Framework(tag)
						n := t.frame[f]
						n[1]++
						if status != fail {
							n[0]++
						}
						t.frame[f] = n
					}
				}
			}
			if lost > 0 {
				rt.subjects[id] += lost
			}
		})
		return nil
	}); err != nil {
		return nil, err
	}
	if err := each(ctx, tx, s.SQL(`SELECT platform, severity, status, first_seen > $3::timestamptz - interval '7 days', coalesce(resolved_at > $3::timestamptz - interval '7 days', false)
		FROM {ispm_nhi_findings} WHERE tenant_id = $1 AND ($2::text[] IS NULL OR connection_id = ANY($2))`), []any{tenant, conns, now}, func(x pgx.Rows) error {
		var platform, sev, status string
		var fresh, done bool
		if err := x.Scan(&platform, &sev, &status, &fresh, &done); err != nil {
			return err
		}
		into(platform, func(t *tally) {
			if status == "open" {
				t.open[sev]++
				t.total++
				if fresh {
					t.newWeek++
				}
			}
			if status == "resolved" && done {
				t.resolvedWeek++
			}
		})
		return nil
	}); err != nil {
		return nil, err
	}
	return by, nil
}

// Overview is the summary of some connections, worked out on the spot from the
// results of the last run.
func Overview(ctx context.Context, db *store.DB, t *store.Tenant, conns []string, now time.Time) (map[string]any, error) {
	var out obj
	err := db.Tx(ctx, func(tx pgx.Tx) error {
		if conns == nil {
			conns = []string{}
		}
		by, err := tallies(ctx, tx, t.Schema, t.ID, conns, nil, now)
		if err != nil {
			return err
		}
		all := by["all"]
		out = summarize(all, now)
		out["open"], out["total_findings"], out["new_last_7d"], out["resolved_last_7d"], out["subjects"] = all.open, all.total, all.newWeek, all.resolvedWeek, len(all.subs)
		return nil
	})
	return out, err
}

func (r *runner) fleet(started time.Time) error {
	var platforms []string
	for _, c := range r.w.conns {
		platforms = append(platforms, c.Platform)
	}
	by, err := tallies(r.ctx, r.tx, r.s, r.tenant, nil, platforms, r.now)
	if err != nil {
		return err
	}
	today := time.Date(r.now.Year(), r.now.Month(), r.now.Day(), 0, 0, 0, 0, time.UTC)
	plats := make([]string, 0, len(by))
	for p := range by {
		plats = append(plats, p)
	}
	sort.Strings(plats)
	for _, platform := range plats {
		t := by[platform]
		c := summarize(t, r.now)
		if err := r.exec(`INSERT INTO {ispm_posture_snapshots} (tenant_id, platform, identity_class, captured_at, scan_id, fleet_score, band_healthy, band_fair, band_poor, band_critical, open_findings, pillar_summary, subjects_scored, by_subject_type)
			VALUES ($1,$2,'NHI',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, r.tenant, platform, r.now, r.scan, c["score"], c["healthy"], c["fair"], c["poor"], c["critical"], t.total, c["pillars"], len(t.subs), c["by_type"]); err != nil {
			return err
		}
		if err := r.exec(`INSERT INTO {ispm_nhi_dashboard_cache} (tenant_id, snapshot_date, identity_class, platform, computed_at, last_scan_id, total_subjects, subjects_scored, total_findings, critical_count, high_count, medium_count, low_count,
				resolved_last_7d, new_last_7d, fleet_score, fleet_grade, fleet_band, band_healthy, band_fair, band_poor, band_critical, pillar_summary, posture_by_category, by_category, by_connection, by_principal_type, by_subject_type,
				top_failing_rules, compliance_scores, weakest_subjects, subjects_with, quick_wins)
			VALUES ($1,$2,'NHI',$3,$4,$5,$6,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)
			ON CONFLICT (tenant_id, snapshot_date, identity_class, platform) DO UPDATE SET computed_at = excluded.computed_at, last_scan_id = excluded.last_scan_id, total_subjects = excluded.total_subjects, subjects_scored = excluded.subjects_scored,
				total_findings = excluded.total_findings, critical_count = excluded.critical_count, high_count = excluded.high_count, medium_count = excluded.medium_count, low_count = excluded.low_count, resolved_last_7d = excluded.resolved_last_7d,
				new_last_7d = excluded.new_last_7d, fleet_score = excluded.fleet_score, fleet_grade = excluded.fleet_grade, fleet_band = excluded.fleet_band, band_healthy = excluded.band_healthy, band_fair = excluded.band_fair,
				band_poor = excluded.band_poor, band_critical = excluded.band_critical, pillar_summary = excluded.pillar_summary, posture_by_category = excluded.posture_by_category, by_category = excluded.by_category,
				by_connection = excluded.by_connection, by_principal_type = excluded.by_principal_type, by_subject_type = excluded.by_subject_type, top_failing_rules = excluded.top_failing_rules, compliance_scores = excluded.compliance_scores,
				weakest_subjects = excluded.weakest_subjects, subjects_with = excluded.subjects_with, quick_wins = excluded.quick_wins`,
			r.tenant, today, platform, r.now, r.scan, len(t.subs), t.total, t.open["critical"], t.open["high"], t.open["medium"], t.open["low"], t.resolvedWeek, t.newWeek, c["score"], c["grade"], c["band"],
			c["healthy"], c["fair"], c["poor"], c["critical"], c["pillars"], c["category_scores"], c["categories"], c["connections"], c["native_types"], c["by_type"], c["rules"], c["frameworks"], c["weakest"], c["with"], c["wins"]); err != nil {
			return err
		}
		st := r.perPlat[platform]
		if platform == "all" {
			st = &platStats{types: map[string]int{}, resolved: r.sum.Resolved}
			for _, p := range r.perPlat {
				st.conns += p.conns
				st.failed += p.failed
				st.subjects += p.subjects
				st.rules += p.rules
				st.new += p.new
				st.resolved += p.resolved
				st.existing += p.existing
				st.runs = append(st.runs, p.runs...)
				for k, n := range p.types {
					st.types[k] += n
				}
			}
			r.sum.New, r.sum.Resolved, r.sum.Open = st.new, st.resolved, t.total
			if v, ok := c["score"].(float64); ok {
				r.sum.Score = v
			}
		}
		if st.runs == nil {
			st.runs = []string{}
		}
		status := "complete"
		if st.failed > 0 {
			status = "partial"
		}
		if err := r.exec(`INSERT INTO {ispm_scan_history} (scan_id, tenant_id, platform, started_at, completed_at, status, connections_scanned, connections_failed, subjects_scanned, subjects_by_type, rules_evaluated,
				new_findings, resolved_findings, existing_findings, total_open, duration_seconds, sync_run_ids, requested_by) VALUES ($1,$2,$3,$4,$4::timestamptz + make_interval(secs => $5),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$5,$16,$17)`,
			r.scan, r.tenant, platform, r.now, time.Since(started).Seconds(), status, st.conns, st.failed, st.subjects, st.types, st.rules, st.new, st.resolved, st.existing, t.total, st.runs, r.by); err != nil {
			return err
		}
	}
	return nil
}

type obj = map[string]any

func summarize(t *tally, now time.Time) obj {
	out := obj{"healthy": 0, "fair": 0, "poor": 0, "critical": 0}
	sum := 0.0
	type group struct {
		n, failed int
		sum       float64
		bands     map[string]int
		name      string
		platform  string
	}
	conns, types, natives := map[string]*group{}, map[string]*group{}, map[string]*group{}
	put := func(m map[string]*group, k, name string, s fleetSubject) {
		g := m[k]
		if g == nil {
			g = &group{bands: map[string]int{}, name: name, platform: s.platform}
			m[k] = g
		}
		g.n++
		g.sum += s.score
		g.failed += s.failed
		g.bands[s.band]++
	}
	pillarSum, pillarN, pillarFailed, pillarChecks, pillarHit := map[string]float64{}, map[string]int{}, map[string]int{}, map[string]int{}, map[string]int{}
	with := map[string]int{"no_owner": 0, "privileged": 0, "inactive_90d": 0, "expiring_30d": 0, "disabled": 0}
	for _, s := range t.subs {
		sum += s.score
		out[s.band] = out[s.band].(int) + 1
		put(conns, s.conn, s.connName, s)
		put(types, s.typ, catalog.TypeName[s.typ][1], s)
		put(natives, s.platform+"/"+s.nativeType, catalog.ByKey(s.platform).Types[s.nativeType], s)
		for k, p := range s.pillars {
			pillarSum[k] += p.Score
			pillarN[k]++
			pillarFailed[k] += p.Failed
			pillarChecks[k] += p.Checks
			if p.Failed > 0 {
				pillarHit[k]++
			}
		}
		// the same meaning as in the inventory: a key of an administrator is
		// not one more administrator
		key := slices.Contains([]string{"access_key", "token", "secret", "certificate"}, s.typ)
		if !s.owned && !key {
			with["no_owner"]++
		}
		if s.privileged && !key {
			with["privileged"]++
		}
		if !key && s.active != nil && days(*s.active, now) >= 90 {
			with["inactive_90d"]++
		}
		if s.expires != nil && s.expires.After(now) && days(now, *s.expires) < 30 {
			with["expiring_30d"]++
		}
		if !s.enabled && !key {
			with["disabled"]++
		}
	}
	out["score"], out["grade"], out["band"] = mean(sum, len(t.subs)), nil, nil
	if v, ok := out["score"].(float64); ok {
		out["grade"], out["band"] = catalog.Grade(v), catalog.Band(v)
	}
	pillars := []obj{}
	for _, p := range catalog.Pillars {
		pillars = append(pillars, obj{"pillar": p.Code, "name": p.Name, "score": mean(pillarSum[p.Code], pillarN[p.Code]), "checks": pillarChecks[p.Code], "failed": pillarFailed[p.Code], "subjects": pillarN[p.Code], "subjects_failing": pillarHit[p.Code]})
	}
	out["pillars"], out["with"] = pillars, with

	list := func(m map[string]*group, key string) []obj {
		l := []obj{}
		for k, g := range m {
			l = append(l, obj{key: k, "name": g.name, "platform": g.platform, "subjects": g.n, "score": mean(g.sum, g.n), "failed_checks": g.failed, "bands": g.bands})
		}
		sort.Slice(l, func(i, j int) bool {
			a, b := l[i]["score"].(float64), l[j]["score"].(float64)
			if a != b {
				return a < b
			}
			return l[i][key].(string) < l[j][key].(string)
		})
		return l
	}
	out["connections"], out["native_types"] = list(conns, "connection_id"), list(natives, "type")
	byType := obj{}
	for _, g := range list(types, "type") {
		byType[g["type"].(string)] = g
	}
	out["by_type"] = byType

	catFail, catAll := map[string]int{}, map[string]int{}
	rules, wins := []obj{}, []obj{}
	score := map[string]fleetSubject{}
	for _, s := range t.subs {
		score[s.id] = s
	}
	for id, rt := range t.rules {
		def := t.rule(id)
		if def == nil {
			continue
		}
		catFail[def.Category] += rt.failed
		catAll[def.Category] += rt.evaluated
		if rt.failed == 0 {
			continue
		}
		gain := 0.0
		for sid, lost := range rt.subjects {
			if s, ok := score[sid]; ok {
				gain += math.Max(0, 100-(s.lost-lost)) - s.score
			}
		}
		row := obj{"rule_id": id, "name": def.Name, "fix": def.Fix, "platform": def.Platform, "severity": def.Severity, "category": def.Category, "risk_level": def.RiskLevel, "subjects": rt.failed, "evaluated": rt.evaluated, "gain": 0.0}
		if len(t.subs) > 0 {
			row["gain"] = math.Round(gain/float64(len(t.subs))*100) / 100
		}
		rules, wins = append(rules, row), append(wins, row)
	}
	order := map[string]int{"critical": 0, "high": 1, "medium": 2, "low": 3}
	sort.Slice(rules, func(i, j int) bool {
		a, b := rules[i], rules[j]
		if x, y := order[a["severity"].(string)], order[b["severity"].(string)]; x != y {
			return x < y
		}
		if a["subjects"] != b["subjects"] {
			return a["subjects"].(int) > b["subjects"].(int)
		}
		return a["rule_id"].(string) < b["rule_id"].(string)
	})
	sort.Slice(wins, func(i, j int) bool {
		if wins[i]["gain"] != wins[j]["gain"] {
			return wins[i]["gain"].(float64) > wins[j]["gain"].(float64)
		}
		return wins[i]["rule_id"].(string) < wins[j]["rule_id"].(string)
	})
	out["rules"], out["wins"] = rules[:min(20, len(rules))], wins[:min(8, len(wins))]

	cats, scores := []obj{}, obj{}
	for _, c := range catalog.Categories {
		if catAll[c.Code] == 0 {
			continue
		}
		s := round1(100 * float64(catAll[c.Code]-catFail[c.Code]) / float64(catAll[c.Code]))
		scores[c.Code] = s
		cats = append(cats, obj{"category": c.Code, "name": c.Name, "pillar": c.Pillar, "passed_percent": s, "failed": catFail[c.Code], "evaluated": catAll[c.Code]})
	}
	out["categories"], out["category_scores"] = cats, scores
	frames := []obj{}
	for f, n := range t.frame {
		frames = append(frames, obj{"framework": f, "passed": n[0], "evaluated": n[1], "percent": round1(100 * float64(n[0]) / float64(n[1]))})
	}
	sort.Slice(frames, func(i, j int) bool { return frames[i]["framework"].(string) < frames[j]["framework"].(string) })
	out["frameworks"] = frames
	weak := []obj{}
	for _, s := range t.subs {
		if len(weak) == 10 || s.failed == 0 {
			break
		}
		weak = append(weak, obj{"id": s.id, "type": s.typ, "name": s.name, "platform": s.platform, "score": s.score, "band": s.band, "failed_checks": s.failed})
	}
	out["weakest"] = weak
	return out
}
