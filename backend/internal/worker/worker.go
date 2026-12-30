// Package worker does what nobody waits for: it reads platforms when they are
// due, runs the checks after something changed, learns what is normal, and
// says so when a connection stops working.
//
// Every step is safe when several copies of the service run: a sync is taken
// from the table by one of them, and the engine holds a lock per workspace.
package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/behaviour"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/connectors"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/monitor"
	"github.com/deepalgorithms/nhi/internal/store"
)

const (
	tick     = 30 * time.Second
	readTime = 25 * time.Minute // less than the 30 minutes a run is held for
)

// Worker does the background work of all workspaces.
type Worker struct {
	cfg    *config.Config
	db     *store.DB
	wake   chan struct{}
	fix    chan struct{}
	mu     sync.Mutex
	ask    map[string]string    // workspace -> why the checks should run again
	looked map[string]time.Time // last time behaviour was compared

	Changed func(tenant string) // told when the data of a workspace is new
}

// New makes a worker. Nothing happens before Run.
func New(cfg *config.Config, db *store.DB) *Worker {
	return &Worker{cfg: cfg, db: db, wake: make(chan struct{}, 1), fix: make(chan struct{}, 1), ask: map[string]string{}, looked: map[string]time.Time{}, Changed: func(string) {}}
}

// Wake tells the worker that there is something to do.
func (w *Worker) Wake() {
	for _, c := range []chan struct{}{w.wake, w.fix} {
		select {
		case c <- struct{}{}:
		default:
		}
	}
}

// Rescore asks for the checks to run again soon.
func (w *Worker) Rescore(t *store.Tenant) {
	w.mu.Lock()
	w.ask[t.ID] = "a decision in the console"
	w.mu.Unlock()
	w.Wake()
}

// Run works until the context ends.
func (w *Worker) Run(ctx context.Context) {
	for {
		if err := w.Round(ctx); err != nil && ctx.Err() == nil {
			slog.Error("worker", "err", err)
		}
		t := time.NewTimer(tick)
		select {
		case <-ctx.Done():
			t.Stop()
			return
		case <-t.C:
		case <-w.wake:
			t.Stop()
			select { // several clicks in a row become one round
			case <-ctx.Done():
				return
			case <-time.After(500 * time.Millisecond):
			}
		}
	}
}

// companies are the ones whose schema has been prepared for this service.
func (w *Worker) companies(ctx context.Context) ([]*store.Tenant, error) {
	list, err := w.db.Tenants(ctx)
	if err != nil {
		return nil, err
	}
	list, _, err = w.db.Prepared(ctx, list)
	return list, err
}

// Round goes through every workspace once.
func (w *Worker) Round(ctx context.Context) error {
	list, err := w.companies(ctx)
	if err != nil {
		return err
	}
	sem := make(chan struct{}, 4) // one slow workspace must not hold up the others
	var wg sync.WaitGroup
	for _, t := range list {
		if x := t.Settings.Example; x != nil && x.State != "ready" {
			continue // its past is being played, and today's checks would mix with it
		}
		sem <- struct{}{}
		wg.Add(1)
		go func() {
			defer func() { <-sem; wg.Done() }()
			defer func() {
				if v := recover(); v != nil {
					slog.Error("worker crashed", "workspace", t.Slug, "value", v)
				}
			}()
			if err := w.tenant(ctx, t); err != nil && ctx.Err() == nil {
				slog.Error("worker", "workspace", t.Slug, "err", err)
			}
		}()
	}
	wg.Wait()
	return nil
}

func (w *Worker) tenant(ctx context.Context, t *store.Tenant) error {
	// the tables are another service's: a change there must not stop the rest
	if err := w.watch(ctx, t); err != nil && ctx.Err() == nil {
		slog.Error("monitor", "workspace", t.Slug, "err", err)
	}
	// the tables may have been made by hand, with the SQL of "nhi migrate -print"
	var own bool
	if err := w.db.Pool.QueryRow(ctx, t.Schema.SQL("SELECT EXISTS (SELECT 1 FROM {ispm_rule_weights} WHERE source = 'own')")).Scan(&own); err != nil {
		return fmt.Errorf("guardrails: %w", err)
	}
	if !own {
		if err := catalog.Seed(ctx, w.db, t.Schema); err != nil {
			return fmt.Errorf("guardrails: %w", err)
		}
	}
	if err := w.adopt(ctx, t); err != nil {
		return fmt.Errorf("rows of the discovery service: %w", err)
	}
	if err := w.schedule(ctx, t); err != nil {
		return fmt.Errorf("schedule: %w", err)
	}
	for ctx.Err() == nil {
		did, err := w.readOne(ctx, t)
		if err != nil {
			return fmt.Errorf("sync: %w", err)
		}
		if !did {
			break
		}
	}
	if err := w.report(ctx, t); err != nil {
		return fmt.Errorf("sync alerts: %w", err)
	}
	if err := w.score(ctx, t); err != nil {
		return fmt.Errorf("posture: %w", err)
	}
	return w.behaviour(ctx, t)
}

