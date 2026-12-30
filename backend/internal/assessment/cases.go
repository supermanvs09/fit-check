package assessment

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// ── the cases ───────────────────────────────────────────────────────────

type caseItem struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	CreatedAt *string `json:"created_at"`
	Events    int64   `json:"events"`
	Files     int64   `json:"files"`
	Verdict   *string `json:"verdict"`
	RanAt     *string `json:"ran_at"`
}

// Cases lists the cases of the company, newest first, with their verdicts.
func (h *Handler) Cases(c *web.Ctx) (any, error) {
	cases, found := []caseItem{}, true
	err := h.read(c, "*", func(tx pgx.Tx) error {
		rows, err := query(c, tx, c.SQL("SELECT case_id, coalesce(name, ''), created, settings->>'analysis' FROM {awsca_cases} ORDER BY created DESC NULLS LAST, case_id"))
		if err := each(rows, err, func(r pgx.Rows) error {
			var x caseItem
			var analysis *string
			if err := r.Scan(&x.ID, &x.Name, &x.CreatedAt, &analysis); err != nil {
				return err
			}
			a := object(analysis)
			v, _ := a["verdict"].(string)
			at, _ := a["ran_at"].(string)
			x.Verdict, x.RanAt = empty(v), empty(at)
			cases = append(cases, x)
			return nil
		}); err != nil {
			return err
		}
		// The row security shows the files of one case at a time. All of them in one trip.
		b := &pgx.Batch{}
		for i := range cases {
			b.Queue("SELECT set_config('awsca.case_id', $1, true)", cases[i].ID)
			b.Queue(c.SQL("SELECT coalesce(sum(new_events), 0)::bigint, count(*) FROM {awsca_files} WHERE case_id = $1 AND kind IS DISTINCT FROM 'archive'"), cases[i].ID).QueryRow(func(r pgx.Row) error { return r.Scan(&cases[i].Events, &cases[i].Files) })
		}
		if b.Len() == 0 {
			return nil
		}
		return tx.SendBatch(c, b).Close()
	})
	// The service makes its tables with the first case.
	if store.MissingTable(err) {
		slog.Info("assessment: no tables yet", "schema", c.Tenant.Schema.String(), "err", err)
		cases, found, err = []caseItem{}, false, nil
	}
	if err != nil {
		return nil, err
	}
	return obj{"cases": cases, "tables": found, "service": h.service != "" && !c.InExample(), "review": h.service != "" || c.InExample()}, nil
}

// ── the numbers of a case ───────────────────────────────────────────────

type counted struct {
	V    string `json:"v"`
	N    int64  `json:"n"`
	Name string `json:"name,omitempty"`
}

type dayCount struct {
	Day string `json:"day"`
	N   int64  `json:"n"`
}

// numbers is everything worked out from awsca_events: one scan, kept.
type numbers struct {
	Events          int64            `json:"events"`
	Errors          int64            `json:"errors"`
	First           *string          `json:"first"`
	Last            *string          `json:"last"`
	DaysTotal       int              `json:"days_total"`
	GapDays         []string         `json:"gap_days"`
	DistinctActors  int              `json:"distinct_actors"`
	IdentityTypes   []counted        `json:"identity_types"`
	Accounts        []counted        `json:"accounts"`
	Regions         []counted        `json:"regions"`
	TopActors       []counted        `json:"top_actors"`
	TopEventSources []counted        `json:"top_event_sources"`
	TopIPs          []counted        `json:"top_ips"`
	TopErrors       []counted        `json:"top_errors"`
	Daily           []dayCount       `json:"daily"`
	BySource        map[string]int64 `json:"by_source"`
	Categories      map[string]int64 `json:"categories"`
}

type summary struct {
	numbers
	Files   []statusCount `json:"files"`
	Digests int64         `json:"digests"`
	// After an analysis the service may keep only the events that support a
	// finding. The numbers above are then those it counted before, and
	// KeptEvents is how many events can still be listed.
	Pruned     bool   `json:"pruned"`
	KeptEvents *int64 `json:"kept_events,omitempty"`
	// Files that are saved but not read yet. An upload only saves them.
	PendingUploads int64 `json:"pending_uploads"`
	// More than the actors: also IAM users of a credential report and actors of other logs.
	Identities int64 `json:"identities"`
	declared   []account
}

