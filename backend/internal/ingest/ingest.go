// Package ingest writes what a collector found into the discovery tables:
// new and changed objects with their history and, after a complete run, the
// ones that are gone. Every collector goes through it, so all platforms get
// the same rules.
package ingest

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

// Facts are platform-specific details. They must never hold a secret.
type Facts map[string]any

// Principal is an identity: a role, a user, a workload, an application.
type Principal struct {
	Native, Name, Type string
	Path               string // folder, namespace or ARN path; the native id when empty
	Human              bool
	Confidence         float64
	Method             string // how it was told human from non-human
	Source             string // iam, entra_directory, etcd ...
	OwnerTeam, Owner   string
	Environment        string
	Region             string
	Disabled           bool
	Privileged         bool
	Created, Active    *time.Time
	Facts              Facts
}

// Credential is a key, token, secret or certificate. Only its description:
// the value itself has no field here.
type Credential struct {
	Native, Name, Type string
	Principal          string // native id of its owner, when it has one
	Fingerprint        string // sha256 of the value, to match leaks
	Store, Path        string
	Region             string
	Plaintext          bool
	Created, Expires   *time.Time
	Used, Rotated      *time.Time
	UsedFrom           string
	Status             string
	LongLived          bool
	OwnerTeam, Owner   string
	Facts              Facts
}

// Role is a set of rights that can be assigned (outside AWS).
type Role struct {
	Native, Name, Type, Scope string
	Builtin, Admin            bool
	Facts                     Facts
}

// Group is a directory group.
type Group struct {
	Native, Name string
	Members      []string // native ids of principals
}

// Assignment gives a role to a principal or a group.
type Assignment struct {
	Role, Principal, Group, Scope string
	Eligible                      bool // may be activated, is not active
	Facts                         Facts
}

// Entitlement is one rule: these actions on these targets.
type Entitlement struct {
	Principal, Role string
	Source, Ref     string // where the rule is written
	Deny            bool
	Actions, Target []string
	Conditions      Facts
	Admin           bool
	Used            *time.Time
}

// Binding says who can act as a principal.
type Binding struct {
	Principal, Type string
	Workload, Kind  string // native id of the application, and what it is
	Issuer, Subject string
	Network         string
	Trust           Facts
	Used            *time.Time
	Sessions        int64
}

// Resource is something an identity can reach.
type Resource struct {
	Native, Name, Type, Sensitivity, Region, OwnerTeam string
	Public                                             bool
	Facts                                              Facts
}

// Batch is one run's result.
type Batch struct {
	Principals   []Principal
	Credentials  []Credential
	Roles        []Role
	Groups       []Group
	Assignments  []Assignment
	Entitlements []Entitlement
	Bindings     []Binding
	Resources    []Resource
	Actors       map[string]string // native id -> who changed it, when the platform's log says so
}

// Classes are the object classes a full run covers.
var Classes = []string{"principal", "credential", "access_role", "directory_group", "group_member", "role_assignment", "entitlement", "binding", "resource"}

// Run is the sync the batch belongs to.
type Run struct {
	ID         string
	Tenant     *store.Tenant
	Connection string
	Platform   string
	At         time.Time
	Complete   bool // false: some of the platform could not be read, so nothing may be marked as gone
}

// Result counts what happened.
type Result struct{ Seen, Written, Deleted int }

type row struct {
	id, principal, name, native string
	v                           map[string]any
}

type table struct {
	name    string
	cols    []string // written on every run
	tracked []string // a change in one of them is a change of the object
	byConn  string   // condition that selects the rows of the connection ($1)
}

const viaPrincipal = "principal_id IN (SELECT id FROM {principal} WHERE connection_id = $1)"

