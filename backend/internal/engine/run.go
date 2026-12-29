package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

// Summary is what one scan did.
type Summary struct {
	ScanID   string  `json:"scan_id"`
	Subjects int     `json:"subjects"`
	New      int     `json:"new_findings"`
	Resolved int     `json:"resolved_findings"`
	Open     int     `json:"open_findings"`
	Score    float64 `json:"fleet_score"`
	Skipped  int     `json:"connections_skipped"`
}

// ErrBusy means another scan of the same tenant is running.
var ErrBusy = errors.New("a scan is already running")

// DropAlert is how many points an identity has to lose at once to raise an alert.
const DropAlert = 10.0

type oldPosture struct {
	score             float64
	dropAlert         bool
	dropAt, dropAckAt *time.Time
	dropFrom, dropTo  *float64
	dropReasons       []byte
	dropAckBy         *string
}

type oldFinding struct {
	id, status string
	until      *time.Time
	first      time.Time
	conn       string
}

type runner struct {
	ctx     context.Context
	tx      pgx.Tx
	s       store.Schema
	tenant  string
	scan    string
	by      string
	now     time.Time
	w       *world
	subs    []*subject // of the connections that are evaluated
	conns   []string
	posture map[string]oldPosture
	finds   map[string]oldFinding
	since   map[string]time.Time
	sum     Summary
	scores  map[string]float64
	perPlat map[string]*platStats
	ownerOf map[string]*string
	alerted map[string]bool // told about already in this run, with a better reason than a lower score
}

type platStats struct {
	conns, failed, subjects, rules, new, resolved, existing int
	types                                                   map[string]int
	runs                                                    []string
}

// Run evaluates one tenant at the given moment.
func Run(ctx context.Context, db *store.DB, t *store.Tenant, by string, now time.Time) (*Summary, error) {
	now = now.UTC().Truncate(time.Microsecond)
	var sum *Summary
	started := time.Now()
	err := db.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SET LOCAL statement_timeout = 0"); err != nil {
			return err
		}
		var free bool
		if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock(hashtext($1))", "nhi-engine-"+t.ID).Scan(&free); err != nil {
			return err
		}
		if !free {
			return ErrBusy
		}
		w, err := load(ctx, tx, t.Schema, t.ID, now)
		if err != nil {
			return err
		}
		r := &runner{alerted: map[string]bool{}, ctx: ctx, tx: tx, s: t.Schema, tenant: t.ID, scan: ids.New("scn"), by: by, now: now, w: w, posture: map[string]oldPosture{}, finds: map[string]oldFinding{},
			since: map[string]time.Time{}, scores: map[string]float64{}, perPlat: map[string]*platStats{}}
		if err := r.do(started); err != nil {
			return err
		}
		sum = &r.sum
		return nil
	})
	return sum, err
}

func (r *runner) sql(q string) string { return r.s.SQL(q) }

func (r *runner) exec(q string, args ...any) error {
	_, err := r.tx.Exec(r.ctx, r.sql(q), args...)
	return err
}

func (r *runner) copy(table string, cols []string, rows [][]any) error {
	if len(rows) == 0 {
		return nil
	}
	_, err := r.tx.CopyFrom(r.ctx, pgx.Identifier{r.s.String(), r.s.Table(table)}, cols, pgx.CopyFromRows(rows))
	if err != nil {
		return fmt.Errorf("%s: %w", table, err)
	}
	return nil
}

func (r *runner) stats(platform string) *platStats {
	p := r.perPlat[platform]
	if p == nil {
		p = &platStats{types: map[string]int{}}
		r.perPlat[platform] = p
	}
	return p
}

func (r *runner) do(started time.Time) error {
	r.sum.ScanID = r.scan
	if err := r.takeOver(); err != nil {
		return err
	}
	enabled := map[string]bool{}
	if err := each(r.ctx, r.tx, r.sql("SELECT rule_id FROM {ispm_rule_weights} WHERE enabled"), nil, func(x pgx.Rows) error {
		var id string
		err := x.Scan(&id)
		enabled[id] = true
		return err
	}); err != nil {
		return err
	}
	for _, c := range r.w.conns {
		p := r.stats(c.Platform)
		if c.Evaluate {
			p.conns++
			p.runs = append(p.runs, c.RunID)
			r.conns = append(r.conns, c.ID)
		} else if c.Scanner {
			p.conns++
		} else {
			p.failed++
			r.sum.Skipped++
		}
	}
	for _, s := range r.w.evaluate(enabled) {
		if r.w.conns[s.conn].Evaluate {
			r.subs = append(r.subs, s)
			p := r.stats(s.platform)
			p.subjects++
			p.types[s.typ]++
			p.rules += len(s.own)
			r.sum.Subjects++
		}
	}
	if err := r.loadOld(); err != nil {
		return err
	}
	if err := r.findings(); err != nil {
		return err
	}
	if err := r.checksAndPosture(); err != nil {
		return err
	}
	if err := r.links(); err != nil {
		return err
	}
	if err := r.sizes(); err != nil {
		return err
	}
	if err := r.changes(); err != nil {
		return err
	}
	if err := r.dropAlerts(); err != nil {
		return err
	}
	if err := r.provePlans(); err != nil {
		return err
	}
	return r.fleet(started)
}

