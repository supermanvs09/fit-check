package connectors

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/ingest"
)

type kubernetes struct{ *client }

type kmeta struct {
	Name        string            `json:"name"`
	Namespace   string            `json:"namespace"`
	Created     time.Time         `json:"creationTimestamp"`
	Labels      map[string]string `json:"labels"`
	Annotations map[string]string `json:"annotations"`
	Owners      []struct {
		Kind string `json:"kind"`
	} `json:"ownerReferences"`
}

type kobject struct {
	Meta      kmeta `json:"metadata"`
	Automount *bool `json:"automountServiceAccountToken"`
	Rules     []struct {
		Verbs     []string `json:"verbs"`
		Resources []string `json:"resources"`
		Groups    []string `json:"apiGroups"`
		Names     []string `json:"resourceNames"`
		URLs      []string `json:"nonResourceURLs"`
	} `json:"rules"`
	RoleRef struct {
		Kind string `json:"kind"`
		Name string `json:"name"`
	} `json:"roleRef"`
	Subjects []struct {
		Kind      string `json:"kind"`
		Name      string `json:"name"`
		Namespace string `json:"namespace"`
	} `json:"subjects"`
	Spec struct {
		Template    kpod `json:"template"`
		JobTemplate struct {
			Spec struct {
				Template kpod `json:"template"`
			} `json:"spec"`
		} `json:"jobTemplate"`
	} `json:"spec"`
}

type kpod struct {
	Spec struct {
		Account   string `json:"serviceAccountName"`
		Automount *bool  `json:"automountServiceAccountToken"`
	} `json:"spec"`
}

// all reads a list page by page. For secrets it asks for the metadata only,
// so their values never leave the cluster.
func (k *kubernetes) all(ctx context.Context, path string, metaOnly bool, query string) ([]kobject, error) {
	var out []kobject
	next := ""
	head := http.Header{}
	if metaOnly {
		head.Set("Accept", "application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1")
	}
	for {
		var page struct {
			Meta struct {
				Continue string `json:"continue"`
			} `json:"metadata"`
			Items []kobject `json:"items"`
		}
		q := "?limit=500" + query
		if next != "" {
			q += "&continue=" + url.QueryEscape(next)
		}
		if err := k.do(ctx, http.MethodGet, path+q, head, nil, &page); err != nil {
			return nil, err
		}
		out = append(out, page.Items...)
		if next = page.Meta.Continue; next == "" {
			return out, nil
		}
	}
}

func (k *kubernetes) check(ctx context.Context) (string, error) {
	var v struct {
		Version string `json:"gitVersion"`
	}
	if err := k.get(ctx, "/version", &v); err != nil {
		return "", err
	}
	if _, err := k.all(ctx, "/api/v1/serviceaccounts", false, ""); err != nil {
		return "", err
	}
	return "Kubernetes " + v.Version, nil
}

const rbac = "/apis/rbac.authorization.k8s.io/v1/"

func account(ns, name string) string { return "system:serviceaccount:" + ns + ":" + name }

func owner(m kmeta) string {
	for _, l := range []map[string]string{m.Labels, m.Annotations} {
		for _, key := range []string{"team", "owner", "app.kubernetes.io/team"} {
			if l[key] != "" {
				return l[key]
			}
		}
	}
	return ""
}