// adopt fills the columns this service added to the tables of a discovery
// service, for rows that came since the last round. Its own columns stay as
// they are.
func (w *Worker) adopt(ctx context.Context, t *store.Tenant) error {
	for _, q := range []string{
		"UPDATE {sync_run} r SET tenant_id = c.tenant_id FROM {platform_connection} c WHERE c.id = r.connection_id AND r.tenant_id IS NULL AND c.tenant_id = $1",
		"UPDATE {credential} k SET connection_id = p.connection_id, platform = p.platform FROM {principal} p WHERE p.id = k.principal_id AND k.tenant_id = $1 AND (k.connection_id IS NULL OR k.platform IS NULL)",
	} {
		if _, err := w.db.Pool.Exec(ctx, t.Schema.SQL(q), t.ID); err != nil {
			return err
		}
	}
	var known bool // the name of the account, which some discovery services keep under another name
	if err := w.db.Pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'platform_connection' AND column_name = 'external_account_id')", t.Schema.String()).Scan(&known); err != nil || !known {
		return err
	}
	_, err := w.db.Pool.Exec(ctx, t.Schema.SQL("UPDATE {platform_connection} SET scope_id = external_account_id WHERE tenant_id = $1 AND scope_id = '' AND coalesce(external_account_id, '') <> ''"), t.ID)
	return err
}

// schedule queues what is due and gives up on runs whose reader has died.
func (w *Worker) schedule(ctx context.Context, t *store.Tenant) error {
	if _, err := w.db.Pool.Exec(ctx, t.Schema.SQL(`UPDATE {sync_run} SET status = 'failed', finished_at = now(), locked_until = NULL, error_detail = '{"message": "The sync stopped half way. The next one starts over."}'
		WHERE tenant_id = $1 AND status = 'running' AND locked_until < now()`), t.ID); err != nil {
		return err
	}
	// A connection without created_by was not added here: the discovery service
	// of the company keeps it and reads it. Reading it here too would mark as
	// deleted whatever only the other one knows.
	rows, err := w.db.Pool.Query(ctx, t.Schema.SQL(`SELECT c.id, c.platform FROM {platform_connection} c LEFT JOIN LATERAL (SELECT max(started_at) AS at FROM {sync_run} r WHERE r.connection_id = c.id) r ON true
		WHERE c.tenant_id = $1 AND c.deleted_at IS NULL AND c.created_by IS NOT NULL AND c.status <> 'suspended' AND NOT coalesce((c.settings->>'example')::boolean, false)
			AND (r.at IS NULL OR r.at < now() - make_interval(mins => c.sync_interval_minutes) OR EXISTS (SELECT 1 FROM {remediation_plans} p WHERE p.tenant_id = c.tenant_id AND p.connection_id = c.id AND p.way = 'one_click' AND p.status = 'applied' AND p.applied_at > r.at)) AND NOT EXISTS (SELECT 1 FROM {sync_run} o WHERE o.connection_id = c.id AND o.status IN ('queued','running'))`), t.ID)
	if err != nil {
		return err
	}
	type due struct{ ID, Platform string }
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[due])
	if err != nil {
		return err
	}
	for _, d := range list {
		// the separate collector takes its own from the same table
		if _, err := w.db.Pool.Exec(ctx, t.Schema.SQL(`INSERT INTO {sync_run} (id, tenant_id, connection_id, run_type, object_classes, started_at, status, requested_by) VALUES ($1,$2,$3,'full',$4,now(),'queued','schedule') ON CONFLICT DO NOTHING`), ids.New("run"), t.ID, d.ID, ingest.Classes); err != nil {
			return err
		}
	}
	return nil
}

func own() []string {
	var out []string
	for _, p := range catalog.Platforms {
		if p.Collect {
			out = append(out, p.Key)
		}
	}
	return out
}

