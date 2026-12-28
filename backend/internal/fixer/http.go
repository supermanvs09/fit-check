package fixer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/deepalgorithms/nhi/internal/connectors"
)

func unknown(j Job) error { return fmt.Errorf("this service does not know the change %s", j.Action) }

// ── Kubernetes ──────────────────────────────────────────────────────────

type cluster struct{ *web }

func (k *cluster) check(ctx context.Context) []connectors.Step {
	out := []connectors.Step{}
	for _, verb := range []string{"get", "patch"} {
		var v struct {
			Status struct {
				Allowed bool `json:"allowed"`
			} `json:"status"`
		}
		ask := map[string]any{"apiVersion": "authorization.k8s.io/v1", "kind": "SelfSubjectAccessReview", "spec": map[string]any{"resourceAttributes": map[string]any{"verb": verb, "resource": "serviceaccounts"}}}
		title := map[string]string{"get": "It may read service accounts", "patch": "It may change service accounts"}[verb]
		if _, err := k.ask(ctx, title, http.MethodPost, "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", ask, &v); err != nil {
			return append(out, failed("Signing in works", err))
		}
		if len(out) == 0 {
			out = append(out, connectors.Step{Title: "Signing in works", OK: true})
		}
		if !v.Status.Allowed {
			out = append(out, failed(title, errors.New("the cluster says no")))
			continue
		}
		out = append(out, connectors.Step{Title: title, OK: true})
	}
	return out
}

func (k *cluster) path(j Job) (string, error) {
	p := strings.Split(j.Native, ":") // system:serviceaccount:namespace:name
	if len(p) != 4 || p[2] == "" || p[3] == "" {
		return "", errors.New("the name of the service account is not complete")
	}
	return "/api/v1/namespaces/" + url.PathEscape(p[2]) + "/serviceaccounts/" + url.PathEscape(p[3]), nil
}

type automount struct {
	Automount *bool `json:"automountServiceAccountToken"`
}

func (k *cluster) set(ctx context.Context, at string, v *bool, log Trace) error {
	var got automount
	id, err := k.ask(ctx, "Change the service account", http.MethodPatch, at, map[string]any{"automountServiceAccountToken": v}, &got, "Content-Type", "application/merge-patch+json")
	if err != nil {
		return err
	}
	log("Changed automountServiceAccountToken", id)
	if (v == nil) != (got.Automount == nil) || v != nil && *v != *got.Automount {
		return errors.New("the cluster accepted the change but did not keep it. Something else may manage this account")
	}
	return nil
}

func (k *cluster) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	if j.Action != "kubernetes.no_token" {
		return unknown(j)
	}
	at, err := k.path(j)
	if err != nil {
		return err
	}
	var was automount
	id, err := k.ask(ctx, "Read the service account", http.MethodGet, at, nil, &was)
	if err != nil {
		return err
	}
	log("Read the service account", id)
	if was.Automount != nil && !*was.Automount {
		return ErrSame
	}
	if err := keep(State{"automount": was.Automount}); err != nil {
		return err
	}
	no := false
	return k.set(ctx, at, &no, log)
}

func (k *cluster) undo(ctx context.Context, j Job, before State, log Trace) error {
	at, err := k.path(j)
	if err != nil {
		return err
	}
	var v *bool
	if b, ok := before["automount"].(bool); ok {
		v = &b
	}
	return k.set(ctx, at, v, log)
}

// ── Entra ID ────────────────────────────────────────────────────────────

type entra struct {
	*web
	id, key string
	roles   []string
}

func (e *entra) in(ctx context.Context) error {
	if e.head.Get("Authorization") != "" {
		return nil
	}
	form := url.Values{"client_id": {e.id}, "client_secret": {e.key}, "grant_type": {"client_credentials"}, "scope": {"https://graph.microsoft.com/.default"}}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, loginHost+"/"+url.PathEscape(e.t.Scope)+"/oauth2/v2.0/token", strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := e.http.Do(r)
	if err != nil {
		return connectors.Reach(err)
	}
	defer res.Body.Close()
	var v struct {
		Token string `json:"access_token"`
	}
	if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&v) != nil || v.Token == "" {
		return errors.New("Entra ID refused the sign-in")
	}
	e.head.Set("Authorization", "Bearer "+v.Token)
	if p := strings.Split(v.Token, "."); len(p) == 3 { // only to show what it may do; Entra ID decides
		var c struct {
			Roles []string `json:"roles"`
		}
		if b, err := base64.RawURLEncoding.DecodeString(p[1]); err == nil && json.Unmarshal(b, &c) == nil {
			e.roles = c.Roles
		}
	}
	return nil
}

