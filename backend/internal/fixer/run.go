package fixer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/connectors"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/store"
)

// Act is one change of a plan, as it was shown to the people who approved it.
type Act struct {
	Job      Job        `json:"job"`
	Title    string     `json:"title"`
	Findings []string   `json:"finding_ids"`
	Changes  []Change   `json:"changes"`
	Stops    string     `json:"stops"`
	Undo     string     `json:"undo"`
	UsedAt   *time.Time `json:"used_at"` // when it was last used, as far as the platform says
	Risk     string     `json:"risk_level"`
}

// Change is one thing that is different afterwards.
type Change struct {
	Label  string `json:"label"`
	Before string `json:"before"`
	After  string `json:"after"`
}

// Call is one line of the log of a run.
type Call struct {
	What    string    `json:"what"`
	Request string    `json:"request,omitempty"`
	At      time.Time `json:"at"`
}

// Step is how one change of a run went.
type Step struct {
	Title  string `json:"title"`
	Status string `json:"status"` // waiting, running, done, same, failed
	Calls  []Call `json:"calls"`
	Error  string `json:"error,omitempty"`
	Before State  `json:"before,omitempty"` // what is needed to take it back
}

const (
	most = 5 * time.Minute  // for all changes of one plan
	held = 10 * time.Minute // after that a run counts as broken off
)

// Target is the platform of a connection as the fixes reach it.
func Target(cfg *config.Config, t *store.Tenant, conn, platform, endpoint, scope, ref string, settings map[string]any) connectors.Target {
	set := map[string]any{"external_id": ExternalID(t.ID, conn)}
	for k, v := range settings {
		if k != "external_id" {
			set[k] = v
		}
	}
	return connectors.Target{Platform: platform, Endpoint: endpoint, Scope: scope, Ref: ref, Workspace: t.Slug, SecretDir: cfg.SecretDir, Private: cfg.PrivateTargets || cfg.Dev, Settings: set, Writer: true}
}

// ExternalID is the word AWS asks for besides the role. It differs for every
// connection, so that nobody can have this service use the role of another
// company.
func ExternalID(tenant, conn string) string {
	return "nhi-" + ids.Hash("external id", tenant, conn)[:32]
}

type run struct {
	id, kind, plan, title, by string
	conn, platform            string
	endpoint, scope, ref      string
	settings                  map[string]any
	acts                      []Act
	steps                     []Step
	on, paused, removed       bool
	allowed                   []string
	example                   bool
	way, status               string
	need, have                int // approvals
}

// RunOne takes one waiting run and carries it out. It says whether there was
// one, and whether the picture of the workspace changed by it.
func RunOne(ctx context.Context, db *store.DB, cfg *config.Config, t *store.Tenant) (did, changed bool, err error) {
	s := t.Schema
	if err := broken(ctx, db, t); err != nil {
		return false, false, err
	}
	var r run
	var acts, steps []byte
	err = db.Pool.QueryRow(ctx, s.SQL(`WITH next AS (
			SELECT q.run_id FROM {remediation_runs} q JOIN {remediation_plans} p ON p.plan_id = q.plan_id
			WHERE q.tenant_id = $1 AND q.status = 'queued' ORDER BY q.requested_at LIMIT 1 FOR UPDATE OF q SKIP LOCKED
		), r AS (
			UPDATE {remediation_runs} u SET status = 'running', started_at = now(), locked_until = now() + $2::interval FROM next WHERE u.run_id = next.run_id RETURNING u.*
		) SELECT r.run_id, r.kind, r.plan_id, p.title, r.requested_by, r.steps, coalesce(p.params->'acts', '[]'), n.id, n.platform, n.endpoint_url, n.scope_id, n.settings, n.status = 'suspended', n.deleted_at IS NOT NULL, coalesce((n.settings->>'example')::boolean, false),
			coalesce(c.one_click_enabled, false), coalesce(c.remediation_ref, ''), coalesce(c.allowed_actions, '{}'), p.way, p.status, p.required_approvals,
			(SELECT count(*) FROM {remediation_approvals} v WHERE v.plan_id = p.plan_id AND v.decision = 'approved' AND v.approver <> p.created_by)
		FROM r JOIN {remediation_plans} p ON p.plan_id = r.plan_id JOIN {platform_connection} n ON n.id = p.connection_id LEFT JOIN {ispm_connection_settings} c ON c.tenant_id = p.tenant_id AND c.connection_id = p.connection_id`), t.ID, fmt.Sprintf("%d seconds", int(held.Seconds()))).
		Scan(&r.id, &r.kind, &r.plan, &r.title, &r.by, &steps, &acts, &r.conn, &r.platform, &r.endpoint, &r.scope, &r.settings, &r.paused, &r.removed, &r.example, &r.on, &r.ref, &r.allowed, &r.way, &r.status, &r.need, &r.have)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}
	if json.Unmarshal(acts, &r.acts) != nil || json.Unmarshal(steps, &r.steps) != nil || len(r.acts) == 0 || len(r.steps) != len(r.acts) {
		return true, false, r.finish(ctx, db, t, errors.New("the plan cannot be read"))
	}
	work, cancel := context.WithTimeout(ctx, most)
	defer cancel()
	why := r.allowedNow()
	if why == nil {
		why = r.carry(work, db, cfg, t)
	}
	slog.Info("one-click fix", "workspace", t.Slug, "platform", r.platform, "run", r.id, "kind", r.kind, "ok", why == nil)
	return true, why == nil, r.finish(ctx, db, t, why)
}

