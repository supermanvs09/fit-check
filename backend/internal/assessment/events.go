package assessment

import (
	"bytes"
	"compress/zlib"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/web"
)

const eventCols = `event_id, coalesce(event_time, ''), coalesce(actor, ''), session_name, coalesce(event_name, ''), coalesce(event_source, ''), source_ip, aws_region, error_code, recipient_account, coalesce(read_only, 1), access_key_id`

func scanEvent(r pgx.Row) (obj, error) {
	var id, at, actor, name, source string
	var session, ip, region, code, account, key *string
	var readOnly int64
	err := r.Scan(&id, &at, &actor, &session, &name, &source, &ip, &region, &code, &account, &readOnly, &key)
	return obj{"event_id": id, "event_time": at, "actor": actor, "session_name": session, "event_name": name, "event_source": source, "source_ip": ip, "aws_region": region, "error_code": code, "account": account,
		"write": readOnly == 0, "access_key": key}, err
}

// What the events can be filtered by, and the column behind it. Each also
// works the other way round, as not_<name>.
var eventField = map[string]string{
	"actor": "actor", "ip": "source_ip", "key": "access_key_id", "source": "event_source", "region": "aws_region", "type": "ui_type", "error": "error_code", "account": "recipient_account", "event_name": "event_name", "session": "session_name",
	// for the timeline; the times are texts such as 2026-12-01T09:24:00Z
	"hour": "substr(event_time, 1, 13)", "day": "substr(event_time, 1, 10)",
}

var eventSort = map[string]string{"time": "event_time", "actor": "actor", "event": "event_name", "service": "event_source", "region": "aws_region", "error": "error_code", "ip": "source_ip"}

// The columns to sort by that the service made an index for.
var eventIndexed = []string{"event_time", "actor", "event_name", "source_ip"}

var ranges = map[string]time.Duration{"1h": time.Hour, "6h": 6 * time.Hour, "24h": 24 * time.Hour, "7d": 7 * 24 * time.Hour, "30d": 30 * 24 * time.Hour}

const iso = "2006-01-02T15:04:05Z"

func wrong(text string) error { return web.Refuse(400, "INVALID_FILTER", "%s", text) }

// eventWhere turns the filters into SQL. skip leaves out the field whose values are listed.
func eventWhere(c *web.Ctx, tx pgx.Tx, cid string, q url.Values, skip string) (string, []any, error) {
	get := func(k string) string { return strings.TrimSpace(q.Get(k)) }
	where, args := []string{"case_id = $1"}, []any{cid}
	arg := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}
	for k, col := range eventField {
		if k == skip {
			continue
		}
		if v := get(k); v != "" {
			p := arg(v) + "::text"
			if k == "source" { // people say iam for iam.amazonaws.com
				where = append(where, "event_source IN ("+p+", "+p+" || '.amazonaws.com')")
			} else {
				where = append(where, col+" = "+p)
			}
		}
		if v := get("not_" + k); v != "" {
			p := arg(v) + "::text"
			if k == "source" {
				where = append(where, "coalesce(event_source, '') NOT IN ("+p+", "+p+" || '.amazonaws.com')")
			} else {
				where = append(where, col+" IS DISTINCT FROM "+p)
			}
		}
	}
	// The last hours are counted back from the last event: logs can be months old.
	if v := get("range"); v != "" {
		d, ok := ranges[v]
		if !ok {
			return "", nil, wrong("range must be 1h, 6h, 24h, 7d or 30d")
		}
		var last *string
		if err := one(c, tx, c.SQL("SELECT max(event_time) FROM {awsca_events} WHERE case_id = $1"), cid).Scan(&last); err != nil {
			return "", nil, err
		}
		if at, err := time.Parse(time.RFC3339, text(last)); err == nil {
			where = append(where, "event_time >= "+arg(at.Add(-d).UTC().Format(iso)))
		}
	}
	for _, k := range []string{"from", "to"} {
		if v := get(k); v != "" {
			op, at, err := bound(v, k == "to")
			if err != nil {
				return "", nil, err
			}
			where = append(where, "event_time "+op+" "+arg(at))
		}
	}
	if get("errors") == "1" {
		where = append(where, "error_code IS NOT NULL")
	}
	if get("writes") == "1" {
		where = append(where, "read_only = 0")
	}
	if v := get("file"); v != "" {
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil {
			return "", nil, wrong("file must be the number of a file")
		}
		where = append(where, "file_id = "+arg(id))
	}
	if v := get("finding"); v != "" {
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil {
			return "", nil, wrong("finding must be the number of a finding")
		}
		var evidence *string
		if err := one(c, tx, c.SQL("SELECT evidence FROM {awsca_findings} WHERE case_id = $1 AND id = $2"), cid, id).Scan(&evidence); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return "", nil, err
		}
		where = append(where, "event_id = ANY("+arg(words(list(evidence)))+"::text[])")
	}
	// Free text has no index, so a rare word reads the whole case; the time limit bounds it.
	if v := get("q"); v != "" {
		p := arg(like(v))
		where = append(where, "(event_name ILIKE "+p+" OR actor ILIKE "+p+" OR source_ip ILIKE "+p+" OR access_key_id ILIKE "+p+" OR user_agent ILIKE "+p+" OR session_name ILIKE "+p+" OR event_id = "+arg(v)+")")
	}
	return strings.Join(where, " AND "), args, nil
}