type statusCount struct {
	Status string `json:"status"`
	N      int64  `json:"n"`
}

type account struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type keptNumbers struct {
	sig string
	val numbers
}

// sum is the overview of a case. The events are counted once and again when
// the files of the case change.
func (h *Handler) sum(c *web.Ctx, cid string) (*summary, error) {
	out := &summary{Files: []statusCount{}}
	var fresh, files, last, busy int64
	var pruned, declared *string
	if err := h.read(c, cid, func(tx pgx.Tx) error {
		b := &pgx.Batch{}
		b.Queue(c.SQL(`SELECT coalesce(sum(new_events), 0)::bigint, count(*), coalesce(max(id), 0), count(*) FILTER (WHERE status = 'processing'), count(*) FILTER (WHERE status = 'uploaded' AND parent_id IS NULL)
			FROM {awsca_files} WHERE case_id = $1`), cid).QueryRow(func(r pgx.Row) error { return r.Scan(&fresh, &files, &last, &busy, &out.PendingUploads) })
		b.Queue(c.SQL("SELECT max(settings->>'pruned'), max(settings->>'our_accounts') FROM {awsca_cases} WHERE case_id = $1"), cid).QueryRow(func(r pgx.Row) error { return r.Scan(&pruned, &declared) })
		b.Queue(c.SQL("SELECT coalesce(status, ''), count(*) FROM {awsca_files} WHERE case_id = $1 AND kind IS DISTINCT FROM 'archive' GROUP BY 1 ORDER BY 2 DESC"), cid).Query(func(rows pgx.Rows) error {
			return each(rows, nil, func(r pgx.Rows) error {
				var s statusCount
				err := r.Scan(&s.Status, &s.N)
				out.Files = append(out.Files, s)
				return err
			})
		})
		b.Queue(c.SQL("SELECT count(*) FROM {awsca_identities} WHERE case_id = $1"), cid).QueryRow(func(r pgx.Row) error { return r.Scan(&out.Identities) })
		b.Queue(c.SQL("SELECT count(*) FROM {awsca_digests} WHERE case_id = $1"), cid).QueryRow(func(r pgx.Row) error { return r.Scan(&out.Digests) })
		return tx.SendBatch(c, b).Close()
	}); err != nil {
		return nil, err
	}
	if declared != nil {
		_ = json.Unmarshal([]byte(*declared), &out.declared)
	}
	// Deleting the events that support nothing does not touch the files, so it is part of the signature.
	sig := fmt.Sprint(fresh, files, last, busy, crc32.ChecksumIEEE([]byte(text(pruned))))
	var err error
	if out.numbers, err = h.count(c, cid, sig); err != nil {
		return nil, err
	}
	if isPruned(pruned) {
		kept := out.Events
		out.Pruned, out.KeptEvents = true, &kept
		out.numbers = before(out.numbers, *pruned)
	}
	return out, nil
}

var patience = 20 * time.Second // shorter than what a proxy in front of us waits

const countLimit = 10 * time.Minute

// count answers from memory, or waits a while for the count. One count per
// case runs at a time, and it goes on when the caller has left.
func (h *Handler) count(c *web.Ctx, cid, sig string) (numbers, error) {
	key := c.Tenant.Schema.String() + "|" + cid
	giveUp := time.NewTimer(patience)
	defer giveUp.Stop()
	for {
		if k, ok := h.summaries.Load(key); ok && k.(keptNumbers).sig == sig {
			return k.(keptNumbers).val, nil
		}
		sql := c.SQL
		done := h.counting.DoChan(key, func() (any, error) {
			ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context), countLimit)
			defer cancel()
			k := keptNumbers{sig: sig}
			if err := h.read(ctx, cid, func(tx pgx.Tx) (err error) {
				if err = atMost(ctx, tx, countLimit); err == nil {
					k.val, err = scan(ctx, tx, sql, cid)
				}
				return
			}); err != nil {
				return nil, err
			}
			h.summaries.Store(key, k)
			return k, nil
		})
		select {
		case r := <-done:
			if r.Err != nil {
				return numbers{}, r.Err
			}
			if k := r.Val.(keptNumbers); k.sig == sig {
				return k.val, nil
			} // it was started for an older state of the case: once more
		case <-giveUp.C:
			return numbers{}, errCounting
		case <-c.Done():
			return numbers{}, c.Err()
		}
	}
}

