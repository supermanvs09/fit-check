package api

import (
	"cmp"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// The dangerous paths: how somebody who should not gets in, whose identity
// that opens, and the worst it reaches from there. Nothing here is a guess.
// The way in is an open finding or an open incident, each step between is a
// link the platform told us, and the end is a right the identity really has.

type pathStep struct {
	ID       string `json:"id"`   // what can be opened, empty for somebody outside and for "everything"
	Kind     string `json:"kind"` // outside, incident, credential, identity, resource, all
	Name     string `json:"name"`
	Line     string `json:"line"`
	Type     string `json:"native_type"`
	Platform string `json:"platform"`
	How      string `json:"how"` // how the step before gets here
}

type path struct {
	ID       string     `json:"id"`
	Weight   int        `json:"-"`
	Why      string     `json:"why"`
	Severity string     `json:"severity"`
	Since    any        `json:"since"`
	Finding  string     `json:"finding_id"`
	Incident string     `json:"incident_id"`
	Fix      string     `json:"fix"`
	Planned  bool       `json:"planned"`
	Steps    []pathStep `json:"steps"`
}

// waysIn is how easy it is to start there, by kind of finding.
var waysIn = map[string]int{"leaked": 50, "public_sensitive": 55, "unknown_outside": 45, "guest_user": 45, "wildcard_federation": 40, "no_auth": 40, "plaintext": 30, "no_external_id": 25, "person_no_mfa": 25, "default_account": 20, "any_tenant": 15}

// farAs is how much is lost, by what the identity can do. It is looked up among the findings, also the accepted ones: a right somebody accepted is still a right.
var farAs = map[string]int{"admin": 100, "escalate": 85, "pass_role": 80, "all_secrets": 75}

// usedNow is for an identity somebody already works with.
const usedNow = 40

const pathsAtMost = 24

// actor is an identity on a path.
type actor struct {
	id, name, typ, platform, connection, connName, class string
	admin                                                bool
	can                                                  map[string]entry // kind of finding -> it
	best                                                 *pathStep
	bestWeight                                           int
}

type entry struct {
	ID, Rule, Subject, Name, Severity, Connection, Platform, Type, Owner string
	Evidence                                                             map[string]any
	Since                                                                any
	Planned                                                              bool
}

func rulesOf(kinds map[string]int) (out []string) {
	for _, r := range catalog.Rules {
		if _, ok := kinds[r.Kind]; ok {
			out = append(out, r.ID)
		}
	}
	return
}

func (a *API) paths(c *web.Ctx) (any, error) {
	p := c.Params()
	s, err := a.scope(c, p)
	if err != nil {
		return nil, err
	}
	if err := p.Err(); err != nil {
		return nil, err
	}
	return a.keep(c, []any{"paths", s.key()}, func(c *web.Ctx) (any, error) {
		list, err := a.findPaths(c, s)
		return obj{"data": list}, err
	})
}

func (a *API) findPaths(c *web.Ctx, s scope) ([]path, error) {
	var found []entry
	var taken map[string]obj // identity -> the open incident it took part in
	if err := web.Together(
		func() (err error) { found, err = a.entries(c, s, rulesOf(waysIn), "open"); return },
		func() (err error) { taken, err = a.inIncidents(c, s); return },
	); err != nil {
		return nil, err
	}
	// everybody a way in may lead to, two steps far
	links := map[string][][2]string{} // from -> (to, relation)
	var ids []string
	for _, f := range found {
		ids = append(ids, cmp.Or(f.Owner, f.Subject))
	}
	for id := range taken {
		ids = append(ids, id)
	}
	front := ids
	for range 2 {
		if len(front) == 0 {
			break
		}
		rows, err := c.DB.Pool.Query(c, c.SQL("SELECT l.from_id, l.to_id, l.relation FROM {ispm_subject_links} l WHERE l.tenant_id = $1 AND l.from_id = ANY($2) AND l.relation IN ('uses_role','can_assume') ORDER BY l.sessions DESC, l.to_id LIMIT 1000"), c.Tenant.ID, front)
		if err != nil {
			return nil, err
		}
		front = nil
		var from, to, rel string
		if _, err := pgx.ForEachRow(rows, []any{&from, &to, &rel}, func() error {
			links[from] = append(links[from], [2]string{to, rel})
			if !slices.Contains(ids, to) {
				ids, front = append(ids, to), append(front, to)
			}
			return nil
		}); err != nil {
			return nil, err
		}
	}
	who, err := a.actors(c, ids)
	if err != nil {
		return nil, err
	}
	out, told := []path{}, map[string]bool{}
	for _, f := range found {
		x, ok := pathFrom(f, who, links)
		if !ok {
			continue
		}
		for _, y := range x.Steps {
			if i := taken[y.ID]; i != nil && y.ID != "" && x.Incident == "" { // it is not only possible, it was used
				x.Incident, x.Weight = str(i["id"]), x.Weight+30
				told[x.Incident] = true
			}
		}
		out = append(out, x)
	}
	one := map[string]path{} // an incident shows the one of its identities that reaches the most
	for id, i := range taken {
		x := who[id]
		name := str(i["id"])
		if x == nil || told[name] {
			continue
		}
		steps, weight := x.reach(who, links)
		if steps == nil {
			continue
		}
		first := []pathStep{{Kind: "incident", ID: name, Name: "The attacker of " + name, Line: str(i["title"]), Platform: x.platform}, x.step("already used it")}
		if y := one[name]; y.Weight < weight+usedNow {
			one[name] = path{ID: name, Weight: weight + usedNow, Severity: "critical", Why: x.name + " took part in " + name + ", which is still open.", Since: i["last_at"], Incident: name, Steps: append(first, steps...)}
		}
	}
	for _, x := range one {
		out = append(out, x)
	}
	slices.SortFunc(out, func(x, y path) int {
		return cmp.Or(cmp.Compare(y.Weight, x.Weight), cmp.Compare(when(y.Since), when(x.Since)), cmp.Compare(x.ID, y.ID))
	})
	return out[:min(len(out), pathsAtMost)], nil
}

func when(v any) string {
	if t, ok := v.(time.Time); ok {
		return t.UTC().Format(time.RFC3339)
	}
	return str(v)
}

// entries reads findings of some rules. A finding about a credential also says whose it is.
func (a *API) entries(c *web.Ctx, s scope, rules []string, status string) ([]entry, error) {
	args := &store.Args{}
	w := "f.tenant_id = " + args.Add(c.Tenant.ID) + s.where(args, "f.platform", "f.connection_id") + " AND f.status = " + args.Add(status) + " AND f.rule_id = ANY(" + args.Add(rules) + ")"
	rows, err := c.DB.Pool.Query(c, c.SQL(`SELECT f.finding_id::text, f.rule_id, f.subject_id, f.subject_name, f.severity::text, coalesce(f.connection_id, ''), f.platform, coalesce(o.type, ''), coalesce(k.principal_id, ''), coalesce(f.evidence, '{}'), f.first_seen, f.finding_id IN `+inPlans+`
		FROM {ispm_nhi_findings} f LEFT JOIN {object_index} o ON o.id = f.subject_id LEFT JOIN {credential} k ON k.id = f.subject_id WHERE `+w+` ORDER BY f.risk_score DESC, f.finding_id LIMIT 400`), args.List...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (x entry, err error) {
		var ev json.RawMessage
		if err = r.Scan(&x.ID, &x.Rule, &x.Subject, &x.Name, &x.Severity, &x.Connection, &x.Platform, &x.Type, &x.Owner, &ev, &x.Since, &x.Planned); err == nil {
			_ = json.Unmarshal(ev, &x.Evidence)
		}
		return
	})
}

// inIncidents are the identities known here that took part in an incident that is still open.
func (a *API) inIncidents(c *web.Ctx, s scope) (map[string]obj, error) {
	t, err := a.threats(c)
	if err != nil {
		return nil, err
	}
	wrong, err := a.falsePositives(c)
	if err != nil {
		return nil, err
	}
	args := &store.Args{}
	raw, err := t.List(`SELECT DISTINCT ON (a.actor, a.platform, i.id) a.actor, a.mail, a.platform, i.id, i.title, i.last_at FROM {incident_alert} a JOIN {incident} i ON i.id = a.incident_id
		WHERE `+ours(c, args, "i.tenant_id")+` AND `+incidentView("open", args.Add(keys(wrong)))+` AND a.actor IS NOT NULL ORDER BY a.actor, a.platform, i.id LIMIT 500`, args.List...)
	if err != nil {
		return nil, err
	}
	list, err := objects(raw)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	people := make([]*account, len(list))
	for i, x := range list {
		people[i] = &account{Name: str(x["actor"]), Mail: str(x["mail"]), Platform: str(x["platform"])}
	}
	if err := a.recognise(c, people); err != nil {
		return nil, err
	}
	out := map[string]obj{}
	var ids []string
	for i, x := range people { // only the account itself, never one that is merely called the same
		if x.Record != nil && x.Record.Sure {
			out[x.Record.ID], ids = list[i], append(ids, x.Record.ID)
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	see := &store.Args{}
	rows, err := c.DB.Pool.Query(c, c.SQL("SELECT p.id FROM {principal} p WHERE p.tenant_id = "+see.Add(c.Tenant.ID)+" AND p.id = ANY("+see.Add(ids)+")"+s.where(see, "p.platform", "p.connection_id")), see.List...)
	if err != nil {
		return nil, err
	}
	allowed, err := pgx.CollectRows(rows, pgx.RowTo[string])
	for id := range out {
		if !slices.Contains(allowed, id) {
			delete(out, id)
		}
	}
	return out, err
}

// actors reads who these are, what they can do and the most sensitive thing they reach.
func (a *API) actors(c *web.Ctx, ids []string) (map[string]*actor, error) {
	out := map[string]*actor{}
	read := func(ids []string) error {
		rows, err := c.DB.Pool.Query(c, c.SQL(`SELECT p.id, p.display_name, p.principal_type, p.platform, p.connection_id, n.display_name, p.identity_class,
				coalesce(p.is_privileged, false) OR EXISTS (SELECT 1 FROM {ispm_subject_links} l WHERE l.tenant_id = p.tenant_id AND l.from_id = p.id AND l.relation = 'holds_role' AND l.attributes->>'admin' = 'true' AND l.attributes->>'eligible' IS DISTINCT FROM 'true'),
				r.id, r.name, r.type, r.sensitivity, r.writes, r.n
			FROM {principal} p JOIN {platform_connection} n ON n.id = p.connection_id
			LEFT JOIN LATERAL (SELECT o.id, o.display_name AS name, o.resource_type AS type, o.sensitivity::text, coalesce(l.attributes->>'writes' = 'true', false) AS writes, count(*) OVER (PARTITION BY o.sensitivity) AS n
				FROM {ispm_subject_links} l JOIN {resource} o ON o.id = l.to_id AND o.deleted_at IS NULL WHERE l.tenant_id = p.tenant_id AND l.from_id = p.id AND l.relation = 'can_reach' AND o.sensitivity IN ('restricted','confidential')
				ORDER BY o.sensitivity = 'restricted' DESC, writes DESC, o.display_name, o.id LIMIT 1) r ON true
			WHERE p.tenant_id = $1 AND p.id = ANY($2) AND p.deleted_at IS NULL AND p.is_enabled IS DISTINCT FROM false`), c.Tenant.ID, ids)
		if err != nil {
			return err
		}
		x := actor{}
		var rid, name, typ, sens *string
		var writes *bool
		var n *int
		_, err = pgx.ForEachRow(rows, []any{&x.id, &x.name, &x.typ, &x.platform, &x.connection, &x.connName, &x.class, &x.admin, &rid, &name, &typ, &sens, &writes, &n}, func() error {
			y := x
			y.can = map[string]entry{}
			if rid != nil {
				how, line := "can read", "Confidential"
				y.bestWeight = 40
				if *sens == "restricted" {
					line, y.bestWeight = "Restricted", 60
				}
				if *writes {
					how = "can read and change"
					y.bestWeight += 5
				}
				if *n > 1 {
					line += fmt.Sprintf(", and %d more like it", *n-1)
				}
				y.best = &pathStep{ID: *rid, Kind: "resource", Name: *name, Line: line, Type: *typ, Platform: x.platform, How: how}
			}
			out[y.id] = &y
			return nil
		})
		return err
	}
	if err := read(ids); err != nil {
		return nil, err
	}
	rows, err := c.DB.Pool.Query(c, c.SQL("SELECT f.subject_id, f.rule_id, coalesce(f.evidence, '{}') FROM {ispm_nhi_findings} f WHERE f.tenant_id = $1 AND f.subject_id = ANY($2) AND f.rule_id = ANY($3) AND f.status <> 'resolved'"), c.Tenant.ID, ids, rulesOf(farAs))
	if err != nil {
		return nil, err
	}
	var id, rule string
	var ev json.RawMessage
	stronger := map[string]bool{}
	if _, err := pgx.ForEachRow(rows, []any{&id, &rule, &ev}, func() error {
		x, r := out[id], catalog.RuleByID(rule)
		if x == nil || r == nil {
			return nil
		}
		e := entry{Rule: rule}
		_ = json.Unmarshal(ev, &e.Evidence)
		x.can[r.Kind] = e
		if r.Kind == "pass_role" {
			for _, n := range names(e.Evidence["stronger"]) {
				stronger[n] = true
			}
		}
		return nil
	}); err != nil {
		return nil, err
	}
	if len(stronger) == 0 {
		return out, nil
	}
	// the administrators a role can hand to a machine it starts
	list := make([]string, 0, len(stronger))
	for n := range stronger {
		list = append(list, n)
	}
	slices.Sort(list)
	rows, err = c.DB.Pool.Query(c, c.SQL("SELECT p.id FROM {principal} p WHERE p.tenant_id = $1 AND p.display_name = ANY($2) AND p.is_privileged AND p.deleted_at IS NULL ORDER BY p.id LIMIT 200"), c.Tenant.ID, list)
	if err != nil {
		return nil, err
	}
	more, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, err
	}
	more = slices.DeleteFunc(more, func(id string) bool { return out[id] != nil })
	if len(more) == 0 {
		return out, nil
	}
	return out, read(more)
}

func (x *actor) step(how string) pathStep {
	return pathStep{ID: x.id, Kind: "identity", Name: x.name, Type: x.typ, Platform: x.platform, How: how}
}

// ends is the worst this identity does itself, without becoming another one.
func (x *actor) ends(who map[string]*actor) ([]pathStep, int) {
	all := func(name, line, how string) pathStep {
		return pathStep{Kind: "all", Name: name, Line: line, Platform: x.platform, How: how}
	}
	_, admin := x.can["admin"]
	if x.admin || admin {
		return []pathStep{all(x.connName, "Everything in it, as administrator", "controls")}, farAs["admin"]
	}
	if _, ok := x.can["escalate"]; ok {
		return []pathStep{all(x.connName, "It can give itself any right here", "can take over")}, farAs["escalate"]
	}
	if e, ok := x.can["pass_role"]; ok {
		strong := names(e.Evidence["stronger"])
		var next *actor
		for _, y := range who {
			if y.connection == x.connection && y.admin && y.id != x.id && slices.Contains(strong, y.name) && (next == nil || y.id < next.id) {
				next = y
			}
		}
		if next != nil {
			return []pathStep{next.step("can start as"), {Kind: "all", Name: x.connName, Line: "Everything in it, as administrator", Platform: x.platform, How: "controls"}}, farAs["pass_role"]
		}
	}
	if _, ok := x.can["all_secrets"]; ok {
		return []pathStep{all("Every secret", "In "+x.connName, "can read")}, farAs["all_secrets"]
	}
	if x.best != nil {
		return []pathStep{*x.best}, x.bestWeight
	}
	return nil, 0
}

// reach is the worst that can be done from here, also as one of the identities this one works as.
func (x *actor) reach(who map[string]*actor, links map[string][][2]string) (best []pathStep, weight int) {
	type at struct {
		x    *actor
		over []pathStep
	}
	seen, todo := map[string]bool{x.id: true}, []at{{x: x}}
	for len(todo) > 0 {
		now := todo[0]
		todo = todo[1:]
		if end, w := now.x.ends(who); w > weight { // the shortest way there wins
			best, weight = append(slices.Clone(now.over), end...), w
		}
		if len(now.over) == 2 {
			continue
		}
		for _, l := range links[now.x.id] {
			if y := who[l[0]]; y != nil && !seen[y.id] {
				seen[y.id] = true
				how := "works as"
				if l[1] == "can_assume" {
					how = "can become"
				}
				todo = append(todo, at{y, append(slices.Clone(now.over), y.step(how))})
			}
		}
	}
	return
}

// pathFrom draws the path that starts at a finding, if it leads anywhere.
func pathFrom(f entry, who map[string]*actor, links map[string][][2]string) (path, bool) {
	r := catalog.RuleByID(f.Rule)
	if r == nil {
		return path{}, false
	}
	out := path{ID: f.ID, Finding: f.ID, Severity: f.Severity, Since: f.Since, Fix: r.Fix, Planned: f.Planned}
	outside := func(name, line string) pathStep { return pathStep{Kind: "outside", Name: name, Line: line} }
	first := func(key string) string {
		if l := names(f.Evidence[key]); len(l) > 0 {
			return l[0]
		}
		return ""
	}
	if r.Kind == "public_sensitive" {
		out.Weight = waysIn[r.Kind] + 60
		line := "Confidential"
		if str(f.Evidence["sensitivity"]) == "restricted" {
			line, out.Weight = "Restricted", out.Weight+15
		}
		out.Why = "Nothing stands between the internet and this data."
		out.Steps = []pathStep{outside("Anyone on the internet", "No sign-in needed"), {ID: f.Subject, Kind: "resource", Name: f.Name, Line: line, Type: f.Type, Platform: f.Platform, How: "can open"}}
		return out, true
	}
	x := who[cmp.Or(f.Owner, f.Subject)]
	if x == nil {
		return path{}, false
	}
	steps, weight := x.reach(who, links)
	if steps == nil {
		return path{}, false
	}
	out.Weight = weight + waysIn[r.Kind]
	key := pathStep{ID: f.Subject, Kind: "credential", Name: f.Name, Type: f.Type, Platform: f.Platform}
	switch r.Kind {
	case "leaked":
		place := cmp.Or(first("places"), "Source code")
		repo, file, _ := strings.Cut(place, " ")
		if n := len(names(f.Evidence["places"])); n > 1 {
			file += fmt.Sprintf(" and %d more", n-1)
		}
		key.How = "holds the key"
		out.Why = "The key still works, and everybody who reads the code has it."
		out.Steps = []pathStep{{Kind: "outside", Name: repo, Line: file}, key, x.step("signs in as")}
	case "plaintext":
		key.How = "shows"
		out.Why = "It is readable where it is kept, without a secret store."
		out.Steps = []pathStep{outside("Whoever opens the settings", str(f.Evidence["kept_in"])), key, x.step("signs in as")}
	case "unknown_outside", "no_external_id":
		line := "Not on your list"
		out.Why = "It trusts an outside account that nobody here has named."
		if r.Kind == "no_external_id" {
			line, out.Why = "Partner", "Another customer of this partner could sign in here as well."
		}
		out.Steps = []pathStep{outside("Account "+cmp.Or(first("accounts"), "outside"), line), x.step("signs in as")}
	case "wildcard_federation":
		out.Why = "The trust names a pattern instead of one repository and branch."
		out.Steps = []pathStep{outside(cmp.Or(first("subjects"), "Any subject"), "Everything that fits this pattern"), x.step("signs in as")}
	case "guest_user":
		out.Fix = "Delete the user " + x.name
		out.Why = "The name and password of this user are the same in every installation."
		out.Steps = []pathStep{outside("Anyone on the network", "Default user and password"), x.step("signs in as")}
	case "no_auth":
		out.Why = "The service answers everybody who calls it."
		out.Steps = []pathStep{outside("Anyone who calls it", "No sign-in needed"), x.step("calls")}
	case "any_tenant":
		out.Why = "Accounts of any company can sign in to it."
		out.Steps = []pathStep{outside("Any other company", "Sign-in is open to all"), x.step("signs in to")}
	case "person_no_mfa":
		out.Why = "A password is all it takes. There is no second step."
		out.Steps = []pathStep{outside("Whoever learns the password", "No second step"), x.step("signs in as")}
	case "default_account":
		out.Why = "Workloads without an account of their own get this one."
		out.Steps = []pathStep{outside("Any workload next to it", "Without an account of its own"), x.step("runs as")}
	default:
		return path{}, false
	}
	out.Steps = append(out.Steps, steps...)
	return out, true
}