func (k *kubernetes) read(ctx context.Context, out *Result) error {
	b := out.Batch
	accounts, err := k.all(ctx, "/api/v1/serviceaccounts", false, "")
	if err != nil {
		return err
	}
	known := map[string]int{}
	groups := map[string][]string{}
	for _, a := range accounts {
		n := account(a.Meta.Namespace, a.Meta.Name)
		known[n] = len(b.Principals)
		groups["system:serviceaccounts"] = append(groups["system:serviceaccounts"], n)
		groups["system:serviceaccounts:"+a.Meta.Namespace] = append(groups["system:serviceaccounts:"+a.Meta.Namespace], n)
		groups["system:authenticated"] = append(groups["system:authenticated"], n)
		facts := ingest.Facts{"namespace": a.Meta.Namespace, "automount_token": a.Automount == nil || *a.Automount}
		b.Principals = append(b.Principals, ingest.Principal{Native: n, Name: a.Meta.Name, Type: "k8s_service_account", Path: a.Meta.Namespace + "/" + a.Meta.Name, Confidence: 1, Method: "platform_type", Source: "etcd", OwnerTeam: owner(a.Meta), Created: at(a.Meta.Created), Facts: facts})
		if role := a.Meta.Annotations["eks.amazonaws.com/role-arn"]; role != "" {
			facts["aws_role"] = role
		}
	}

	// what runs, and as whom
	for _, w := range []struct{ kind, path string }{{"Deployment", "/apis/apps/v1/deployments"}, {"StatefulSet", "/apis/apps/v1/statefulsets"}, {"DaemonSet", "/apis/apps/v1/daemonsets"}, {"CronJob", "/apis/batch/v1/cronjobs"}} {
		list, err := k.all(ctx, w.path, false, "")
		if err != nil {
			out.skip(w.kind+"s", err)
			continue
		}
		for _, o := range list {
			pod := o.Spec.Template
			if w.kind == "CronJob" {
				pod = o.Spec.JobTemplate.Spec.Template
			}
			native := strings.ToLower(w.kind) + "/" + o.Meta.Namespace + "/" + o.Meta.Name
			b.Principals = append(b.Principals, ingest.Principal{Native: native, Name: o.Meta.Name, Type: "k8s_workload", Path: o.Meta.Namespace + "/" + o.Meta.Name, Confidence: 1, Method: "platform_type", Source: "etcd", OwnerTeam: owner(o.Meta), Created: at(o.Meta.Created),
				Facts: ingest.Facts{"namespace": o.Meta.Namespace, "kind": w.kind}})
			name := pod.Spec.Account
			if name == "" {
				name = "default"
			}
			if n := account(o.Meta.Namespace, name); has(known, n) {
				b.Bindings = append(b.Bindings, ingest.Binding{Principal: n, Type: "k8s_pod_sa_mount", Workload: native, Kind: "k8s_workload"})
			}
		}
	}

	if err := k.access(ctx, out, known, groups); err != nil {
		return err
	}

	if spaces, err := k.all(ctx, "/api/v1/namespaces", true, ""); err != nil {
		out.skip("Namespaces", err)
	} else {
		for _, n := range spaces {
			b.Resources = append(b.Resources, ingest.Resource{Native: "namespaces/" + n.Meta.Name, Name: n.Meta.Name, Type: "k8s_namespace", Sensitivity: "internal", OwnerTeam: owner(n.Meta)})
		}
	}

	const token, cert = "kubernetes.io/service-account-token", "kubernetes.io/tls"
	for _, s := range []struct{ filter, typ string }{{"type=" + token, "k8s_sa_token_secret"}, {"type=" + cert, "k8s_client_cert"}, {"type!=" + token + ",type!=" + cert, "k8s_secret"}} {
		list, err := k.all(ctx, "/api/v1/secrets", true, "&fieldSelector="+url.QueryEscape(s.filter))
		if err != nil {
			out.skip("Secret names", err)
			break
		}
		for _, o := range list {
			if o.Meta.Labels["owner"] == "helm" { // release notes of Helm, not secrets
				continue
			}
			c := ingest.Credential{Native: o.Meta.Namespace + "/" + o.Meta.Name, Name: o.Meta.Name, Type: s.typ, Store: "k8s_etcd", Created: at(o.Meta.Created), LongLived: s.typ != "k8s_client_cert", OwnerTeam: owner(o.Meta), Facts: ingest.Facts{"namespace": o.Meta.Namespace}}
			if n := account(o.Meta.Namespace, o.Meta.Annotations["kubernetes.io/service-account.name"]); s.typ == "k8s_sa_token_secret" && has(known, n) {
				c.Principal = n
			}
			if o.Meta.Annotations["cert-manager.io/certificate-name"] != "" {
				c.Facts["auto_renew"] = true
			}
			b.Credentials = append(b.Credentials, c)
		}
	}
	return nil
}