func atMost(ctx context.Context, tx pgx.Tx, d time.Duration) error {
	_, err := tx.Exec(ctx, fmt.Sprintf("SET LOCAL statement_timeout = %d", d.Milliseconds()))
	return err
}

// isPruned: settings.pruned is an object, or that object as text, once the
// events that support nothing are gone.
func isPruned(raw *string) bool {
	v := strings.TrimSpace(text(raw))
	return v != "" && v != "null" && v != "false" && v != "{}"
}

// before lays the numbers over every uploaded event, which the service counted
// before it deleted most of them, over ours. A field that is missing there, or
// has another shape, keeps our value. Works on a copy: ours are the kept ones.
func before(st numbers, raw string) numbers {
	var p struct {
		Summary json.RawMessage `json:"summary"`
	}
	if json.Unmarshal([]byte(raw), &p) != nil || len(p.Summary) == 0 || p.Summary[0] != '{' {
		return st
	}
	base, err := json.Marshal(st)
	if err != nil {
		return st
	}
	var out numbers
	if json.Unmarshal(base, &out) != nil {
		return st
	}
	_ = json.Unmarshal(p.Summary, &out) // a value of another type is skipped alone
	return out
}

// The columns that are counted, in the order of GROUPING().
var grouped = []string{"actor", "event_source", "source_ip", "error_code", "ui_type", "recipient_account", "aws_region", "substr(event_time, 1, 10)"}

func scan(ctx context.Context, tx pgx.Tx, sql func(string) string, cid string) (numbers, error) {
	cols, sets := strings.Join(grouped, ", "), "()"
	for _, c := range grouped {
		sets += ", (" + c + ")"
	}
	st := numbers{BySource: map[string]int64{"trail": 0, "event_history": 0, "export": 0}, Categories: map[string]int64{}, Daily: []dayCount{}, GapDays: []string{}}
	lists, all := make([][]counted, len(grouped)), 1<<len(grouped)-1
	rows, err := query(ctx, tx, sql(`SELECT GROUPING(`+cols+`), `+cols+`, count(*), count(error_code), min(event_time), max(event_time), count(*) FILTER (WHERE sources & 1 <> 0), count(*) FILTER (WHERE sources & 2 <> 0),
			count(*) FILTER (WHERE sources & 4 <> 0), count(*) FILTER (WHERE event_category = 'Data')
		FROM {awsca_events} WHERE case_id = $1 GROUP BY GROUPING SETS (`+sets+`)`), cid)
	if err := each(rows, err, func(r pgx.Rows) error {
		var g int
		var n, errs, trail, history, export, data int64
		var first, last *string
		vals, dest := make([]*string, len(grouped)), []any{&g}
		for i := range vals {
			dest = append(dest, &vals[i])
		}
		if err := r.Scan(append(dest, &n, &errs, &first, &last, &trail, &history, &export, &data)...); err != nil {
			return err
		}
		if g == all {
			st.Events, st.Errors, st.First, st.Last = n, errs, first, last
			st.BySource = map[string]int64{"trail": trail, "event_history": history, "export": export}
			if n > 0 {
				st.Categories = map[string]int64{"Management": n - data, "Data": data}
			}
			return nil
		}
		// The column a row is grouped by has its bit clear; the first one is the highest bit.
		for i := range grouped {
			if g&(1<<(len(grouped)-1-i)) == 0 {
				if text(vals[i]) != "" {
					lists[i] = append(lists[i], counted{V: *vals[i], N: n})
				}
				break
			}
		}
		return nil
	}); err != nil {
		return numbers{}, err
	}
	for _, l := range lists {
		sort.Slice(l, func(a, b int) bool { return l[a].N > l[b].N || l[a].N == l[b].N && l[a].V < l[b].V })
	}
	top := func(l []counted, k int) []counted { return append([]counted{}, l[:min(k, len(l))]...) }
	st.DistinctActors = len(lists[0])
	st.TopActors, st.TopEventSources, st.TopIPs, st.TopErrors = top(lists[0], 10), top(lists[1], 10), top(lists[2], 10), top(lists[3], 10)
	st.IdentityTypes, st.Accounts, st.Regions = top(lists[4], 30), top(lists[5], 100), top(lists[6], 50)
	seen := map[string]bool{}
	for _, d := range lists[7] {
		st.Daily, seen[d.V] = append(st.Daily, dayCount{d.V, d.N}), true
	}
	sort.Slice(st.Daily, func(a, b int) bool { return st.Daily[a].Day < st.Daily[b].Day })
	if n := len(st.Daily); n > 0 {
		first, err1 := time.Parse(time.DateOnly, st.Daily[0].Day)
		last, err2 := time.Parse(time.DateOnly, st.Daily[n-1].Day)
		for d := first; err1 == nil && err2 == nil && !d.After(last); d = d.AddDate(0, 0, 1) {
			if st.DaysTotal++; !seen[d.Format(time.DateOnly)] {
				st.GapDays = append(st.GapDays, d.Format(time.DateOnly))
			}
		}
	}
	return st, nil
}

