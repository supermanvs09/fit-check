package api

import (
	"cmp"
	"encoding/json"
	"fmt"
	"log/slog"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// Incidents are found by the threat detection of the company and read from
// its tables, see internal/store/itdr.go. They may be in another database, so
// nothing here joins them to the tables of this service: what is known here
// about an account, and who works on an incident, is added afterwards.

// threats is the caller looking at the database with the incidents.
func (a *API) threats(c *web.Ctx) (*web.Ctx, error) {
	if err := c.DB.LookForIncidents(c, c.Tenant); err != nil {
		return nil, err
	}
	x := *c
	x.DB = &store.DB{Pool: c.DB.Reader(), Registry: c.DB.Registry}
	return &x, nil
}

// ours is the condition every query on these tables carries.
func ours(c *web.Ctx, args *store.Args, col string) string {
	id := c.Tenant.Settings.IncidentTenant
	if id == "" {
		id = c.Tenant.ID
	}
	return col + " IN (" + args.Add(id) + ", '')"
}

// chosen is the platforms a person looks at. Threat detection knows the
// platform of an event and not which account of it, so a chosen connection
// counts as its platform. Nil means everything.
func (a *API) chosen(c *web.Ctx, s scope) (list []string, err error) {
	list = append(list, s.picked.platforms...)
	if len(s.picked.connections) > 0 {
		var more []string
		if err = c.DB.Pool.QueryRow(c, c.SQL("SELECT coalesce(array_agg(DISTINCT platform), '{}') FROM {platform_connection} WHERE tenant_id = $1 AND id = ANY($2)"), store.Direct([]any{c.Tenant.ID, s.picked.connections})...).Scan(&more); err != nil {
			return nil, err
		}
		list = append(list, more...)
		if len(list) == 0 { // the connection is gone: nothing belongs to it
			list = []string{""}
		}
	}
	return list, nil
}

// touches keeps the incidents in which one of these platforms has a part.
func touches(args *store.Args, plats []string) string {
	if len(plats) == 0 {
		return ""
	}
	return " AND i.id IN (SELECT a.incident_id FROM {incident_alert} a WHERE a.platform = ANY(" + args.Add(plats) + "))"
}

// shown leaves out what the detection engine keeps for itself: incidents that
// went into another one, and those without a critical step. The latter are on
// a list of their own.
//
// What a person called a false positive is over, although the engine still has
// it open: wrong is the parameter with their numbers.
func incidentView(name, wrong string) string {
	switch name {
	case "open":
		return "i.state = 'open' AND i.critical IS DISTINCT FROM 0 AND NOT i.id = ANY(" + wrong + "::text[])"
	case "resolved":
		return "(i.state = 'resolved' OR i.state = 'open' AND i.id = ANY(" + wrong + "::text[])) AND i.critical IS DISTINCT FROM 0"
	}
	return "i.state <> 'merged' AND i.critical = 0"
}

const incidentCols = `i.id, i.title, i.summary, i.priority, i.state, i.status, i.first_at, i.last_at, i.critical, i.resolved_at, i.resolved_by, i.merged_into`

// more is what the list says about each incident of a page.
const incidentMore = `, (SELECT count(*) FROM {incident_alert} a WHERE a.incident_id = i.id AND NOT a.step) AS alerts,
	(SELECT coalesce(json_agg(x), '[]') FROM (SELECT a.actor AS name, max(a.platform) AS platform FROM {incident_alert} a WHERE a.incident_id = i.id AND a.actor IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 12) x) AS accounts,
	(SELECT coalesce(json_agg(DISTINCT a.platform), '[]') FROM {incident_alert} a WHERE a.incident_id = i.id) AS platforms,
	(SELECT coalesce(json_agg(x), '[]') FROM (SELECT a.tactic, a.mitre_id FROM {incident_alert} a WHERE a.incident_id = i.id GROUP BY 1, 2 ORDER BY min(a.first_at)) x) AS steps,
	(SELECT coalesce(json_agg(json_build_object('id', m.id, 'status', m.status)), '[]') FROM {incident_action} m WHERE m.incident_id = i.id) AS actions`

type person struct {
	To string    `json:"to"`
	By string    `json:"by"`
	At time.Time `json:"at"`
}

// verdict is why an incident was no attack.
type verdict struct {
	Reason string    `json:"reason"`
	By     string    `json:"by"`
	At     time.Time `json:"at"`
}

// falsePositives are the incidents that people here said were no attack.
func (a *API) falsePositives(c *web.Ctx) (map[string]verdict, error) {
	rows, err := c.DB.Pool.Query(c, c.SQL("SELECT incident_id, reason, decided_by, decided_at FROM {incident_false_positive} WHERE tenant_id = $1"), store.Direct([]any{c.Tenant.ID})...)
	if err != nil {
		return nil, err
	}
	out := map[string]verdict{}
	var id string
	var v verdict
	_, err = pgx.ForEachRow(rows, []any{&id, &v.Reason, &v.By, &v.At}, func() error { out[id] = v; return nil })
	return out, err
}

func keys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// settle shows an incident that was no attack as one that is over.
func settle(r obj, state string, v verdict, ok bool) {
	if !ok || r[state] != "open" {
		return
	}
	r[state] = "resolved"
	if state == "state" && r["status"] != nil {
		r["status"], r["resolved_at"], r["resolved_by"], r["false_positive"] = "FALSE_POSITIVE", v.At, v.By, v
	}
}

// care is what people did about the incidents here, all of it: there are as
// many rows as incidents somebody took on.
func (a *API) care(c *web.Ctx) (who map[string]person, hand map[string]map[string]obj, err error) {
	who, hand = map[string]person{}, map[string]map[string]obj{}
	rows, err := c.DB.Pool.Query(c, c.SQL("SELECT incident_id, assigned_to, assigned_by, assigned_at FROM {incident_owner} WHERE tenant_id = $1"), store.Direct([]any{c.Tenant.ID})...)
	if err != nil {
		return
	}
	var id, m, note, by string
	var p person
	if _, err = pgx.ForEachRow(rows, []any{&id, &p.To, &p.By, &p.At}, func() error { who[id] = p; return nil }); err != nil {
		return
	}
	var at time.Time
	var needless bool
	if rows, err = c.DB.Pool.Query(c, c.SQL("SELECT incident_id, mitigation_id, note, done_by, done_at, not_required FROM {incident_by_hand} WHERE tenant_id = $1"), store.Direct([]any{c.Tenant.ID})...); err != nil {
		return
	}
	_, err = pgx.ForEachRow(rows, []any{&id, &m, &note, &by, &at, &needless}, func() error {
		if hand[id] == nil {
			hand[id] = map[string]obj{}
		}
		hand[id][m] = obj{"note": note, "by": by, "at": at, "not_required": needless}
		return nil
	})
	return
}

func objects(raw json.RawMessage) ([]obj, error) {
	var out []obj
	return out, json.Unmarshal(raw, &out)
}

func str(v any) string { s, _ := v.(string); return s }

func (a *API) incidents(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, view := p.Page(), p.Text("search"), p.Enum("view", "open", "resolved", "minor")
	prio, plats, whose := p.CSVOf("priority", "P1", "P2", "P3", "P4"), p.CSV("platform"), p.Enum("assigned", "", "me", "nobody", "somebody")
	if err := p.Err(); err != nil {
		return nil, err
	}
	sc, err := a.scope(c, nil)
	if err != nil {
		return nil, err
	}
	seen, err := a.chosen(c, sc)
	if err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	if !c.Tenant.Schema.Incidents("incident") {
		return obj{"available": false, "pagination": pg.Info(0, false), "data": []any{}, "counts": obj{}}, nil
	}
	who, hand, err := a.care(c)
	if err != nil {
		return nil, err
	}
	wrong, err := a.falsePositives(c)
	if err != nil {
		return nil, err
	}
	taken, mine := []string{}, []string{}
	for id, x := range who {
		taken = append(taken, id)
		if x.To == c.User.Email {
			mine = append(mine, id)
		}
	}
	done := []string{}
	for id, x := range hand {
		for m := range x {
			done = append(done, id+"\n"+m)
		}
	}
	args := &store.Args{}
	base, all, me, by := ours(c, args, "i.tenant_id")+touches(args, seen), args.Add(taken), args.Add(mine), args.Add(done)
	none := args.Add(keys(wrong))
	isOpen, isOver, isMinor := incidentView("open", none), incidentView("resolved", none), incidentView("minor", none)
	counts := a.sumSoon(t, `SELECT count(*) FILTER (WHERE `+isOpen+`) AS open, count(*) FILTER (WHERE `+isOpen+` AND i.priority = 'P1') AS urgent, count(*) FILTER (WHERE `+isOpen+` AND NOT i.id = ANY(`+all+`)) AS nobody, count(*) FILTER (WHERE `+isOpen+` AND i.id = ANY(`+me+`)) AS mine,
		count(*) FILTER (WHERE `+isOver+`) AS resolved, count(*) FILTER (WHERE `+isOver+` AND i.resolved_at > now() - interval '30 days') AS resolved_month, count(*) FILTER (WHERE `+isMinor+`) AS minor,
		round(extract(epoch FROM percentile_cont(0.5) WITHIN GROUP (ORDER BY i.resolved_at - i.first_at) FILTER (WHERE `+isOver+`))) AS median_seconds,
		(SELECT count(*) FROM {incident_action} m JOIN {incident} i ON i.id = m.incident_id WHERE `+base+` AND `+isOpen+` AND m.status <> 'EXECUTED' AND NOT m.incident_id || E'\n' || m.id = ANY(`+by+`)) AS steps_open FROM {incident} i WHERE `+base, args)
	args, none = &store.Args{}, ""
	if view != "minor" { // a parameter nobody uses is an error
		none = args.Add(keys(wrong))
	}
	w := ours(c, args, "i.tenant_id") + " AND " + incidentView(view, none) + anyOf(args, "i.priority", prio) + touches(args, seen) + touches(args, plats)
	if q != "" {
		x := args.Add(like(q))
		w += " AND (i.id ILIKE " + x + " OR i.title ILIKE " + x + " OR i.id IN (SELECT a.incident_id FROM {incident_alert} a WHERE a.actor ILIKE " + x + " OR a.mail ILIKE " + x + " OR a.entities::text ILIKE " + x + "))"
	}
	switch whose {
	case "me":
		w += " AND i.id = ANY(" + args.Add(mine) + ")"
	case "somebody":
		w += " AND i.id = ANY(" + args.Add(taken) + ")"
	case "nobody":
		w += " AND NOT i.id = ANY(" + args.Add(taken) + ")"
	}
	from, order := "{incident} i", "i.priority, i.last_at DESC NULLS LAST, i.id"
	if view == "resolved" {
		ids, times := keys(wrong), []time.Time{}
		for _, id := range ids {
			times = append(times, wrong[id].At)
		}
		from = "{incident} i LEFT JOIN unnest(" + args.Add(ids) + "::text[], " + args.Add(times) + "::timestamptz[]) AS wrong(id, at) ON wrong.id = i.id"
		order = "coalesce(i.resolved_at, wrong.at) DESC NULLS LAST, i.last_at DESC NULLS LAST, i.id"
	}
	out, err := list(t, pg, "i.id", incidentCols+incidentMore, from+" WHERE "+w, order, args)
	if err != nil {
		return nil, err
	}
	page := out.(obj)
	rows, err := objects(page["data"].(json.RawMessage))
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		id := str(r["id"])
		if x, ok := who[id]; ok {
			r["assigned"] = x
		}
		v, ok := wrong[id]
		settle(r, "state", v, ok)
		r["stages"] = stagesOf(r["steps"])
		delete(r, "steps")
		all, done := 0, 0
		for _, m := range r["actions"].([]any) {
			all++
			if m := m.(obj); m["status"] == "EXECUTED" || hand[id][str(m["id"])] != nil {
				done++
			}
		}
		r["actions"] = obj{"all": all, "done": done}
	}
	page["data"], page["available"] = rows, true
	return with(page, nil, "counts", counts)
}