var tables = map[string]table{
	"principal": {"principal", []string{"connection_id", "platform", "native_id", "resource_path", "principal_type", "identity_class", "class_confidence", "class_method", "nhi_subtype", "display_name", "directory_source", "owner_team", "owner_contact", "is_enabled", "is_privileged", "created_at_source", "last_seen", "last_active_at", "content_hash", "raw_payload", "environment", "region"},
		[]string{"resource_path", "principal_type", "identity_class", "display_name", "owner_team", "owner_contact", "is_enabled", "is_privileged", "environment", "raw_payload"}, "connection_id = $1"},
	"credential": {"credential", []string{"connection_id", "platform", "principal_id", "credential_type", "native_id", "fingerprint", "secret_store", "file_system_path", "is_plaintext", "created_at_source", "expires_at", "last_used_at", "last_used_source_ip", "last_rotated_at", "status", "is_long_lived", "raw_payload", "display_name", "owner_team", "owner_contact", "region", "last_seen", "content_hash"},
		[]string{"principal_id", "secret_store", "file_system_path", "is_plaintext", "expires_at", "last_rotated_at", "status", "is_long_lived", "display_name", "owner_team", "raw_payload"}, "connection_id = $1"},
	"access_role": {"access_role", []string{"connection_id", "platform", "native_id", "role_type", "display_name", "scope", "is_builtin", "is_admin", "last_seen", "content_hash", "raw_payload"},
		[]string{"display_name", "scope", "is_admin", "raw_payload"}, "connection_id = $1"},
	"directory_group": {"directory_group", []string{"connection_id", "platform", "native_id", "display_name", "last_seen", "content_hash"},
		[]string{"display_name"}, "connection_id = $1"},
	"role_assignment": {"role_assignment", []string{"role_id", "assignee_type", "assignee_id", "scope", "is_eligible_only", "raw_payload"},
		[]string{"scope", "is_eligible_only"}, "role_id IN (SELECT id FROM {access_role} WHERE connection_id = $1)"},
	"entitlement": {"entitlement", []string{"principal_id", "role_id", "source_type", "source_ref", "effect", "actions", "target_resources", "conditions", "is_admin_grant", "last_used_at"},
		[]string{"effect", "actions", "target_resources", "conditions", "is_admin_grant"}, "(" + viaPrincipal + " OR role_id IN (SELECT id FROM {access_role} WHERE connection_id = $1))"},
	"binding": {"binding", []string{"principal_id", "binding_type", "workload_ref", "workload_kind", "bound_network_cidr", "issuer_uri", "subject_claim", "trust_condition", "last_used_at", "sessions"},
		[]string{"workload_ref", "bound_network_cidr", "issuer_uri", "subject_claim", "trust_condition"}, viaPrincipal},
	"resource": {"resource", []string{"connection_id", "platform", "native_id", "resource_type", "display_name", "sensitivity", "raw_payload", "is_public", "owner_team", "region", "last_seen", "content_hash"},
		[]string{"display_name", "sensitivity", "is_public", "owner_team", "raw_payload"}, "connection_id = $1"},
}

// ObjectID is the stable id of an object: the same platform object always
// gets the same id, also when it went away and came back.
func ObjectID(connection, class string, native ...string) string {
	short := map[string]string{"principal": "prn", "credential": "crd", "access_role": "rol", "directory_group": "grp", "role_assignment": "asg", "entitlement": "ent", "binding": "bnd", "resource": "res"}[class]
	return short + "-" + ids.Hash(append([]string{connection, class}, native...)...)[:24]
}

func str(s string) any {
	if s = strings.TrimSpace(s); s == "" {
		return nil
	}
	return s
}

func when(t *time.Time) any {
	if t == nil || t.IsZero() {
		return nil
	}
	return t.UTC().Truncate(time.Microsecond)
}

func cut(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n-1]) + "…"
	}
	return s
}

// Apply writes a batch in one transaction.
func Apply(ctx context.Context, db *store.DB, run Run, b *Batch) (Result, error) {
	var res Result
	err := db.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SET LOCAL statement_timeout = 0"); err != nil {
			return err
		}
		w := &writer{ctx: ctx, tx: tx, s: run.Tenant.Schema, run: run, actors: b.Actors}
		if err := w.load(); err != nil {
			return err
		}
		if err := w.write(b); err != nil {
			return err
		}
		res = w.res
		return nil
	})
	return res, err
}

type writer struct {
	ctx    context.Context
	tx     pgx.Tx
	s      store.Schema
	run    Run
	actors map[string]string
	owners map[string][2]string // set by a person: object id -> team, contact
	res    Result
}

