// Package api answers the console. Every handler works for one tenant: the
// schema and the tenant id come from the session, never from the request.
package api

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/assessment"
	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// API holds what the handlers share.
type API struct {
	cfg     *config.Config
	db      *store.DB
	auth    *authn.Service
	memo    *memo
	picks   sync.Map            // what each person looks at, as it was last read
	Rescore func(*store.Tenant) // asks the worker to run the checks again soon
	Wake    func()              // tells the worker there is something to read
}

// New makes the API.
func New(cfg *config.Config, db *store.DB, auth *authn.Service) *API {
	return &API{cfg: cfg, db: db, auth: auth, memo: newMemo(), Wake: func() {}, Rescore: func(*store.Tenant) {}}
}

// rescore lets the numbers follow a decision without making the person wait.
func (a *API) rescore(c *web.Ctx) { a.Rescore(c.Tenant) }

// Changed is told by the worker when it wrote something for a workspace.
func (a *API) Changed(tenant string) { a.memo.touched(tenant) }

type handler func(*web.Ctx) (any, error)

// Handler is the whole HTTP surface.
func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	a.auth.Public(mux)
	mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := a.db.Pool.Ping(ctx); err != nil {
			web.Fail(w, r, web.Refuse(503, "DATABASE_DOWN", "The database does not answer"), "")
			return
		}
		web.OK(w, "Healthy", map[string]string{"status": "ok"})
	})
	on := func(pattern string, need authz.Capability, module string, h handler) {
		mux.HandleFunc(strings.Replace(pattern, " /", " /api/v1/", 1), a.guard(need, module, h))
	}

	// the person who is signed in
	on("GET /me", authz.Read, "ACCOUNT_LOAD_FAILED", a.auth.Me)
	on("POST /me/password", authz.Read, "PASSWORD_CHANGE_FAILED", a.auth.ChangePassword)
	on("POST /me/mfa/start", authz.Read, "MFA_FAILED", a.auth.StartMFA)
	on("POST /me/mfa/confirm", authz.Read, "MFA_FAILED", a.auth.ConfirmMFA)
	on("POST /me/mfa/stop", authz.Read, "MFA_FAILED", a.auth.StopMFA)
	on("GET /me/sessions", authz.Read, "SESSIONS_LOAD_FAILED", a.auth.Sessions)
	on("DELETE /me/sessions/{id}", authz.Read, "SESSION_END_FAILED", a.auth.EndSession)
	on("GET /users", authz.Users, "USERS_LOAD_FAILED", a.auth.Users)
	on("POST /users", authz.Users, "USER_SAVE_FAILED", a.auth.AddUser)
	on("PATCH /users/{id}", authz.Users, "USER_SAVE_FAILED", a.auth.ChangeUser)
	on("GET /people", authz.Read, "USERS_LOAD_FAILED", a.people)
	on("GET /audit", authz.Read, "AUDIT_LOAD_FAILED", a.auditLog)

	on("GET /workspace", authz.Read, "WORKSPACE_LOAD_FAILED", a.workspace)
	on("PATCH /workspace", authz.Users, "WORKSPACE_SAVE_FAILED", a.changeWorkspace)

	// the example company
	on("GET /example", authz.Read, "EXAMPLE_LOAD_FAILED", a.example)
	on("POST /example", authz.Integrations, "EXAMPLE_FAILED", a.makeExample)
	on("DELETE /example", authz.Integrations, "EXAMPLE_FAILED", a.dropExample)
	on("POST /example/open", authz.Read, "EXAMPLE_FAILED", a.openExample)
	on("POST /example/close", authz.Read, "EXAMPLE_FAILED", a.closeExample)

	// discovery
	on("GET /meta", authz.Read, "META_LOAD_FAILED", a.meta)
	on("GET /filters", authz.Read, "FILTERS_LOAD_FAILED", a.filters)
	on("GET /dashboard/overview", authz.Read, "DASHBOARD_LOAD_FAILED", a.overview)
	on("GET /home", authz.Read, "HOME_LOAD_FAILED", a.home)
	on("GET /trends", authz.Read, "TRENDS_LOAD_FAILED", a.trends)
	on("GET /identities", authz.Read, "IDENTITIES_LOAD_FAILED", a.identities)
	on("GET /identities/{id}", authz.Read, "IDENTITY_LOAD_FAILED", a.identity)
	on("GET /credentials", authz.Read, "CREDENTIALS_LOAD_FAILED", a.credentials)
	on("GET /credentials/{id}", authz.Read, "CREDENTIAL_LOAD_FAILED", a.credential)
	on("GET /roles", authz.Read, "ROLES_LOAD_FAILED", a.roles)
	on("GET /groups", authz.Read, "GROUPS_LOAD_FAILED", a.groups)
	on("GET /resources", authz.Read, "RESOURCES_LOAD_FAILED", a.resources)
	on("GET /settings", authz.Read, "SETTINGS_LOAD_FAILED", a.settings)
	on("PUT /settings", authz.Read, "SETTINGS_SAVE_FAILED", a.saveSettings)
	on("GET /records/{id}", authz.Read, "RECORD_LOAD_FAILED", a.record)
	on("GET /records/{id}/links", authz.Read, "LINKS_LOAD_FAILED", a.recordLinks)
	on("PUT /records/{id}/owner", authz.Write, "OWNER_SAVE_FAILED", a.setOwner)
	on("GET /graph", authz.Read, "GRAPH_LOAD_FAILED", a.graph)
	on("GET /graph/paths", authz.Read, "GRAPH_LOAD_FAILED", a.paths)
	on("GET /changes", authz.Read, "CHANGES_LOAD_FAILED", a.changes)
	on("GET /changes/days", authz.Read, "CHANGES_LOAD_FAILED", a.changeDays)
	on("GET /changes/sets", authz.Read, "CHANGES_LOAD_FAILED", a.changeSets)
	on("GET /changes/sets/{id}", authz.Read, "CHANGE_LOAD_FAILED", a.changeSet)
	on("GET /search", authz.Read, "SEARCH_FAILED", a.search)

	// posture
	on("GET /posture/overview", authz.Read, "POSTURE_LOAD_FAILED", a.posture)
	on("GET /posture/subjects", authz.Read, "POSTURE_LOAD_FAILED", a.subjects)
	on("GET /posture/checks", authz.Read, "CHECKS_LOAD_FAILED", a.checks)
	on("GET /posture/checks/{id}", authz.Read, "CHECK_LOAD_FAILED", a.check)
	on("PATCH /posture/checks/{id}", authz.Policies, "CHECK_SAVE_FAILED", a.changeCheck)
	on("GET /posture/findings", authz.Read, "FINDINGS_LOAD_FAILED", a.findings)
	on("POST /posture/findings/actions", authz.Write, "FINDING_SAVE_FAILED", a.actOnFindings)
	on("GET /posture/findings/causes", authz.Read, "FINDINGS_LOAD_FAILED", a.causes)
	on("GET /posture/findings/{id}", authz.Read, "FINDING_LOAD_FAILED", a.finding)
	on("GET /posture/scans", authz.Read, "SCANS_LOAD_FAILED", a.scans)
	on("POST /posture/scan", authz.Operate, "SCAN_FAILED", a.scanNow)
	on("GET /trusted", authz.Read, "TRUSTED_LOAD_FAILED", a.trusted)
	on("PUT /trusted", authz.Policies, "TRUSTED_SAVE_FAILED", a.saveTrusted)
	on("DELETE /trusted/{platform}/{id}", authz.Policies, "TRUSTED_SAVE_FAILED", a.dropTrusted)

	// what needs a decision
	on("GET /alerts", authz.Read, "ALERTS_LOAD_FAILED", a.alerts)
	on("GET /alerts/{id}", authz.Read, "ALERT_LOAD_FAILED", a.alert)
	on("POST /alerts/actions", authz.Write, "ALERT_SAVE_FAILED", a.actOnAlerts)
	on("POST /alerts/seen", authz.Read, "ALERT_SAVE_FAILED", a.alertsSeen)
	on("GET /plans", authz.Read, "PLANS_LOAD_FAILED", a.plans)
	on("POST /plans", authz.Write, "PLAN_SAVE_FAILED", a.addPlans)
	on("GET /plans/{id}", authz.Read, "PLAN_LOAD_FAILED", a.plan)
	on("POST /plans/{id}/actions", authz.Read, "PLAN_SAVE_FAILED", a.actOnPlan) // each action asks for its own capability
	on("POST /fixes/preview", authz.Read, "FIX_PREVIEW_FAILED", a.previewFixes)
	on("GET /exposure", authz.Exposure, "EXPOSURE_LOAD_FAILED", a.exposure)
	on("GET /exposure/{id}", authz.Exposure, "EXPOSURE_LOAD_FAILED", a.leak)
	on("POST /exposure/actions", authz.Exposure, "EXPOSURE_SAVE_FAILED", a.actOnLeaks)
	on("GET /repositories", authz.Exposure, "REPOSITORIES_LOAD_FAILED", a.repositories)
	on("POST /repositories/{id}/history", authz.Exposure, "REPOSITORY_SAVE_FAILED", a.scanHistory)

	// incidents of the company's threat detection
	on("GET /incidents", authz.Read, "INCIDENTS_LOAD_FAILED", a.incidents)
	on("GET /incidents/{id}", authz.Read, "INCIDENT_LOAD_FAILED", a.incident)
	on("POST /incidents/actions", authz.Write, "INCIDENT_SAVE_FAILED", a.actOnIncidents)
	on("POST /incidents/{id}/steps/{step}", authz.Write, "INCIDENT_SAVE_FAILED", a.doneByHand)
	on("POST /incidents/{id}/guide/{step}", authz.Write, "INCIDENT_SAVE_FAILED", a.tickGuide)
	on("GET /incidents/accounts", authz.Read, "INCIDENTS_LOAD_FAILED", a.affected)
	on("GET /incidents/critical", authz.Read, "INCIDENTS_LOAD_FAILED", a.criticalActivity)
	on("GET /incidents/rules", authz.Read, "RULES_LOAD_FAILED", a.triggered)
	on("GET /incidents/rules/{id}", authz.Read, "RULE_LOAD_FAILED", a.oneTriggered)
	on("POST /incidents/rules/actions", authz.Write, "RULE_SAVE_FAILED", a.actOnTriggered)

	// what identities do
	on("GET /activity", authz.Read, "ACTIVITY_LOAD_FAILED", a.activity)
	on("GET /activity/summary", authz.Read, "ACTIVITY_LOAD_FAILED", a.activitySummary)
	on("GET /behaviour", authz.Read, "BEHAVIOUR_LOAD_FAILED", a.behaviours)
	on("GET /behaviour/{id}", authz.Read, "BEHAVIOUR_LOAD_FAILED", a.behaviour)
	on("GET /anomalies", authz.Read, "ANOMALIES_LOAD_FAILED", a.anomalies)
	on("GET /anomalies/identities", authz.Read, "ANOMALIES_LOAD_FAILED", a.anomalous)
	on("GET /monitor", authz.Read, "MONITOR_LOAD_FAILED", a.monitor)
	on("POST /anomalies/actions", authz.Write, "ANOMALY_SAVE_FAILED", a.actOnAnomalies)

	// threat investigation: cases with uploaded logs, see internal/assessment
	at := assessment.New(a.db, a.cfg.AssessmentURL)
	reads := func(pattern string, need authz.Capability, f func(*web.Ctx, string) (any, error)) {
		on("GET /assessment/cases/{case}/"+pattern, need, "ASSESSMENT_FAILED", at.Reads(f))
	}
	changes := func(pattern string, f func(*web.Ctx, string) (any, error)) {
		method, path, _ := strings.Cut(pattern, " ")
		on(method+" /assessment/cases/{case}"+path, authz.Write, "ASSESSMENT_FAILED", at.Changes(f))
	}
	on("GET /assessment/cases", authz.Read, "ASSESSMENT_FAILED", at.Cases)
	on("POST /assessment/cases", authz.Write, "ASSESSMENT_FAILED", at.Create)
	on("GET /assessment/upload-config", authz.Read, "ASSESSMENT_FAILED", at.UploadWays)
	reads("summary", authz.Read, at.Summary)
	reads("settings", authz.Read, at.Settings)
	reads("analysis", authz.Read, at.Analysis)
	reads("findings", authz.Read, at.Findings)
	reads("findings/{id}", authz.Read, at.Finding)
	reads("identities", authz.Read, at.Identities)
	reads("events", authz.Read, at.Events)
	reads("event-values", authz.Read, at.EventValues)
	reads("events/{id}", authz.Read, at.Event)
	reads("files", authz.Read, at.Files)
	reads("analyze/status", authz.Read, at.Progress)
	reads("admins", authz.Read, at.Admins)
	reads("uploads/parts", authz.Write, at.DirectParts)
	on("GET /assessment/cases/{case}/export/{name}", authz.Export, "ASSESSMENT_FAILED", at.Changes(at.Export))
	changes("DELETE ", at.Delete)
	changes("POST /analyze", at.Analyze)
	changes("PUT /findings/{id}/review", at.Review)
	changes("PUT /accounts", at.SaveAccounts)
	changes("PUT /admins", at.SaveAdmins)
	changes("POST /allowlist", at.Expect)
	changes("DELETE /allowlist/{id}", at.Unexpect)
	changes("POST /upload", at.Upload)
	changes("POST /uploads", at.DirectStart)
	changes("POST /uploads/ack", at.DirectAck)
	changes("POST /uploads/complete", at.DirectFinish)
	changes("POST /uploads/abort", at.DirectStop)

	// reports and connections
	on("GET /reports", authz.Read, "REPORTS_LOAD_FAILED", a.reports)
	on("POST /reports", authz.Export, "REPORT_FAILED", a.makeReport)
	on("GET /reports/{id}/file", authz.Export, "REPORT_LOAD_FAILED", a.reportFile)
	on("DELETE /reports/{id}", authz.Write, "REPORT_DELETE_FAILED", a.dropReport)
	on("GET /connections", authz.Read, "CONNECTIONS_LOAD_FAILED", a.connections)
	on("GET /connections/names", authz.Read, "CONNECTIONS_LOAD_FAILED", a.connectionNames)
	on("POST /connections", authz.Integrations, "CONNECTION_SAVE_FAILED", a.addConnection)
	on("POST /connections/check", authz.Integrations, "CONNECTION_CHECK_FAILED", a.checkDraft)
	on("GET /connections/{id}", authz.Read, "CONNECTION_LOAD_FAILED", a.connection)
	on("PATCH /connections/{id}", authz.Integrations, "CONNECTION_SAVE_FAILED", a.changeConnection)
	on("DELETE /connections/{id}", authz.Integrations, "CONNECTION_SAVE_FAILED", a.dropConnection)
	on("POST /connections/{id}/check", authz.Integrations, "CONNECTION_CHECK_FAILED", a.checkConnection)
	on("GET /connections/{id}/fixes", authz.Read, "FIX_ACCESS_LOAD_FAILED", a.fixAccess)
	on("PUT /connections/{id}/fixes", authz.Integrations, "FIX_ACCESS_SAVE_FAILED", a.saveAccess)
	on("POST /connections/{id}/fixes/check", authz.Integrations, "FIX_ACCESS_CHECK_FAILED", a.checkAccess)
	on("POST /connections/{id}/sync", authz.Operate, "SYNC_FAILED", a.syncNow)

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		web.Fail(w, r, web.Missing("NOT_FOUND", "There is nothing at this address"), "")
	})
	return web.Chain(mux, web.Recover, web.RealIP(a.cfg.TrustedProxy), web.Log, web.Headers, web.CORS(a.cfg.AllowedOrigins))
}