// provePlans looks whether a plan did what it promised. Only a complete sync
// that began after the work was done counts as proof.
func (r *runner) provePlans() error {
	return r.exec(`WITH p AS (
			SELECT r.plan_id, r.status, NOT EXISTS (SELECT 1 FROM {ispm_nhi_findings} f WHERE f.tenant_id = r.tenant_id AND f.finding_id = ANY(r.finding_ids) AND f.status <> 'resolved') AS fixed
			FROM {remediation_plans} r LEFT JOIN {platform_connection} n ON n.id = r.connection_id
				LEFT JOIN LATERAL (SELECT max(started_at) AS at FROM {sync_run} s WHERE s.connection_id = r.connection_id AND lower(s.status) IN ('complete','completed','success','succeeded')) s ON true
			WHERE r.tenant_id = $1 AND (r.status = 'approved' OR r.status = 'applied' AND (s.at > r.applied_at OR n.deleted_at IS NOT NULL OR n.id IS NULL))
		), u AS (
			UPDATE {remediation_plans} r SET status = CASE WHEN p.fixed THEN 'verified' ELSE 'not_fixed' END, verified_at = CASE WHEN p.fixed THEN $2::timestamptz END, verify_scan_id = $3, updated_at = $2
			FROM p WHERE r.plan_id = p.plan_id AND (p.fixed OR p.status = 'applied') RETURNING r.plan_id, r.status
		) INSERT INTO {remediation_events} (tenant_id, plan_id, event, actor, details, at)
			SELECT $1, plan_id, status, 'posture engine', jsonb_build_object('scan_id', $3::text), $2 FROM u`, r.tenant, r.now, r.scan)
}

func (r *runner) loadOld() error {
	args := []any{r.tenant}
	if err := each(r.ctx, r.tx, r.sql(`SELECT subject_id, score, drop_alert, drop_alert_at, drop_from_score, drop_to_score, drop_reasons, drop_ack_by, drop_ack_at FROM {ispm_subject_posture} WHERE tenant_id = $1`), args, func(x pgx.Rows) error {
		var id string
		var o oldPosture
		err := x.Scan(&id, &o.score, &o.dropAlert, &o.dropAt, &o.dropFrom, &o.dropTo, &o.dropReasons, &o.dropAckBy, &o.dropAckAt)
		r.posture[id] = o
		return err
	}); err != nil {
		return err
	}
	if err := each(r.ctx, r.tx, r.sql(`SELECT finding_key, finding_id, status, suppressed_until, first_seen, connection_id FROM {ispm_nhi_findings} WHERE tenant_id = $1`), args, func(x pgx.Rows) error {
		var k string
		var f oldFinding
		err := x.Scan(&k, &f.id, &f.status, &f.until, &f.first, &f.conn)
		r.finds[k] = f
		return err
	}); err != nil {
		return err
	}
	return each(r.ctx, r.tx, r.sql(`SELECT subject_id, rule_id, inherited_key, failing_since FROM {ispm_subject_checks} WHERE tenant_id = $1 AND failing_since IS NOT NULL`), args, func(x pgx.Rows) error {
		var s, rule, key string
		var at time.Time
		err := x.Scan(&s, &rule, &key, &at)
		r.since[s+rule+key] = at
		return err
	})
}

func (r *runner) key(s *subject, rule string) string {
	return ids.Hash(r.tenant, s.platform, rule, s.typ, s.id)
}

// status is how a failed check counts: a person may have accepted it.
func (r *runner) status(s *subject, rule string) (string, string) {
	f := r.finds[r.key(s, rule)]
	return f.id, f.status
}

func (r *runner) history(b *pgx.Batch, finding string, from any, to, reason string) {
	b.Queue(r.sql(`INSERT INTO {ispm_finding_history} (tenant_id, finding_id, old_status, new_status, changed_by, reason, scan_id, created_at) VALUES ($1,$2,$3,$4,'posture engine',$5,$6,$7)`),
		r.tenant, finding, from, to, reason, r.scan, r.now)
}