// broken ends runs whose worker has died. They are not started again by
// themselves: a person looks first at what was done.
func broken(ctx context.Context, db *store.DB, t *store.Tenant) error {
	_, err := db.Pool.Exec(ctx, t.Schema.SQL(`UPDATE {remediation_runs} SET status = 'failed', finished_at = now(), locked_until = NULL, error = 'It was broken off half way. The log shows how far it came. Look at the platform before you try again.'
		WHERE tenant_id = $1 AND status = 'running' AND locked_until < now()`), t.ID)
	return err
}

// allowedNow looks at the switches once more, because time may have passed
// since the approval.
func (r *run) allowedNow() error {
	switch {
	case r.removed:
		return errors.New("the connection was removed")
	case r.paused:
		return errors.New("the connection is paused")
	case !r.on:
		return errors.New("the one-click fix is switched off for this connection")
	case r.kind == "undo":
		return nil // what was allowed once may be taken back
	case r.way != "one_click" || r.status != "approved" || r.have < r.need:
		return errors.New("the fix is not approved")
	}
	for _, a := range r.acts {
		if !slices.Contains(r.allowed, a.Job.Action) || catalog.QuickByKey(a.Job.Action) == nil || a.Job.Platform != r.platform {
			return fmt.Errorf("the change %q is switched off for this connection", a.Title)
		}
	}
	return nil
}

func (r *run) carry(ctx context.Context, db *store.DB, cfg *config.Config, t *store.Tenant) error {
	if r.example {
		err := db.Tx(ctx, func(tx pgx.Tx) error {
			h := &pretend{tx, t.Schema, t.ID}
			return r.each(ctx, h, func(context.Context) error { return nil })
		})
		if err != nil {
			slog.Error("one-click fix in the example", "run", r.id, "err", err)
			for i := range r.steps { // nothing of it was stored
				if r.steps[i].Status == "failed" {
					r.steps[i].Error = "The example could not be changed."
				} else {
					r.steps[i].Status = "waiting"
				}
				r.steps[i].Before = nil
			}
			return errors.New("the example could not be changed")
		}
		return nil
	}
	h, err := open(ctx, Target(cfg, t, r.conn, r.platform, r.endpoint, r.scope, r.ref, r.settings))
	if err != nil {
		return err
	}
	return r.each(ctx, h, func(ctx context.Context) error {
		_, err := db.Pool.Exec(ctx, t.Schema.SQL("UPDATE {remediation_runs} SET steps = $2 WHERE run_id = $1"), r.id, r.steps)
		return err
	})
}

type changer interface {
	do(ctx context.Context, j Job, keep func(State) error, log Trace) error
	undo(ctx context.Context, j Job, before State, log Trace) error
}

// each goes through the changes and stops at the first that fails. The state
// from before is stored before the platform is touched.
func (r *run) each(ctx context.Context, h changer, save func(context.Context) error) error {
	order := make([]int, len(r.acts))
	for i := range order {
		order[i] = i
	}
	if r.kind == "undo" {
		slices.Reverse(order) // the last change is taken back first
	}
	for _, i := range order {
		a, s := r.acts[i], &r.steps[i]
		if r.kind == "undo" && s.Status != "done" && (s.Status != "failed" || s.Before == nil) {
			s.Status, s.Calls, s.Error = "same", []Call{}, ""
			continue // nothing was changed, so nothing is changed back
		}
		if r.kind == "fix" && (s.Status == "done" || s.Status == "same") {
			continue // a second try goes on where the first one stopped
		}
		s.Status, s.Calls, s.Error = "running", []Call{}, ""
		log := func(what, request string) {
			s.Calls = append(s.Calls, Call{what, request, time.Now().UTC()})
		}
		var err error
		if r.kind == "undo" {
			err = h.undo(ctx, a.Job, s.Before, log)
		} else {
			err = h.do(ctx, a.Job, func(before State) error { s.Before = before; return save(ctx) }, log)
		}
		switch {
		case errors.Is(err, ErrSame) && (r.kind == "undo" || s.Before == nil):
			s.Status = "same"
		case errors.Is(err, ErrSame):
			s.Status = "done" // the first try did change it, only its answer was lost
		case err != nil:
			s.Status, s.Error = "failed", sentence(err.Error())
			_ = save(context.WithoutCancel(ctx))
			return err
		default:
			s.Status = "done"
		}
		if err := save(context.WithoutCancel(ctx)); err != nil {
			slog.Error("the log of a run could not be stored", "run", r.id, "err", err)
		}
	}
	return nil
}