func (e *entra) check(ctx context.Context) []connectors.Step {
	if err := e.in(ctx); err != nil {
		return []connectors.Step{failed("Signing in works", err)}
	}
	out := []connectors.Step{{Title: "Signing in works", OK: true}}
	for _, x := range [][2]string{{"Application.ReadWrite.All", "It may change applications"}, {"User.EnableDisableAccount.All", "It may switch accounts off"}} {
		s := connectors.Step{Title: x[1], OK: slices.Contains(e.roles, x[0]), Detail: x[0]}
		if !s.OK {
			s.Detail = "The permission " + x[0] + " is missing, or nobody gave consent to it"
		}
		out = append(out, s)
	}
	return out
}

// property is the address of the object and the setting that a change is about.
func (e *entra) property(j Job) (path, name string, want any) {
	id := url.PathEscape(j.Native)
	switch j.Action {
	case "entra.own_tenant_only":
		return "/applications/" + id, "signInAudience", "AzureADMyOrg"
	case "entra.disable_app":
		return "/servicePrincipals/" + id, "accountEnabled", false
	case "entra.disable_user":
		return "/users/" + id, "accountEnabled", false
	}
	return "", "", nil
}

func (e *entra) read(ctx context.Context, path, name string, log Trace) (any, error) {
	v := map[string]any{}
	id, err := e.ask(ctx, "Read "+name, http.MethodGet, path+"?$select=id,"+name, nil, &v)
	if err == nil {
		log("Read "+name, id)
	}
	return v[name], err
}

func (e *entra) set(ctx context.Context, path, name string, want any, log Trace) error {
	id, err := e.ask(ctx, "Change "+name, http.MethodPatch, path, map[string]any{name: want}, nil)
	if err == nil {
		log(fmt.Sprintf("Set %s to %v", name, want), id)
	}
	return err
}

func (e *entra) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	if err := e.in(ctx); err != nil {
		return err
	}
	if j.Action == "entra.remove_secret" {
		if j.Owner == "" {
			return errors.New("the application of this secret is not known")
		}
		app := "/applications/" + url.PathEscape(j.Owner)
		var v struct {
			Secrets []struct {
				ID string `json:"keyId"`
			} `json:"passwordCredentials"`
		}
		id, err := e.ask(ctx, "Read the secrets of the application", http.MethodGet, app+"?$select=id,passwordCredentials", nil, &v)
		if err != nil {
			return err
		}
		log("Read the secrets of the application", id)
		if !slices.ContainsFunc(v.Secrets, func(s struct {
			ID string `json:"keyId"`
		}) bool {
			return s.ID == j.Native
		}) {
			return ErrSame
		}
		if err := keep(State{}); err != nil {
			return err
		}
		id, err = e.ask(ctx, "Remove the client secret", http.MethodPost, app+"/removePassword", map[string]string{"keyId": j.Native}, nil)
		if err == nil {
			log("Removed the client secret", id)
		}
		return err
	}
	path, name, want := e.property(j)
	if path == "" {
		return unknown(j)
	}
	was, err := e.read(ctx, path, name, log)
	if err != nil {
		return err
	}
	if was == want {
		return ErrSame
	}
	if err := keep(State{"was": was}); err != nil {
		return err
	}
	return e.set(ctx, path, name, want, log)
}

func (e *entra) undo(ctx context.Context, j Job, before State, log Trace) error {
	if err := e.in(ctx); err != nil {
		return err
	}
	path, name, _ := e.property(j)
	if path == "" || before["was"] == nil {
		return errors.New("what was there before is not known")
	}
	return e.set(ctx, path, name, before["was"], log)
}

// ── Okta ────────────────────────────────────────────────────────────────

type okta struct{ *web }

func (o *okta) check(ctx context.Context) []connectors.Step {
	var me struct {
		Profile struct {
			Login string `json:"login"`
		} `json:"profile"`
	}
	if _, err := o.ask(ctx, "Signing in", http.MethodGet, "/api/v1/users/me", nil, &me); err != nil {
		return []connectors.Step{failed("Signing in works", err)}
	}
	return []connectors.Step{{Title: "Signing in works", OK: true, Detail: "As " + me.Profile.Login}}
}

type lifecycle struct {
	Status string `json:"status"`
}

func (o *okta) steps(j Job) (path, off, on, want string) {
	id := url.PathEscape(j.Native)
	switch j.Action {
	case "okta.suspend_user":
		return "/api/v1/users/" + id, "suspend", "unsuspend", "SUSPENDED"
	case "okta.deactivate_app":
		return "/api/v1/apps/" + id, "deactivate", "activate", "INACTIVE"
	}
	return "", "", "", ""
}