func (r *runner) findings() error {
	b := &pgx.Batch{}
	// A big company has hundreds of thousands of findings. They are written in
	// parts, so that memory does not grow with them.
	flush := func(at int) error {
		if b.Len() == 0 || b.Len() < at {
			return nil
		}
		err := r.tx.SendBatch(r.ctx, b).Close()
		b = &pgx.Batch{}
		return err
	}
	seen := map[string]bool{}
	first := len(r.finds) == 0
	for _, s := range r.subs {
		if err := flush(1000); err != nil {
			return err
		}
		for _, c := range s.own {
			if c.status != fail {
				continue
			}
			key := r.key(s, c.rule.ID)
			seen[key] = true
			old, existed := r.finds[key]
			st := r.stats(s.platform)
			id, status, firstSeen := old.id, old.status, old.first
			switch {
			case !existed:
				id, status, firstSeen = "fnd-"+key[:24], "open", r.now
				st.new++
			case old.status == "resolved":
				status, firstSeen = "open", r.now
				st.new++
			case old.status == "suppressed" && old.until != nil && !old.until.After(r.now):
				status = "open"
				st.existing++
			default:
				st.existing++
			}
			conn := r.w.conns[s.conn]
			affected := s.affected
			if affected == nil {
				affected = []ref{}
			}
			ev := map[string]any{"detail": c.detail}
			for k, v := range c.evidence {
				ev[k] = v
			}
			said := r.w.tell(s, c)
			risk := float64(catalog.Penalty[c.severity]) * 2
			if s.p != nil && (s.p.Privileged || len(s.p.admin) > 0) || s.c != nil && s.c.owner != nil && (s.c.owner.Privileged || len(s.c.owner.admin) > 0) {
				risk += 15
			}
			risk += math.Min(20, float64(len(affected))*4)
			b.Queue(r.sql(`INSERT INTO {ispm_nhi_findings} (finding_id, tenant_id, platform, connection_id, scope_id, rule_id, rule_name, rule_category, severity, subject_type, subject_id, subject_name,
					principal_type, native_id, affected_subjects, affected_count, title, description, evidence, risk_explanation, remediation, status, first_seen, last_seen, last_scan_id, finding_key, compliance_tags, risk_score, created_at, updated_at)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$24,$24)
				ON CONFLICT (tenant_id, finding_key) DO UPDATE SET scope_id = excluded.scope_id, rule_name = excluded.rule_name, rule_category = excluded.rule_category, severity = excluded.severity, subject_name = excluded.subject_name,
					native_id = excluded.native_id, affected_subjects = excluded.affected_subjects, affected_count = excluded.affected_count, title = excluded.title, description = excluded.description, evidence = excluded.evidence,
					risk_explanation = excluded.risk_explanation, remediation = excluded.remediation, status = excluded.status, first_seen = excluded.first_seen, last_seen = excluded.last_seen, resolved_at = NULL,
					suppressed_until = CASE WHEN excluded.status = 'suppressed' THEN {ispm_nhi_findings}.suppressed_until END,
					scan_count = {ispm_nhi_findings}.scan_count + 1, last_scan_id = excluded.last_scan_id, compliance_tags = excluded.compliance_tags, risk_score = excluded.risk_score, updated_at = excluded.updated_at`),
				id, r.tenant, s.platform, s.conn, conn.ScopeID, c.rule.ID, c.rule.Name, c.rule.Category, c.severity, s.typ, s.id, s.name, s.nativeType, s.native, affected, len(affected),
				said.title, said.wrong, ev, said.why, said.fix, status, firstSeen, r.now, r.scan, key, c.rule.Tags, math.Min(100, risk))
			if !existed {
				r.history(b, id, nil, "open", c.detail)
			} else if old.status != status {
				r.history(b, id, old.status, status, map[bool]string{true: "The problem is back: ", false: "The pause has ended: "}[old.status == "resolved"]+c.detail)
			}
			r.finds[key] = oldFinding{id: id, status: status, first: firstSeen, conn: s.conn}
			if status == "open" && (!existed || old.status == "resolved") && c.severity == "critical" && !first {
				r.alerted[s.id] = true
				if c.rule.Kind == "leaked" {
					continue // the leak itself raises the alert
				}
				r.alert(b, "critical_finding", "critical", s, s.name+": "+c.rule.Name, c.detail, "finding", id, "finding:"+id+":"+r.now.Format(time.RFC3339))
			}
			if c.rule.Kind == "expiring" && status == "open" && (!existed || old.status == "resolved") && !first {
				r.alert(b, "expiring", c.severity, s, s.name+" expires soon", c.detail, "finding", id, "expiring:"+s.id+":"+fmt.Sprint(s.c.Expires.Unix()))
			}
		}
	}
	// what is no longer true is resolved, but only where the picture is complete
	evaluated := map[string]bool{}
	for _, c := range r.conns {
		evaluated[c] = true
	}
	for key, f := range r.finds {
		if seen[key] || f.status == "resolved" || !(evaluated[f.conn] || r.w.conns[f.conn] == nil) {
			continue
		}
		if err := flush(1000); err != nil {
			return err
		}
		b.Queue(r.sql(`UPDATE {ispm_nhi_findings} SET status = 'resolved', resolved_at = $2, updated_at = $2, last_scan_id = $3 WHERE finding_id = $1`), f.id, r.now, r.scan)
		r.history(b, f.id, f.status, "resolved", "It is fixed now, or the object is gone")
		b.Queue(r.sql(`UPDATE {alert} SET status = 'closed', closed_by = 'posture engine', closed_at = $3, updated_at = $3 WHERE tenant_id = $1 AND ref_type = 'finding' AND ref_id = $2 AND status <> 'closed'`), r.tenant, f.id, r.now)
		if c := r.w.conns[f.conn]; c != nil {
			r.stats(c.Platform).resolved++
		} else {
			r.sum.Resolved++
		}
		f.status = "resolved"
		r.finds[key] = f
	}
	return flush(1)
}

func (r *runner) alert(b *pgx.Batch, kind, severity string, s *subject, title, detail, refType, refID, dedupe string) {
	b.Queue(r.sql(`INSERT INTO {alert} (id, tenant_id, kind, severity, platform, connection_id, subject_type, subject_id, subject_name, title, detail, ref_type, ref_id, dedupe_key, created_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (tenant_id, dedupe_key) DO NOTHING`),
		ids.New("alr"), r.tenant, kind, severity, s.platform, s.conn, s.typ, s.id, s.name, title, detail, refType, refID, ids.Hash(dedupe), r.now)
}

