package api

import (
	"cmp"
	"slices"
	"strings"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// The story of an incident is the attack itself: one move after the other,
// what each of them gave the attacker, and which moves stand open now. What
// happened comes from the events. What may come is known from other cases, see
// internal/catalog/attacks.go, and is never said to be certain.

type move struct {
	Key      string `json:"key"`
	Name     string `json:"name"`
	Platform string `json:"platform"`
	Mitre    string `json:"mitre_id"`
	Stage    string `json:"stage"`
	About    string `json:"about"`
	Gain     string `json:"gain"`
	Watch    string `json:"watch"`
	Holds    []held `json:"holds"`
	Reach    int    `json:"reach"` // how far it brings the attacker, 1 to 5
}

// held is what holds a move back, and how far that is.
type held struct {
	Text  string `json:"text"`
	State string `json:"state"`        // done, todo, or none when no mitigation of this incident does it
	By    string `json:"by,omitempty"` // the mitigation
}

type happened struct {
	move
	Alerts []string `json:"alerts"`
	names  []string // who and what it was about
}

type possible struct {
	move
	From  int    `json:"from"`  // the step that opens it
	State string `json:"state"` // see stateOf
	Then  []move `json:"then"`
}

const (
	most  = 4 // moves that may come next
	ahead = 2 // how far each of them is followed
)

// stageBy corrects the stage where the number of a technique says too little.
var stageBy = map[string]string{"gh.release": "impact", "ad.group": "privilege_escalation", "ad.entraconnect": "lateral_movement", "okta.idp": "persistence", "entra.fed": "persistence", "ping.idp": "persistence"}

// story puts the events of an incident in the order of the attack. has says
// whether a platform is one that this company uses.
func story(events, actions []obj, has func(platform string) bool) ([]happened, []possible) {
	steps := []happened{}
	real := slices.ContainsFunc(events, func(e obj) bool { return e["step"] != true })
	for _, e := range events {
		if real && e["step"] == true {
			continue
		}
		platform, mitre := str(e["platform"]), str(e["mitre_id"])
		m := move{Name: cmp.Or(str(e["technique"]), str(e["rule_name"])), Platform: platform, Mitre: mitre, Holds: []held{}}
		if a := catalog.AttackOf(platform, mitre); a != nil {
			m = moveOf(a)
			m.Platform, m.Mitre = platform, mitre
		}
		if m.Stage = str(e["stage"]); m.Key == "" {
			m.Reach = catalog.ReachOf("", m.Stage)
		}
		x, _ := e["entities"].(entities)
		names := []string{str(e["actor"]), str(e["mail"]), x.User, x.Target, x.From, x.To}
		// The same thing several times in a row is one step.
		if n := len(steps); n > 0 && steps[n-1].Key == m.Key && steps[n-1].Name == m.Name && steps[n-1].Platform == platform {
			steps[n-1].Alerts, steps[n-1].names = append(steps[n-1].Alerts, str(e["id"])), append(steps[n-1].names, names...)
			continue
		}
		steps = append(steps, happened{m, []string{str(e["id"])}, names})
	}
	seen := map[string]bool{}
	for i := range steps {
		s := &steps[i]
		seen[s.Key] = true
		if a := catalog.AttackBy(s.Key); a != nil {
			s.Holds = holdsOf(a, actions, s.names, true)
		}
	}
	next := []possible{}
	taken := map[string]bool{}
	for i := len(steps) - 1; i >= 0 && len(next) < most-1; i-- { // older steps only fill up
		a := catalog.AttackBy(steps[i].Key)
		if a == nil {
			continue
		}
		for _, k := range a.Next {
			if b := catalog.AttackBy(k); len(next) < most && !seen[k] && !taken[k] && has(b.Platform) {
				taken[k] = true
				m := moveOf(b)
				m.Holds = holdsOf(b, actions, steps[i].names, false)
				next = append(next, possible{m, i, stateOf(m.Holds, steps[i].Holds), []move{}})
			}
		}
	}
	for i := range next {
		p := &next[i]
		for a := catalog.AttackBy(p.Key); len(p.Then) < ahead; {
			at := slices.IndexFunc(a.Next, func(k string) bool { return !seen[k] && !taken[k] && has(catalog.AttackBy(k).Platform) })
			if at < 0 { // everything is on the picture already: say where it ends all the same
				at = slices.IndexFunc(a.Next, func(k string) bool {
					return !seen[k] && k != p.Key && has(catalog.AttackBy(k).Platform) && !slices.ContainsFunc(p.Then, func(m move) bool { return m.Key == k })
				})
			}
			if at < 0 {
				break
			}
			a = catalog.AttackBy(a.Next[at])
			taken[a.Key] = true
			m := moveOf(a)
			m.Holds = holdsOf(a, actions, nil, false)
			p.Then = append(p.Then, m)
		}
	}
	return steps, next
}

// stateOf says how far a way is closed. It is closed by everything that holds
// the attack back, or by everything that takes away what opened it:
// cut (all done), planned (all done or to do), partly, open (nothing).
func stateOf(own, before []held) string {
	best := 0
	for _, l := range [][]held{own, before} {
		done, some := 0, 0
		for _, h := range l {
			if h.State == "done" {
				done++
			}
			if h.State != "none" {
				some++
			}
		}
		switch {
		case len(l) > 0 && done == len(l):
			best = 3
		case len(l) > 0 && some == len(l):
			best = max(best, 2)
		case some > 0:
			best = max(best, 1)
		}
	}
	return []string{"open", "partly", "planned", "cut"}[best]
}

func moveOf(a *catalog.Attack) move {
	return move{a.Key, a.Name, a.Platform, a.Mitre, cmp.Or(stageBy[a.Key], stage("", a.Mitre)), a.About, a.Gain, a.Watch, nil, catalog.ReachOf(a.Key, "")}
}

// everywhere are mitigations that do not belong to one account or machine.
var everywhere = []string{"krbtgt", "passwords", "trust", "logs", "workflow", "secrets", "backup"}

// holdsOf looks up which mitigation of the incident does what is needed. It
// has to be about something this step is about; without names nobody can tell.
func holdsOf(a *catalog.Attack, actions []obj, names []string, seen bool) []held {
	out := make([]held, len(a.Holds))
	for i, h := range a.Holds {
		out[i] = held{Text: h.Text, State: "none"}
		for _, m := range actions {
			if h.Later && !seen {
				break
			}
			if !h.Does(str(m["name"])) || !slices.Contains(everywhere, h.Kind) && !aboutOne(str(m["target"]), names) {
				continue
			}
			by, _ := m["by_hand"].(obj)
			if by["not_required"] == true { // nobody did anything, so it holds nothing back
				continue
			}
			state := "todo"
			if m["status"] == "EXECUTED" || by != nil {
				state = "done"
			}
			if out[i].State != "done" {
				out[i].State, out[i].By = state, str(m["name"])
				if t := str(m["target"]); t != "" && !strings.Contains(strings.ToLower(str(m["name"])), strings.ToLower(t)) {
					out[i].By += ": " + t
				}
			}
		}
	}
	return out
}

func aboutOne(target string, names []string) bool {
	target = strings.ToLower(strings.TrimSpace(target))
	return target != "" && slices.ContainsFunc(names, func(n string) bool {
		n = strings.ToLower(n)
		return n != "" && (n == target || strings.HasPrefix(n, target+"@"))
	})
}

// uses says which platforms belong to this company: those that are connected,
// and those the incident itself is about.
func (a *API) uses(c *web.Ctx, events []obj) (func(string) bool, error) {
	var on []string
	if err := c.DB.Pool.QueryRow(c, c.SQL("SELECT coalesce(array_agg(DISTINCT platform), '{}') FROM {platform_connection} WHERE tenant_id = $1"), store.Direct([]any{c.Tenant.ID})...).Scan(&on); err != nil {
		return nil, err
	}
	for _, e := range events {
		on = append(on, str(e["platform"]))
	}
	for i := range on {
		on[i] = catalog.Alike(on[i])
	}
	return func(p string) bool { return slices.Contains(on, p) }, nil
}