// incident is everything about one: the story in the order it happened, what
// is done about it, and what is known here about the accounts in it.
func (a *API) incident(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	id, args := c.R.PathValue("id"), &store.Args{}
	raw, err := t.One("SELECT "+incidentCols+", i.due_at FROM {incident} i WHERE "+ours(c, args, "i.tenant_id")+" AND i.id = "+args.Add(id), args.List...)
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, web.Missing("INCIDENT_NOT_FOUND", "This incident does not exist any more")
	}
	out := obj{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	if out["state"] == "merged" && str(out["merged_into"]) != "" {
		return obj{"id": id, "state": "merged", "merged_into": out["merged_into"]}, nil
	}
	var lock sync.Mutex
	parts, wrong := map[string]json.RawMessage{}, map[string]verdict{}
	who, hand := map[string]person{}, map[string]map[string]obj{}
	get := func(x *web.Ctx, key, sql string, args ...any) func() error {
		return func() error {
			v, err := x.List(sql, args...)
			lock.Lock()
			parts[key] = v
			lock.Unlock()
			return err
		}
	}
	mine := &store.Args{}
	ofUs := ours(c, mine, "f.tenant_id")
	jobs := []func() error{
		get(t, "alerts", "SELECT a.* FROM {incident_alert} a WHERE a.incident_id = $1 ORDER BY a.first_at NULLS LAST, a.id LIMIT 500", id),
		get(t, "actions", "SELECT m.* FROM {incident_action} m WHERE m.incident_id = $1 ORDER BY m.status = 'EXECUTED', m.automatic, m.id", id),
		get(t, "events", "SELECT e.* FROM {incident_event} e WHERE e.incident_id = $1 ORDER BY e.at DESC NULLS LAST LIMIT 300", id),
		get(t, "hops", "SELECT h.* FROM {incident_hop} h WHERE h.incident_id = $1 AND h.source IS NOT NULL AND h.target IS NOT NULL ORDER BY h.at NULLS LAST, h.id LIMIT 200", id),
		get(t, "related", "SELECT i.id, i.title, i.priority, i.state, x.reason FROM (SELECT CASE WHEN r.a = $1 THEN r.b ELSE r.a END AS id, max(r.reason) AS reason FROM {incident_relation} r WHERE r.a = $1 OR r.b = $1 GROUP BY 1) x JOIN {incident} i ON i.id = x.id WHERE i.state <> 'merged' ORDER BY i.priority, i.id LIMIT 20", id),
		get(t, "triggered", "SELECT f.id, f.rule_name, f.subject, f.severity, f.status, f.platform, f.times FROM {triggered} f WHERE "+ofUs+" AND f.evidence->'incident_ids' ? "+mine.Add(id)+" ORDER BY f.last_at DESC LIMIT 60", mine.List...),
		get(c, "notes", "SELECT n.id, n.body, n.author, n.created_at AS at FROM {incident_note} n WHERE n.tenant_id = $1 AND n.incident_id = $2 ORDER BY n.created_at DESC LIMIT 200", c.Tenant.ID, id),
		get(c, "guide", "SELECT g.step, g.done_by AS by, g.done_at AS at FROM {incident_guide} g WHERE g.tenant_id = $1 AND g.incident_id = $2 ORDER BY g.done_at", c.Tenant.ID, id),
		func() (err error) { who, hand, err = a.care(c); return },
		func() (err error) { wrong, err = a.falsePositives(c); return },
	}
	if err := web.Together(jobs...); err != nil {
		return nil, err
	}
	for k, v := range parts {
		out[k] = v
	}
	v, ok := wrong[id]
	settle(out, "state", v, ok)
	near, err := objects(parts["related"])
	if err != nil {
		return nil, err
	}
	for _, r := range near {
		v, ok := wrong[str(r["id"])]
		settle(r, "state", v, ok)
	}
	out["related"] = near
	alerts, err := objects(parts["alerts"])
	if err != nil {
		return nil, err
	}
	accounts, steps := map[string]*account{}, []any{}
	hops, err := objects(parts["hops"])
	if err != nil {
		return nil, err
	}
	told := len(hops) > 0
	for _, x := range alerts {
		x["stage"] = stage(str(x["tactic"]), str(x["mitre_id"]))
		e := entitiesOf(x["entities"])
		x["entities"] = e
		steps = append(steps, x)
		if name := str(x["actor"]); name != "" {
			k := strings.ToLower(name)
			if accounts[k] == nil {
				accounts[k] = &account{Name: name, Platform: str(x["platform"])}
			}
			y := accounts[k]
			y.Alerts++
			y.Mail = cmp.Or(y.Mail, str(x["mail"]))
			if e.IP == name {
				y.Kind = "ip"
			}
		}
		// Without a list of steps between machines, the rules tell them.
		if !told && e.From != "" && e.To != "" && e.From != e.To {
			hops = append(hops, obj{"id": x["id"], "source": e.From, "target": e.To, "actor": x["actor"], "method": x["technique"], "at": x["first_at"]})
		}
	}
	out["alerts"], out["hops"], out["stages"] = steps, hops, stagesOf(steps)
	people := make([]*account, 0, len(accounts))
	for _, x := range accounts {
		people = append(people, x)
	}
	sort.Slice(people, func(i, j int) bool {
		return people[i].Alerts > people[j].Alerts || people[i].Alerts == people[j].Alerts && people[i].Name < people[j].Name
	})
	if err := a.recognise(c, people); err != nil {
		return nil, err
	}
	out["accounts"] = people
	acts, err := objects(parts["actions"])
	if err != nil {
		return nil, err
	}
	left := 0
	for _, m := range acts {
		if h := hand[id][str(m["id"])]; h != nil {
			m["by_hand"] = h
		} else if m["status"] != "EXECUTED" {
			left++
		}
	}
	out["actions"], out["left"] = acts, left
	uses, err := a.uses(c, alerts)
	if err != nil {
		return nil, err
	}
	out["story"], out["next"] = story(alerts, acts, uses)
	if x, ok := who[id]; ok {
		out["assigned"] = x
	}
	return out, nil
}