type pillarScore struct {
	Score  float64 `json:"score"`
	Checks int     `json:"checks"`
	Failed int     `json:"failed"`
	Lost   float64 `json:"lost"`
}

type scored struct {
	lost, score       float64
	evaluated, failed int
	bySeverity        map[string]int
	pillars           map[string]pillarScore
	why               string
	failing           []string
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }

func (r *runner) checksAndPosture() error {
	if err := r.exec("DELETE FROM {ispm_subject_checks} WHERE tenant_id = $1 AND (connection_id = ANY($2) OR NOT connection_id IN (SELECT id FROM {platform_connection} WHERE deleted_at IS NULL))", r.tenant, r.conns); err != nil {
		return err
	}
	if err := r.exec("DELETE FROM {ispm_subject_posture} WHERE tenant_id = $1 AND (connection_id = ANY($2) OR NOT connection_id IN (SELECT id FROM {platform_connection} WHERE deleted_at IS NULL))", r.tenant, r.conns); err != nil {
		return err
	}
	var checks, posture, daily, hourly [][]any
	today := time.Date(r.now.Year(), r.now.Month(), r.now.Day(), 0, 0, 0, 0, time.UTC)
	idsToday := []string{}
	for _, s := range r.subs {
		if s.nhi {
			idsToday = append(idsToday, s.id)
		}
	}
	if err := r.partition("ispm_subject_posture_daily", today); err != nil {
		return err
	}
	if err := r.exec("DELETE FROM {ispm_subject_posture_daily} WHERE tenant_id = $1 AND snapshot_date = $2 AND subject_id = ANY($3)", r.tenant, today, idsToday); err != nil {
		return err
	}
	// written in parts: a big company has millions of these rows
	write := func(at int) error {
		if len(checks) < at && len(posture) < at {
			return nil
		}
		for _, t := range []struct {
			table string
			cols  []string
			rows  *[][]any
		}{{"ispm_subject_checks", checkCols, &checks}, {"ispm_subject_posture", postureCols, &posture}, {"ispm_subject_posture_daily", dailyCols, &daily}, {"ispm_subject_posture_hourly", hourlyCols, &hourly}} {
			if err := r.copy(t.table, t.cols, *t.rows); err != nil {
				return err
			}
			*t.rows = (*t.rows)[:0]
		}
		return nil
	}
	evals := map[[4]string][2]int{}
	for _, s := range r.subs {
		if err := write(partSize); err != nil {
			return err
		}
		sc := scored{bySeverity: map[string]int{}, pillars: map[string]pillarScore{}}
		max := map[string]float64{}
		counted := map[string]bool{}
		type loss struct {
			name   string
			points float64
		}
		var losses []loss
		add := func(c result, from *subject) {
			holder := s
			var ft, fid any
			inheritedKey := ""
			if from != nil {
				holder, ft, fid = from, from.typ, from.id
				inheritedKey = from.typ + ":" + from.id
			}
			pillar := catalog.PillarOf(c.rule.Category)
			penalty := float64(catalog.Penalty[c.severity])
			status, lost := c.status, 0.0
			var finding, since any
			if c.status == fail {
				id, fs := r.status(holder, c.rule.ID)
				finding = id
				if fs == "accepted" || fs == "suppressed" {
					status = "accepted"
				} else {
					// the same problem reached through two roles costs its points once
					if !counted[c.rule.ID] {
						lost = penalty
						losses = append(losses, loss{c.rule.Name, penalty})
					}
					counted[c.rule.ID] = true
					sc.failed++
					sc.bySeverity[c.severity]++
					sc.failing = append(sc.failing, c.rule.Name)
				}
				at, known := r.since[s.id+c.rule.ID+inheritedKey]
				if !known {
					at = r.now
				}
				since = at
			}
			if c.status != noData {
				sc.evaluated++
				ps := sc.pillars[pillar]
				ps.Checks++
				ps.Lost += lost
				if status == fail {
					ps.Failed++
				}
				sc.pillars[pillar] = ps
				max[pillar] += penalty
			}
			sc.lost += lost
			checks = append(checks, []any{r.tenant, s.platform, s.conn, s.typ, s.id, c.rule.ID, status, c.severity, c.rule.Category, pillar, penalty, lost, finding, c.detail, since, r.now, r.scan, "NHI", ft, fid})
		}
		for _, c := range s.own {
			add(c, nil)
			if c.status != noData {
				k := [4]string{s.platform, s.conn, s.typ, c.rule.ID}
				e := evals[k]
				e[0]++
				if c.status == fail {
					e[1]++
				}
				evals[k] = e
			}
		}
		for _, c := range s.inherited {
			add(c.result, c.from)
		}
		if !s.nhi {
			continue
		}
		sc.score = math.Max(0, 100-sc.lost)
		weakest, low := any(nil), 101.0
		for _, p := range catalog.Pillars {
			ps, okp := sc.pillars[p.Code]
			if !okp {
				continue
			}
			ps.Score = 100
			if max[p.Code] > 0 {
				ps.Score = round1(math.Max(0, 100*(1-ps.Lost/max[p.Code])))
			}
			sc.pillars[p.Code] = ps
			if ps.Failed > 0 && ps.Score < low {
				weakest, low = p.Code, ps.Score
			}
		}
		sort.SliceStable(losses, func(i, j int) bool { return losses[i].points > losses[j].points })
		switch {
		case sc.evaluated == 0:
			sc.why = "Nothing could be assessed yet."
		case len(losses) == 0:
			sc.why = fmt.Sprintf("All %d guardrails are met.", sc.evaluated)
		default:
			var parts []string
			for i, l := range losses {
				if i == 3 {
					parts = append(parts, fmt.Sprintf("and %d more", len(losses)-3))
					break
				}
				parts = append(parts, fmt.Sprintf("%s (%.0f)", strings.ToLower(l.name[:1])+l.name[1:], l.points))
			}
			sc.why = fmt.Sprintf("%.0f points lost: %s.", sc.lost, strings.Join(parts, ", "))
		}
		r.scores[s.id] = sc.score
		posture = append(posture, r.postureRow(s, sc, weakest))
		daily = append(daily, []any{r.tenant, s.platform, s.typ, s.id, today, sc.score, catalog.Band(sc.score), sc.failed, sc.lost, sc.pillars, r.scan})
		hourly = append(hourly, []any{r.tenant, s.platform, s.typ, s.id, r.now, r.scan, sc.score, catalog.Band(sc.score), sc.failed, sc.lost, sc.pillars})
	}
	if err := write(1); err != nil {
		return err
	}
	if err := r.exec("DELETE FROM {ispm_subject_posture_hourly} WHERE captured_at < $1::timestamptz - interval '8 days'", r.now); err != nil {
		return err
	}
	if err := r.exec("DELETE FROM {ispm_rule_evaluations} WHERE tenant_id = $1 AND connection_id = ANY($2)", r.tenant, r.conns); err != nil {
		return err
	}
	var ev [][]any
	for k, n := range evals {
		ev = append(ev, []any{r.tenant, "NHI", k[0], k[1], k[2], k[3], n[0], n[1], r.scan, r.now})
	}
	return r.copy("ispm_rule_evaluations", []string{"tenant_id", "identity_class", "platform", "connection_id", "subject_type", "rule_id", "evaluated", "failed", "last_scan_id", "updated_at"}, ev)
}