// readOne takes one queued sync and carries it out.
func (w *Worker) readOne(ctx context.Context, t *store.Tenant) (bool, error) {
	var run, conn, platform, endpoint, scope, ref string
	var settings map[string]any
	var at time.Time
	err := w.db.Pool.QueryRow(ctx, t.Schema.SQL(`UPDATE {sync_run} r SET status = 'running', started_at = now(), locked_until = now() + interval '30 minutes' FROM {platform_connection} c
		WHERE c.id = r.connection_id AND r.id = (SELECT q.id FROM {sync_run} q JOIN {platform_connection} k ON k.id = q.connection_id
			WHERE q.tenant_id = $1 AND q.status = 'queued' AND k.deleted_at IS NULL AND k.created_by IS NOT NULL AND k.platform = ANY($2) ORDER BY q.started_at LIMIT 1 FOR UPDATE OF q SKIP LOCKED)
		RETURNING r.id, c.id, c.platform, c.endpoint_url, c.scope_id, c.credential_ref, c.settings, r.started_at`), t.ID, own()).Scan(&run, &conn, &platform, &endpoint, &scope, &ref, &settings, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	rctx, cancel := context.WithTimeout(ctx, readTime)
	defer cancel()
	out, err := connectors.Read(rctx, connectors.Target{Platform: platform, Endpoint: endpoint, Scope: scope, Ref: ref, Workspace: t.Slug, SecretDir: w.cfg.SecretDir, Private: w.cfg.PrivateTargets || w.cfg.Dev, Settings: settings})
	var res ingest.Result
	if err == nil {
		res, err = ingest.Apply(rctx, w.db, ingest.Run{ID: run, Tenant: t, Connection: conn, Platform: platform, At: at, Complete: out.Complete}, out.Batch)
		if err != nil {
			slog.Error("sync could not be stored", "workspace", t.Slug, "run", run, "err", err)
			err = errors.New("the result could not be stored. The log of the service says why")
		}
	}
	status, problem := "complete", ingest.Problem{}
	switch {
	case err != nil:
		status, problem = "failed", ingest.Problem{Message: sentence(err.Error()), SignIn: errors.Is(err, connectors.ErrSignIn)}
	case !out.Complete:
		status = "partial"
		for i, m := range out.Missing {
			if i == 3 {
				problem.Message += fmt.Sprintf(" and %d more", len(out.Missing)-3)
				break
			}
			if i > 0 {
				problem.Message += "; "
			}
			problem.Message += m
		}
	}
	// also written when the service is being stopped
	fctx, done := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer done()
	w.Changed(t.ID)
	slog.Info("sync", "workspace", t.Slug, "platform", platform, "run", run, "status", status, "seen", res.Seen, "written", res.Written)
	return true, ingest.Finish(fctx, w.db, t, run, status, res, problem, time.Now())
}

func sentence(s string) string {
	if s == "" {
		return s
	}
	r := []rune(s)
	if r[0] >= 'a' && r[0] <= 'z' {
		r[0] -= 32
	}
	return string(r)
}

// report raises an alert when a connection stops working and closes it when
// it works again, whoever did the reading.
func (w *Worker) report(ctx context.Context, t *store.Tenant) error {
	const last = `(SELECT r.id, r.status, r.finished_at, r.error_detail->>'message' AS message FROM {sync_run} r WHERE r.connection_id = c.id AND r.finished_at IS NOT NULL ORDER BY r.finished_at DESC, r.id DESC LIMIT 1)`
	rows, err := w.db.Pool.Query(ctx, t.Schema.SQL(`SELECT c.id, c.platform, c.display_name, r.id, r.status, coalesce(r.message, ''), r.finished_at FROM {platform_connection} c JOIN LATERAL `+last+` r ON true
		WHERE c.tenant_id = $1 AND c.deleted_at IS NULL AND r.status IN ('failed','partial') AND NOT EXISTS (SELECT 1 FROM {alert} a WHERE a.tenant_id = c.tenant_id AND a.kind = 'sync_failed' AND a.connection_id = c.id AND a.status <> 'closed')
			AND NOT EXISTS (SELECT 1 FROM {alert} a WHERE a.tenant_id = c.tenant_id AND a.kind = 'sync_failed' AND a.connection_id = c.id AND a.closed_by <> 'worker'
				AND a.created_at > coalesce((SELECT max(g.finished_at) FROM {sync_run} g WHERE g.connection_id = c.id AND lower(g.status) IN ('complete','completed','success','succeeded')), '-infinity'))`), t.ID)
	if err != nil {
		return err
	}
	type bad struct {
		ID, Platform, Name, Run, Status, Message string
		At                                       time.Time
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[bad])
	if err != nil {
		return err
	}
	for _, b := range list {
		title, sev := b.Name+" could not be read", "high"
		if b.Status == "partial" {
			title, sev = b.Name+" could only be read in part", "medium"
		}
		if _, err := w.db.Pool.Exec(ctx, t.Schema.SQL(`INSERT INTO {alert} (id, tenant_id, kind, severity, platform, connection_id, subject_name, title, detail, ref_type, ref_id, dedupe_key, created_at)
			VALUES ($1,$2,'sync_failed',$3,$4,$5,$6,$7,$8,'connection',$5,$9,$10) ON CONFLICT DO NOTHING`), ids.New("alr"), t.ID, sev, b.Platform, b.ID, b.Name, title, b.Message, "sync:"+b.Run, b.At); err != nil {
			return err
		}
	}
	_, err = w.db.Pool.Exec(ctx, t.Schema.SQL(`UPDATE {alert} a SET status = 'closed', closed_by = 'worker', closed_at = now(), updated_at = now() WHERE a.tenant_id = $1 AND a.kind = 'sync_failed' AND a.status <> 'closed'
		AND coalesce((SELECT r.status FROM {sync_run} r WHERE r.connection_id = a.connection_id AND r.finished_at IS NOT NULL ORDER BY r.finished_at DESC, r.id DESC LIMIT 1) IN ('complete','completed','COMPLETED','success','SUCCESS','succeeded')
			OR (SELECT c.deleted_at IS NOT NULL FROM {platform_connection} c WHERE c.id = a.connection_id), true)`), t.ID)
	return err
}

// score runs the checks after a sync, after a decision, and once a day.
func (w *Worker) score(ctx context.Context, t *store.Tenant) error {
	w.mu.Lock()
	why := w.ask[t.ID]
	delete(w.ask, t.ID)
	w.mu.Unlock()
	if why == "" {
		var last *time.Time
		var fresh, any bool
		if err := w.db.Pool.QueryRow(ctx, t.Schema.SQL(`SELECT s.at, EXISTS (SELECT 1 FROM {sync_run} r WHERE r.tenant_id = $1 AND r.finished_at > coalesce(s.at, '-infinity')), EXISTS (SELECT 1 FROM {principal} WHERE tenant_id = $1)
			FROM (SELECT max(started_at) AS at FROM {ispm_scan_history} WHERE tenant_id = $1) s`), t.ID).Scan(&last, &fresh, &any); err != nil {
			return err
		}
		scanned, err := engine.ScannerNews(ctx, w.db.Pool, t.Schema, t.ID)
		if err != nil {
			return err
		}
		switch {
		case scanned:
			why = "a scan of the company's own scanner"
		case fresh:
			why = "a finished sync"
		case any && (last == nil || time.Since(*last) > 24*time.Hour):
			why = "schedule"
		default:
			return nil
		}
	}
	sum, err := engine.Run(ctx, w.db, t, why, time.Now())
	if errors.Is(err, engine.ErrBusy) { // somebody else is at it; look again next time
		w.mu.Lock()
		w.ask[t.ID] = why
		w.mu.Unlock()
		return nil
	}
	if err == nil {
		w.Changed(t.ID)
		slog.Info("posture", "workspace", t.Slug, "score", sum.Score, "open", sum.Open, "why", why)
	}
	return err
}

// watch adds up what the monitor stored since the last time.
func (w *Worker) watch(ctx context.Context, t *store.Tenant) error {
	news, err := monitor.Count(ctx, w.db, t)
	if news {
		w.Changed(t.ID)
	}
	return err
}

// behaviour learns once a day and compares every ten minutes.
func (w *Worker) behaviour(ctx context.Context, t *store.Tenant) error {
	w.mu.Lock()
	due := time.Since(w.looked[t.ID]) > 10*time.Minute
	if due {
		w.looked[t.ID] = time.Now()
	}
	w.mu.Unlock()
	if !due {
		return nil
	}
	var busy, learn bool
	if err := w.db.Pool.QueryRow(ctx, t.Schema.SQL(`SELECT EXISTS (SELECT 1 FROM {activity_event} WHERE tenant_id = $1 AND at > now() - interval '1 day'), NOT EXISTS (SELECT 1 FROM {behaviour_baseline} WHERE tenant_id = $1 AND updated_at > now() - interval '20 hours')`), t.ID).Scan(&busy, &learn); err != nil || !busy {
		return err
	}
	if learn {
		// up to yesterday, so that today is judged by what was normal before
		if err := behaviour.Learn(ctx, w.db, t, time.Now().UTC().Truncate(24*time.Hour)); err != nil {
			return err
		}
	}
	n, err := behaviour.Detect(ctx, w.db, t, time.Now())
	if n > 0 {
		w.Changed(t.ID)
		slog.Info("behaviour", "workspace", t.Slug, "new", n)
	}
	return err
}