// guard decides who may call a handler and sends its answer.
//
// The database may be far away, so nothing waits for a question whose answer
// is nearly always the same as last time: the session and what the person
// picked in the header are taken from memory and asked again next to the work.
// Only when that confirms them does the answer leave; if something changed,
// the work is done again with what is true now.
func (a *API) guard(need authz.Capability, module string, h handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		reads := r.Method == http.MethodGet && !strings.HasSuffix(r.URL.Path, "/file") && !strings.Contains(r.URL.Path, "/export/") // handing out a file is written down
		u, t, sure, err := a.auth.Identify(r, reads)
		if err != nil {
			web.Fail(w, r, err, "UNAUTHORIZED")
			return
		}
		var c *web.Ctx
		var out any
		for again := true; again; {
			again = false
			c = &web.Ctx{Context: r.Context(), W: w, R: r, DB: a.db, Tenant: t, User: *u}
			if c.Can(need) {
				out, err = h(c)
			} else {
				out, err = nil, web.Refuse(403, "FORBIDDEN", "Your role does not allow this. Ask an administrator.")
			}
			if sure != nil {
				now, tenant, same, bad := sure()
				if bad != nil {
					web.Fail(w, r, bad, "UNAUTHORIZED")
					return
				}
				sure = nil
				if !same {
					u, t, again = now, tenant, true
					continue
				}
			}
			if c.Picked != nil && !c.Picked() {
				again = true
			}
		}
		if r.Method != http.MethodGet {
			a.memo.touched(t.ID)
		}
		if err != nil {
			web.Fail(w, r, err, module)
			return
		}
		if f, ok := out.(*web.File); ok {
			w.Header().Set("Content-Type", f.Type)
			w.Header().Set("Content-Disposition", `attachment; filename="`+f.Name+`"`)
			if _, err := w.Write(f.Body); err != nil {
				slog.Warn("download interrupted", "err", err)
			}
			return
		}
		if f, ok := out.(*web.Stream); ok {
			if err := f.Send(w); err != nil {
				slog.Warn("download interrupted", "err", err)
			}
			return
		}
		web.OK(w, "OK", out)
	}
}

