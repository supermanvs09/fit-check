package connectors

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/ingest"
)

func itoa(n int) string { return strconv.Itoa(n) }

func unix(sec float64) *time.Time {
	if sec <= 0 {
		return nil
	}
	t := time.Unix(int64(sec), 0).UTC()
	return &t
}

// ── Kong ────────────────────────────────────────────────────────────────

type kong struct{ *client }

func (k *kong) check(ctx context.Context) (string, error) {
	var v struct {
		Data []any `json:"data"`
	}
	if err := k.get(ctx, "/services?size=1", &v); err != nil {
		return "", err
	}
	return "The Admin API answers", nil
}

type kongItem struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Username string   `json:"username"`
	Custom   string   `json:"custom_id"`
	Created  float64  `json:"created_at"`
	Tags     []string `json:"tags"`
	Key      string   `json:"key"`
	Secret   string   `json:"secret"`
	Client   string   `json:"client_id"`
	Password string   `json:"password"`
	Subject  string   `json:"subject_name"`
	Enabled  *bool    `json:"enabled"`
	Paths    []string `json:"paths"`
	TTL      *float64 `json:"ttl"`
	Config   struct {
		Allow     []string `json:"allow"`
		Whitelist []string `json:"whitelist"`
	} `json:"config"`
	Consumer, Service, Route *struct {
		ID string `json:"id"`
	}
}

func (k *kong) all(ctx context.Context, path string) ([]kongItem, error) {
	var out []kongItem
	next := path + "?size=1000"
	for next != "" {
		var page struct {
			Data   []kongItem `json:"data"`
			Offset string     `json:"offset"`
		}
		if err := k.get(ctx, next, &page); err != nil {
			return nil, err
		}
		out = append(out, page.Data...)
		if next = ""; page.Offset != "" {
			next = path + "?size=1000&offset=" + url.QueryEscape(page.Offset)
		}
	}
	return out, nil
}

var kongAuth = []string{"key-auth", "key-auth-enc", "jwt", "basic-auth", "oauth2", "hmac-auth", "ldap-auth", "ldap-auth-advanced", "openid-connect", "mtls-auth", "oauth2-introspection", "saml", "jwt-signer"}