func (o *okta) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	if j.Action == "okta.revoke_token" {
		if err := keep(State{}); err != nil {
			return err
		}
		id, err := o.ask(ctx, "Revoke the token", http.MethodDelete, "/api/v1/api-tokens/"+url.PathEscape(j.Native), nil, nil)
		if gone(err) {
			return ErrSame
		}
		if err == nil {
			log("Revoked the token", id)
		}
		return err
	}
	path, off, _, want := o.steps(j)
	if path == "" {
		return unknown(j)
	}
	var was lifecycle
	id, err := o.ask(ctx, "Read the status", http.MethodGet, path, nil, &was)
	if err != nil {
		return err
	}
	log("Read the status: "+was.Status, id)
	if was.Status == want || was.Status == "DEPROVISIONED" {
		return ErrSame
	}
	if was.Status != "ACTIVE" {
		return fmt.Errorf("Okta says the status is %s. Only something active can be switched off this way", was.Status)
	}
	if err := keep(State{"status": was.Status}); err != nil {
		return err
	}
	id, err = o.ask(ctx, "Switch it off", http.MethodPost, path+"/lifecycle/"+off, map[string]any{}, nil)
	if err == nil {
		log("Called lifecycle/"+off, id)
	}
	return err
}

func (o *okta) undo(ctx context.Context, j Job, _ State, log Trace) error {
	path, _, on, _ := o.steps(j)
	if path == "" {
		return unknown(j)
	}
	id, err := o.ask(ctx, "Switch it on again", http.MethodPost, path+"/lifecycle/"+on, map[string]any{}, nil)
	if err == nil {
		log("Called lifecycle/"+on, id)
	}
	return err
}

// ── Vault ───────────────────────────────────────────────────────────────

type vault struct{ *web }

type token struct {
	Data struct {
		Accessor string `json:"accessor"`
		Name     string `json:"display_name"`
	} `json:"data"`
	Request string `json:"request_id"`
}

func (v *vault) check(ctx context.Context) []connectors.Step {
	var me token
	if _, err := v.ask(ctx, "Signing in", http.MethodGet, "/v1/auth/token/lookup-self", nil, &me); err != nil {
		return []connectors.Step{failed("Signing in works", err)}
	}
	out := []connectors.Step{{Title: "Signing in works", OK: true, Detail: "As " + me.Data.Name}}
	const path = "auth/token/revoke-accessor"
	var may map[string]any
	if _, err := v.ask(ctx, "Read what it may do", http.MethodPost, "/v1/sys/capabilities-self", map[string]any{"paths": []string{path}}, &may); err != nil {
		return append(out, failed("It may revoke tokens", err))
	}
	caps := words(may[path])
	if len(caps) == 0 {
		if d, ok := may["data"].(map[string]any); ok {
			caps = words(d[path])
		}
	}
	if !slices.Contains(caps, "update") && !slices.Contains(caps, "root") {
		return append(out, failed("It may revoke tokens", errors.New("its policy does not allow update on "+path)))
	}
	return append(out, connectors.Step{Title: "It may revoke tokens", OK: true})
}

func (v *vault) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	if j.Action != "vault.revoke_token" {
		return unknown(j)
	}
	var me, it token
	if _, err := v.ask(ctx, "Signing in", http.MethodGet, "/v1/auth/token/lookup-self", nil, &me); err != nil {
		return err
	}
	if me.Data.Accessor == j.Native {
		return errors.New("this is the token the fix signs in with. Give the one-click fix another one first")
	}
	_, err := v.ask(ctx, "Look the token up", http.MethodPost, "/v1/auth/token/lookup-accessor", map[string]string{"accessor": j.Native}, &it)
	var a *answer
	if gone(err) || errors.As(err, &a) && a.Code == 400 { // Vault says 400 or 403 for an accessor it does not know, by version
		return ErrSame
	}
	if err != nil {
		return err
	}
	log("Looked the token up", it.Request)
	if err := keep(State{}); err != nil {
		return err
	}
	if _, err := v.ask(ctx, "Revoke the token", http.MethodPost, "/v1/auth/token/revoke-accessor", map[string]string{"accessor": j.Native}, nil); err != nil {
		return err
	}
	log("Revoked the token by its accessor", "")
	return nil
}

func (v *vault) undo(context.Context, Job, State, Trace) error { return errNoUndo }

var errNoUndo = errors.New("this change cannot be taken back")

// ── RabbitMQ ────────────────────────────────────────────────────────────