type account struct {
	Name     string `json:"name"`
	Mail     string `json:"mail,omitempty"`
	Platform string `json:"platform"`
	Kind     string `json:"kind,omitempty"`
	Native   string `json:"-"`
	Alerts   int    `json:"alerts"`
	Record   *known `json:"record,omitempty"`
}

type known struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Platform   string  `json:"platform"`
	Type       string  `json:"type"`
	Class      string  `json:"identity_class"`
	Privileged bool    `json:"is_privileged"`
	Team       *string `json:"owner_team"`
	Sure       bool    `json:"sure"` // by its own id or its name on the same platform; otherwise by the address of the person
}

// recognise finds the accounts of an incident among the identities that are
// known here. Two that fit equally well are none.
func (a *API) recognise(c *web.Ctx, accounts []*account) error {
	var names []string
	for _, x := range accounts {
		for _, n := range []string{x.Name, x.Mail, x.Native, spoken(x.Mail)} {
			if n != "" {
				names = append(names, strings.ToLower(n))
			}
		}
	}
	if len(names) == 0 {
		return nil
	}
	rows, err := c.DB.Pool.Query(c, c.SQL(`SELECT p.id, p.display_name, p.platform, p.principal_type, p.identity_class, p.is_privileged, p.owner_team, lower(p.native_id), lower(p.display_name) FROM {principal} p
		WHERE p.tenant_id = $1 AND p.deleted_at IS NULL AND (lower(p.native_id) = ANY($2) OR lower(p.display_name) = ANY($2)) ORDER BY p.id LIMIT 2000`), store.Direct([]any{c.Tenant.ID, names})...)
	if err != nil {
		return err
	}
	type cand struct {
		known
		native, name string
	}
	all, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (x cand, err error) {
		err = r.Scan(&x.ID, &x.Name, &x.Platform, &x.Type, &x.Class, &x.Privileged, &x.Team, &x.native, &x.name)
		return
	})
	if err != nil {
		return err
	}
	for _, x := range accounts {
		var same, other []cand
		for _, y := range all {
			is := func(s string) bool { s = strings.ToLower(s); return s != "" && (s == y.native || s == y.name) }
			switch {
			case y.Platform == x.Platform && (is(x.Native) || is(x.Name) || is(x.Mail)):
				same = append(same, y)
			case y.Class == "human" && x.Mail != "" && (is(x.Mail) || is(spoken(x.Mail))):
				other = append(other, y)
			}
		}
		if len(same) == 1 {
			k := same[0].known
			k.Sure = true
			x.Record = &k
		} else if len(same) == 0 && len(other) > 0 && !slices.ContainsFunc(other, func(y cand) bool { return y.name != other[0].name }) {
			slices.SortFunc(other, func(i, j cand) int { return cmp.Or(cmp.Compare(j.weight(), i.weight()), cmp.Compare(i.ID, j.ID)) })
			k := other[0].known
			x.Record = &k
		}
	}
	return nil
}