func (k *kong) read(ctx context.Context, out *Result) error {
	b := out.Batch
	team := func(tags []string) string {
		for _, t := range tags {
			if v, ok := strings.CutPrefix(t, "team:"); ok {
				return v
			}
		}
		return ""
	}
	consumers, err := k.all(ctx, "/consumers")
	if err != nil {
		return err
	}
	services, err := k.all(ctx, "/services")
	if err != nil {
		return err
	}
	routes, err := k.all(ctx, "/routes")
	if err != nil {
		out.skip("Routes", err)
	}
	plugins, perr := k.all(ctx, "/plugins")
	if perr != nil {
		out.skip("Plugins", perr)
	}
	auth, limited := map[string][]any{}, map[string]bool{}
	routeOf := map[string]string{}
	open := map[string]bool{}
	for _, r := range routes {
		if r.Service != nil {
			routeOf[r.ID] = r.Service.ID
			open[r.Service.ID] = true
		}
	}
	for _, p := range plugins {
		if p.Enabled != nil && !*p.Enabled {
			continue
		}
		on := "" // everywhere
		switch {
		case p.Service != nil:
			on = p.Service.ID
		case p.Route != nil:
			on = "route:" + p.Route.ID
		case p.Consumer != nil:
			on = "consumer:" + p.Consumer.ID
		}
		if slices.Contains(kongAuth, p.Name) {
			auth[on] = append(auth[on], p.Name)
		}
		if p.Name == "ip-restriction" && len(p.Config.Allow)+len(p.Config.Whitelist) > 0 {
			limited[on] = true
		}
	}
	for _, s := range services {
		facts := ingest.Facts{}
		if perr == nil {
			list := append(append([]any{}, auth[""]...), auth[s.ID]...)
			if len(list) == 0 { // signing in may also be asked for on each route
				all, n := true, 0
				for id, svc := range routeOf {
					if svc == s.ID {
						n++
						all = all && len(auth["route:"+id]) > 0
						list = append(list, auth["route:"+id]...)
					}
				}
				if n > 0 && !all {
					list = []any{}
				}
			}
			facts["auth_plugins"] = list
		}
		name := s.Name
		if name == "" {
			name = s.ID
		}
		b.Principals = append(b.Principals, ingest.Principal{Native: s.ID, Name: name, Type: "kong_service", Confidence: 1, Method: "platform_type", Source: "kong_db", OwnerTeam: team(s.Tags), Created: unix(s.Created), Disabled: s.Enabled != nil && !*s.Enabled, Facts: facts})
	}
	for _, r := range routes {
		name := r.Name
		if name == "" {
			name = strings.Join(r.Paths, ", ")
		}
		if name == "" {
			name = r.ID
		}
		b.Resources = append(b.Resources, ingest.Resource{Native: r.ID, Name: name, Type: "kong_route", Sensitivity: "internal", OwnerTeam: team(r.Tags)})
	}
	known := map[string]bool{}
	for _, c := range consumers {
		known[c.ID] = true
		name := c.Username
		if name == "" {
			name = c.Custom
		}
		if name == "" {
			name = c.ID
		}
		facts := ingest.Facts{}
		if perr == nil {
			facts["network_limited"] = limited["consumer:"+c.ID] || limited[""]
		}
		b.Principals = append(b.Principals, ingest.Principal{Native: c.ID, Name: name, Type: "kong_consumer", Confidence: .95, Method: "platform_type", Source: "kong_db", OwnerTeam: team(c.Tags), Created: unix(c.Created), Facts: facts})
	}
	for _, t := range []struct{ path, typ, word string }{{"/key-auths", "kong_key_auth", "API key"}, {"/jwts", "kong_jwt", "JWT credential"}, {"/basic-auths", "kong_basic_auth", "Basic auth"}, {"/oauth2", "kong_oauth2", "OAuth2 client"}, {"/mtls-auths", "kong_mtls_cert", "Client certificate"}} {
		list, err := k.all(ctx, t.path)
		if code(err) == 404 {
			continue // the plugin is not installed
		}
		if err != nil {
			out.skip(t.word+"s", err)
			continue
		}
		for _, x := range list {
			c := ingest.Credential{Native: x.ID, Name: t.word + " " + x.ID[:min(8, len(x.ID))], Type: t.typ, Store: "kong_db", Created: unix(x.Created), LongLived: x.TTL == nil}
			switch t.typ {
			case "kong_key_auth":
				c.Fingerprint = fingerprint(x.Key)
			case "kong_jwt":
				c.Fingerprint = fingerprint(x.Secret)
			case "kong_oauth2":
				c.Name = x.Client
			case "kong_basic_auth":
				c.Name = x.Username
			case "kong_mtls_cert":
				c.Name, c.LongLived = x.Subject, false
			}
			if x.TTL != nil && *x.TTL > 0 {
				e := time.Now().Add(time.Duration(*x.TTL) * time.Second)
				c.Expires = &e
			}
			if x.Consumer != nil && known[x.Consumer.ID] {
				c.Principal = x.Consumer.ID
			}
			b.Credentials = append(b.Credentials, c)
		}
	}
	return nil
}

// ── Jenkins ─────────────────────────────────────────────────────────────

type jenkins struct{ *client }

func (j *jenkins) check(ctx context.Context) (string, error) {
	var me struct {
		ID   string `json:"id"`
		Name string `json:"fullName"`
	}
	if err := j.get(ctx, "/me/api/json?tree=id,fullName", &me); err != nil {
		return "", err
	}
	return "Signed in as " + me.ID, nil
}

type job struct {
	Name     string `json:"fullName"`
	Class    string `json:"_class"`
	Buildabl *bool  `json:"buildable"`
	Last     *struct {
		At float64 `json:"timestamp"`
	} `json:"lastBuild"`
	Jobs []job `json:"jobs"`
}