// bound turns a day (2026-12-01) or a time into a comparison of texts. A day as the end includes all of it.
func bound(v string, end bool) (op, at string, err error) {
	bad := wrong("from and to must be a day (2026-12-01) or a time (2026-12-01T09:24:00Z)")
	if !strings.Contains(v, "T") {
		d, err := time.Parse(time.DateOnly, v)
		if err != nil {
			return "", "", bad
		}
		if end {
			return "<", d.AddDate(0, 0, 1).Format(time.DateOnly), nil
		}
		return ">=", d.Format(time.DateOnly), nil
	}
	if len(v) > 10 && !strings.HasSuffix(v, "Z") && !strings.ContainsAny(v[10:], "+-") {
		v += "Z"
	}
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		return "", "", bad
	}
	if end {
		return "<=", t.UTC().Format(iso), nil
	}
	return ">=", t.UTC().Format(iso), nil
}

const countUpTo = 10_000

// Each query on the events may take this long; two slow ones together stay
// under what a browser waits.
var eventTime = 12 * time.Second

func (h *Handler) events(c *web.Ctx, cid string, f func(pgx.Tx) error) error {
	err := h.read(c, cid, func(tx pgx.Tx) error {
		if err := atMost(c, tx, eventTime); err != nil {
			return err
		}
		return f(tx)
	})
	if tookTooLong(err) && c.Err() == nil {
		return web.Refuse(422, "ASSESSMENT_TOO_MANY_EVENTS", "This case holds too many events to search or sort this way in time. Choose a shorter time range or add a filter, such as an identity or an event name, then try again.")
	}
	return err
}

// Events lists the events, newest first. The number of matches is exact up to
// 10,000 and then "capped".
func (h *Handler) Events(c *web.Ctx, cid string) (any, error) {
	q := c.R.URL.Query()
	limit, offset := page(c, 50, 500)
	key := q.Get("sort")
	desc := key == "" || strings.HasPrefix(key, "-")
	col, ok := eventSort[strings.TrimPrefix(key, "-")]
	if !ok {
		col = "event_time"
	}
	rowsOut := []obj{}
	out := obj{"offset": offset, "limit": limit, "capped": false}
	err := h.events(c, cid, func(tx pgx.Tx) error {
		dir := map[bool]string{true: " DESC NULLS LAST", false: " ASC NULLS LAST"}[desc]
		if desc && slices.Contains(eventIndexed, col) {
			// Read backwards an index has the empty values first. If there are none, the plain order is the same and the case need not be sorted.
			var gaps bool
			if err := one(c, tx, c.SQL("SELECT EXISTS (SELECT 1 FROM {awsca_events} WHERE case_id = $1 AND "+col+" IS NULL) OR EXISTS (SELECT 1 FROM {awsca_events} WHERE case_id = $1 AND event_time IS NULL)"), cid).Scan(&gaps); err != nil {
				return err
			}
			if !gaps {
				dir = " DESC"
			}
		}
		order := col + dir
		if col != "event_time" {
			order += ", event_time" + dir
		}
		order += ", event_id" + dir
		where, args, err := eventWhere(c, tx, cid, q, "")
		if err != nil {
			return err
		}
		var all, total int64
		var first, last, pruned *string
		if err := one(c, tx, c.SQL(`SELECT (SELECT count(*) FROM (SELECT 1 FROM {awsca_events} WHERE case_id = $1 LIMIT `+strconv.Itoa(countUpTo+1)+`) x), (SELECT min(event_time) FROM {awsca_events} WHERE case_id = $1), (SELECT max(event_time) FROM {awsca_events} WHERE case_id = $1),
				(SELECT settings->>'pruned' FROM {awsca_cases} WHERE case_id = $1)`), cid).Scan(&all, &first, &last, &pruned); err != nil {
			return err
		}
		if all > countUpTo {
			// The files know how many they brought, unless most were deleted since.
			count := "SELECT coalesce(sum(new_events), 0)::bigint FROM {awsca_files} WHERE case_id = $1 AND kind IS DISTINCT FROM 'archive'"
			if isPruned(pruned) {
				count = "SELECT count(*) FROM {awsca_events} WHERE case_id = $1"
			}
			if err := one(c, tx, c.SQL(count), cid).Scan(&all); err != nil {
				return err
			}
		}
		if total = all; len(args) > 1 || where != "case_id = $1" {
			if err := one(c, tx, c.SQL("SELECT count(*) FROM (SELECT 1 FROM {awsca_events} WHERE "+where+" LIMIT "+strconv.Itoa(countUpTo+1)+") x"), args...).Scan(&total); err != nil {
				return err
			}
			out["capped"], total = total > countUpTo, min(total, countUpTo)
		}
		out["first"], out["last"], out["all"], out["total"] = first, last, all, total
		if total == 0 {
			return nil // not worth reading the case a second time
		}
		rows, err := query(c, tx, c.SQL("SELECT "+eventCols+" FROM {awsca_events} WHERE "+where+" ORDER BY "+order+" LIMIT "+strconv.Itoa(limit)+" OFFSET "+strconv.Itoa(offset)), args...)
		return each(rows, err, func(r pgx.Rows) error {
			e, err := scanEvent(r)
			rowsOut = append(rowsOut, e)
			return err
		})
	})
	out["rows"] = rowsOut
	return out, err
}