// partition gives a month its own partition before its first row is written.
func (r *runner) partition(table string, day time.Time) error {
	return Partition(r.ctx, r.tx, r.s, table, day)
}

// Partition creates the monthly partition of a table when it is missing.
func Partition(ctx context.Context, tx pgx.Tx, s store.Schema, table string, day time.Time) error {
	table = s.Table(table)
	from := time.Date(day.Year(), day.Month(), 1, 0, 0, 0, 0, time.UTC)
	name := fmt.Sprintf("%s_%s", table, from.Format("2006_01"))
	var there bool
	if err := tx.QueryRow(ctx, "SELECT to_regclass($1) IS NOT NULL", s.String()+"."+name).Scan(&there); err != nil || there {
		return err
	}
	sub, err := tx.Begin(ctx)
	if err != nil {
		return err
	}
	if _, err := sub.Exec(ctx, fmt.Sprintf("CREATE TABLE %s.%s PARTITION OF %s.%s FOR VALUES FROM ('%s') TO ('%s')", s, name, s, table, from.Format("2006-01-02"), from.AddDate(0, 1, 0).Format("2006-01-02"))); err != nil {
		return sub.Rollback(ctx) // rows of that month are in the default partition already; they stay there
	}
	return sub.Commit(ctx)
}

// partSize is how many rows are held in memory before they are written.
const partSize = 20_000

var checkCols = []string{"tenant_id", "platform", "connection_id", "subject_type", "subject_id", "rule_id", "status", "severity", "category_code", "pillar_code", "penalty_points", "points_lost", "finding_id", "detail",
	"failing_since", "last_evaluated_at", "last_scan_id", "identity_class", "inherited_from_type", "inherited_from_id"}

var dailyCols = []string{"tenant_id", "platform", "subject_type", "subject_id", "snapshot_date", "score", "band", "checks_failed", "points_lost", "pillar_scores", "last_scan_id"}

var hourlyCols = []string{"tenant_id", "platform", "subject_type", "subject_id", "captured_at", "scan_id", "score", "band", "checks_failed", "points_lost", "pillar_scores"}

var postureCols = []string{"tenant_id", "platform", "connection_id", "scope_id", "scope_name", "subject_type", "subject_id", "native_id", "display_name", "principal_type", "functional_class", "owner_team", "environment", "is_enabled",
	"is_privileged", "created_at_source", "last_active_at", "expires_at", "linked_count", "attributes", "score", "band", "grade", "points_lost", "checks_evaluated", "checks_failed", "failed_critical", "failed_high", "failed_medium",
	"failed_low", "weakest_pillar", "pillar_scores", "why_this_score", "previous_score", "score_change", "drop_alert", "drop_alert_at", "drop_from_score", "drop_to_score", "drop_reasons", "drop_ack_by", "drop_ack_at",
	"last_scan_id", "computed_at", "scored_scan_id", "scored_at"}