type obj = map[string]any

// ── what every list shares ──────────────────────────────────────────────

// scope is the part of the company a person looks at: what they picked in
// the header, narrowed by the filters of the request.
type scope struct {
	Platforms, Connections []string
	picked                 scopePick
}

type scopePick struct{ platforms, connections []string }

func (a *API) scope(c *web.Ctx, p *web.Params) (scope, error) {
	var s scope
	if p != nil {
		s.Platforms, s.Connections = p.CSV("platform"), p.CSV("connection_id")
		if len(s.Platforms) == 1 && s.Platforms[0] == "all" {
			s.Platforms = nil
		}
	}
	picked, err := a.picked(c)
	s.picked = picked
	return s, err
}

// picked is what the person looks at. A request that only reads starts with
// what it was a moment ago and makes sure at the end, see guard.
func (a *API) picked(c *web.Ctx) (scopePick, error) {
	key := c.Tenant.ID + "|" + c.User.ID
	read := func() (p scopePick, err error) {
		err = c.DB.Pool.QueryRow(c, c.SQL("SELECT selected_platforms, selected_connection_ids FROM {user_settings} WHERE user_id = $1"), pgx.QueryExecModeExec, c.User.ID).Scan(&p.platforms, &p.connections)
		if err == pgx.ErrNoRows {
			err = nil
		}
		if err == nil {
			a.picks.Store(key, p)
		}
		return
	}
	last, ok := a.picks.Load(key)
	if !ok || c.R.Method != http.MethodGet {
		return read()
	}
	p := last.(scopePick)
	truth := soon(func() (any, error) { return read() })
	c.Picked = func() bool {
		v, err := truth()
		if err != nil {
			a.picks.Delete(key) // the second time it is read first, and fails if it has to
			return false
		}
		now := v.(scopePick)
		return slices.Equal(now.platforms, p.platforms) && slices.Equal(now.connections, p.connections)
	}
	return p, nil
}

