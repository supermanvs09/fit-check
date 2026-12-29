// Package engine turns what was discovered into a posture: it runs every
// check on every identity, keeps one finding per problem, and scores each
// identity and the whole fleet.
package engine

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/store"
)

type connection struct {
	ID, Platform, ScopeID, Name string
	RunID, RunStatus            string
	RunAt                       *time.Time
	Evaluate                    bool // its last run was complete, so its picture can be trusted
	Scanner                     bool // the scanner of the company scores it, see scanner.go
}

type principal struct {
	ID, Conn, Platform, Native, Path, Type, Class, Subtype, Name string
	OwnerTeam, OwnerContact, Environment, Region                 *string
	Enabled, Privileged                                          bool
	Created, Active                                              *time.Time
	FirstSeen                                                    time.Time
	Facts                                                        map[string]any

	grants  []grant
	roles   []roleHeld
	groups  []*group
	admin   []string // where administrator rights come from
	locked  bool     // a rule denies it everything
	usedBy  []*binding
	keys    []*credential
	results []result
}

type credential struct {
	ID, Conn, Platform, Type, Native, Name, Store string
	PrincipalID, Fingerprint, Path                *string
	OwnerTeam, Region, UsedFrom                   *string
	Status                                        string
	Plaintext, Exposed                            bool
	LongLived                                     *bool
	Created, Expires, Used, Rotated               *time.Time
	FirstSeen                                     time.Time
	Facts                                         map[string]any
	owner                                         *principal
	leaks                                         []leak
}

type role struct {
	ID, Conn, Platform, Native, Type, Name string
	Admin                                  bool
	grants                                 []grant
}

type group struct{ ID, Conn, Platform, Name string }

type roleHeld struct {
	role     *role
	via      *group
	scope    string
	eligible bool
}

// grant is one rule that applies to a principal, wherever it is written.
type grant struct {
	Source, Ref, Effect string
	Actions, Targets    []string
	Conditions          map[string]any
	Admin               bool
	Used                *time.Time
	via                 string // the role it comes from
}

type binding struct {
	ID, Principal, Type                      string
	Workload, Kind, Issuer, Subject, Network *string
	Trust                                    map[string]any
	Wildcard                                 bool
	Used                                     *time.Time
	Sessions                                 int64
	app                                      *principal // the workload, when it was discovered
}

type resource struct {
	ID, Conn, Platform, Native, Type, Name, Sensitivity string
	Public                                              bool
	OwnerTeam, Region                                   *string
}

type leak struct {
	ID, Repo, File, Host string
	Line                 *int
	At                   time.Time
	Decision             string
}

type world struct {
	now         time.Time
	conns       map[string]*connection
	principals  map[string]*principal
	byNative    map[string][]*principal
	credentials map[string]*credential
	roles       map[string]*role
	resources   map[string]*resource
	bindings    []*binding
	scopes      map[string]string // platform/scope -> own, vendor, partner, external
	people      map[string]*principal
	gonePeople  map[string]bool
	leaks       map[string][]leak
}

func each(ctx context.Context, tx pgx.Tx, sql string, args []any, f func(pgx.Rows) error) error {
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := f(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

func object(raw []byte) map[string]any {
	m := map[string]any{}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &m)
	}
	return m
}

// Complete reports whether a sync read everything, in the words of whichever
// service carried it out.
func Complete(status string) bool {
	switch strings.ToLower(status) {
	case "complete", "completed", "success", "succeeded":
		return true
	}
	return false
}