// finish writes how it ended: the run, the plan, its history and the audit
// log together. It is also written when the service is being stopped.
func (r *run) finish(ctx context.Context, db *store.DB, t *store.Tenant, why error) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
	defer cancel()
	s := t.Schema
	status, event, outcome, problem := "done", map[string]string{"fix": "ran", "undo": "undone"}[r.kind], "success", ""
	if why != nil {
		status, event, outcome, problem = "failed", r.kind+"_failed", "failure", sentence(why.Error())
		if errors.Is(why, context.DeadlineExceeded) {
			problem = "The platform did not answer in time. Look there before you try again."
		}
	}
	return db.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, s.SQL("UPDATE {remediation_runs} SET status = $2, steps = $3, error = nullif($4, ''), finished_at = now(), locked_until = NULL WHERE run_id = $1"), r.id, status, r.steps, problem); err != nil {
			return err
		}
		if why == nil {
			q := "UPDATE {remediation_plans} SET status = 'applied', applied_at = now(), applied_by = $2, verified_at = NULL, updated_at = now() WHERE plan_id = $1"
			if r.kind == "undo" {
				q = "UPDATE {remediation_plans} SET status = 'undone', updated_at = now() WHERE plan_id = $1 AND $2 <> ''"
			}
			if _, err := tx.Exec(ctx, s.SQL(q), r.plan, r.by); err != nil {
				return err
			}
			if r.example { // nothing to read there: the picture is as after a read
				if _, err := tx.Exec(ctx, s.SQL(`INSERT INTO {sync_run} (id, tenant_id, connection_id, run_type, object_classes, started_at, finished_at, status, objects_seen, requested_by)
					SELECT $1, $2, $3::varchar, 'full', $4, clock_timestamp(), clock_timestamp(), 'complete', coalesce((SELECT l.objects_seen FROM {sync_run} l WHERE l.connection_id = $3 AND l.status = 'complete' ORDER BY l.started_at DESC LIMIT 1), 0), 'one-click fix'`), ids.New("run"), t.ID, r.conn, ingest.Classes); err != nil {
					return err
				}
			} else { // the next read proves it; one that runs already began too early
				if _, err := tx.Exec(ctx, s.SQL("INSERT INTO {sync_run} (id, tenant_id, connection_id, run_type, object_classes, started_at, status, requested_by) VALUES ($1,$2,$3,'full',$4,now(),'queued','one-click fix') ON CONFLICT DO NOTHING"), ids.New("run"), t.ID, r.conn, ingest.Classes); err != nil {
					return err
				}
			}
		}
		details := map[string]any{"run": r.id}
		if problem != "" {
			details["problem"] = problem
		}
		if _, err := tx.Exec(ctx, s.SQL("INSERT INTO {remediation_events} (tenant_id, plan_id, event, actor, details) VALUES ($1,$2,$3,$4,$5)"), t.ID, r.plan, event, "one-click fix", details); err != nil {
			return err
		}
		details["platform"], details["changes"] = r.platform, len(r.acts)
		return audit.Write(ctx, tx, db.Registry, audit.Entry{TenantID: t.ID, ActorEmail: r.by, Action: "plan." + event, TargetType: "plan", TargetID: r.plan, TargetName: r.title, Outcome: outcome, Details: details})
	})
}

// Queue asks for a run. An undo starts from what the last fix wrote down.
func Queue(ctx context.Context, tx pgx.Tx, s store.Schema, tenant, plan, kind, by string, steps []Step) error {
	_, err := tx.Exec(ctx, s.SQL("INSERT INTO {remediation_runs} (run_id, tenant_id, plan_id, kind, status, steps, requested_by) VALUES ($1,$2,$3,$4,'queued',$5,$6)"), ids.New("rrn"), tenant, plan, kind, steps, by)
	return err
}

// CanUndo says whether a run of a plan can be taken back: something was changed
// and all of it can be put back.
func CanUndo(acts []Act, steps []Step) bool {
	any := false
	for i, s := range steps {
		if s.Status == "done" || s.Status == "failed" && s.Before != nil {
			if any = true; i >= len(acts) || acts[i].Undo == "" {
				return false
			}
		}
	}
	return any
}

// Waiting is the empty log of a plan.
func Waiting(acts []Act) []Step {
	out := []Step{}
	for _, a := range acts {
		out = append(out, Step{Title: a.Title, Status: "waiting", Calls: []Call{}})
	}
	return out
}
