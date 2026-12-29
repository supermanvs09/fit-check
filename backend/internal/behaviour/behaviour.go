// Package behaviour learns what is normal for each identity from its own
// activity, and marks what is not.
package behaviour

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/netip"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

const (
	// DaysNeeded is how many days with activity a baseline takes.
	DaysNeeded = 14
	window     = 30 // days a baseline looks back
)

// Event is one line of a platform's log, in the common shape.
type Event struct {
	ID, Connection, Platform, Principal, Actor, Credential string
	At                                                     time.Time
	Service, Action, Resource, ResourceID                  string
	Result, Error                                          string
	Write                                                  bool
	IP, Country, Agent                                     string
}

// Add stores events; the same event twice is kept once.
func Add(ctx context.Context, tx pgx.Tx, t *store.Tenant, events []Event) error {
	if len(events) == 0 {
		return nil
	}
	months := map[string]time.Time{}
	for _, e := range events {
		months[e.At.Format("2006-01")] = e.At
	}
	for _, d := range months {
		if err := engine.Partition(ctx, tx, t.Schema, "activity_event", d); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, t.Schema.SQL("CREATE TEMP TABLE IF NOT EXISTS new_event (LIKE {activity_event} INCLUDING DEFAULTS) ON COMMIT DROP")); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "TRUNCATE new_event"); err != nil {
		return err
	}
	null := func(s string) any {
		if s == "" {
			return nil
		}
		return s
	}
	cols := []string{"id", "tenant_id", "connection_id", "platform", "at", "principal_id", "actor", "credential_id", "service", "action", "resource", "resource_id", "result", "error_code", "is_write", "source_ip", "country", "user_agent"}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"new_event"}, cols, pgx.CopyFromSlice(len(events), func(i int) ([]any, error) {
		e := events[i]
		var ip any
		if a, err := netip.ParseAddr(e.IP); err == nil {
			ip = a
		}
		return []any{e.ID, t.ID, e.Connection, e.Platform, e.At, null(e.Principal), e.Actor, null(e.Credential), e.Service, e.Action, null(e.Resource), null(e.ResourceID), e.Result, null(e.Error), e.Write, ip, null(e.Country), null(e.Agent)}, nil
	})); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {activity_event} SELECT * FROM new_event ON CONFLICT DO NOTHING"))
	return err
}

type share struct {
	Name  string  `json:"name"`
	Count int     `json:"count"`
	Share float64 `json:"share"`
}

func top(m map[string]int, total, n int) []share {
	out := make([]share, 0, len(m))
	for k, c := range m {
		out = append(out, share{k, c, math.Round(float64(c)/float64(total)*1000) / 1000})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Name < out[j].Name
	})
	return out[:min(n, len(out))]
}

// Network groups an address to its /24 (IPv4) or /48 (IPv6).
func Network(a *netip.Addr) string {
	if a == nil {
		return ""
	}
	bits := 24
	if a.Is6() {
		bits = 48
	}
	p, err := a.Prefix(bits)
	if err != nil {
		return ""
	}
	return p.String()
}

// hourOfWeek is 0 for Monday 00:00 UTC.
func hourOfWeek(t time.Time) int { return (int(t.Weekday())+6)%7*24 + t.Hour() }

type event struct {
	id, principal, platform, name, action, result string
	at                                            time.Time
	resource, country                             string
	ip                                            *netip.Addr
}

type baseline struct {
	Status                               string
	Days                                 int
	Mean, Stddev, ErrorRate              float64
	Actions, Resources, Networks, Places map[string]bool
	Hours                                []int
}