func (r *runner) postureRow(s *subject, sc scored, weakest any) []any {
	conn := r.w.conns[s.conn]
	var owner, env *string
	var created, active, expires *time.Time
	enabled, privileged, linked := true, false, 0
	attrs := map[string]any{}
	functional := "machine"
	if s.p != nil {
		p := s.p
		owner, env, created, active, enabled = p.OwnerTeam, p.Environment, p.Created, p.Active, p.Enabled
		privileged = p.Privileged || len(p.admin) > 0
		linked = len(s.affected) + len(p.keys)
		if p.Region != nil {
			attrs["region"] = *p.Region
		}
		if ns, okn := p.Facts["namespace"].(string); okn {
			attrs["namespace"] = ns
		}
		attrs["credentials"] = len(p.keys)
		if s.typ == "application" {
			functional = "workload"
		}
	} else {
		c := s.c
		functional = "credential"
		owner, created, active, expires, enabled = c.OwnerTeam, c.Created, c.Used, c.Expires, c.Status == "active"
		if c.owner != nil {
			linked = 1
			if owner == nil {
				owner = c.owner.OwnerTeam
			}
			env = c.owner.Environment
			privileged = c.owner.Privileged || len(c.owner.admin) > 0
			attrs["owner"] = map[string]string{"id": c.owner.ID, "name": c.owner.Name, "type": s.affected[0].Type}
		}
		if c.Created != nil {
			attrs["age_days"] = days(*c.Created, r.now)
		}
		attrs["store"] = c.Store
	}
	old, existed := r.posture[s.id]
	var prev, change any
	if existed {
		prev, change = old.score, round1(sc.score-old.score)
	}
	if old.dropReasons == nil {
		old.dropReasons = []byte("[]")
	}
	if existed && old.score-sc.score >= DropAlert {
		old.dropAlert, old.dropAt, old.dropFrom, old.dropTo = true, &r.now, ptr(old.score), ptr(sc.score)
		old.dropAckAt, old.dropAckBy = nil, nil
		old.dropReasons, _ = json.Marshal(sc.failing)
	} else if old.dropAlert && old.dropFrom != nil && sc.score >= *old.dropFrom {
		old.dropAlert = false // it is back where it was
	}
	return []any{r.tenant, s.platform, s.conn, conn.ScopeID, conn.Name, s.typ, s.id, s.native, s.name, s.nativeType, functional, owner, env, enabled, privileged, created, active, expires, linked, attrs,
		sc.score, catalog.Band(sc.score), catalog.Grade(sc.score), sc.lost, sc.evaluated, sc.failed, sc.bySeverity["critical"], sc.bySeverity["high"], sc.bySeverity["medium"], sc.bySeverity["low"], weakest, sc.pillars, sc.why, prev, change,
		old.dropAlert, old.dropAt, old.dropFrom, old.dropTo, json.RawMessage(old.dropReasons), old.dropAckBy, old.dropAckAt, r.scan, r.now, r.scan, r.now}
}

func ptr[T any](v T) *T { return &v }

func (r *runner) dropAlerts() error {
	b := &pgx.Batch{}
	for _, s := range r.subs {
		if !s.nhi {
			continue
		}
		old, existed := r.posture[s.id]
		if now := r.scores[s.id]; existed && old.score-now >= DropAlert && !r.alerted[s.id] {
			sev := "medium"
			if old.score-now >= 25 {
				sev = "high"
			}
			var fresh []string
			for _, c := range s.own {
				if _, before := r.since[s.id+c.rule.ID]; c.status == fail && !before {
					fresh = append(fresh, c.rule.Name)
				}
			}
			for _, c := range s.inherited {
				if _, before := r.since[s.id+c.rule.ID+c.from.typ+":"+c.from.id]; c.status == fail && !before {
					fresh = append(fresh, c.rule.Name+" ("+c.from.name+")")
				}
			}
			r.alert(b, "score_drop", sev, s, fmt.Sprintf("%s fell from %.0f to %.0f", s.name, old.score, now), some(unique(fresh), 3), "posture", s.id, "drop:"+s.id+":"+r.scan)
		}
	}
	for _, c := range r.w.credentials {
		if !r.w.conns[c.Conn].Evaluate || len(c.leaks) == 0 {
			continue
		}
		s := &subject{conn: c.Conn, platform: c.Platform, typ: catalog.TypeOf(c.Platform, c.Type), id: c.ID, name: c.Name}
		for _, l := range c.leaks {
			r.alert(b, "exposed_secret", "critical", s, c.Name+" is in source code", l.Repo+" "+l.File, "secret_finding", l.ID, "secret:"+l.ID)
		}
	}
	if b.Len() > 0 {
		if err := r.tx.SendBatch(r.ctx, b).Close(); err != nil {
			return err
		}
	}
	// what has been put right needs nobody's attention any more
	if err := r.exec(`UPDATE {alert} a SET status = 'closed', closed_by = 'posture engine', closed_at = $2, updated_at = $2 FROM {all_leak} f
		WHERE a.tenant_id = $1 AND a.kind = 'exposed_secret' AND a.status <> 'closed' AND f.tenant_id = a.tenant_id AND f.id = a.ref_id
			AND (f.detection_status <> 'active' OR f.decision = 'false_alarm' OR f.lane = 'hidden')`, r.tenant, r.now); err != nil {
		return err
	}
	if err := r.exec(`UPDATE {alert} a SET status = 'closed', closed_by = 'posture engine', closed_at = $2, updated_at = $2 FROM {ispm_subject_posture} p
		WHERE a.tenant_id = $1 AND a.kind = 'score_drop' AND a.status <> 'closed' AND p.tenant_id = a.tenant_id AND p.subject_id = a.subject_id AND NOT p.drop_alert`, r.tenant, r.now); err != nil {
		return err
	}
	return r.exec(`UPDATE {ispm_subject_posture} p SET open_alerts = coalesce(a.n, 0) FROM {ispm_subject_posture} x LEFT JOIN (SELECT subject_id, count(*) AS n FROM {all_alert} l WHERE tenant_id = $1 AND status = 'open' GROUP BY 1) a USING (subject_id)
		WHERE x.tenant_id = $1 AND p.tenant_id = x.tenant_id AND p.subject_type = x.subject_type AND p.subject_id = x.subject_id AND p.open_alerts <> coalesce(a.n, 0)`, r.tenant)
}