func (s *summary) names() map[string]string {
	out := map[string]string{}
	for _, a := range s.declared {
		out[a.ID] = a.Name
	}
	return out
}

// Summary is the overview: how much, from when to when, per day, and who and what most.
func (h *Handler) Summary(c *web.Ctx, cid string) (any, error) {
	s, err := h.sum(c, cid)
	if err != nil {
		return nil, err
	}
	names := s.names()
	named := make([]counted, len(s.Accounts)) // the kept list stays as it is
	for i, a := range s.Accounts {
		a.Name = names[a.V]
		named[i] = a
	}
	s.Accounts = named
	return s, nil
}

// ── the analysis ────────────────────────────────────────────────────────

// Analysis is the latest analysis, or null before the first one, with its
// incidents, whether it is out of date, and what the logs cover.
func (h *Handler) Analysis(c *web.Ctx, cid string) (any, error) {
	var raw, rev *string
	var live map[string]int64
	var cleared int64
	var s *summary
	stories := []obj{}
	if err := web.Together(func() error {
		return h.read(c, cid, func(tx pgx.Tx) error {
			if err := one(c, tx, c.SQL("SELECT settings->>'analysis', settings->>'review_rev' FROM {awsca_cases} WHERE case_id = $1"), cid).Scan(&raw, &rev); err != nil {
				return err
			}
			if raw == nil {
				return nil
			}
			rows, err := query(c, tx, c.SQL("SELECT id, coalesce(title, ''), coalesce(severity, ''), coalesce(label, ''), tactics, origins, actors, ips, first, last, steps FROM {awsca_stories} WHERE case_id = $1 ORDER BY id"), cid)
			if err := each(rows, err, func(r pgx.Rows) error {
				var id int64
				var title, sev, label string
				var tactics, origins, actors, ips, first, last, steps *string
				if err := r.Scan(&id, &title, &sev, &label, &tactics, &origins, &actors, &ips, &first, &last, &steps); err != nil {
					return err
				}
				stories = append(stories, obj{"id": id, "title": title, "severity": sev, "label": label, "tactics": words(list(tactics)), "origins": words(list(origins)), "actors": words(list(actors)),
					"ips": words(list(ips)), "first": first, "last": last, "steps": list(steps)})
				return nil
			}); err != nil {
				return err
			}
			live, cleared, err = findingCounts(c, tx, cid)
			return err
		})
	}, func() (err error) { s, err = h.sum(c, cid); return }); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			err = errNoCase
		}
		return nil, err
	}
	if strings.TrimSpace(text(raw)) == "" {
		return nil, nil
	}
	var a obj
	if err := json.Unmarshal([]byte(*raw), &a); err != nil {
		return nil, fmt.Errorf("case %s: the analysis is not JSON: %w", cid, err)
	}
	rules := a["rules"]
	if l, ok := rules.([]any); ok {
		rules = len(l)
	}
	ids := a["identities"]
	if _, ok := ids.(obj); !ok {
		ids = obj{"total": s.DistinctActors}
	}
	reasons, _ := a["reasons"].([]any)
	// What an incident means for the business and how sure it is, by the id of the incident as text.
	impact, _ := a["story_impact"].(obj)
	verdicts, _ := a["story_assessment"].(obj)
	for _, x := range stories {
		id := fmt.Sprint(x["id"])
		x["business_impact"], x["assessment"] = impact[id], verdicts[id]
	}
	pendingReview := rev != nil && number(*rev) != number(a["review_rev"])
	return obj{
		"verdict": a["verdict"], "reasons": words(reasons),
		// Reviews made since the analysis move what the list of findings shows, so
		// it is counted now, by the same rule as the list.
		"counts": live, "cleared": cleared, "ran_at": a["ran_at"], "events_analyzed": a["events_analyzed"], "rules": rules, "seconds": a["seconds"], "accounts": a["accounts"], "identities": ids,
		// Out of date: files wait to be read or, as long as all events are there, their number has moved.
		"stale":           s.PendingUploads > 0 || !s.Pruned && int64(number(a["events_analyzed"])) != s.Events,
		"pending_uploads": s.PendingUploads, "pruned": s.Pruned, "review_pending": pendingReview, "stories": stories,
		"assessment_counts": a["assessment_counts"], "identity_risk": a["identity_risk"], "coverage": coverage(a["coverage"], s),
	}, nil
}