func (j *jenkins) read(ctx context.Context, out *Result) error {
	b := out.Batch
	var people struct {
		Users []struct {
			Last *float64 `json:"lastChange"`
			User struct {
				ID   string `json:"id"`
				Name string `json:"fullName"`
				URL  string `json:"absoluteUrl"`
			} `json:"user"`
		} `json:"users"`
	}
	if err := j.get(ctx, "/asynchPeople/api/json?tree=users[lastChange,user[id,fullName,absoluteUrl]]", &people); err != nil {
		return err
	}
	known := map[string]bool{}
	for _, u := range people.Users {
		id := u.User.ID
		if id == "" {
			id = u.User.URL[strings.LastIndex(u.User.URL, "/")+1:]
		}
		if id == "" || known[id] {
			continue
		}
		known[id] = true
		p := ingest.Principal{Native: id, Name: id, Type: "jenkins_user", Human: !machine.MatchString(id), Confidence: .7, Method: "name_pattern", Source: "jenkins"}
		if u.Last != nil {
			p.Active = unix(*u.Last / 1000)
		}
		b.Principals = append(b.Principals, p)
	}

	const fields = "fullName,buildable,lastBuild[timestamp]"
	var root struct {
		Jobs []job `json:"jobs"`
	}
	if err := j.get(ctx, "/api/json?tree=jobs["+fields+",jobs["+fields+",jobs["+fields+",jobs["+fields+"]]]]", &root); err != nil {
		out.skip("Jobs", err)
	}
	var walk func([]job)
	walk = func(list []job) {
		for _, x := range list {
			if strings.HasSuffix(x.Class, "Folder") || len(x.Jobs) > 0 {
				walk(x.Jobs)
				continue
			}
			p := ingest.Principal{Native: "job/" + x.Name, Name: x.Name, Type: "jenkins_pipeline", Confidence: 1, Method: "platform_type", Source: "jenkins", Disabled: x.Buildabl != nil && !*x.Buildabl}
			if x.Last != nil {
				p.Active = unix(x.Last.At / 1000)
			}
			b.Principals = append(b.Principals, p)
		}
	}
	walk(root.Jobs)

	var creds struct {
		Credentials []struct {
			ID, TypeName, DisplayName, Description string
		} `json:"credentials"`
	}
	if err := j.get(ctx, "/credentials/store/system/domain/_/api/json?tree=credentials[id,typeName,displayName,description]", &creds); code(err) != 404 && err != nil {
		out.skip("Stored credentials", err)
	}
	for _, c := range creds.Credentials {
		b.Credentials = append(b.Credentials, ingest.Credential{Native: c.ID, Name: c.ID, Type: "jenkins_credential", Store: "jenkins", LongLived: true, Facts: ingest.Facts{"kind": c.TypeName, "description": c.Description}})
	}

	// rights, when the role strategy plugin is there
	var roles map[string][]struct {
		SID string `json:"sid"`
	}
	if err := j.get(ctx, "/role-strategy/strategy/getAllRoles?type=globalRoles", &roles); err != nil {
		if code(err) != 404 {
			out.skip("Roles", err)
		}
		return nil
	}
	for _, name := range keys(roles) {
		var r struct {
			Permissions map[string]bool `json:"permissionIds"`
		}
		if err := j.get(ctx, "/role-strategy/strategy/getRole?type=globalRoles&roleName="+url.QueryEscape(name), &r); err != nil {
			out.skip("Role "+name, err)
			continue
		}
		admin := r.Permissions["hudson.model.Hudson.Administer"]
		b.Roles = append(b.Roles, ingest.Role{Native: name, Name: name, Type: "jenkins_role", Admin: admin})
		var actions []string
		for _, p := range keys(r.Permissions) {
			l := strings.Split(strings.ReplaceAll(p, "com.cloudbees.plugins.credentials.CredentialsProvider", "Credentials"), ".")
			if r.Permissions[p] && len(l) > 1 {
				actions = append(actions, l[len(l)-2]+"/"+l[len(l)-1])
			}
		}
		if len(actions) > 0 {
			e := ingest.Entitlement{Role: name, Source: "jenkins_permission", Ref: name, Actions: actions, Target: []string{"*"}, Admin: admin}
			if admin {
				e.Actions = []string{"*"}
			}
			b.Entitlements = append(b.Entitlements, e)
		}
		for _, s := range roles[name] {
			if known[s.SID] {
				b.Assignments = append(b.Assignments, ingest.Assignment{Role: name, Principal: s.SID, Scope: "*"})
			}
		}
	}
	return nil
}

func keys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// ── Vault ───────────────────────────────────────────────────────────────

type vault struct{ *client }

func (v *vault) check(ctx context.Context) (string, error) {
	var me struct {
		Data struct {
			Name     string   `json:"display_name"`
			Policies []string `json:"policies"`
		} `json:"data"`
	}
	err := v.get(ctx, "/v1/auth/token/lookup-self", &me)
	if code(err) == 403 {
		return "", ErrSignIn // Vault says forbidden for a token it does not know
	}
	if err != nil {
		return "", err
	}
	return "Signed in as " + me.Data.Name + " with " + strings.Join(me.Data.Policies, ", "), nil
}