// load reads the discovery tables of one tenant.
func load(ctx context.Context, tx pgx.Tx, s store.Schema, tenant string, now time.Time) (*world, error) {
	w := &world{now: now, conns: map[string]*connection{}, principals: map[string]*principal{}, byNative: map[string][]*principal{}, credentials: map[string]*credential{},
		roles: map[string]*role{}, resources: map[string]*resource{}, scopes: map[string]string{}, people: map[string]*principal{}, gonePeople: map[string]bool{}, leaks: map[string][]leak{}}
	args := []any{tenant}
	if err := each(ctx, tx, s.SQL(`SELECT c.id, c.platform, c.scope_id, c.display_name, coalesce(r.id,''), coalesce(r.status,''), r.finished_at
		FROM {platform_connection} c LEFT JOIN LATERAL (SELECT id, status, finished_at FROM {sync_run}
			WHERE connection_id = c.id AND finished_at IS NOT NULL ORDER BY finished_at DESC, id DESC LIMIT 1) r ON true
		WHERE c.tenant_id = $1 AND c.deleted_at IS NULL`), args, func(r pgx.Rows) error {
		var c connection
		if err := r.Scan(&c.ID, &c.Platform, &c.ScopeID, &c.Name, &c.RunID, &c.RunStatus, &c.RunAt); err != nil {
			return err
		}
		c.Evaluate = Complete(c.RunStatus)
		w.conns[c.ID] = &c
		w.scopes[c.Platform+"/"+c.ScopeID] = "own"
		return nil
	}); err != nil {
		return nil, err
	}
	if err := each(ctx, tx, s.SQL("SELECT platform, scope_id, scope_type FROM {ispm_scope_registry} WHERE enabled"), nil, func(r pgx.Rows) error {
		var p, id, t string
		if err := r.Scan(&p, &id, &t); err != nil {
			return err
		}
		w.scopes[p+"/"+id] = t
		return nil
	}); err != nil {
		return nil, err
	}
	if err := each(ctx, tx, s.SQL(`SELECT id, connection_id, platform, native_id, resource_path, principal_type, identity_class, nhi_subtype, display_name, owner_team, owner_contact, environment, region,
			is_enabled, is_privileged, created_at_source, last_active_at, first_seen, raw_payload, deleted_at IS NOT NULL
		FROM {principal} WHERE tenant_id = $1 AND (deleted_at IS NULL OR identity_class = 'human')`), args, func(r pgx.Rows) error {
		var p principal
		var raw []byte
		var gone bool
		if err := r.Scan(&p.ID, &p.Conn, &p.Platform, &p.Native, &p.Path, &p.Type, &p.Class, &p.Subtype, &p.Name, &p.OwnerTeam, &p.OwnerContact, &p.Environment, &p.Region,
			&p.Enabled, &p.Privileged, &p.Created, &p.Active, &p.FirstSeen, &raw, &gone); err != nil {
			return err
		}
		p.Type, p.Facts = catalog.Own(p.Platform, p.Type), object(raw)
		if p.Class == "human" {
			mail, _ := p.Facts["email"].(string)
			if mail == "" && strings.Contains(p.Name, "@") { // the monitor names people by their sign-in
				mail = p.Name
			}
			if mail = strings.ToLower(mail); mail != "" {
				if gone || !p.Enabled {
					w.gonePeople[mail] = true
				} else {
					w.people[mail] = &p
				}
			}
		}
		if gone || w.conns[p.Conn] == nil {
			return nil
		}
		w.principals[p.ID] = &p
		w.byNative[p.Native] = append(w.byNative[p.Native], &p)
		return nil
	}); err != nil {
		return nil, err
	}
	if err := each(ctx, tx, s.SQL(`SELECT id, coalesce(connection_id,''), coalesce(platform,''), credential_type, coalesce(native_id,''), coalesce(display_name, native_id, id), secret_store, principal_id, fingerprint, file_system_path,
			owner_team, region, host(last_used_source_ip), coalesce(status,'active'), coalesce(is_plaintext,false), is_exposed, is_long_lived, created_at_source, expires_at, last_used_at, last_rotated_at, first_seen, raw_payload
		FROM {credential} WHERE tenant_id = $1 AND deleted_at IS NULL`), args, func(r pgx.Rows) error {
		var c credential
		var raw []byte
		if err := r.Scan(&c.ID, &c.Conn, &c.Platform, &c.Type, &c.Native, &c.Name, &c.Store, &c.PrincipalID, &c.Fingerprint, &c.Path, &c.OwnerTeam, &c.Region, &c.UsedFrom, &c.Status, &c.Plaintext, &c.Exposed,
			&c.LongLived, &c.Created, &c.Expires, &c.Used, &c.Rotated, &c.FirstSeen, &raw); err != nil {
			return err
		}
		if w.conns[c.Conn] == nil {
			return nil
		}
		c.Facts = object(raw)
		if c.PrincipalID != nil {
			if c.owner = w.principals[*c.PrincipalID]; c.owner != nil {
				c.owner.keys = append(c.owner.keys, &c)
			}
		}
		w.credentials[c.ID] = &c
		return nil
	}); err != nil {
		return nil, err
	}
	if err := each(ctx, tx, s.SQL(`SELECT id, credential_id, repository_path, file_path, coalesce(code_host,''), line_number, detected_at, coalesce(decision,'') FROM {all_leak} f
		WHERE tenant_id = $1 AND credential_id IS NOT NULL AND detection_status = 'active' AND coalesce(decision,'') <> 'false_alarm' AND lane <> 'hidden'`), args, func(r pgx.Rows) error {
		var l leak
		var of string
		if err := r.Scan(&l.ID, &of, &l.Repo, &l.File, &l.Host, &l.Line, &l.At, &l.Decision); err != nil {
			return err
		}
		w.leaks[of] = append(w.leaks[of], l)
		return nil
	}); err != nil {
		return nil, err
	}
	for _, c := range w.credentials {
		c.leaks = w.leaks[c.ID]
	}
	return w, w.loadAccess(ctx, tx, s, args)
}