// coverage is what the logs can show and what they cannot, from the data of
// the case. What the analysis wrote in the same form comes first.
func coverage(raw any, s *summary) obj {
	type note struct {
		Level string `json:"level"`
		Text  string `json:"text"`
	}
	notes := []note{}
	warn := func(when bool, text string) {
		if when {
			notes = append(notes, note{"warn", text})
		}
	}
	some := s.Events > 0
	warn(!some, "No CloudTrail events in this case yet.")
	warn(some && s.BySource["trail"] == 0, "No trail files: Event history covers 90 days of management events only.")
	warn(some && s.Digests == 0, "No CloudTrail digest files, so the logs cannot be proven unchanged.")
	warn(some && s.Categories["Data"] == 0, "No data events: reads and writes of S3 objects, Lambda invokes and DynamoDB items cannot be seen.")
	if n := len(s.GapDays); n > 0 {
		warn(true, fmt.Sprintf("%d day%s with no logs inside the time span.", n, map[bool]string{true: "", false: "s"}[n == 1]))
	}
	level := "good"
	if !some {
		level = "poor"
	} else if len(notes) > 0 {
		level = "partial"
	}
	out := obj{"level": level, "notes": notes, "integrity": obj{"digests": s.Digests}, "categories": s.Categories, "sources": s.BySource,
		"blind_spots": []string{"Commands run inside EC2 instances or containers: CloudTrail records AWS API calls only.", "Network traffic, unless VPC Flow Logs were uploaded."}}
	m, _ := raw.(obj)
	if l, _ := m["level"].(string); l == "good" || l == "partial" || l == "poor" {
		out["level"] = l
	}
	for _, k := range []string{"notes", "blind_spots"} {
		if v, ok := m[k].([]any); ok {
			out[k] = v
		}
	}
	if v, ok := m["integrity"].(obj); ok {
		out["integrity"] = v
	}
	return out
}

// Settings lists the accounts seen in the logs and those that were declared,
// with their names, and what is set aside as expected.
func (h *Handler) Settings(c *web.Ctx, cid string) (any, error) {
	var s *summary
	allow := []obj{}
	if err := web.Together(func() (err error) { s, err = h.sum(c, cid); return }, func() error {
		return h.read(c, cid, func(tx pgx.Tx) error {
			rows, err := query(c, tx, c.SQL("SELECT id::text, coalesce(rule_id, ''), coalesce(actor, ''), coalesce(ip, ''), coalesce(note, ''), created FROM {awsca_allowlist} WHERE case_id = $1 ORDER BY id"), cid)
			return each(rows, err, func(r pgx.Rows) error {
				var id, rule, actor, ip, note string
				var created *string
				err := r.Scan(&id, &rule, &actor, &ip, &note, &created)
				allow = append(allow, obj{"id": id, "rule_id": rule, "actor": actor, "ip": ip, "note": note, "created": created})
				return err
			})
		})
	}); err != nil {
		return nil, err
	}
	names, seen, accounts := s.names(), map[string]bool{}, []obj{}
	for _, a := range s.Accounts {
		seen[a.V] = true
		accounts = append(accounts, obj{"id": a.V, "name": names[a.V], "events": a.N})
	}
	for _, a := range s.declared {
		if !seen[a.ID] {
			seen[a.ID] = true
			accounts = append(accounts, obj{"id": a.ID, "name": a.Name, "events": 0})
		}
	}
	return obj{"accounts": accounts, "allowlist": allow}, nil
}