func (v *vault) list(ctx context.Context, path string) ([]string, error) {
	var out struct {
		Data struct {
			Keys []string `json:"keys"`
		} `json:"data"`
	}
	err := v.get(ctx, "/v1/"+path+"?list=true", &out)
	if code(err) == 404 {
		return nil, nil // nothing there
	}
	return out.Data.Keys, err
}

var vaultRule = regexp.MustCompile(`(?s)path\s+"([^"]+)"\s*\{(.*?)\}`)
var vaultCaps = regexp.MustCompile(`(?s)capabilities\s*=\s*\[(.*?)\]`)

func (v *vault) read(ctx context.Context, out *Result) error {
	b := out.Batch
	names, err := v.list(ctx, "sys/policies/acl")
	if err != nil {
		out.skip("Policies", err)
	}
	known := map[string]bool{}
	for _, name := range names {
		var p struct {
			Data struct {
				Policy string `json:"policy"`
			} `json:"data"`
		}
		known[name] = true
		b.Roles = append(b.Roles, ingest.Role{Native: name, Name: name, Type: "vault_policy", Admin: name == "root", Builtin: name == "root" || name == "default"})
		if name == "root" {
			b.Entitlements = append(b.Entitlements, ingest.Entitlement{Role: name, Source: "vault_policy_rule", Ref: "root", Actions: []string{"*"}, Target: []string{"*"}, Admin: true})
			continue
		}
		if err := v.get(ctx, "/v1/sys/policies/acl/"+url.PathEscape(name), &p); err != nil {
			out.skip("Policy "+name, err)
			continue
		}
		var clean []string
		for _, l := range strings.Split(p.Data.Policy, "\n") {
			if !strings.HasPrefix(strings.TrimSpace(l), "#") {
				clean = append(clean, l)
			}
		}
		for i, m := range vaultRule.FindAllStringSubmatch(strings.Join(clean, "\n"), -1) {
			caps := vaultCaps.FindStringSubmatch(m[2])
			if caps == nil {
				continue
			}
			e := ingest.Entitlement{Role: name, Source: "vault_policy_rule", Ref: name + " rule " + itoa(i+1), Target: []string{m[1]}}
			for _, c := range strings.Split(caps[1], ",") {
				if c = strings.Trim(strings.TrimSpace(c), `"`); c == "deny" {
					e.Deny = true
				}
				if c != "" {
					e.Actions = append(e.Actions, c+":"+m[1])
				}
			}
			if len(e.Actions) > 0 {
				b.Entitlements = append(b.Entitlements, e)
			}
		}
	}
	give := func(principal string, policies []string) {
		for _, p := range policies {
			if known[p] && p != "default" {
				b.Assignments = append(b.Assignments, ingest.Assignment{Role: p, Principal: principal})
			}
		}
	}

	var mounts struct {
		Data map[string]struct {
			Type string `json:"type"`
		} `json:"data"`
	}
	if err := v.get(ctx, "/v1/sys/auth", &mounts); err != nil {
		out.skip("Auth methods", err)
	}
	for _, mount := range keys(mounts.Data) {
		if mounts.Data[mount].Type != "approle" {
			continue
		}
		path := "auth/" + strings.TrimSuffix(mount, "/") + "/role"
		roles, err := v.list(ctx, path)
		if err != nil {
			out.skip("AppRoles", err)
			continue
		}
		for _, role := range roles {
			var r struct {
				Data struct {
					Policies   []string `json:"token_policies"`
					SecretCIDR []string `json:"secret_id_bound_cidrs"`
					TokenCIDR  []string `json:"token_bound_cidrs"`
					SecretTTL  float64  `json:"secret_id_ttl"`
				} `json:"data"`
			}
			at := path + "/" + url.PathEscape(role)
			if err := v.get(ctx, "/v1/"+at, &r); err != nil {
				out.skip("AppRole "+role, err)
				continue
			}
			native := path + "/" + role
			b.Principals = append(b.Principals, ingest.Principal{Native: native, Name: role, Type: "vault_approle", Path: native, Confidence: 1, Method: "platform_type", Source: "vault_identity", Facts: ingest.Facts{"network_limited": len(r.Data.SecretCIDR)+len(r.Data.TokenCIDR) > 0}})
			give(native, r.Data.Policies)
			ids, err := v.list(ctx, at+"/secret-id")
			if err != nil {
				out.skip("Secret IDs of "+role, err)
				continue
			}
			for _, id := range ids {
				c := ingest.Credential{Native: id, Name: role + " secret ID " + id[:min(8, len(id))], Type: "vault_secret_id", Principal: native, Store: "vault", LongLived: r.Data.SecretTTL == 0}
				var d struct {
					Data struct {
						Created time.Time `json:"creation_time"`
						Expires time.Time `json:"expiration_time"`
					} `json:"data"`
				}
				if err := v.do(ctx, http.MethodPost, "/v1/"+at+"/secret-id-accessor/lookup", nil, map[string]string{"secret_id_accessor": id}, &d); err == nil {
					if c.Created = atTime(d.Data.Created); d.Data.Expires.Year() > 1 {
						c.Expires = &d.Data.Expires
					}
				}
				b.Credentials = append(b.Credentials, c)
			}
		}
	}

	ents, err := v.list(ctx, "identity/entity/id")
	if err != nil {
		out.skip("Entities", err)
	}
	for _, id := range ents {
		var e struct {
			Data struct {
				Name     string    `json:"name"`
				Policies []string  `json:"policies"`
				Disabled bool      `json:"disabled"`
				Created  time.Time `json:"creation_time"`
				Aliases  []struct {
					Mount string `json:"mount_type"`
				} `json:"aliases"`
			} `json:"data"`
		}
		if err := v.get(ctx, "/v1/identity/entity/id/"+url.PathEscape(id), &e); err != nil {
			out.skip("Entity "+id, err)
			continue
		}
		person := false
		for _, a := range e.Data.Aliases {
			person = person || slices.Contains([]string{"oidc", "ldap", "userpass", "okta", "github", "saml"}, a.Mount)
		}
		b.Principals = append(b.Principals, ingest.Principal{Native: id, Name: e.Data.Name, Type: "vault_entity", Human: person && !machine.MatchString(e.Data.Name), Confidence: .8, Method: "sign_in_method", Source: "vault_identity", Disabled: e.Data.Disabled, Created: atTime(e.Data.Created)})
		give(id, e.Data.Policies)
	}

	// root tokens are what matters here; the thousands of short ones are not kept
	tokens, err := v.list(ctx, "auth/token/accessors")
	if err != nil {
		out.skip("Tokens", err)
	}
	for _, a := range tokens[:min(len(tokens), 5000)] {
		var t struct {
			Data struct {
				Name     string   `json:"display_name"`
				Policies []string `json:"policies"`
				Created  float64  `json:"creation_time"`
				TTL      float64  `json:"ttl"`
				Expires  *string  `json:"expire_time"`
			} `json:"data"`
		}
		err := v.do(ctx, http.MethodPost, "/v1/auth/token/lookup-accessor", nil, map[string]string{"accessor": a}, &t)
		if code(err) == 404 || code(err) == 403 && len(b.Credentials) > 0 {
			continue // it ended in the meantime
		}
		if err != nil {
			out.skip("Tokens", err)
			break
		}
		if t.Data.Expires != nil && !slices.Contains(t.Data.Policies, "root") {
			continue
		}
		c := ingest.Credential{Native: a, Name: t.Data.Name + " " + a[:min(8, len(a))], Type: "vault_token", Store: "vault", Created: unix(t.Data.Created), LongLived: t.Data.Expires == nil, Facts: ingest.Facts{"policies": t.Data.Policies}}
		if t.Data.Expires != nil {
			if e, err := time.Parse(time.RFC3339Nano, *t.Data.Expires); err == nil {
				c.Expires = &e
			}
		}
		b.Credentials = append(b.Credentials, c)
	}

	var engines struct {
		Data map[string]struct {
			Type string `json:"type"`
		} `json:"data"`
	}
	if err := v.get(ctx, "/v1/sys/mounts", &engines); err != nil {
		out.skip("Secret engines", err)
	}
	for _, m := range keys(engines.Data) {
		if t := engines.Data[m].Type; !slices.Contains([]string{"system", "identity", "cubbyhole"}, t) {
			b.Resources = append(b.Resources, ingest.Resource{Native: m + "*", Name: strings.TrimSuffix(m, "/"), Type: "vault_mount", Sensitivity: "restricted", Facts: ingest.Facts{"engine": t}})
		}
	}
	return nil
}