func (w *world) loadAccess(ctx context.Context, tx pgx.Tx, s store.Schema, args []any) error {
	if err := each(ctx, tx, s.SQL("SELECT id, connection_id, platform, native_id, role_type, display_name, is_admin FROM {access_role} WHERE tenant_id = $1 AND deleted_at IS NULL"), args, func(r pgx.Rows) error {
		var x role
		if err := r.Scan(&x.ID, &x.Conn, &x.Platform, &x.Native, &x.Type, &x.Name, &x.Admin); err != nil {
			return err
		}
		w.roles[x.ID] = &x
		return nil
	}); err != nil {
		return err
	}
	groups, members := map[string]*group{}, map[string][]*principal{}
	if err := each(ctx, tx, s.SQL("SELECT id, connection_id, platform, display_name FROM {directory_group} WHERE tenant_id = $1 AND deleted_at IS NULL"), args, func(r pgx.Rows) error {
		var g group
		if err := r.Scan(&g.ID, &g.Conn, &g.Platform, &g.Name); err != nil {
			return err
		}
		groups[g.ID] = &g
		return nil
	}); err != nil {
		return err
	}
	if err := each(ctx, tx, s.SQL("SELECT group_id, principal_id FROM {group_member} WHERE tenant_id = $1 AND deleted_at IS NULL"), args, func(r pgx.Rows) error {
		var g, p string
		if err := r.Scan(&g, &p); err != nil {
			return err
		}
		if w.principals[p] != nil && groups[g] != nil {
			members[g] = append(members[g], w.principals[p])
			w.principals[p].groups = append(w.principals[p].groups, groups[g])
		}
		return nil
	}); err != nil {
		return err
	}
	if err := each(ctx, tx, s.SQL(`SELECT principal_id, role_id, source_type, source_ref, effect, actions, target_resources, conditions, is_admin_grant, last_used_at
		FROM {entitlement} WHERE tenant_id = $1 AND deleted_at IS NULL ORDER BY source_ref, id`), args, func(r pgx.Rows) error {
		var g grant
		var p, ro *string
		var cond []byte
		if err := r.Scan(&p, &ro, &g.Source, &g.Ref, &g.Effect, &g.Actions, &g.Targets, &cond, &g.Admin, &g.Used); err != nil {
			return err
		}
		if len(cond) > 0 {
			g.Conditions = object(cond)
		}
		if p != nil && w.principals[*p] != nil {
			w.principals[*p].grants = append(w.principals[*p].grants, g)
		}
		if ro != nil && w.roles[*ro] != nil {
			g.via = w.roles[*ro].Name
			w.roles[*ro].grants = append(w.roles[*ro].grants, g)
		}
		return nil
	}); err != nil {
		return err
	}
	if err := each(ctx, tx, s.SQL("SELECT role_id, assignee_type, assignee_id, coalesce(scope,''), is_eligible_only FROM {role_assignment} WHERE tenant_id = $1 AND deleted_at IS NULL ORDER BY id"), args, func(r pgx.Rows) error {
		var rid, kind, who, scope string
		var eligible bool
		if err := r.Scan(&rid, &kind, &who, &scope, &eligible); err != nil {
			return err
		}
		ro := w.roles[rid]
		if ro == nil {
			return nil
		}
		if kind == "principal" {
			if p := w.principals[who]; p != nil {
				p.roles = append(p.roles, roleHeld{ro, nil, scope, eligible})
			}
		} else {
			for _, p := range members[who] {
				p.roles = append(p.roles, roleHeld{ro, groups[who], scope, eligible})
			}
		}
		return nil
	}); err != nil {
		return err
	}
	for _, p := range w.principals {
		for _, g := range p.grants {
			if g.Admin && g.Effect == "allow" {
				p.admin = append(p.admin, g.Ref)
			}
		}
		for _, h := range p.roles {
			if h.role.Admin {
				name := h.role.Name
				if h.via != nil {
					name += " through the group " + h.via.Name
				}
				if h.eligible {
					name += " (can be activated)"
				}
				p.admin = append(p.admin, name)
			}
			if !h.eligible {
				p.grants = append(p.grants, h.role.grants...)
			}
		}
		for _, g := range p.grants {
			if g.Effect == "deny" && g.everywhere() && len(g.Conditions) == 0 && slices.Contains(g.Actions, "*") {
				p.locked, p.admin = true, nil // what is allowed beside it does not count
			}
		}
	}
	if err := each(ctx, tx, s.SQL(`SELECT id, principal_id, binding_type, workload_ref, workload_kind, issuer_uri, subject_claim, bound_network_cidr::text, trust_condition, coalesce(is_wildcard_subject,false), last_used_at, sessions
		FROM {binding} WHERE tenant_id = $1 AND deleted_at IS NULL ORDER BY id`), args, func(r pgx.Rows) error {
		var b binding
		var trust []byte
		if err := r.Scan(&b.ID, &b.Principal, &b.Type, &b.Workload, &b.Kind, &b.Issuer, &b.Subject, &b.Network, &trust, &b.Wildcard, &b.Used, &b.Sessions); err != nil {
			return err
		}
		p := w.principals[b.Principal]
		if p == nil {
			return nil
		}
		b.Trust = object(trust)
		if b.Workload != nil {
			for _, a := range w.byNative[*b.Workload] {
				if a.ID != p.ID {
					b.app = a
				}
			}
		}
		p.usedBy = append(p.usedBy, &b)
		w.bindings = append(w.bindings, &b)
		return nil
	}); err != nil {
		return err
	}
	return each(ctx, tx, s.SQL("SELECT id, connection_id, platform, native_id, resource_type, display_name, coalesce(sensitivity,'internal'), is_public, owner_team, region FROM {resource} WHERE tenant_id = $1 AND deleted_at IS NULL"), args, func(r pgx.Rows) error {
		var x resource
		if err := r.Scan(&x.ID, &x.Conn, &x.Platform, &x.Native, &x.Type, &x.Name, &x.Sensitivity, &x.Public, &x.OwnerTeam, &x.Region); err != nil {
			return err
		}
		if w.conns[x.Conn] != nil {
			w.resources[x.ID] = &x
		}
		return nil
	})
}