func (w *writer) load() error {
	w.owners = map[string][2]string{}
	rows, err := w.tx.Query(w.ctx, w.s.SQL("SELECT object_id, owner_team, coalesce(owner_contact,'') FROM {owner_assignment} WHERE tenant_id = $1"), w.run.Tenant.ID)
	if err != nil {
		return err
	}
	var id, team, contact string
	_, err = pgx.ForEachRow(rows, []any{&id, &team, &contact}, func() error { w.owners[id] = [2]string{team, contact}; return nil })
	return err
}

func (w *writer) owner(id, team, contact string) (any, any) {
	if o, ok := w.owners[id]; ok {
		return o[0], str(o[1])
	}
	return str(team), str(contact)
}

// administrators finds who holds administrator rights: directly, through a
// role, or through a group. A role that still has to be activated does not
// count. When a part could not be read, what was known before stays.
func (w *writer) administrators(b *Batch) (map[string]bool, error) {
	out := map[string]bool{}
	add := func(native string) { out[ObjectID(w.run.Connection, "principal", native)] = true }
	roles := map[string]bool{}
	for _, r := range b.Roles {
		roles[r.Native] = roles[r.Native] || r.Admin
	}
	for _, e := range b.Entitlements {
		if e.Admin && !e.Deny {
			if e.Principal != "" {
				add(e.Principal)
			}
			roles[e.Role] = true
		}
	}
	members := map[string][]string{}
	for _, g := range b.Groups {
		members[g.Native] = append(members[g.Native], g.Members...)
	}
	for _, a := range b.Assignments {
		if a.Eligible || !roles[a.Role] {
			continue
		}
		if a.Principal != "" {
			add(a.Principal)
		}
		for _, m := range members[a.Group] {
			add(m)
		}
	}
	if w.run.Complete {
		return out, nil
	}
	rows, err := w.tx.Query(w.ctx, w.s.SQL("SELECT id FROM {principal} WHERE connection_id = $1 AND is_privileged AND deleted_at IS NULL"), w.run.Connection)
	if err != nil {
		return nil, err
	}
	var id string
	_, err = pgx.ForEachRow(rows, []any{&id}, func() error { out[id] = true; return nil })
	return out, err
}