// Learn rebuilds every baseline from the days before today, so that what
// happens today is always compared with an earlier picture.
func Learn(ctx context.Context, db *store.DB, t *store.Tenant, now time.Time) error {
	now = now.UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	from := today.AddDate(0, 0, -window)
	return db.Tx(ctx, func(tx pgx.Tx) error {
		type acc struct {
			platform                             string
			first, last                          time.Time
			days                                 map[string]int
			actions, resources, networks, places map[string]int
			hours                                []int
			n, errors                            int
		}
		m := map[string]*acc{}
		if err := events(ctx, tx, t, from, today, "", func(e event) {
			a := m[e.principal]
			if a == nil {
				a = &acc{platform: e.platform, first: e.at, days: map[string]int{}, actions: map[string]int{}, resources: map[string]int{}, networks: map[string]int{}, places: map[string]int{}, hours: make([]int, 168)}
				m[e.principal] = a
			}
			a.last = e.at
			a.n++
			a.days[e.at.Format("2006-01-02")]++
			a.actions[e.action]++
			if e.resource != "" {
				a.resources[e.resource]++
			}
			if n := Network(e.ip); n != "" {
				a.networks[n]++
			}
			if e.country != "" {
				a.places[e.country]++
			}
			if e.result != "success" {
				a.errors++
			}
			a.hours[hourOfWeek(e.at)]++
		}); err != nil {
			return err
		}
		b := &pgx.Batch{}
		for id, a := range m {
			span := int(today.Sub(a.first).Hours()/24) + 1
			sum, sq := 0.0, 0.0
			for _, n := range a.days {
				sum += float64(n)
				sq += float64(n * n)
			}
			avg := sum / float64(max(1, span))
			sd := math.Sqrt(math.Max(0, sq/float64(max(1, span))-avg*avg))
			status := "learning"
			if len(a.days) >= DaysNeeded {
				status = "ready"
			}
			b.Queue(t.Schema.SQL(`INSERT INTO {behaviour_baseline} (tenant_id, principal_id, platform, status, learned_from, learned_to, days_seen, days_needed, events, daily_mean, daily_stddev, error_rate, actions, resources, networks, countries, hours, updated_at)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
				ON CONFLICT (tenant_id, principal_id) DO UPDATE SET status = excluded.status, version = {behaviour_baseline}.version + 1, learned_from = excluded.learned_from, learned_to = excluded.learned_to, days_seen = excluded.days_seen,
					events = excluded.events, daily_mean = excluded.daily_mean, daily_stddev = excluded.daily_stddev, error_rate = excluded.error_rate, actions = excluded.actions, resources = excluded.resources, networks = excluded.networks,
					countries = excluded.countries, hours = excluded.hours, updated_at = excluded.updated_at`),
				t.ID, id, a.platform, status, a.first, a.last, len(a.days), DaysNeeded, a.n, avg, sd, float64(a.errors)/float64(a.n), top(a.actions, a.n, 60), top(a.resources, a.n, 60), top(a.networks, a.n, 40), top(a.places, a.n, 20), a.hours, now)
		}
		// no activity inside the window: the picture is out of date
		b.Queue(t.Schema.SQL("UPDATE {behaviour_baseline} SET status = 'stale', updated_at = $2 WHERE tenant_id = $1 AND learned_to < $3 AND status <> 'stale'"), t.ID, now, from)
		return tx.SendBatch(ctx, b).Close()
	})
}

func events(ctx context.Context, tx pgx.Tx, t *store.Tenant, from, to time.Time, principal string, f func(event)) error {
	sql := `SELECT e.id, e.principal_id, e.platform, p.display_name, e.action, e.result, e.at, coalesce(e.resource,''), coalesce(e.country,''), e.source_ip
		FROM {activity_event} e JOIN {principal} p ON p.id = e.principal_id WHERE e.tenant_id = $1 AND e.at >= $2 AND e.at < $3` + t.Schema.NotWatched("e.connection_id")
	args := []any{t.ID, from, to}
	if principal != "" {
		sql += " AND e.principal_id = $4"
		args = append(args, principal)
	}
	rows, err := tx.Query(ctx, t.Schema.SQL(sql+" ORDER BY e.at"), args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var e event
		if err := rows.Scan(&e.id, &e.principal, &e.platform, &e.name, &e.action, &e.result, &e.at, &e.resource, &e.country, &e.ip); err != nil {
			return err
		}
		f(e)
	}
	return rows.Err()
}

type anomaly struct {
	kind, severity, title, observed, expected string
	score                                     float64
	key                                       string
	first, last                               time.Time
	n                                         int
	ids                                       []string
	principal, platform, name                 string
}