type rabbit struct{ *web }

func (r *rabbit) me(ctx context.Context) (string, []string, error) {
	var v struct {
		Name string `json:"name"`
		Tags any    `json:"tags"`
	}
	_, err := r.ask(ctx, "Signing in", http.MethodGet, "/api/whoami", nil, &v)
	return v.Name, words(v.Tags), err
}

func (r *rabbit) check(ctx context.Context) []connectors.Step {
	name, tags, err := r.me(ctx)
	if err != nil {
		return []connectors.Step{failed("Signing in works", err)}
	}
	out := []connectors.Step{{Title: "Signing in works", OK: true, Detail: "As " + name}}
	if !slices.Contains(tags, "administrator") {
		return append(out, failed("It may change users", errors.New(name+" has no administrator tag")))
	}
	return append(out, connectors.Step{Title: "It may change users", OK: true})
}

// tag writes the tags of a user. RabbitMQ wants its password hash with them,
// which is read, sent back and forgotten.
func (r *rabbit) tag(ctx context.Context, at string, change func([]string) []string, keep func(State) error, log Trace) error {
	var u map[string]any
	if _, err := r.ask(ctx, "Read the user", http.MethodGet, at, nil, &u); err != nil {
		return err
	}
	log("Read the user", "")
	was := words(u["tags"])
	now := change(slices.Clone(was))
	if slices.Equal(was, now) {
		return ErrSame
	}
	if keep != nil {
		if err := keep(State{"tags": was}); err != nil {
			return err
		}
	}
	body := map[string]any{"tags": strings.Join(now, ",")}
	for _, k := range []string{"password_hash", "hashing_algorithm"} {
		if v, ok := u[k]; ok {
			body[k] = v
		}
	}
	if _, ok := body["password_hash"]; !ok {
		return errors.New("RabbitMQ did not say how the password is kept, and without that it would be lost")
	}
	if _, err := r.ask(ctx, "Change the tags", http.MethodPut, at, body, nil); err != nil {
		return err
	}
	log("Set the tags to "+map[bool]string{true: "none", false: strings.Join(now, ", ")}[len(now) == 0], "")
	return nil
}

func (r *rabbit) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	name, _, err := r.me(ctx)
	if err != nil {
		return err
	}
	if name == j.Native {
		return errors.New("this is the user the fix signs in with. Give the one-click fix another one first")
	}
	at := "/api/users/" + url.PathEscape(j.Native)
	switch j.Action {
	case "rabbitmq.no_admin":
		return r.tag(ctx, at, func(l []string) []string {
			return slices.DeleteFunc(l, func(s string) bool { return s == "administrator" })
		}, keep, log)
	case "rabbitmq.delete_guest":
		if j.Native != "guest" {
			return unknown(j)
		}
		if err := keep(State{}); err != nil {
			return err
		}
		if _, err := r.ask(ctx, "Delete the user", http.MethodDelete, at, nil, nil); gone(err) {
			return ErrSame
		} else if err != nil {
			return err
		}
		log("Deleted the user guest", "")
		return nil
	}
	return unknown(j)
}

func (r *rabbit) undo(ctx context.Context, j Job, before State, log Trace) error {
	if j.Action != "rabbitmq.no_admin" {
		return errNoUndo
	}
	err := r.tag(ctx, "/api/users/"+url.PathEscape(j.Native), func([]string) []string { return words(before["tags"]) }, nil, log)
	if errors.Is(err, ErrSame) {
		return nil
	}
	return err
}

// ── Kong ────────────────────────────────────────────────────────────────

type kong struct{ *web }

func (k *kong) check(ctx context.Context) []connectors.Step {
	if _, err := k.ask(ctx, "Signing in", http.MethodGet, "/consumers?size=1", nil, nil); err != nil {
		return []connectors.Step{failed("The Admin API answers", err)}
	}
	return []connectors.Step{{Title: "The Admin API answers", OK: true}}
}

func (k *kong) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	if j.Action != "kong.delete_key" {
		return unknown(j)
	}
	if j.Owner == "" {
		return errors.New("the consumer of this key is not known")
	}
	if err := keep(State{}); err != nil {
		return err
	}
	id, err := k.ask(ctx, "Delete the key", http.MethodDelete, "/consumers/"+url.PathEscape(j.Owner)+"/key-auth/"+url.PathEscape(j.Native), nil, nil)
	if gone(err) {
		return ErrSame
	}
	if err == nil {
		log("Deleted the key", id)
	}
	return err
}

func (k *kong) undo(context.Context, Job, State, Trace) error { return errNoUndo }