// sizes keeps the numbers that lists are sorted by: who holds a role, who is
// in a group, who can reach a resource. Counting them for every request would
// read whole tables.
func (r *runner) sizes() error {
	for _, q := range []struct{ table, col, from string }{
		{"access_role", "holders", "SELECT role_id AS id, count(*) AS n FROM {role_assignment} WHERE tenant_id = $1 AND deleted_at IS NULL GROUP BY 1"},
		{"access_role", "entitlements", "SELECT role_id AS id, count(*) AS n FROM {entitlement} WHERE tenant_id = $1 AND deleted_at IS NULL AND role_id IS NOT NULL GROUP BY 1"},
		{"directory_group", "members", "SELECT group_id AS id, count(*) AS n FROM {group_member} WHERE deleted_at IS NULL GROUP BY 1"},
		{"directory_group", "roles", "SELECT assignee_id AS id, count(*) AS n FROM {role_assignment} WHERE tenant_id = $1 AND assignee_type = 'group' AND deleted_at IS NULL GROUP BY 1"},
		{"resource", "reached_by", "SELECT to_id AS id, count(DISTINCT from_id) AS n FROM {ispm_subject_links} WHERE tenant_id = $1 AND relation = 'can_reach' GROUP BY 1"},
	} {
		if err := r.exec("UPDATE {"+q.table+"} t SET "+q.col+" = coalesce(c.n, 0) FROM {"+q.table+"} x LEFT JOIN ("+q.from+") c USING (id) WHERE x.tenant_id = $1 AND x.id = t.id AND t."+q.col+" <> coalesce(c.n, 0)", r.tenant); err != nil {
			return err
		}
	}
	return nil
}

// changes fills in how each score moved over the usual windows.
func (r *runner) changes() error {
	var set, join strings.Builder
	for _, n := range []int{1, 3, 7, 30, 60, 90} {
		fmt.Fprintf(&set, "score_change_%dd = p.score - d%d.score, ", n, n)
		fmt.Fprintf(&join, ` LEFT JOIN LATERAL (SELECT score FROM {ispm_subject_posture_daily} d WHERE d.tenant_id = x.tenant_id AND d.subject_type = x.subject_type AND d.subject_id = x.subject_id
			AND d.snapshot_date <= $2::date - %d ORDER BY d.snapshot_date DESC LIMIT 1) d%d ON true`, n, n)
	}
	return r.exec("UPDATE {ispm_subject_posture} p SET "+set.String()+"score_30d_ago = d30.score FROM {ispm_subject_posture} x"+join.String()+
		" WHERE x.tenant_id = $1 AND p.tenant_id = x.tenant_id AND p.subject_type = x.subject_type AND p.subject_id = x.subject_id", r.tenant, r.now)
}

// maxReach is how many things are written down for one identity. Whoever
// reaches more than this reaches about everything, and the finding says so.
const maxReach = 200

var linkCols = []string{"tenant_id", "platform", "connection_id", "from_type", "from_id", "relation", "to_type", "to_id", "to_native_id", "scope", "sessions", "last_used_at", "attributes", "last_scan_id", "updated_at"}