func names(raw []byte) map[string]bool {
	var l []share
	_ = json.Unmarshal(raw, &l)
	m := map[string]bool{}
	for _, s := range l {
		m[s.Name] = true
	}
	return m
}

func list(m map[string]bool, n int) string {
	var l []string
	for k := range m {
		l = append(l, k)
	}
	sort.Strings(l)
	if len(l) > n {
		return strings.Join(l[:n], ", ") + fmt.Sprintf(" and %d more", len(l)-n)
	}
	return strings.Join(l, ", ")
}

// Detect compares the last day with the baselines and stores what does not
// fit. It returns how many new anomalies it found.
func Detect(ctx context.Context, db *store.DB, t *store.Tenant, now time.Time) (int, error) {
	now = now.UTC()
	found := 0
	err := db.Tx(ctx, func(tx pgx.Tx) error {
		base := map[string]*baseline{}
		rows, err := tx.Query(ctx, t.Schema.SQL(`SELECT principal_id, days_seen, daily_mean, daily_stddev, error_rate, actions, resources, networks, countries, hours FROM {behaviour_baseline} WHERE tenant_id = $1 AND status = 'ready'`), t.ID)
		if err != nil {
			return err
		}
		for rows.Next() {
			var id string
			var b baseline
			var a, r, n, c, h []byte
			if err := rows.Scan(&id, &b.Days, &b.Mean, &b.Stddev, &b.ErrorRate, &a, &r, &n, &c, &h); err != nil {
				rows.Close()
				return err
			}
			b.Actions, b.Resources, b.Networks, b.Places = names(a), names(r), names(n), names(c)
			_ = json.Unmarshal(h, &b.Hours)
			base[id] = &b
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		// what people have called expected before is expected from now on
		normal := map[string]bool{}
		rows, err = tx.Query(ctx, t.Schema.SQL("SELECT principal_id, kind, observed FROM {behaviour_anomaly} WHERE tenant_id = $1 AND status = 'expected'"), t.ID)
		if err != nil {
			return err
		}
		for rows.Next() {
			var p, k, o string
			if err := rows.Scan(&p, &k, &o); err != nil {
				rows.Close()
				return err
			}
			normal[p+k+o] = true
		}
		rows.Close()

		out := map[string]*anomaly{}
		mark := func(e event, kind, severity, what, title, expected string, score float64) {
			if normal[e.principal+kind+what] {
				return
			}
			k := ids.Hash(e.principal, kind, what, now.Format("2006-01-02"))
			a := out[k]
			if a == nil {
				a = &anomaly{kind: kind, severity: severity, title: title, observed: what, expected: expected, score: score, key: k, first: e.at, principal: e.principal, platform: e.platform, name: e.name}
				out[k] = a
			}
			a.last = e.at
			a.n++
			if len(a.ids) < 50 {
				a.ids = append(a.ids, e.id)
			}
		}
		count, wrong, latest, night := map[string]int{}, map[string]int{}, map[string]event{}, map[string][]event{}
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
		if err := events(ctx, tx, t, today, now, "", func(e event) {
			b := base[e.principal]
			if b == nil {
				return
			}
			count[e.principal]++
			latest[e.principal] = e
			if e.result != "success" {
				wrong[e.principal]++
			}
			if !b.Actions[e.action] {
				sev := "low"
				if sensitive(e.action) {
					sev = "high"
				}
				mark(e, "new_action", sev, e.action, e.name+" did something new", "Usually: "+list(b.Actions, 4), map[string]float64{"low": 35, "high": 80}[sev])
			}
			if n := Network(e.ip); n != "" && !b.Networks[n] {
				mark(e, "new_network", "medium", n, e.name+" signed in from a new network", "Usually from "+list(b.Networks, 3), 60)
			}
			if e.country != "" && len(b.Places) > 0 && !b.Places[e.country] {
				mark(e, "new_country", "high", e.country, e.name+" was used from a new country", "Usually from "+list(b.Places, 3), 85)
			}
			if h := hourOfWeek(e.at); len(b.Hours) == 168 && b.Hours[h]+b.Hours[(h+1)%168]+b.Hours[(h+167)%168] == 0 && quiet(b.Hours) {
				night[e.principal] = append(night[e.principal], e)
			}
		}); err != nil {
			return err
		}
		for _, l := range night {
			for _, e := range l {
				mark(e, "unusual_hour", "low", "Active at "+e.at.Format("Monday 15:00")+" UTC", e.name+" was active at an unusual hour", "It has never been active at this time of the week", 30)
			}
		}
		for p, n := range count {
			b, e := base[p], latest[p]
			// at least twice the usual and clearly outside its spread
			if limit := math.Max(2*b.Mean, b.Mean+4*b.Stddev); float64(n) > limit && n >= 50 {
				mark(e, "volume", "medium", fmt.Sprintf("%d calls in a day", n), e.name+" did far more than usual", fmt.Sprintf("About %.0f a day", b.Mean), 65)
				out[ids.Hash(p, "volume", fmt.Sprintf("%d calls in a day", n), now.Format("2006-01-02"))].n = n
			}
			if rate := float64(wrong[p]) / float64(n); wrong[p] >= 10 && rate > 3*b.ErrorRate+0.1 {
				mark(e, "errors", "medium", fmt.Sprintf("%d of %d calls refused", wrong[p], n), e.name+" is being refused", fmt.Sprintf("%.0f%% of its calls usually fail", b.ErrorRate*100), 55)
			}
		}
		for _, a := range out {
			id := ids.New("anm")
			tag, err := tx.Exec(ctx, t.Schema.SQL(`INSERT INTO {behaviour_anomaly} (id, tenant_id, principal_id, platform, kind, severity, title, observed, expected, score, first_at, last_at, event_count, event_ids, dedupe_key, created_at)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (tenant_id, dedupe_key) DO NOTHING`), id, t.ID, a.principal, a.platform, a.kind, a.severity, a.title, a.observed, a.expected, a.score, a.first, a.last, a.n, a.ids, a.key, now)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				if _, err := tx.Exec(ctx, t.Schema.SQL("UPDATE {behaviour_anomaly} SET last_at = $3, event_count = $4, event_ids = $5 WHERE tenant_id = $1 AND dedupe_key = $2"), t.ID, a.key, a.last, a.n, a.ids); err != nil {
					return err
				}
				continue
			}
			found++
			if a.severity == "high" {
				if _, err := tx.Exec(ctx, t.Schema.SQL(`INSERT INTO {alert} AS alert (id, tenant_id, kind, severity, platform, connection_id, subject_type, subject_id, subject_name, title, detail, ref_type, ref_id, dedupe_key, created_at)
					SELECT $1, $2, 'anomaly', $3, p.platform, p.connection_id, p.nhi_subtype, p.id, p.display_name, p.display_name || ' behaves differently than usual', $4, 'anomaly', $5, $6, $7 FROM {principal} p WHERE p.id = $8
					ON CONFLICT (tenant_id, dedupe_key) DO UPDATE SET detail = left(alert.detail || '; ' || excluded.detail, 600), updated_at = excluded.created_at WHERE position(excluded.detail in alert.detail) = 0`),
					ids.New("alr"), t.ID, a.severity, label[a.kind]+": "+a.observed, id, "anomaly:"+a.principal+":"+now.Format("2006-01-02"), now, a.principal); err != nil {
					return err
				}
			}
		}
		return nil
	})
	return found, err
}

var label = map[string]string{"new_action": "New action", "new_resource": "New resource", "new_network": "New network", "new_country": "New country", "unusual_hour": "Unusual hour", "volume": "Volume", "errors": "Errors"}

// quiet is true when the identity sleeps for a good part of the week; for
// one that works around the clock no hour is unusual.
func quiet(hours []int) bool {
	n := 0
	for _, h := range hours {
		if h == 0 {
			n++
		}
	}
	return n >= 40
}

func sensitive(action string) bool {
	a := strings.ToLower(action)
	for _, w := range []string{"policy", "createaccesskey", "createuser", "delete", "putrole", "attach", "secret", "role", "credential", "password", "grant", "token", "disable", "stoplogging"} {
		if strings.Contains(a, w) {
			return true
		}
	}
	return false
}