func (k known) weight() int {
	n := 0
	if k.Privileged {
		n = 2
	}
	if k.Platform == "entra" { // what an Active Directory is usually joined to
		n++
	}
	return n
}

// spoken is the name in an address: jonas.weber@aster.example is Jonas Weber.
func spoken(mail string) string {
	name, _, ok := strings.Cut(mail, "@")
	if !ok || !strings.ContainsAny(name, "._") {
		return ""
	}
	return strings.NewReplacer(".", " ", "_", " ").Replace(name)
}

func (a *API) actOnIncidents(c *web.Ctx) (any, error) {
	in, err := readAct(c)
	if err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	rows, err := t.DB.Pool.Query(c, t.SQL("SELECT i.id, i.title, i.state FROM {incident} i WHERE i.id = ANY($1) AND i.tenant_id IN ($2, '')"), store.Direct([]any{in.IDs, cmp.Or(c.Tenant.Settings.IncidentTenant, c.Tenant.ID)})...)
	if err != nil {
		return nil, err
	}
	type one struct{ ID, Title, State string }
	found, err := pgx.CollectRows(rows, pgx.RowToStructByPos[one])
	if err != nil {
		return nil, err
	}
	if len(found) == 0 {
		return nil, web.Missing("INCIDENT_NOT_FOUND", "This incident does not exist any more")
	}
	wrong, err := a.falsePositives(c)
	if err != nil {
		return nil, err
	}
	each := func(f func(pgx.Tx, one) error) error {
		return c.DB.Tx(c, func(tx pgx.Tx) error {
			for _, x := range found {
				if err := f(tx, x); err != nil {
					return err
				}
				if err := audit.Write(c, tx, c.DB.Registry, audit.By(c, "incident."+in.Action, "incident", x.ID, x.Title, obj{"note": in.Note, "assigned_to": in.AssignedTo})); err != nil {
					return err
				}
			}
			return nil
		})
	}
	switch in.Action {
	case "assign":
		if in.AssignedTo != "" {
			if err := a.isPerson(c, in.AssignedTo); err != nil {
				return nil, err
			}
		}
		err = each(func(tx pgx.Tx, x one) error {
			if in.AssignedTo == "" {
				_, err := tx.Exec(c, c.SQL("DELETE FROM {incident_owner} WHERE tenant_id = $1 AND incident_id = $2"), c.Tenant.ID, x.ID)
				return err
			}
			_, err := tx.Exec(c, c.SQL("INSERT INTO {incident_owner} (tenant_id, incident_id, assigned_to, assigned_by) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, incident_id) DO UPDATE SET assigned_to = excluded.assigned_to, assigned_by = excluded.assigned_by, assigned_at = now()"), c.Tenant.ID, x.ID, in.AssignedTo, c.User.Email)
			return err
		})
	case "note":
		if in.Note == "" {
			return nil, web.Bad("The note is empty")
		}
		err = each(func(tx pgx.Tx, x one) error {
			_, err := tx.Exec(c, c.SQL("INSERT INTO {incident_note} (id, tenant_id, incident_id, body, author) VALUES ($1,$2,$3,$4,$5)"), ids.New("ntc"), c.Tenant.ID, x.ID, in.Note, c.User.Email)
			return err
		})
	case "false_positive":
		if in.Note == "" {
			return nil, web.Bad("Write down why this was no attack")
		}
		if slices.ContainsFunc(found, func(x one) bool { return x.State != "open" || wrong[x.ID].By != "" }) {
			return nil, web.Refuse(409, "INCIDENT_CLOSED", "This incident is resolved already")
		}
		err = each(func(tx pgx.Tx, x one) error {
			_, err := tx.Exec(c, c.SQL("INSERT INTO {incident_false_positive} (tenant_id, incident_id, reason, decided_by) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING"), c.Tenant.ID, x.ID, in.Note, c.User.Email)
			return err
		})
	case "reopen":
		if slices.ContainsFunc(found, func(x one) bool { return wrong[x.ID].By == "" }) {
			return nil, web.Refuse(409, "NOT_FALSE_POSITIVE", "Only an incident that was called a false positive can be opened again")
		}
		err = each(func(tx pgx.Tx, x one) error {
			_, err := tx.Exec(c, c.SQL("DELETE FROM {incident_false_positive} WHERE tenant_id = $1 AND incident_id = $2"), c.Tenant.ID, x.ID)
			return err
		})
	case "resolve":
		if len(found) != 1 {
			return nil, web.Bad("Resolve one incident at a time")
		}
		if found[0].State != "open" || wrong[found[0].ID].By != "" {
			return nil, web.Refuse(409, "INCIDENT_CLOSED", "This incident is resolved already")
		}
		if err := a.allDone(c, t, found[0].ID); err != nil {
			return nil, err
		}
		err = each(func(tx pgx.Tx, x one) error { return resolve(c, t, x.ID) })
	default:
		return nil, web.Bad("action must be assign, note, resolve, false_positive or reopen")
	}
	if err == nil {
		a.memo.touched(c.Tenant.ID)
	}
	return obj{"changed": len(found)}, err
}