func (w *writer) write(b *Batch) error {
	conn, plat := w.run.Connection, w.run.Platform
	pid := func(native string) any {
		if native == "" {
			return nil
		}
		return ObjectID(conn, "principal", native)
	}
	var out []row
	known := map[string]bool{}
	admin, err := w.administrators(b)
	if err != nil {
		return err
	}
	for _, p := range b.Principals {
		if p.Native == "" || known[p.Native] {
			continue
		}
		known[p.Native] = true
		id := ObjectID(conn, "principal", p.Native)
		class, subtype := "non_human", catalog.TypeOf(plat, p.Type)
		if p.Human {
			class, subtype = "human", "human"
		}
		if subtype == "" {
			subtype = p.Type
		}
		if p.Confidence == 0 {
			p.Confidence = 1
		}
		if p.Method == "" {
			p.Method = "platform_type"
		}
		if p.Path == "" {
			p.Path = p.Native
		}
		if p.Source == "" {
			p.Source = plat
		}
		if p.Facts == nil {
			p.Facts = Facts{}
		}
		team, contact := w.owner(id, p.OwnerTeam, p.Owner)
		out = append(out, row{id, id, p.Name, p.Native, map[string]any{"connection_id": conn, "platform": plat, "native_id": p.Native, "resource_path": p.Path, "principal_type": p.Type, "identity_class": class,
			"class_confidence": p.Confidence, "class_method": p.Method, "nhi_subtype": subtype, "display_name": cut(p.Name, 255), "directory_source": p.Source, "owner_team": team, "owner_contact": contact,
			"is_enabled": !p.Disabled, "is_privileged": p.Privileged || admin[id], "created_at_source": when(p.Created), "last_seen": w.run.At, "last_active_at": when(p.Active), "raw_payload": p.Facts, "environment": str(p.Environment), "region": str(p.Region)}})
	}
	if err := w.class("principal", out); err != nil {
		return err
	}
	out = nil
	for _, c := range b.Credentials {
		if c.Principal != "" && !known[c.Principal] {
			c.Principal = ""
		}
		id := ObjectID(conn, "credential", c.Type, c.Native)
		if c.Status == "" {
			c.Status = "active"
		}
		if c.Facts == nil {
			c.Facts = Facts{}
		}
		if c.Name == "" {
			c.Name = c.Native
		}
		team, contact := w.owner(id, c.OwnerTeam, c.Owner)
		p, _ := pid(c.Principal).(string)
		out = append(out, row{id, p, c.Name, c.Native, map[string]any{"connection_id": conn, "platform": plat, "principal_id": pid(c.Principal), "credential_type": c.Type, "native_id": c.Native, "fingerprint": str(c.Fingerprint),
			"secret_store": c.Store, "file_system_path": str(c.Path), "is_plaintext": c.Plaintext, "created_at_source": when(c.Created), "expires_at": when(c.Expires), "last_used_at": when(c.Used), "last_used_source_ip": str(c.UsedFrom),
			"last_rotated_at": when(c.Rotated), "status": c.Status, "is_long_lived": c.LongLived, "raw_payload": c.Facts, "display_name": cut(c.Name, 255), "owner_team": team, "owner_contact": contact, "region": str(c.Region), "last_seen": w.run.At}})
	}
	if err := w.class("credential", out); err != nil {
		return err
	}
	out = nil
	roles := map[string]bool{}
	for _, r := range b.Roles {
		if roles[r.Native] {
			continue
		}
		roles[r.Native] = true
		if r.Facts == nil {
			r.Facts = Facts{}
		}
		out = append(out, row{ObjectID(conn, "access_role", r.Native), "", r.Name, r.Native, map[string]any{"connection_id": conn, "platform": plat, "native_id": r.Native, "role_type": r.Type, "display_name": cut(r.Name, 255), "scope": str(r.Scope),
			"is_builtin": r.Builtin, "is_admin": r.Admin, "last_seen": w.run.At, "raw_payload": r.Facts}})
	}
	if err := w.class("access_role", out); err != nil {
		return err
	}
	out = nil
	groups := map[string]bool{}
	for _, g := range b.Groups {
		groups[g.Native] = true
		out = append(out, row{ObjectID(conn, "directory_group", g.Native), "", g.Name, g.Native, map[string]any{"connection_id": conn, "platform": plat, "native_id": g.Native, "display_name": cut(g.Name, 255), "last_seen": w.run.At}})
	}
	if err := w.class("directory_group", out); err != nil {
		return err
	}
	if err := w.members(b.Groups, known); err != nil {
		return err
	}
	out = nil
	names := func(p, r string) (string, string) { // whom a change belongs to, and what to call it
		if p != "" {
			return ObjectID(conn, "principal", p), p
		}
		return "", r
	}
	for _, a := range b.Assignments {
		if !roles[a.Role] || (a.Principal != "" && !known[a.Principal]) || (a.Group != "" && !groups[a.Group]) || (a.Principal == "") == (a.Group == "") {
			continue
		}
		kind, who, p := "principal", any(nil), ""
		if a.Principal != "" {
			who = pid(a.Principal)
			p = who.(string)
		} else {
			kind, who = "group", ObjectID(conn, "directory_group", a.Group)
		}
		out = append(out, row{ObjectID(conn, "role_assignment", a.Role, a.Principal, a.Group, a.Scope), p, a.Role, a.Role, map[string]any{"role_id": ObjectID(conn, "access_role", a.Role), "assignee_type": kind, "assignee_id": who,
			"scope": str(a.Scope), "is_eligible_only": a.Eligible, "raw_payload": a.Facts}})
	}
	if err := w.class("role_assignment", out); err != nil {
		return err
	}
	out = nil
	nth := map[string]int{}
	for _, e := range b.Entitlements {
		if (e.Principal != "" && !known[e.Principal]) || (e.Role != "" && !roles[e.Role]) || (e.Principal == "") == (e.Role == "") {
			continue
		}
		key := strings.Join([]string{e.Principal, e.Role, e.Source, e.Ref}, "\x1f")
		nth[key]++
		p, _ := names(e.Principal, e.Role)
		effect := "allow"
		if e.Deny {
			effect = "deny"
		}
		var role any
		if e.Role != "" {
			role = ObjectID(conn, "access_role", e.Role)
		}
		out = append(out, row{ObjectID(conn, "entitlement", key, fmt.Sprint(nth[key])), p, e.Ref, e.Ref, map[string]any{"principal_id": pid(e.Principal), "role_id": role, "source_type": e.Source, "source_ref": cut(e.Ref, 255), "effect": effect,
			"actions": nonNil(e.Actions), "target_resources": nonNil(e.Target), "conditions": facts(e.Conditions), "is_admin_grant": e.Admin, "last_used_at": when(e.Used)}})
	}
	if err := w.class("entitlement", out); err != nil {
		return err
	}
	out = nil
	for _, x := range b.Bindings {
		if !known[x.Principal] {
			continue
		}
		name := x.Workload
		if name == "" {
			name = strings.TrimSpace(x.Issuer + " " + x.Subject)
		}
		out = append(out, row{ObjectID(conn, "binding", x.Principal, x.Type, x.Workload, x.Issuer, x.Subject), ObjectID(conn, "principal", x.Principal), name, name, map[string]any{"principal_id": pid(x.Principal), "binding_type": x.Type, "workload_ref": str(x.Workload),
			"workload_kind": str(x.Kind), "bound_network_cidr": str(x.Network), "issuer_uri": str(x.Issuer), "subject_claim": str(x.Subject), "trust_condition": facts(x.Trust), "last_used_at": when(x.Used), "sessions": x.Sessions}})
	}
	if err := w.class("binding", out); err != nil {
		return err
	}
	out = nil
	for _, r := range b.Resources {
		id := ObjectID(conn, "resource", r.Native)
		if r.Sensitivity == "" {
			r.Sensitivity = "internal"
		}
		if r.Facts == nil {
			r.Facts = Facts{}
		}
		team, _ := w.owner(id, r.OwnerTeam, "")
		out = append(out, row{id, "", r.Name, r.Native, map[string]any{"connection_id": conn, "platform": plat, "native_id": r.Native, "resource_type": r.Type, "display_name": cut(r.Name, 255), "sensitivity": r.Sensitivity, "raw_payload": r.Facts,
			"is_public": r.Public, "owner_team": team, "region": str(r.Region), "last_seen": w.run.At}})
	}
	return w.class("resource", out)
}