// EventValues lists what one field holds, most common first, within the other
// filters. It counts at most 500,000 events, so that a huge case answers soon:
// the order is right, the numbers are close.
func (h *Handler) EventValues(c *web.Ctx, cid string) (any, error) {
	q := c.R.URL.Query()
	col, ok := eventField[q.Get("field")]
	if !ok {
		return nil, wrong("This filter is not supported")
	}
	// Of names the 200 most common are enough. Of hours and days all count, or a chart has holes.
	most := 200
	if f := q.Get("field"); f == "hour" || f == "day" {
		most = 2000
	}
	values := []obj{}
	err := h.events(c, cid, func(tx pgx.Tx) error {
		where, args, err := eventWhere(c, tx, cid, q, q.Get("field"))
		if err != nil {
			return err
		}
		rows, err := query(c, tx, c.SQL("SELECT v, count(*) FROM (SELECT "+col+" AS v FROM {awsca_events} WHERE "+where+" AND "+col+" <> '' LIMIT 500000) x GROUP BY v ORDER BY 2 DESC, v LIMIT "+strconv.Itoa(most)), args...)
		return each(rows, err, func(r pgx.Rows) error {
			var v string
			var n int64
			err := r.Scan(&v, &n)
			values = append(values, obj{"value": v, "count": n})
			return err
		})
	})
	return obj{"field": q.Get("field"), "values": values}, err
}

// Event is one event: the record as AWS wrote it, where it came from, and the findings it supports.
func (h *Handler) Event(c *web.Ctx, cid string) (any, error) {
	id, out := c.R.PathValue("id"), obj{}
	err := h.read(c, cid, func(tx pgx.Tx) error {
		var raw []byte
		var actor, session, name, source, at, region, ip, agent, code, message, account, uiType, arn, key, category, path *string
		var sources, partial, readOnly, file *int64
		if err := one(c, tx, c.SQL(`SELECT e.raw, e.actor, e.session_name, e.event_name, e.event_source, e.event_time, e.aws_region, e.source_ip, e.user_agent, e.error_code, e.error_message, e.recipient_account, e.ui_type, e.ui_arn, e.access_key_id, e.event_category,
				e.sources, e.partial, e.read_only, e.file_id, f.rel_path
			FROM {awsca_events} e LEFT JOIN {awsca_files} f ON f.case_id = e.case_id AND f.id = e.file_id WHERE e.case_id = $1 AND e.event_id = $2`), cid, id).
			Scan(&raw, &actor, &session, &name, &source, &at, &region, &ip, &agent, &code, &message, &account, &uiType, &arn, &key, &category, &sources, &partial, &readOnly, &file, &path); err != nil {
			return err
		}
		var rec obj
		if z, err := zlib.NewReader(bytes.NewReader(raw)); err == nil {
			b, _ := io.ReadAll(io.LimitReader(z, 8<<20)) // a record has a few KB; more than 8 MB is not one
			_ = json.Unmarshal(b, &rec)
		}
		if rec == nil { // an event of the CSV of the event history has no record: put together from the columns
			var ro any
			if readOnly != nil {
				ro = *readOnly == 1
			}
			rec = obj{"eventID": id, "eventTime": at, "eventName": name, "eventSource": source, "awsRegion": region, "sourceIPAddress": ip, "userAgent": agent, "errorCode": code, "errorMessage": message, "readOnly": ro, "eventCategory": category,
				"recipientAccountId": account, "userIdentity": obj{"type": uiType, "arn": arn, "accessKeyId": key}}
		}
		from := []string{}
		for i, n := range []string{"Trail", "Event history", "Export"} {
			if sources != nil && *sources&(1<<i) != 0 {
				from = append(from, n)
			}
		}
		findings := []obj{}
		quoted, _ := json.Marshal(id) // evidence is a JSON list of ids
		if err := findingRows(c, tx, c.SQL("SELECT "+findingCols+" FROM "+findingFrom+" WHERE f.case_id = $1 AND f.evidence LIKE $2 ORDER BY f.sev DESC, f.id"), []any{cid, like(string(quoted))}, func(f obj) {
			findings = append(findings, obj{"id": f["id"], "title": f["title"], "severity": f["severity"], "cleared": f["cleared"] != nil})
		}); err != nil {
			return err
		}
		out = obj{"event": rec, "actor": text(actor), "session_name": session, "sources": strings.Join(from, ", "), "partial": partial != nil && *partial == 1, "file": path, "file_id": file, "findings": findings}
		return nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, web.Missing("EVENT_NOT_FOUND", "This event was not found. After an analysis, only the events that support findings are kept.")
	}
	return out, err
}