// allDone is the rule of the detection engine: an incident ends when nothing
// is left to do. What the engine could not do itself may be done by hand.
func (a *API) allDone(c, t *web.Ctx, id string) error {
	_, hand, err := a.care(c)
	if err != nil {
		return err
	}
	rows, err := t.DB.Pool.Query(c, t.SQL("SELECT m.id FROM {incident_action} m WHERE m.incident_id = $1 AND m.status <> 'EXECUTED'"), store.Direct([]any{id})...)
	if err != nil {
		return err
	}
	open, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	open = slices.DeleteFunc(open, func(m string) bool { return hand[id][m] != nil })
	if len(open) == 1 {
		return web.Refuse(409, "MITIGATIONS_OPEN", "One mitigation is still open. Carry it out first, or say that it was done by hand or is not required.")
	}
	if len(open) > 1 {
		return web.Refuse(409, "MITIGATIONS_OPEN", "%d mitigations are still open. Carry them out first, or say that they were done by hand or are not required.", len(open))
	}
	return nil
}

// resolve writes the three things the dashboard may write into an incident.
func resolve(c, t *web.Ctx, id string) error {
	table, has := t.Tenant.Schema.IncidentTable("incident", "incident_id", "id", "status", "resolved_at", "resolved_by", "updated_at")
	key := "incident_id"
	if has[key] == "" {
		key = "id"
	}
	if has["status"] == "" {
		return web.Refuse(409, "NOT_SUPPORTED", "Your detection engine keeps no status for incidents")
	}
	args := &store.Args{}
	set := "status = 'RESOLVED'"
	for _, col := range []string{"resolved_at", "updated_at"} {
		if has[col] != "" {
			set += ", " + col + " = " + moment(args, has[col])
		}
	}
	if has["resolved_by"] != "" {
		set += ", resolved_by = " + args.Add(c.User.Email)
	}
	tag, err := t.DB.Pool.Exec(c, "UPDATE "+table+" SET "+set+" WHERE "+key+"::text = "+args.Add(id)+" AND upper(status::text) NOT IN ('RESOLVED','CLOSED','MERGED')", args.List...)
	if err == nil && tag.RowsAffected() == 0 {
		return web.Refuse(409, "INCIDENT_CLOSED", "This incident is resolved already")
	}
	return err
}

// moment is now in the type a column has.
func moment(args *store.Args, typ string) string {
	switch {
	case typ == "timestamp with time zone":
		return "now()"
	case strings.HasPrefix(typ, "timestamp"):
		return "(now() AT TIME ZONE 'UTC')"
	}
	return args.Add(time.Now().UTC().Format(time.RFC3339))
}

// guideSteps are the steps of the guided investigation, see the page.
var guideSteps = []string{"confirm", "timeline", "source", "changes", "contain", "passwords", "findings"}