func nonNil(v []string) []string {
	if v == nil {
		return []string{}
	}
	return v
}

func facts(f Facts) any {
	if len(f) == 0 {
		return nil
	}
	return f
}

type fieldChange struct {
	Field  string `json:"field"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}

// class writes all rows of one object class and marks the missing ones.
func (w *writer) class(name string, rows []row) error {
	t := tables[name]
	// what was there before
	old := map[string]map[string]any{}
	gone := map[string]bool{}
	cond := "x." + t.byConn
	if strings.HasPrefix(t.byConn, "(") {
		cond = t.byConn
	}
	q, err := w.tx.Query(w.ctx, w.s.SQL("SELECT id, to_jsonb(x) - 'content_hash', deleted_at IS NOT NULL FROM {"+t.name+"} x WHERE "+cond), w.run.Connection)
	if err != nil {
		return err
	}
	for q.Next() {
		var id string
		var raw []byte
		var isGone bool
		if err := q.Scan(&id, &raw, &isGone); err != nil {
			q.Close()
			return err
		}
		v := map[string]any{}
		if err := json.Unmarshal(raw, &v); err != nil {
			q.Close()
			return err
		}
		old[id], gone[id] = v, isGone
	}
	q.Close()
	if err := q.Err(); err != nil {
		return err
	}

	hasHash, hasDates := slices.Contains(t.cols, "content_hash"), slices.Contains([]string{"principal", "credential", "access_role", "directory_group", "resource", "role_assignment"}, name)
	cols := append([]string{"id", "tenant_id", "last_sync_run_id", "deleted_at"}, t.cols...)
	if hasDates {
		cols = append(cols, "first_seen")
	}
	marks, sets := make([]string, len(cols)), []string{}
	for i, c := range cols {
		marks[i] = fmt.Sprintf("$%d", i+1)
		if c != "id" && c != "tenant_id" && c != "first_seen" {
			sets = append(sets, c+" = excluded."+c)
		}
	}
	insert := w.s.SQL("INSERT INTO {" + t.name + "} (" + strings.Join(cols, ",") + ") VALUES (" + strings.Join(marks, ",") + ") ON CONFLICT (id) DO UPDATE SET " + strings.Join(sets, ", "))
	first := len(old) == 0 // the first look at a system is not a thousand changes
	b := &pgx.Batch{}
	seen := map[string]bool{}
	for _, r := range rows {
		if seen[r.id] {
			continue
		}
		seen[r.id] = true
		w.res.Seen++
		now := map[string]any{}
		raw, err := json.Marshal(r.v)
		if err != nil {
			return err
		}
		if err := json.Unmarshal(raw, &now); err != nil {
			return err
		}
		tracked := map[string]any{}
		for _, c := range t.tracked {
			tracked[c] = now[c]
		}
		canon, _ := json.Marshal(tracked)
		hash, _ := hex.DecodeString(ids.Hash(string(canon)))
		if hasHash {
			r.v["content_hash"] = hash
		}
		args := make([]any, len(cols))
		for i, c := range cols {
			switch c {
			case "id":
				args[i] = r.id
			case "tenant_id":
				args[i] = w.run.Tenant.ID
			case "last_sync_run_id":
				args[i] = w.run.ID
			case "deleted_at":
				args[i] = nil
			case "first_seen":
				args[i] = w.run.At
			default:
				args[i] = r.v[c]
			}
		}
		b.Queue(insert, args...)
		var diff []fieldChange
		before, existed := old[r.id]
		if existed && !gone[r.id] {
			for _, c := range t.tracked {
				if !same(before[c], now[c]) {
					diff = append(diff, fieldChange{c, before[c], now[c]})
				}
			}
			if len(diff) == 0 {
				continue
			}
		}
		w.res.Written++
		kind := "modified"
		if !existed || gone[r.id] {
			kind = "created"
		}
		if !first {
			w.change(b, name, r.id, r.principal, r.name, kind, diff, w.actors[r.native])
		}
		if name == "principal" {
			names := []string{}
			for _, d := range diff {
				names = append(names, d.Field)
			}
			b.Queue(w.s.SQL("UPDATE {principal_version} SET valid_to = $2 WHERE principal_id = $1 AND valid_to IS NULL"), r.id, w.run.At)
			b.Queue(w.s.SQL(`INSERT INTO {principal_version} (principal_id, version_no, valid_from, content_hash, changed_cols, snapshot, sync_run_id)
				SELECT $1::varchar, coalesce(max(version_no), 0) + 1, $2, $3, $4, $5, $6 FROM {principal_version} WHERE principal_id = $1`), r.id, w.run.At, hash, names, tracked, w.run.ID)
		}
	}
	if w.run.Complete {
		for id, v := range old {
			if gone[id] || seen[id] {
				continue
			}
			w.res.Deleted++
			b.Queue(w.s.SQL("UPDATE {"+t.name+"} SET deleted_at = $2 WHERE id = $1"), id, w.run.At)
			principal, _ := v["principal_id"].(string)
			if name == "principal" {
				principal = id
				b.Queue(w.s.SQL("UPDATE {principal_version} SET valid_to = $2 WHERE principal_id = $1 AND valid_to IS NULL"), id, w.run.At)
			}
			native, _ := v["native_id"].(string)
			if native == "" { // a right has no number of its own; it goes by where it is written
				native, _ = v["source_ref"].(string)
			}
			w.change(b, name, id, principal, label(v), "deleted", nil, w.actors[native])
		}
	}
	return send(w.ctx, w.tx, b)
}

func label(v map[string]any) string {
	for _, k := range []string{"display_name", "source_ref", "workload_ref", "subject_claim", "native_id"} {
		if s, ok := v[k].(string); ok && s != "" {
			return s
		}
	}
	return ""
}

func (w *writer) change(b *pgx.Batch, class, id, principal, name, kind string, diff []fieldChange, actor string) {
	if diff == nil {
		diff = []fieldChange{}
	}
	b.Queue(w.s.SQL(`INSERT INTO {object_change} (tenant_id, connection_id, platform, sync_run_id, object_class, object_id, principal_id, display_name, change_type, fields, actor, detected_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`), w.run.Tenant.ID, w.run.Connection, w.run.Platform, w.run.ID, class, id, str(principal), cut(name, 512), kind, diff, str(actor), w.run.At)
}

func (w *writer) members(groups []Group, known map[string]bool) error {
	b := &pgx.Batch{}
	for _, g := range groups {
		gid := ObjectID(w.run.Connection, "directory_group", g.Native)
		for _, m := range g.Members {
			if known[m] {
				w.res.Seen++
				b.Queue(w.s.SQL(`INSERT INTO {group_member} (group_id, principal_id, tenant_id, last_sync_run_id) VALUES ($1,$2,$3,$4)
					ON CONFLICT (group_id, principal_id) DO UPDATE SET deleted_at = NULL, last_sync_run_id = excluded.last_sync_run_id`), gid, ObjectID(w.run.Connection, "principal", m), w.run.Tenant.ID, w.run.ID)
			}
		}
	}
	if w.run.Complete {
		b.Queue(w.s.SQL(`UPDATE {group_member} SET deleted_at = $3 WHERE deleted_at IS NULL AND last_sync_run_id IS DISTINCT FROM $2
			AND group_id IN (SELECT id FROM {directory_group} WHERE connection_id = $1)`), w.run.Connection, w.run.ID, w.run.At)
	}
	return send(w.ctx, w.tx, b)
}

func send(ctx context.Context, tx pgx.Tx, b *pgx.Batch) error {
	if b.Len() == 0 {
		return nil
	}
	return tx.SendBatch(ctx, b).Close()
}

// same compares two values as the database would store them: times by the
// moment, everything else by its JSON.
func same(a, b any) bool {
	x, okx := a.(string)
	y, oky := b.(string)
	if okx && oky {
		if x == y {
			return true
		}
		tx, e1 := time.Parse(time.RFC3339Nano, x)
		ty, e2 := time.Parse(time.RFC3339Nano, y)
		return e1 == nil && e2 == nil && tx.Equal(ty)
	}
	ja, _ := json.Marshal(a)
	jb, _ := json.Marshal(b)
	return bytes.Equal(ja, jb)
}

// ── runs ────────────────────────────────────────────────────────────────

// ErrBusy means the connection is being read already.
var ErrBusy = errors.New("a sync is already running")

// Start opens a run that is being carried out now.
func Start(ctx context.Context, db *store.DB, t *store.Tenant, connection, by string, at time.Time) (string, error) {
	id := ids.New("run")
	_, err := db.Pool.Exec(ctx, t.Schema.SQL(`INSERT INTO {sync_run} (id, tenant_id, connection_id, run_type, object_classes, started_at, status, requested_by, locked_until)
		VALUES ($1,$2,$3,'full',$4,$5,'running',$6,$5::timestamptz + interval '30 minutes')`), id, t.ID, connection, Classes, at, by)
	if store.Unique(err) {
		return "", ErrBusy
	}
	return id, err
}

// Problem is why a run did not finish as it should.
type Problem struct {
	Message string
	SignIn  bool // the platform refused the reader's credentials
}

// Finish closes a run and tells the connection how it went.
func Finish(ctx context.Context, db *store.DB, t *store.Tenant, run string, status string, res Result, problem Problem, at time.Time) error {
	return db.Tx(ctx, func(tx pgx.Tx) error {
		var detail any
		if problem.Message != "" {
			detail = map[string]string{"message": problem.Message}
		}
		var conn string
		if err := tx.QueryRow(ctx, t.Schema.SQL(`UPDATE {sync_run} SET status = $2, finished_at = $3, objects_seen = $4, objects_written = $5, objects_deleted = $6, error_detail = $7, locked_until = NULL
			WHERE id = $1 RETURNING connection_id`), run, status, at, res.Seen, res.Written, res.Deleted, detail).Scan(&conn); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, t.Schema.SQL(`UPDATE {platform_connection} SET updated_at = now(), last_error = nullif($3,''),
				status = CASE WHEN status = 'suspended' THEN status WHEN $2 = 'complete' THEN 'active' WHEN $5 THEN 'auth_failed' ELSE 'degraded' END,
				last_full_sync = CASE WHEN $2 = 'complete' THEN $4 ELSE last_full_sync END
			WHERE id = $1`), conn, status, problem.Message, at, problem.SignIn)
		return err
	})
}