// key names the choice for answers that are kept.
func (s scope) key() []any {
	return []any{s.Platforms, s.Connections, s.picked.platforms, s.picked.connections}
}

func (s scope) empty() bool {
	return len(s.Platforms)+len(s.Connections)+len(s.picked.platforms)+len(s.picked.connections) == 0
}

// where limits rows by their platform and connection columns.
func (s scope) where(args *store.Args, platform, connection string) string {
	q := ""
	for _, l := range [][]string{s.Platforms, s.picked.platforms} {
		if len(l) > 0 {
			q += " AND " + platform + " = ANY(" + args.Add(l) + ")"
		}
	}
	for _, l := range [][]string{s.Connections, s.picked.connections} {
		if len(l) > 0 {
			q += " AND " + connection + " = ANY(" + args.Add(l) + ")"
		}
	}
	return q
}

// countUpTo is where counting a list stops. Nobody turns 400 pages; the search
// and the filters are the way to go. What a company has in all is in the
// numbers above the list.
const countUpTo = 10_000

// total counts up to countUpTo rows.
func total(c *web.Ctx, from string, args *store.Args) (n int, more bool, err error) {
	err = c.DB.Pool.QueryRow(c, c.SQL("SELECT count(*) FROM (SELECT 1 FROM "+from+" LIMIT "+strconv.Itoa(countUpTo+1)+") x"), store.Direct(args.List)...).Scan(&n)
	return min(n, countUpTo), n > countUpTo, err
}