// tickGuide notes that a step of the guided investigation is done.
func (a *API) tickGuide(c *web.Ctx) (any, error) {
	var in struct {
		Done bool `json:"done"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	id, step := c.R.PathValue("id"), c.R.PathValue("step")
	if !slices.Contains(guideSteps, step) {
		return nil, web.Missing("STEP_NOT_FOUND", "This step does not exist")
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	var title string
	args := &store.Args{}
	err = t.DB.Pool.QueryRow(c, t.SQL("SELECT i.title FROM {incident} i WHERE "+ours(c, args, "i.tenant_id")+" AND i.state <> 'merged' AND i.id = "+args.Add(id)), store.Direct(args.List)...).Scan(&title)
	if err == pgx.ErrNoRows {
		return nil, web.Missing("INCIDENT_NOT_FOUND", "This incident does not exist any more")
	}
	if err != nil {
		return nil, err
	}
	action, sql, vals := "incident.step_done", "INSERT INTO {incident_guide} (tenant_id, incident_id, step, done_by) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", []any{c.Tenant.ID, id, step, c.User.Email}
	if !in.Done {
		action, sql, vals = "incident.step_undone", "DELETE FROM {incident_guide} WHERE tenant_id = $1 AND incident_id = $2 AND step = $3", vals[:3]
	}
	err = change(c, action, "incident", id, title, obj{"step": step}, func(tx pgx.Tx) error { _, err := tx.Exec(c, c.SQL(sql), vals...); return err })
	return obj{"done": in.Done}, err
}

// doneByHand notes that a person carried out what the engine could not, or
// that an administrator decided it is not needed here.
func (a *API) doneByHand(c *web.Ctx) (any, error) {
	var in struct {
		Done        bool   `json:"done"`
		NotRequired bool   `json:"not_required"`
		Note        string `json:"note"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	in.Note = strings.TrimSpace(in.Note)
	if in.Done && in.Note == "" || len(in.Note) > 2000 {
		return nil, web.Bad("Write down what was done, or why it is not required, in at most 2000 characters")
	}
	if in.NotRequired && !c.Can(authz.Waive) {
		return nil, web.Refuse(403, "FORBIDDEN", "Only an administrator can say that a step is not required")
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	id, m := c.R.PathValue("id"), c.R.PathValue("step")
	var name, status, state string
	args := &store.Args{}
	err = t.DB.Pool.QueryRow(c, t.SQL("SELECT m.name || coalesce(' ' || m.target, ''), m.status, i.state FROM {incident_action} m JOIN {incident} i ON i.id = m.incident_id WHERE "+ours(c, args, "i.tenant_id")+" AND i.id = "+args.Add(id)+" AND m.id = "+args.Add(m)), store.Direct(args.List)...).Scan(&name, &status, &state)
	if err == pgx.ErrNoRows {
		return nil, web.Missing("MITIGATION_NOT_FOUND", "This step does not exist any more")
	}
	if err != nil {
		return nil, err
	}
	wrong, err := a.falsePositives(c)
	if err != nil {
		return nil, err
	}
	if _, over := wrong[id]; status == "EXECUTED" || state != "open" || over {
		return nil, web.Refuse(409, "MITIGATION_DONE", "This step is done already")
	}
	action, sql, vals := "incident.done_by_hand", "INSERT INTO {incident_by_hand} (tenant_id, incident_id, mitigation_id, note, done_by, not_required) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (tenant_id, incident_id, mitigation_id) DO UPDATE SET note = excluded.note, done_by = excluded.done_by, done_at = now(), not_required = excluded.not_required", []any{c.Tenant.ID, id, m, in.Note, c.User.Email, in.NotRequired}
	if in.NotRequired {
		action = "incident.not_required"
	}
	if !in.Done {
		action, sql, vals = "incident.not_done", "DELETE FROM {incident_by_hand} WHERE tenant_id = $1 AND incident_id = $2 AND mitigation_id = $3", vals[:3]
	}
	err = change(c, action, "incident", id, name, obj{"note": in.Note}, func(tx pgx.Tx) error { _, err := tx.Exec(c, c.SQL(sql), vals...); return err })
	a.memo.touched(c.Tenant.ID)
	return obj{"done": in.Done}, err
}

// affected lists the accounts that rules fired on, over all open incidents.
func (a *API) affected(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, plats, view := p.Page(), p.Text("search"), p.CSV("platform"), p.Enum("view", "open", "all")
	if err := p.Err(); err != nil {
		return nil, err
	}
	sc, err := a.scope(c, nil)
	if err != nil {
		return nil, err
	}
	seen, err := a.chosen(c, sc)
	if err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := ours(c, args, "i.tenant_id") + " AND a.actor IS NOT NULL AND NOT a.step AND i.state <> 'merged' AND i.critical IS DISTINCT FROM 0" + search(args, q, "a.actor", "a.mail") + anyOf(args, "a.platform", seen) + anyOf(args, "a.platform", plats)
	if view == "open" {
		wrong, err := a.falsePositives(c)
		if err != nil {
			return nil, err
		}
		w += " AND i.state = 'open' AND NOT i.id = ANY(" + args.Add(keys(wrong)) + "::text[])"
	}
	from := `(SELECT min(a.actor) AS name, a.platform, min(a.mail) AS mail, count(DISTINCT i.id) AS incidents, min(i.priority) AS priority, count(*) AS alerts, count(*) FILTER (WHERE a.severity = 'critical') AS critical, max(a.last_at) AS last_at, (array_agg(i.id ORDER BY i.priority, i.last_at DESC))[1] AS incident_id, (array_agg(i.title ORDER BY i.priority, i.last_at DESC))[1] AS incident_title,
			array_agg(DISTINCT i.id) AS ids, (array_agg(a.rule_name ORDER BY a.last_at DESC))[1] AS last_rule, bool_or(a.actor ~ '^[0-9.]+$') AS is_address FROM {incident_alert} a JOIN {incident} i ON i.id = a.incident_id WHERE ` + w + ` GROUP BY lower(a.actor), a.platform) x WHERE true`
	out, err := list(t, pg, "", `x.*, (SELECT count(*) FROM {incident_action} m WHERE m.incident_id = ANY(x.ids) AND lower(m.target) IN (lower(x.name), split_part(x.mail, '@', 1)) AND m.status <> 'EXECUTED') AS steps_open`, from, "x.priority, x.critical DESC, x.last_at DESC, x.name", args)
	if err != nil {
		return nil, err
	}
	page := out.(obj)
	rows, err := objects(page["data"].(json.RawMessage))
	if err != nil {
		return nil, err
	}
	who := make([]*account, len(rows))
	for i, r := range rows {
		who[i] = &account{Name: str(r["name"]), Mail: str(r["mail"]), Platform: str(r["platform"])}
	}
	if err := a.recognise(c, who); err != nil {
		return nil, err
	}
	for i, r := range rows {
		r["record"] = who[i].Record
	}
	page["data"] = rows
	return page, nil
}

// criticalActivity is every rule that fired with the highest severity.
func (a *API) criticalActivity(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, plats, days, stages := p.Page(), p.Text("search"), p.CSV("platform"), p.Int("days", 30, 365), p.CSV("stage")
	if err := p.Err(); err != nil {
		return nil, err
	}
	sc, err := a.scope(c, nil)
	if err != nil {
		return nil, err
	}
	seen, err := a.chosen(c, sc)
	if err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	w := ours(c, args, "a.tenant_id") + " AND a.severity = 'critical' AND NOT a.step AND a.last_at > now() - make_interval(days => " + args.Add(days) + "::int)" + anyOf(args, "a.platform", seen) + anyOf(args, "a.platform", plats) + search(args, q, "a.actor", "a.mail", "a.rule_name", "a.technique", "a.mitre_id", "a.entities::text")
	if len(stages) > 0 {
		w += " AND split_part(a.mitre_id, '.', 1) = ANY(" + args.Add(techniquesOf(stages)) + ")"
	}
	out, err := list(t, pg, "a.id", "a.id, a.rule_name, a.severity, a.tactic, a.technique, a.mitre_id, a.actor, a.mail, a.platform, a.entities, a.times, a.first_at, a.last_at, a.detail, a.command, a.incident_id, i.title AS incident_title, i.priority AS incident_priority, i.state AS incident_state", "{incident_alert} a LEFT JOIN {incident} i ON i.id = a.incident_id WHERE "+w, "a.last_at DESC NULLS LAST, a.id", args)
	if err != nil {
		return nil, err
	}
	page := out.(obj)
	rows, err := objects(page["data"].(json.RawMessage))
	wrong, wrongErr := a.falsePositives(c)
	if err == nil {
		err = wrongErr
	}
	for _, r := range rows {
		v, ok := wrong[str(r["incident_id"])]
		settle(r, "incident_state", v, ok)
		r["stage"], r["entities"] = stage(str(r["tactic"]), str(r["mitre_id"])), entitiesOf(r["entities"])
	}
	page["data"] = rows
	return page, err
}

const triggeredCols = "f.id, f.platform, f.rule_id, f.rule_name, f.category, f.subject, f.subject_type, f.identity_class, f.severity, f.status, f.first_at, f.last_at, f.resolved_at, f.times, f.affected_count, f.assigned_to, f.until, CASE jsonb_typeof(f.evidence->'incident_ids') WHEN 'array' THEN f.evidence->'incident_ids' ELSE '[]' END AS incident_ids"

func (a *API) triggered(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, plats, sev := p.Page(), p.Text("search"), p.CSV("platform"), p.CSVOf("severity", "critical", "high", "medium", "low")
	status, class, days := p.Enum("status", "open", "resolved", "accepted", "paused", "all"), p.CSVOf("identity_class", "HI", "NHI"), p.Int("days", 0, 365)
	incident := p.Enum("incident", "", "with", "without")
	if err := p.Err(); err != nil {
		return nil, err
	}
	sc, err := a.scope(c, nil)
	if err != nil {
		return nil, err
	}
	seen, err := a.chosen(c, sc)
	if err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	base := ours(c, args, "f.tenant_id") + anyOf(args, "f.platform", seen)
	counts := a.sumSoon(t, `SELECT count(*) FILTER (WHERE f.status = 'open') AS open, count(*) FILTER (WHERE f.status = 'open' AND f.severity = 'critical') AS critical, count(*) FILTER (WHERE f.status = 'open' AND coalesce(jsonb_array_length(CASE jsonb_typeof(f.evidence->'incident_ids') WHEN 'array' THEN f.evidence->'incident_ids' END), 0) = 0) AS alone,
		count(*) FILTER (WHERE f.status = 'resolved') AS resolved, count(*) FILTER (WHERE f.status = 'accepted') AS accepted, count(*) FILTER (WHERE f.status = 'paused') AS paused FROM {triggered} f WHERE `+base, args)
	w := base + anyOf(args, "f.platform", plats) + anyOf(args, "f.severity", sev) + anyOf(args, "f.identity_class", class) + search(args, q, "f.rule_name", "f.rule_id", "f.subject", "f.category", "f.evidence::text")
	if status != "all" {
		w += " AND f.status = " + args.Add(status)
	}
	if days > 0 {
		w += " AND f.last_at > now() - make_interval(days => " + args.Add(days) + "::int)"
	}
	if incident != "" {
		w += " AND " + map[string]string{"with": "", "without": "NOT "}[incident] + "coalesce(jsonb_array_length(CASE jsonb_typeof(f.evidence->'incident_ids') WHEN 'array' THEN f.evidence->'incident_ids' END), 0) > 0"
	}
	out, err := list(t, pg, "f.id", triggeredCols, "{triggered} f WHERE "+w, "array_position(ARRAY['critical','high','medium','low'], f.severity), f.last_at DESC NULLS LAST, f.id", args)
	out, err = with(out, err, "counts", counts)
	if m, ok := out.(obj); ok && err == nil {
		m["own_list"] = c.Tenant.Schema.Incidents("triggered")
	}
	return out, err
}

func (a *API) oneTriggered(c *web.Ctx) (any, error) {
	if err := noParams(c); err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	raw, err := t.One("SELECT "+triggeredCols+", f.description, f.risk, f.fix, f.scope, f.native_id, f.evidence, f.affected, f.notes, f.accepted_reason, (SELECT coalesce(json_agg(json_build_object('id', i.id, 'title', i.title, 'priority', i.priority, 'state', i.state)), '[]') FROM {incident} i WHERE f.evidence->'incident_ids' ? i.id) AS incidents FROM {triggered} f WHERE "+ours(c, args, "f.tenant_id")+" AND f.id = "+args.Add(c.R.PathValue("id")), args.List...)
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, web.Missing("FINDING_NOT_FOUND", "This entry does not exist any more")
	}
	out := obj{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	who := &account{Name: str(out["subject"]), Platform: str(out["platform"]), Native: str(out["native_id"])}
	if err := a.recognise(c, []*account{who}); err != nil {
		return nil, err
	}
	wrong, err := a.falsePositives(c)
	if err != nil {
		return nil, err
	}
	in, _ := out["incidents"].([]any)
	for _, x := range in {
		if r, ok := x.(obj); ok {
			v, ok := wrong[str(r["id"])]
			settle(r, "state", v, ok)
		}
	}
	out["record"], out["can_change"] = who.Record, c.Tenant.Schema.Incidents("triggered")
	if ev, ok := out["evidence"].(obj); ok {
		out["entities"] = entitiesOf(ev["entities"])
		out["stage"] = stage("", str(ev["mitre_id"]))
	}
	return out, nil
}

// actOnTriggered fills in the columns of a finding that the engine leaves to
// people: closed, accepted, put off, who looks at it, and notes.
func (a *API) actOnTriggered(c *web.Ctx) (any, error) {
	in, err := readAct(c)
	if err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	table, has := c.Tenant.Schema.IncidentTable("triggered", "tenant_id", "status", "resolved_at", "accepted_reason", "suppressed_until", "assigned_to", "notes", "updated_at")
	if has["status"] == "" || has["tenant_id"] == "" {
		return nil, web.Refuse(409, "NOT_SUPPORTED", "Your detection engine does not keep this list yet, so nothing can be written to it")
	}
	args := &store.Args{}
	var set []string
	put := func(col, v string) {
		if has[col] != "" {
			set = append(set, col+" = "+v)
		}
	}
	switch in.Action {
	case "close":
		put("status", "'RESOLVED'")
		put("resolved_at", moment(args, has["resolved_at"]))
	case "reopen":
		put("status", "'OPEN'")
		put("resolved_at", "NULL")
		put("suppressed_until", "NULL")
		put("accepted_reason", "NULL")
	case "accept":
		if in.Note == "" {
			return nil, web.Bad("Write down why this is accepted")
		}
		put("status", "'ACCEPTED'")
		put("accepted_reason", args.Add(in.Note))
	case "pause":
		if in.Until == nil || in.Until.Before(time.Now()) || in.Until.After(time.Now().AddDate(1, 0, 1)) {
			return nil, web.Bad("Choose a day within the next year")
		}
		put("status", "'SUPPRESSED'")
		put("suppressed_until", args.Add(*in.Until)+"::timestamptz")
	case "assign":
		if in.AssignedTo == "" {
			put("assigned_to", "NULL")
			break
		}
		if err := a.isPerson(c, in.AssignedTo); err != nil {
			return nil, err
		}
		put("assigned_to", args.Add(in.AssignedTo))
	case "note":
		if in.Note == "" {
			return nil, web.Bad("The note is empty")
		}
		if typ := has["notes"]; typ != "text" && !strings.HasPrefix(typ, "character") {
			return nil, web.Refuse(409, "NOT_SUPPORTED", "Your detection engine keeps notes in a form this service does not know")
		}
		line := args.Add(fmt.Sprintf("%s, %s: %s", time.Now().UTC().Format("2 Jan 2006 15:04"), c.User.Email, in.Note))
		put("notes", "concat_ws(E'\\n', nullif(notes, ''), "+line+"::text)")
	default:
		return nil, web.Bad("action must be close, reopen, accept, pause, assign or note")
	}
	if len(set) == 0 {
		return nil, web.Refuse(409, "NOT_SUPPORTED", "Your detection engine has no place for this yet")
	}
	if has["updated_at"] != "" {
		set = append(set, "updated_at = "+moment(args, has["updated_at"]))
	}
	n := 0
	err = c.DB.Tx(c, func(tx pgx.Tx) error {
		rows, err := t.DB.Pool.Query(c, "UPDATE "+table+" f SET "+strings.Join(set, ", ")+" WHERE f.finding_id::text = ANY("+args.Add(in.IDs)+") AND f.tenant_id::text = "+args.Add(cmp.Or(c.Tenant.Settings.IncidentTenant, c.Tenant.ID))+" RETURNING f.finding_id::text, concat_ws(' ', f.rule_name, f.subject_name)", args.List...)
		if err != nil {
			return err
		}
		type one struct{ ID, Name string }
		done, err := pgx.CollectRows(rows, pgx.RowToStructByPos[one])
		if err != nil {
			return err
		}
		n = len(done)
		for _, x := range done {
			if err := audit.Write(c, tx, c.DB.Registry, audit.By(c, "triggered."+in.Action, "triggered_rule", x.ID, x.Name, obj{"note": in.Note, "assigned_to": in.AssignedTo, "until": in.Until})); err != nil {
				return err
			}
		}
		return nil
	})
	a.memo.touched(c.Tenant.ID)
	return obj{"changed": n}, err
}

// openIncidents is the number in the menu. The detection may live in another
// database: if that cannot be reached, only this number is missing and not
// the whole home page.
func (a *API) openIncidents(c *web.Ctx, s scope) (any, error) {
	seen, err := a.chosen(c, s)
	if err != nil {
		return nil, err
	}
	t, err := a.threats(c)
	if err != nil {
		slog.Warn("incidents could not be counted", "err", err)
		return 0, nil
	}
	wrong, err := a.falsePositives(c)
	if err != nil {
		return nil, err
	}
	args, n := &store.Args{}, 0
	if err := t.DB.Pool.QueryRow(c, t.SQL("SELECT count(*) FROM {incident} i WHERE "+ours(c, args, "i.tenant_id")+" AND "+incidentView("open", args.Add(keys(wrong)))+touches(args, seen)), store.Direct(args.List)...).Scan(&n); err != nil {
		slog.Warn("incidents could not be counted", "err", err)
	}
	return n, nil
}