func has[V any](m map[string]V, k string) bool { _, ok := m[k]; return ok }

func at(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}

// access reads roles and who holds them. A cluster role that is given inside
// one namespace is a different right than the same role everywhere, so it
// becomes a role of its own.
func (k *kubernetes) access(ctx context.Context, out *Result, known map[string]int, groups map[string][]string) error {
	b := out.Batch
	roles := map[string]kobject{} // "ns/name" or "/name"
	for _, path := range []string{"clusterroles", "roles"} {
		list, err := k.all(ctx, rbac+path, false, "")
		if err != nil {
			out.skip("Roles", err)
			return nil
		}
		for _, r := range list {
			roles[r.Meta.Namespace+"/"+r.Meta.Name] = r
		}
	}
	made, grouped := map[string]bool{}, map[string]bool{}
	for _, path := range []string{"clusterrolebindings", "rolebindings"} {
		list, err := k.all(ctx, rbac+path, false, "")
		if err != nil {
			out.skip("Role bindings", err)
			return nil
		}
		for _, bind := range list {
			ns, from := bind.Meta.Namespace, "/"
			if bind.RoleRef.Kind == "Role" {
				from = ns + "/"
			}
			role, ok := roles[from+bind.RoleRef.Name]
			if !ok {
				continue
			}
			native, name, typ, target := bind.RoleRef.Name, bind.RoleRef.Name, "k8s_clusterrole", "*"
			if bind.RoleRef.Kind == "Role" {
				native, typ = ns+"/"+name, "k8s_role"
			}
			if ns != "" {
				target = "namespaces/" + ns
				if typ == "k8s_clusterrole" {
					native, name = name+"@"+ns, name+" ("+ns+")"
				}
			}
			used := false
			for _, s := range bind.Subjects {
				a := ingest.Assignment{Role: native, Scope: target}
				switch s.Kind {
				case "ServiceAccount":
					sns := s.Namespace
					if sns == "" {
						sns = ns
					}
					if a.Principal = account(sns, s.Name); !has(known, a.Principal) {
						continue
					}
				case "Group":
					members := groups[s.Name]
					if members == nil { // a group of people from outside; the cluster does not know its members
						continue
					}
					a.Group = s.Name
					if !grouped[s.Name] {
						grouped[s.Name] = true
						b.Groups = append(b.Groups, ingest.Group{Native: s.Name, Name: s.Name, Members: members})
					}
				default:
					continue
				}
				used = true
				if !slices.ContainsFunc(b.Assignments, func(x ingest.Assignment) bool {
					return x.Role == a.Role && x.Principal == a.Principal && x.Group == a.Group
				}) {
					b.Assignments = append(b.Assignments, a)
				}
			}
			if !used || made[native] {
				continue
			}
			made[native] = true
			admin := false
			for i, r := range role.Rules {
				var actions []string
				for _, res := range r.Resources {
					for _, v := range r.Verbs {
						if v == "*" && res == "*" {
							actions = append(actions, "*")
							continue
						}
						actions = append(actions, v+":"+res)
					}
				}
				if len(actions) == 0 {
					continue // only addresses such as /healthz
				}
				e := ingest.Entitlement{Role: native, Source: "k8s_rbac_rule", Ref: name + " rule " + itoa(i+1), Actions: actions, Target: []string{target}}
				if len(r.Names) > 0 {
					e.Conditions = ingest.Facts{"names": r.Names}
				}
				if slices.Contains(actions, "*") && slices.Contains(r.Groups, "*") && ns == "" {
					e.Admin, admin = true, true
				}
				b.Entitlements = append(b.Entitlements, e)
			}
			b.Roles = append(b.Roles, ingest.Role{Native: native, Name: name, Type: typ, Scope: target, Admin: admin, Builtin: role.Meta.Labels["kubernetes.io/bootstrapping"] != ""})
		}
	}
	return nil
}