func paged(pg web.Page, n int, more bool, rows json.RawMessage) obj {
	return obj{"pagination": pg.Info(n, more), "data": rows}
}

// list answers one page of a query together with its size. First it finds the
// ids of the rows on the page, then it works out everything else for those
// alone. from ends with a WHERE, key is the id of a row.
func list(c *web.Ctx, pg web.Page, key, cols, from, order string, args *store.Args) (any, error) {
	var n int
	var more bool
	rows := json.RawMessage("[]")
	own := &store.Args{List: append([]any{}, args.List...)}
	jobs := []func() error{func() (err error) { n, more, err = total(c, from, args); return }}
	if pg.Offset() < countUpTo {
		jobs = append(jobs, func() (err error) {
			page := " ORDER BY " + order + " LIMIT " + own.Add(pg.Size) + " OFFSET " + own.Add(pg.Offset())
			if key == "" {
				rows, err = c.List("SELECT "+cols+" FROM "+from+page, own.List...)
				return
			}
			rows, err = c.List("SELECT "+cols+" FROM "+from+" AND "+key+" = ANY(ARRAY(SELECT "+key+" FROM "+from+page+")) ORDER BY "+order, own.List...)
			return
		})
	}
	if err := web.Together(jobs...); err != nil {
		return nil, err
	}
	return paged(pg, n, more, rows), nil
}