// match compares a rule's pattern with a name; * stands for anything.
func match(pattern, s string) bool {
	pattern, s = strings.ToLower(pattern), strings.ToLower(s)
	parts := strings.Split(pattern, "*")
	if len(parts) == 1 {
		return pattern == s
	}
	if !strings.HasPrefix(s, parts[0]) {
		return false
	}
	s = s[len(parts[0]):]
	for _, p := range parts[1 : len(parts)-1] {
		i := strings.Index(s, p)
		if i < 0 {
			return false
		}
		s = s[i+len(p):]
	}
	return strings.HasSuffix(s, parts[len(parts)-1])
}

func (g grant) allows(action string) bool {
	not := false
	for _, a := range g.Actions {
		if n, ok := strings.CutPrefix(a, "NotAction:"); ok {
			not = true
			if match(n, action) {
				return false
			}
		} else if match(a, action) {
			return true
		}
	}
	return not
}

func (g grant) everywhere() bool {
	for _, t := range g.Targets {
		if t == "*" || strings.HasPrefix(t, "NotResource:") {
			return true
		}
	}
	return false
}

// rule that allows the action and is not taken back by a deny on everything
func (p *principal) grantFor(action string, everywhere bool) *grant {
	for i := range p.grants {
		if d := p.grants[i]; d.Effect == "deny" && d.everywhere() && len(d.Conditions) == 0 && d.allows(action) {
			return nil
		}
	}
	for i := range p.grants {
		if g := p.grants[i]; g.Effect == "allow" && (!everywhere || g.everywhere()) && g.allows(action) {
			return &p.grants[i]
		}
	}
	return nil
}

// denied says whether a rule takes an action away for one target.
func (p *principal) denied(action, target string) bool {
	return slices.ContainsFunc(p.grants, func(g grant) bool {
		return g.Effect == "deny" && len(g.Conditions) == 0 && g.allows(action) && slices.ContainsFunc(g.Targets, func(t string) bool { return match(t, target) })
	})
}

func (p *principal) subjectType() string {
	if t := catalog.TypeOf(p.Platform, p.Type); t != "" {
		return t
	}
	return ""
}