func (r *runner) links() error {
	if err := r.exec("DELETE FROM {ispm_subject_links} WHERE tenant_id = $1 AND (connection_id = ANY($2) OR NOT connection_id IN (SELECT id FROM {platform_connection} WHERE deleted_at IS NULL))", r.tenant, r.conns); err != nil {
		return err
	}
	evaluated := map[string]bool{}
	for _, c := range r.conns {
		evaluated[c] = true
	}
	var rows [][]any
	write := func(at int) error {
		if len(rows) < at {
			return nil
		}
		err := r.copy("ispm_subject_links", linkCols, rows)
		rows = rows[:0]
		return err
	}
	seen := map[string]bool{}
	add := func(plat, conn, ft, fid, rel, tt, tid string, native *string, scope any, sessions int64, used *time.Time, attrs map[string]any) {
		k := ft + fid + rel + tt + tid
		if seen[k] || !evaluated[conn] {
			return
		}
		seen[k] = true
		if attrs == nil {
			attrs = map[string]any{}
		}
		rows = append(rows, []any{r.tenant, plat, conn, ft, fid, rel, tt, tid, native, scope, sessions, used, attrs, r.scan, r.now})
	}
	typ := func(p *principal) string {
		if p.Class == "human" {
			return "person"
		}
		if t := p.subjectType(); t != "" {
			return t
		}
		return "principal"
	}
	for _, b := range r.w.bindings {
		p := r.w.principals[b.Principal]
		attrs := map[string]any{"binding": b.Type}
		switch {
		case b.app != nil:
			add(p.Platform, p.Conn, typ(b.app), b.app.ID, "uses_role", typ(p), p.ID, nil, nil, b.Sessions, b.Used, attrs)
		case b.Workload != nil:
			attrs["name"], attrs["kind"] = *b.Workload, b.Kind
			add(p.Platform, p.Conn, "workload", *b.Workload, "uses_role", typ(p), p.ID, nil, nil, b.Sessions, b.Used, attrs)
		case b.Issuer != nil:
			attrs["subject"], attrs["name"] = b.Subject, *b.Issuer
			add(p.Platform, p.Conn, typ(p), p.ID, "federates_from", "issuer", *b.Issuer, b.Issuer, nil, b.Sessions, b.Used, attrs)
		default:
			if a, _ := b.Trust["account"].(string); a != "" {
				attrs["name"], attrs["trust"] = a, r.w.scopes[p.Platform+"/"+a]
				if a == "*" {
					attrs["name"] = "Everyone"
				}
				if attrs["trust"] != "own" {
					add(p.Platform, p.Conn, "account", a, "can_assume", typ(p), p.ID, nil, nil, b.Sessions, b.Used, attrs)
				}
			}
		}
	}
	for _, c := range r.w.credentials {
		if c.owner != nil {
			t := catalog.TypeOf(c.Platform, c.Type)
			if t == "" {
				t = "credential"
			}
			add(c.Platform, c.Conn, typ(c.owner), c.owner.ID, "owns_credential", t, c.ID, nil, nil, 0, c.Used, nil)
		}
	}
	// An identity reaches things inside its own account, so each account is
	// looked at by itself. Everything against everything would take hours in a
	// company with a hundred thousand identities.
	things, secrets := map[string][]*resource{}, map[string][]*credential{}
	for _, x := range r.w.resources {
		things[x.Conn] = append(things[x.Conn], x)
	}
	for _, c := range r.w.credentials {
		if c.Native != "" && catalog.TypeOf(c.Platform, c.Type) == "secret" {
			secrets[c.Conn] = append(secrets[c.Conn], c)
		}
	}
	for _, l := range things {
		sort.Slice(l, func(i, j int) bool { return l[i].ID < l[j].ID })
	}
	for _, l := range secrets {
		sort.Slice(l, func(i, j int) bool { return l[i].ID < l[j].ID })
	}
	for _, p := range r.w.principals {
		if err := write(partSize); err != nil {
			return err
		}
		for _, h := range p.roles {
			attrs := map[string]any{"admin": h.role.Admin}
			if h.eligible {
				attrs["eligible"] = true
			}
			if h.via != nil {
				attrs["through"] = h.via.Name
			}
			var scope any
			if h.scope != "" {
				scope = h.scope
			}
			add(p.Platform, p.Conn, typ(p), p.ID, "holds_role", "access_role", h.role.ID, nil, scope, 0, nil, attrs)
		}
		for _, g := range p.groups {
			add(p.Platform, p.Conn, typ(p), p.ID, "member_of", "group", g.ID, nil, nil, 0, nil, nil)
		}
		n := 0
		for _, x := range things[p.Conn] {
			if n >= maxReach {
				break
			}
			for _, g := range p.grants {
				if g.Effect != "allow" || len(g.Actions) == 0 {
					continue
				}
				hit := false
				for _, t := range g.Targets {
					// everything is reached by * ; only what matters is drawn then
					if t == "*" && x.Sensitivity != "confidential" && x.Sensitivity != "restricted" {
						continue
					}
					if match(t, x.Native) || match(strings.TrimSuffix(t, "/*"), x.Native) {
						hit = true
					}
				}
				if hit {
					n++
					attrs := map[string]any{"actions": g.Actions, "written_in": g.Ref, "writes": writes(g.Actions)}
					if g.via != "" {
						attrs["through"] = g.via
					}
					add(p.Platform, p.Conn, typ(p), p.ID, "can_reach", "resource", x.ID, nil, nil, 0, g.Used, attrs)
					break
				}
			}
		}
		for _, c := range secrets[p.Conn] {
			if n >= maxReach {
				break
			}
			if c.owner == p {
				continue
			}
			for _, a := range readSecrets[p.Platform] {
				for _, g := range p.grants {
					if g.Effect != "allow" || !g.allows(a) || g.everywhere() {
						continue // reading every secret is a finding, not a hundred lines
					}
					for _, t := range g.Targets {
						if match(t, c.Native) {
							n++
							add(p.Platform, p.Conn, typ(p), p.ID, "reads_secret", "secret", c.ID, nil, nil, 0, g.Used, map[string]any{"written_in": g.Ref})
						}
					}
				}
			}
		}
	}
	return write(1)
}

func writes(actions []string) bool {
	for _, a := range actions {
		l := strings.ToLower(a)
		if l == "*" || strings.HasSuffix(l, ":*") {
			return true
		}
		for _, w := range []string{"write", "put", "create", "delete", "update", "insert", "manage", "admin", "configure", "all", "patch", "send", "publish", "produce"} {
			if strings.Contains(l, w) {
				return true
			}
		}
	}
	return false
}