// sum is one row of numbers over a whole table.
func (a *API) sum(c *web.Ctx, sql string, args *store.Args) (any, error) {
	return a.keep(c, []any{sql, args.List}, func(c *web.Ctx) (any, error) { return c.One(sql, args.List...) })
}

// sumSoon and listSoon start asking and hand out where the answer will be.
// The arguments are fixed at the call; the caller may go on adding to them.
func (a *API) sumSoon(c *web.Ctx, sql string, args *store.Args) answer {
	own := args.Copy()
	return soon(func() (any, error) { return a.sum(c, sql, own) })
}

func listSoon(c *web.Ctx, pg web.Page, key, cols, from, order string, args *store.Args) answer {
	own := args.Copy()
	return soon(func() (any, error) { return list(c, pg, key, cols, from, order, own) })
}

// counted adds the numbers for the tabs above a list. They count everything in
// view, whatever the list below is filtered to.
func (a *API) counted(c *web.Ctx, out answer, sql string, args *store.Args) (any, error) {
	n := a.sumSoon(c, sql, args)
	v, err := out()
	return with(v, err, "counts", n)
}

// with puts one more answer into a page of a list.
func with(out any, err error, key string, more answer) (any, error) {
	if err != nil {
		return nil, err
	}
	v, err := more()
	if m, ok := out.(obj); ok {
		m[key] = v
	}
	return out, err
}

// like turns what a person typed into a pattern that only matches those letters.
func like(s string) string {
	return "%" + escape(s) + "%"
}

func escape(s string) string {
	return strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(s)
}

func anyOf(args *store.Args, col string, v []string) string {
	if len(v) == 0 {
		return ""
	}
	return " AND " + col + " = ANY(" + args.Add(v) + ")"
}

func search(args *store.Args, s string, cols ...string) string {
	if s == "" {
		return ""
	}
	p := args.Add(like(s))
	for i := range cols {
		cols[i] += " ILIKE " + p
	}
	return " AND (" + strings.Join(cols, " OR ") + ")"
}