func atTime(t time.Time) *time.Time {
	if t.Year() <= 1 {
		return nil
	}
	return &t
}

// ── RabbitMQ ────────────────────────────────────────────────────────────

type rabbitmq struct{ *client }

func (q *rabbitmq) check(ctx context.Context) (string, error) {
	var me struct {
		Name string `json:"name"`
		Tags any    `json:"tags"`
	}
	if err := q.get(ctx, "/api/whoami", &me); err != nil {
		return "", err
	}
	if !strings.Contains(fmt.Sprint(me.Tags), "administrator") {
		return "", fmt.Errorf("%s has no administrator tag, so RabbitMQ does not show it the users", me.Name)
	}
	return "Signed in as " + me.Name, nil
}

func (q *rabbitmq) read(ctx context.Context, out *Result) error {
	b := out.Batch
	var users []struct {
		Name string `json:"name"`
		Tags any    `json:"tags"`
		Hash string `json:"password_hash"`
		Algo string `json:"hashing_algorithm"`
	}
	if err := q.get(ctx, "/api/users", &users); err != nil {
		return err
	}
	var conns []struct {
		User string `json:"user"`
	}
	busy := map[string]int64{}
	if err := q.get(ctx, "/api/connections?columns=user", &conns); err != nil {
		out.skip("Connections", err)
	}
	for _, c := range conns {
		busy[c.User]++
	}
	now := time.Now().UTC()
	tags := map[string]bool{}
	for _, u := range users {
		p := ingest.Principal{Native: u.Name, Name: u.Name, Type: "rmq_user", Confidence: .9, Method: "platform_type", Source: "rabbitmq"}
		if busy[u.Name] > 0 {
			p.Active = &now
		}
		b.Principals = append(b.Principals, p)
		if u.Hash != "" {
			b.Credentials = append(b.Credentials, ingest.Credential{Native: u.Name, Name: u.Name + " password", Type: "rmq_password", Principal: u.Name, Store: "rabbitmq", LongLived: true, Facts: ingest.Facts{"password_hash": u.Algo}})
		}
		for _, t := range words(u.Tags) {
			if !tags[t] {
				tags[t] = true
				b.Roles = append(b.Roles, ingest.Role{Native: t, Name: t, Type: "rmq_tag", Admin: t == "administrator", Builtin: true})
				if t == "administrator" {
					b.Entitlements = append(b.Entitlements, ingest.Entitlement{Role: t, Source: "rmq_permission", Ref: "administrator tag", Actions: []string{"*"}, Target: []string{"*"}, Admin: true})
				}
			}
			b.Assignments = append(b.Assignments, ingest.Assignment{Role: t, Principal: u.Name})
		}
	}
	var perms []struct{ User, Vhost, Configure, Write, Read string }
	if err := q.get(ctx, "/api/permissions", &perms); err != nil {
		out.skip("Permissions", err)
	}
	for _, p := range perms {
		for verb, pattern := range map[string]string{"configure": p.Configure, "write": p.Write, "read": p.Read} {
			if pattern == "" || pattern == "^$" {
				continue
			}
			target := p.Vhost + "/" + pattern
			if pattern == ".*" {
				target = p.Vhost + "/*"
			}
			b.Entitlements = append(b.Entitlements, ingest.Entitlement{Principal: p.User, Source: "rmq_permission", Ref: p.Vhost + " " + verb, Actions: []string{verb}, Target: []string{target}})
		}
	}
	slices.SortFunc(b.Entitlements, func(x, y ingest.Entitlement) int { return strings.Compare(x.Principal+x.Ref, y.Principal+y.Ref) })
	var hosts []struct {
		Name string `json:"name"`
	}
	if err := q.get(ctx, "/api/vhosts?columns=name", &hosts); err != nil {
		out.skip("Virtual hosts", err)
	}
	for _, h := range hosts {
		b.Resources = append(b.Resources, ingest.Resource{Native: h.Name + "/*", Name: h.Name, Type: "rmq_vhost", Sensitivity: "internal"})
	}
	return nil
}

func words(v any) []string {
	var out []string
	switch v := v.(type) {
	case string:
		for _, s := range strings.Split(v, ",") {
			if s = strings.TrimSpace(s); s != "" {
				out = append(out, s)
			}
		}
	case []any:
		for _, s := range v {
			if s, ok := s.(string); ok && s != "" {
				out = append(out, s)
			}
		}
	}
	return out
}
