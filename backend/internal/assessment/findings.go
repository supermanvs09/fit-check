package assessment

import (
	"context"
	"errors"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/web"
)

var levels = map[string]int{"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}

type cleared struct {
	Note string  `json:"note"`
	By   string  `json:"by"`
	At   *string `json:"at"`
}

// A review is kept under rule_id|actor|grp, which stays the same when the
// analysis runs again.
const (
	findingCols = `f.id, coalesce(f.rule_id, ''), coalesce(f.title, ''), coalesce(f.severity, ''), coalesce(f.tactic, ''), coalesce(f.technique, ''), coalesce(f.actor, ''), coalesce(f.grp, ''), f.first, f.last,
	coalesce(f.count, 0), coalesce(f.confidence, ''), coalesce(f.attempted, 0), coalesce(f.summary, ''), f.story_id, f.details, r.status, r.note, r.updated`
	findingFrom = `{awsca_findings} f LEFT JOIN {awsca_review} r ON r.case_id = f.case_id AND r.fkey = coalesce(f.rule_id, '') || '|' || coalesce(f.actor, '') || '|' || coalesce(f.grp, '')`
)

func scanFinding(r pgx.Row, more ...any) (obj, error) {
	var id, count, attempted int64
	var rule, title, sev, tactic, technique, actor, target, confidence, summary string
	var first, last, details, status, note, updated *string
	var story *int64
	if err := r.Scan(append([]any{&id, &rule, &title, &sev, &tactic, &technique, &actor, &target, &first, &last, &count, &confidence, &attempted, &summary, &story, &details, &status, &note, &updated}, more...)...); err != nil {
		return nil, err
	}
	about := object(details)
	f := obj{"id": strconv.FormatInt(id, 10), "rule_id": rule, "title": title, "severity": strings.ToLower(sev), "tactic": tactic, "technique": empty(technique), "actor": actor, "target": target, "first": first, "last": last,
		"count": count, "confidence": confidence, "attempted": attempted == 1, "summary": summary, "story_id": story, "review": empty(text(status)), "details": about, "cleared": nil}
	// Set aside: by a person, or because it is on the list of what is expected.
	switch text(status) {
	case "benign":
		f["cleared"] = cleared{text(note), "a person, as expected", updated}
	case "false_positive":
		f["cleared"] = cleared{text(note), "a person, as a false positive", updated}
	case "open", "confirmed":
	default:
		if v, ok := about["review"].(obj); ok {
			n, _ := v["note"].(string)
			f["cleared"] = cleared{Note: n, By: "the list of what is expected"}
		}
	}
	return f, nil
}

func findingRows(ctx context.Context, tx pgx.Tx, sql string, args []any, take func(obj)) error {
	rows, err := query(ctx, tx, sql, args...)
	return each(rows, err, func(r pgx.Rows) error {
		f, err := scanFinding(r)
		if err == nil {
			take(f)
		}
		return err
	})
}

// findingCounts counts the open findings per severity and those set aside, by the rule of the list.
func findingCounts(c *web.Ctx, tx pgx.Tx, cid string) (map[string]int64, int64, error) {
	counts, aside := map[string]int64{"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}, int64(0)
	err := findingRows(c, tx, c.SQL("SELECT "+findingCols+" FROM "+findingFrom+" WHERE f.case_id = $1"), []any{cid}, func(f obj) {
		if f["cleared"] != nil {
			aside++
		} else if sev := f["severity"].(string); sev != "" {
			counts[sev]++
		}
	})
	return counts, aside, err
}

// Findings lists the findings of a case, worst first. Parameters: severity
// (exactly that one) or min (that one and above), q, status open, cleared or
// all, limit and offset. Without limit it is the whole list, for the charts.
func (h *Handler) Findings(c *web.Ctx, cid string) (any, error) {
	q := c.R.URL.Query()
	where, args := "f.case_id = $1 AND coalesce(f.sev, 0) = $2", []any{cid, 0}
	if n, ok := levels[q.Get("severity")]; ok {
		args[1] = n
	} else {
		where = "f.case_id = $1 AND coalesce(f.sev, 0) >= $2"
		args[1] = levels[q.Get("min")]
	}
	if s := strings.TrimSpace(q.Get("q")); s != "" {
		args = append(args, like(s))
		where += " AND (f.title ILIKE $3 OR f.summary ILIKE $3 OR f.actor ILIKE $3 OR f.rule_id ILIKE $3 OR f.tactic ILIKE $3 OR f.grp ILIKE $3)"
	}
	status, out := q.Get("status"), []obj{}
	if err := h.read(c, cid, func(tx pgx.Tx) error {
		return findingRows(c, tx, c.SQL("SELECT "+findingCols+" FROM "+findingFrom+" WHERE "+where+" ORDER BY f.sev DESC NULLS LAST, f.first, f.id"), args, func(f obj) {
			if status == "all" || (status == "cleared") == (f["cleared"] != nil) {
				delete(f, "details")
				out = append(out, f)
			}
		})
	}); err != nil {
		return nil, err
	}
	// What is set aside is written in the JSON of a row, so the page is cut here. A case has a few thousand findings at most.
	total := len(out)
	if limit, offset := page(c, 0, 500); limit > 0 {
		out = out[min(offset, total):]
		out = out[:min(limit, len(out))]
	}
	return obj{"findings": out, "total": total}, nil
}

// Finding is one finding: what it means, what to do, and up to 200 of the events behind it.
func (h *Handler) Finding(c *web.Ctx, cid string) (any, error) {
	missing := web.Missing("FINDING_NOT_FOUND", "This finding was not found. It may have been replaced by a newer analysis.")
	id, err := strconv.ParseInt(c.R.PathValue("id"), 10, 64)
	if err != nil {
		return nil, missing
	}
	var f obj
	err = h.read(c, cid, func(tx pgx.Tx) (err error) {
		var about, fix, source, origin, evidence, ips, keys, sessions *string
		if f, err = scanFinding(one(c, tx, c.SQL("SELECT "+findingCols+", f.description, f.remediation, f.source, f.origin, f.evidence, f.ips, f.keys, f.sessions FROM "+findingFrom+" WHERE f.case_id = $1 AND f.id = $2"), cid, id),
			&about, &fix, &source, &origin, &evidence, &ips, &keys, &sessions); err != nil {
			return err
		}
		behind, events := words(list(evidence)), []obj{}
		f["description"], f["remediation"], f["source"], f["origin"] = text(about), text(fix), text(source), text(origin)
		if f["origin"] == "" {
			f["origin"] = f["actor"]
		}
		f["ips"], f["keys"], f["sessions"], f["evidence_total"] = words(list(ips)), words(list(keys)), words(list(sessions)), len(behind)
		if len(behind) > 0 {
			rows, err := query(c, tx, c.SQL("SELECT "+eventCols+" FROM {awsca_events} WHERE case_id = $1 AND event_id = ANY($2::text[]) ORDER BY event_time, event_id"), cid, behind[:min(200, len(behind))])
			if err := each(rows, err, func(r pgx.Rows) error {
				e, err := scanEvent(r)
				events = append(events, e)
				return err
			}); err != nil {
				return err
			}
		}
		f["evidence_events"] = events
		return nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, missing
	}
	return f, err
}

// Identities lists everybody who acts in a case, riskiest first. Parameters:
// nature, kind, limit and offset. Without limit it is the whole list, at most
// 5,000, for the charts.
func (h *Handler) Identities(c *web.Ctx, cid string) (any, error) {
	q := c.R.URL.Query()
	where, args := "i.case_id = $1", []any{cid}
	add := func(col, v string) {
		if v != "" {
			args = append(args, v)
			where += " AND " + col + " = $" + strconv.Itoa(len(args))
		}
	}
	add("i.kind", q.Get("kind"))
	byKind, kindArgs := where, append([]any{}, args...)
	add("i.nature", q.Get("nature"))
	if s := strings.TrimSpace(q.Get("q")); s != "" {
		args, kindArgs = append(args, like(s)), append(kindArgs, like(s))
		where += " AND i.actor ILIKE $" + strconv.Itoa(len(args))
		byKind += " AND i.actor ILIKE $" + strconv.Itoa(len(kindArgs))
	}
	limit, offset := page(c, 5000, 5000)
	out, total, natures := []obj{}, int64(0), map[string]int64{"human": 0, "non-human": 0}
	err := h.read(c, cid, func(tx pgx.Tx) error {
		b := &pgx.Batch{}
		b.Queue(c.SQL(`SELECT i.actor, coalesce(i.kind, ''), coalesce(i.nature, ''), i.ui_type, i.first, i.last, coalesce(i.events, 0), coalesce(i.errors, 0), coalesce(i.ips, 0), coalesce(i.keys, 0), coalesce(i.sessions, 0), coalesce(i.services, 0),
				i.top_ua, coalesce(i.findings, 0), i.max_severity, i.origin, EXISTS (SELECT 1 FROM {awsca_identities} y WHERE y.case_id = i.case_id AND y.actor = i.origin)
			FROM {awsca_identities} i WHERE `+where+`
			ORDER BY CASE i.max_severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC, i.findings DESC NULLS LAST, i.events DESC NULLS LAST, i.actor
			LIMIT `+strconv.Itoa(limit)+" OFFSET "+strconv.Itoa(offset)), args...).Query(func(rows pgx.Rows) error {
			return each(rows, nil, func(r pgx.Rows) error {
				var actor, kind, nature string
				var ui, first, last, agent, worst, origin *string
				var events, errs, ips, keys, sessions, services, findings int64
				var known bool
				if err := r.Scan(&actor, &kind, &nature, &ui, &first, &last, &events, &errs, &ips, &keys, &sessions, &services, &agent, &findings, &worst, &origin, &known); err != nil {
					return err
				}
				if text(origin) == "" {
					origin = &actor
				}
				out = append(out, obj{"actor": actor, "kind": kind, "nature": nature, "ui_type": ui, "first": first, "last": last, "events": events, "errors": errs, "ips": ips, "keys": keys, "sessions": sessions, "services": services,
					"top_ua": agent, "findings": findings, "max_severity": empty(text(worst)), "origin": origin, "origin_known": known})
				return nil
			})
		})
		// Per nature without the filter on it, so that every option shows its own number.
		b.Queue(c.SQL("SELECT coalesce(i.nature, ''), count(*) FROM {awsca_identities} i WHERE "+byKind+" GROUP BY 1"), kindArgs...).Query(func(rows pgx.Rows) error {
			return each(rows, nil, func(r pgx.Rows) error {
				var k string
				var n int64
				err := r.Scan(&k, &n)
				natures[k] += n
				return err
			})
		})
		b.Queue(c.SQL("SELECT count(*) FROM {awsca_identities} i WHERE "+where), args...).QueryRow(func(r pgx.Row) error { return r.Scan(&total) })
		return tx.SendBatch(c, b).Close()
	})
	return obj{"identities": out, "total": total, "natures": natures}, err
}

// Files lists the uploaded files, not the archives they came in, and how many
// there are per state and kind. Parameters: status, limit and offset.
func (h *Handler) Files(c *web.Ctx, cid string) (any, error) {
	const from = " FROM {awsca_files} WHERE case_id = $1 AND kind IS DISTINCT FROM 'archive'"
	limit, offset := page(c, 50, 500)
	status := strings.TrimSpace(c.R.URL.Query().Get("status"))
	counts, kinds, rowsOut := map[string]int64{}, map[string]int64{}, []obj{}
	var records, fresh, rejected, total int64
	err := h.read(c, cid, func(tx pgx.Tx) error {
		b := &pgx.Batch{}
		b.Queue(c.SQL("SELECT coalesce(status, ''), coalesce(kind, ''), count(*), coalesce(sum(records), 0)::bigint, coalesce(sum(new_events), 0)::bigint, coalesce(sum(rejected), 0)::bigint"+from+" GROUP BY 1, 2"), cid).Query(func(rows pgx.Rows) error {
			return each(rows, nil, func(r pgx.Rows) error {
				var s, k string
				var n, rec, ne, rej int64
				err := r.Scan(&s, &k, &n, &rec, &ne, &rej)
				counts[s] += n
				kinds[k] += n
				records, fresh, rejected = records+rec, fresh+ne, rejected+rej
				if status == "" || status == s {
					total += n
				}
				return err
			})
		})
		b.Queue(c.SQL("SELECT id, parent_id, coalesce(rel_path, ''), coalesce(size, 0), sha256, coalesce(kind, ''), coalesce(status, ''), note, records, coalesce(new_events, 0), coalesce(rejected, 0), account, region, oldest, newest, uploaded_at"+from+
			" AND ($2 = '' OR status = $2) ORDER BY id LIMIT "+strconv.Itoa(limit)+" OFFSET "+strconv.Itoa(offset)), cid, status).Query(func(rows pgx.Rows) error {
			return each(rows, nil, func(r pgx.Rows) error {
				var id, size, ne, rej int64
				var parent, records *int64
				var path, kind, st string
				var sha, note, account, region, oldest, newest, uploaded *string
				err := r.Scan(&id, &parent, &path, &size, &sha, &kind, &st, &note, &records, &ne, &rej, &account, &region, &oldest, &newest, &uploaded)
				rowsOut = append(rowsOut, obj{"id": id, "parent_id": parent, "rel_path": path, "size": size, "sha256": sha, "kind": kind, "status": st, "note": note, "records": records, "new_events": ne, "rejected": rej,
					"account": account, "region": region, "oldest": oldest, "newest": newest, "uploaded_at": uploaded})
				return err
			})
		})
		return tx.SendBatch(c, b).Close()
	})
	return obj{"rows": rowsOut, "total": total, "counts": counts, "kinds": kinds, "sums": obj{"records": records, "new_events": fresh, "rejected": rejected}}, err
}