// searchVia finds rows by their own words or by the name of the identity they
// belong to. Each half can use its own index, which one OR over two tables
// cannot.
func searchVia(args *store.Args, s, table, key string, cols ...string) string {
	if s == "" {
		return ""
	}
	p := args.Add(like(s))
	for i := range cols {
		cols[i] = "x." + cols[i] + " ILIKE " + p
	}
	return " AND " + key + " IN (SELECT x.id FROM " + table + " x WHERE " + strings.Join(cols, " OR ") + " UNION ALL SELECT x.id FROM " + table + " x JOIN {principal} y ON y.id = x.principal_id WHERE y.display_name ILIKE " + p + ")"
}

func isBool(args *store.Args, col string, v *bool) string {
	if v == nil {
		return ""
	}
	return " AND " + col + " = " + args.Add(*v)
}

// change runs f and its audit entry in one transaction.
func change(c *web.Ctx, action, kind, id, name string, details map[string]any, f func(pgx.Tx) error) error {
	return c.DB.Tx(c, func(tx pgx.Tx) error {
		if err := f(tx); err != nil {
			return err
		}
		return audit.Write(c, tx, c.DB.Registry, audit.By(c, action, kind, id, name, details))
	})
}

func noParams(c *web.Ctx) error { return c.Params().Err() }

func oneOf(v string, allowed ...string) bool {
	for _, a := range allowed {
		if a == v {
			return true
		}
	}
	return false
}

// peopleMax is how many people a picker offers at once. In a larger company the
// person types a part of the name.
const peopleMax = 100

func (a *API) people(c *web.Ctx) (any, error) {
	p := c.Params()
	q := p.Text("search")
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "tenant_id = " + args.Add(c.Tenant.ID) + " AND is_active" + search(args, q, "full_name", "email")
	return store.JSONList(c, c.DB.Pool, c.DB.Registry.SQL("SELECT email, full_name, role FROM {dashboard_user} WHERE "+w+" ORDER BY lower(full_name), email LIMIT "+strconv.Itoa(peopleMax)), args.List...)
}

func (a *API) auditLog(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, actor, outcome := p.Page(), p.Text("search"), p.CSV("actor"), p.Enum("outcome", "", "success", "failure")
	area, from, to, days := p.CSV("area"), p.Time("from"), p.Time("to"), p.Int("days", 0, 3650)
	if err := p.Err(); err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := "{audit_log} WHERE tenant_id = " + args.Add(c.Tenant.ID)
	if !c.Can(authz.AuditAll) { // everybody sees what they did themselves
		w += " AND actor_id = " + args.Add(c.User.ID)
	}
	w += search(args, q, "action", "target_name", "actor_email", "target_id")
	w += anyOf(args, "actor_email", actor)
	if days > 0 {
		w += " AND at >= now() - make_interval(days => " + args.Add(days) + ")"
	}
	if outcome != "" {
		w += " AND outcome = " + args.Add(outcome)
	}
	w += anyOf(args, "split_part(action, '.', 1)", area)
	if from != nil {
		w += " AND at >= " + args.Add(*from)
	}
	if to != nil {
		w += " AND at < " + args.Add(*to)
	}
	var n int
	var rows json.RawMessage
	own := args.Copy()
	err := web.Together(
		func() error {
			return c.DB.Pool.QueryRow(c, c.DB.Registry.SQL("SELECT count(*) FROM (SELECT 1 FROM "+w+" LIMIT "+strconv.Itoa(countUpTo+1)+") x"), store.Direct(args.List)...).Scan(&n)
		},
		func() (err error) {
			rows, err = store.JSONList(c, c.DB.Pool, c.DB.Registry.SQL("SELECT id, at, actor_email, action, target_type, target_id, target_name, outcome, host(ip) AS ip, details FROM "+w+" ORDER BY at DESC, id DESC LIMIT "+own.Add(pg.Size)+" OFFSET "+own.Add(min(pg.Offset(), countUpTo))), own.List...)
			return
		})
	if err != nil {
		return nil, err
	}
	out := paged(pg, min(n, countUpTo), n > countUpTo, rows)
	out["everyone"] = c.Can(authz.AuditAll)
	return out, nil
}
