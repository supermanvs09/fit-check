package connectors

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/ingest"
)

const hidden = "TOP-SECRET-VALUE-0123456789" // must never leave a reader

// platform is a stand-in that answers with fixed text and refuses everybody
// without the right sign-in.
func platform(t *testing.T, ok func(*http.Request) bool, pages map[string]string) string {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !ok(r) {
			w.WriteHeader(401)
			return
		}
		if r.Method != "GET" && !strings.Contains(r.URL.Path, "lookup") {
			t.Errorf("the reader sent %s %s", r.Method, r.URL.Path)
		}
		body, found := pages[r.URL.RequestURI()]
		if !found {
			body, found = pages[r.URL.Path]
		}
		if !found {
			w.WriteHeader(404)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(s.Close)
	return s.URL
}

func read(t *testing.T, platform, endpoint, scope, secret string) *Result {
	t.Helper()
	t.Setenv("NHI_READER_ACME__X", secret)
	r, err := Read(t.Context(), Target{Platform: platform, Endpoint: endpoint, Scope: scope, Ref: "env:NHI_READER_ACME__X", Workspace: "acme", Private: true})
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(r)
	if strings.Contains(string(raw), hidden) {
		t.Errorf("a secret value left the reader: %s", raw)
	}
	t.Setenv("NHI_READER_ACME__X", "wrong:wrong")
	if _, err := Read(t.Context(), Target{Platform: platform, Endpoint: endpoint, Scope: scope, Ref: "env:NHI_READER_ACME__X", Workspace: "acme", Private: true}); !errors.Is(err, ErrSignIn) {
		t.Errorf("a wrong sign-in gave %v", err)
	}
	return r
}

func principal(t *testing.T, r *Result, name string) ingest.Principal {
	t.Helper()
	for _, p := range r.Batch.Principals {
		if p.Name == name {
			return p
		}
	}
	t.Fatalf("%s was not found", name)
	return ingest.Principal{}
}

func credential(t *testing.T, r *Result, native string) ingest.Credential {
	t.Helper()
	for _, c := range r.Batch.Credentials {
		if c.Native == native {
			return c
		}
	}
	t.Fatalf("credential %s was not found", native)
	return ingest.Credential{}
}

func complete(t *testing.T, r *Result) {
	t.Helper()
	if !r.Complete {
		t.Errorf("not complete: %v", r.Missing)
	}
}

func TestKong(t *testing.T) {
	at := platform(t, func(r *http.Request) bool { return r.Header.Get("Kong-Admin-Token") == "good" }, map[string]string{
		"/consumers":                     `{"data":[{"id":"c1","username":"shop-app","tags":["team:Storefront"],"created_at":1700000000}],"offset":"p2"}`,
		"/consumers?size=1000&offset=p2": `{"data":[{"id":"c2","custom_id":"partner"}]}`,
		"/services":                      `{"data":[{"id":"s1","name":"orders"},{"id":"s2","name":"legacy"}]}`,
		"/routes":                        `{"data":[{"id":"r1","paths":["/orders"],"service":{"id":"s1"}},{"id":"r2","paths":["/old"],"service":{"id":"s2"}}]}`,
		"/plugins":                       `{"data":[{"id":"p1","name":"key-auth","enabled":true,"service":{"id":"s1"}},{"id":"p2","name":"ip-restriction","consumer":{"id":"c1"},"config":{"allow":["10.0.0.0/8"]}}]}`,
		"/key-auths":                     `{"data":[{"id":"k1","key":"` + hidden + `","consumer":{"id":"c1"},"created_at":1700000000}]}`,
		"/basic-auths":                   `{"data":[{"id":"b1","username":"partner","password":"` + hidden + `","consumer":{"id":"c2"}}]}`,
	})
	r := read(t, "kong", at, "default", "good")
	complete(t, r)
	if p := principal(t, r, "shop-app"); p.OwnerTeam != "Storefront" || p.Facts["network_limited"] != true {
		t.Errorf("%+v", p)
	}
	principal(t, r, "partner")
	if l := principal(t, r, "legacy").Facts["auth_plugins"]; len(l.([]any)) != 0 {
		t.Errorf("the open service asks for %v", l)
	}
	if k := credential(t, r, "k1"); k.Principal != "c1" || k.Fingerprint == "" {
		t.Errorf("%+v", k)
	}
}

func TestJenkins(t *testing.T) {
	at := platform(t, func(r *http.Request) bool { u, p, _ := r.BasicAuth(); return u == "reader" && p == "good" }, map[string]string{
		"/me/api/json":           `{"id":"reader","fullName":"Reader"}`,
		"/asynchPeople/api/json": `{"users":[{"lastChange":1760000000000,"user":{"id":"svc-deploy","fullName":"Deploy"}},{"user":{"id":"maya","fullName":"Maya"}}]}`,
		"/api/json":              `{"jobs":[{"_class":"com.cloudbees.hudson.plugins.folder.Folder","fullName":"shop","jobs":[{"_class":"WorkflowJob","fullName":"shop/web","buildable":true,"lastBuild":{"timestamp":1760000000000}}]}]}`,
		"/credentials/store/system/domain/_/api/json":                      `{"credentials":[{"id":"aws-deploy","typeName":"Secret text","displayName":"aws","description":"deploys"}]}`,
		"/role-strategy/strategy/getAllRoles":                              `{"admin":[{"sid":"svc-deploy"}],"reader":[{"sid":"maya"}]}`,
		"/role-strategy/strategy/getRole?type=globalRoles&roleName=admin":  `{"permissionIds":{"hudson.model.Hudson.Administer":true}}`,
		"/role-strategy/strategy/getRole?type=globalRoles&roleName=reader": `{"permissionIds":{"hudson.model.Item.Read":true}}`,
	})
	r := read(t, "jenkins", at, "", "reader:good")
	complete(t, r)
	if principal(t, r, "svc-deploy").Human || !principal(t, r, "maya").Human {
		t.Error("people and service accounts are mixed up")
	}
	if principal(t, r, "shop/web").Active == nil {
		t.Error("the job has no last run")
	}
	if i := slices.IndexFunc(r.Batch.Roles, func(x ingest.Role) bool { return x.Name == "admin" }); i < 0 || !r.Batch.Roles[i].Admin {
		t.Error("the administrator role was not recognised")
	}
	credential(t, r, "aws-deploy")
}

func TestVault(t *testing.T) {
	pages := map[string]string{
		"/v1/auth/token/lookup-self":                               `{"data":{"display_name":"nhi","policies":["nhi-reader"]}}`,
		"/v1/sys/policies/acl":                                     `{"data":{"keys":["default","payments","root"]}}`,
		"/v1/sys/policies/acl/default":                             `{"data":{"policy":""}}`,
		"/v1/sys/policies/acl/payments":                            `{"data":{"policy":"# comment { }\npath \"secret/data/payments/*\" {\n capabilities = [\"read\", \"list\"]\n}"}}`,
		"/v1/sys/auth":                                             `{"data":{"approle/":{"type":"approle"},"token/":{"type":"token"}}}`,
		"/v1/auth/approle/role":                                    `{"data":{"keys":["payments"]}}`,
		"/v1/auth/approle/role/payments":                           `{"data":{"token_policies":["default","payments"],"secret_id_bound_cidrs":["10.0.0.0/8"],"secret_id_ttl":0}}`,
		"/v1/auth/approle/role/payments/secret-id":                 `{"data":{"keys":["acc-1"]}}`,
		"/v1/auth/approle/role/payments/secret-id-accessor/lookup": `{"data":{"creation_time":"2025-01-02T03:04:05Z","expiration_time":"0001-01-01T00:00:00Z"}}`,
		"/v1/identity/entity/id":                                   `{"data":{"keys":["e1"]}}`,
		"/v1/identity/entity/id/e1":                                `{"data":{"name":"maya","policies":[],"aliases":[{"mount_type":"oidc"}]}}`,
		"/v1/auth/token/accessors":                                 `{"data":{"keys":["t-root"]}}`,
		"/v1/auth/token/lookup-accessor":                           `{"data":{"display_name":"root","policies":["root"],"creation_time":1600000000,"expire_time":null}}`,
		"/v1/sys/mounts":                                           `{"data":{"secret/":{"type":"kv"},"sys/":{"type":"system"}}}`,
	}
	at := platform(t, func(r *http.Request) bool { return r.Header.Get("X-Vault-Token") == "good" }, pages)
	r := read(t, "vault", at, "", "good")
	complete(t, r)
	if p := principal(t, r, "payments"); p.Facts["network_limited"] != true {
		t.Errorf("%+v", p)
	}
	if !principal(t, r, "maya").Human {
		t.Error("the person is taken for a machine")
	}
	if c := credential(t, r, "acc-1"); !c.LongLived || c.Created == nil || c.Expires != nil {
		t.Errorf("%+v", c)
	}
	if c := credential(t, r, "t-root"); !c.LongLived {
		t.Errorf("%+v", c)
	}
	if i := slices.IndexFunc(r.Batch.Entitlements, func(e ingest.Entitlement) bool { return e.Role == "payments" }); i < 0 || len(r.Batch.Entitlements[i].Actions) != 2 {
		t.Error("the policy was not understood")
	}
	// one thing it may not read: the rest arrives, and is marked as not complete
	delete(pages, "/v1/sys/mounts")
	r = read(t, "vault", at, "", "good")
	if r.Complete || len(r.Missing) != 1 || len(r.Batch.Principals) != 2 {
		t.Errorf("complete %v, missing %v", r.Complete, r.Missing)
	}
}

func TestRabbitMQ(t *testing.T) {
	at := platform(t, func(r *http.Request) bool { u, p, _ := r.BasicAuth(); return u == "reader" && p == "go:od" }, map[string]string{
		"/api/whoami":      `{"name":"reader","tags":["administrator"]}`,
		"/api/users":       `[{"name":"guest","tags":["administrator"],"password_hash":"` + hidden + `","hashing_algorithm":"rabbit_password_hashing_sha256"},{"name":"mailer","tags":"","password_hash":""}]`,
		"/api/connections": `[{"user":"mailer"}]`,
		"/api/permissions": `[{"user":"mailer","vhost":"/","configure":"^$","write":"mail\\..*","read":".*"}]`,
		"/api/vhosts":      `[{"name":"/"}]`,
	})
	r := read(t, "rabbitmq", at, "", "reader:go:od")
	complete(t, r)
	if principal(t, r, "mailer").Active == nil || len(r.Batch.Credentials) != 1 || len(r.Batch.Roles) != 1 || !r.Batch.Roles[0].Admin {
		t.Errorf("%+v", r.Batch)
	}
	if n := len(r.Batch.Entitlements); n != 3 { // administrator, read, write
		t.Errorf("%d rules", n)
	}
}

func TestKubernetes(t *testing.T) {
	at := platform(t, func(r *http.Request) bool {
		if r.URL.Path == "/api/v1/secrets" && !strings.Contains(r.Header.Get("Accept"), "PartialObjectMetadataList") {
			t.Error("the reader asked for the values of secrets")
		}
		return r.Header.Get("Authorization") == "Bearer good"
	}, map[string]string{
		"/version":                   `{"gitVersion":"v1.33.1"}`,
		"/api/v1/serviceaccounts":    `{"items":[{"metadata":{"name":"deployer","namespace":"ci","labels":{"team":"Platform"}}},{"metadata":{"name":"default","namespace":"shop"},"automountServiceAccountToken":false}]}`,
		"/apis/apps/v1/deployments":  `{"items":[{"metadata":{"name":"web","namespace":"shop"},"spec":{"template":{"spec":{}}}}]}`,
		"/apis/apps/v1/statefulsets": `{"items":[]}`,
		"/apis/apps/v1/daemonsets":   `{"items":[]}`,
		"/apis/batch/v1/cronjobs":    `{"items":[{"metadata":{"name":"release","namespace":"ci"},"spec":{"jobTemplate":{"spec":{"template":{"spec":{"serviceAccountName":"deployer"}}}}}}]}`,
		rbac + "clusterroles":        `{"items":[{"metadata":{"name":"cluster-admin","labels":{"kubernetes.io/bootstrapping":"rbac-defaults"}},"rules":[{"verbs":["*"],"apiGroups":["*"],"resources":["*"]},{"verbs":["*"],"nonResourceURLs":["*"]}]}]}`,
		rbac + "roles":               `{"items":[{"metadata":{"name":"reader","namespace":"shop"},"rules":[{"verbs":["get"],"apiGroups":[""],"resources":["configmaps"]}]}]}`,
		rbac + "clusterrolebindings": `{"items":[{"metadata":{"name":"b1"},"roleRef":{"kind":"ClusterRole","name":"cluster-admin"},"subjects":[{"kind":"ServiceAccount","name":"deployer","namespace":"ci"}]}]}`,
		rbac + "rolebindings":        `{"items":[{"metadata":{"name":"b2","namespace":"shop"},"roleRef":{"kind":"Role","name":"reader"},"subjects":[{"kind":"Group","name":"system:serviceaccounts:shop"}]}]}`,
		"/api/v1/namespaces":         `{"items":[{"metadata":{"name":"ci"}},{"metadata":{"name":"shop"}}]}`,
		"/api/v1/secrets":            `{"items":[]}`,
		"/api/v1/secrets?limit=500&fieldSelector=" + url.QueryEscape("type=kubernetes.io/service-account-token"): `{"items":[{"metadata":{"name":"deployer-token","namespace":"ci","annotations":{"kubernetes.io/service-account.name":"deployer"}}}]}`,
	})
	r := read(t, "kubernetes", at, "", "good")
	complete(t, r)
	if p := principal(t, r, "deployer"); p.OwnerTeam != "Platform" || p.Facts["automount_token"] != true {
		t.Errorf("%+v", p)
	}
	if c := credential(t, r, "ci/deployer-token"); c.Principal != "system:serviceaccount:ci:deployer" {
		t.Errorf("%+v", c)
	}
	if len(r.Batch.Bindings) != 2 || len(r.Batch.Groups) != 1 || len(r.Batch.Assignments) != 2 {
		t.Errorf("%d bindings, %d groups, %d assignments", len(r.Batch.Bindings), len(r.Batch.Groups), len(r.Batch.Assignments))
	}
	if i := slices.IndexFunc(r.Batch.Roles, func(x ingest.Role) bool { return x.Name == "cluster-admin" }); i < 0 || !r.Batch.Roles[i].Admin {
		t.Error("cluster-admin was not recognised")
	}
}

func TestPostgres(t *testing.T) {
	at := os.Getenv("NHI_TEST_DATABASE_URL")
	if at == "" {
		t.Skip("NHI_TEST_DATABASE_URL is not set")
	}
	db, err := pgx.Connect(t.Context(), at)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close(t.Context())
	n := "zz_" + strings.ToLower(strings.NewReplacer("-", "a", "_", "b").Replace(ids.Secret(6)))
	run := func(q string) {
		t.Helper()
		if _, err := db.Exec(t.Context(), strings.ReplaceAll(q, "NAME", n)); err != nil {
			t.Fatal(err)
		}
	}
	run(`CREATE ROLE NAME_team NOLOGIN; CREATE ROLE NAME_app LOGIN PASSWORD '` + hidden + `' VALID UNTIL '2030-01-01'; GRANT NAME_team TO NAME_app; CREATE ROLE NAME_root LOGIN SUPERUSER`)
	defer run(`DROP ROLE NAME_app; DROP ROLE NAME_team; DROP ROLE NAME_root`)
	u, _ := url.Parse(at)
	t.Setenv("NHI_READER_ACME__X", u.User.Username()+":unused")
	u.User = nil
	r, err := Read(t.Context(), Target{Platform: "postgres", Endpoint: u.String(), Ref: "env:NHI_READER_ACME__X", Workspace: "acme", Private: true})
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(r)
	if strings.Contains(string(raw), hidden) || strings.Contains(string(raw), "SCRAM-SHA-256$") {
		t.Error("a password or its hash left the reader")
	}
	principal(t, r, n+"_root")
	if c := credential(t, r, n+"_app"); c.Expires == nil || c.Facts["password_hash"] != "scram-sha-256" {
		t.Errorf("%+v", c)
	}
	held := func(role, who string) bool {
		return slices.ContainsFunc(r.Batch.Assignments, func(a ingest.Assignment) bool { return a.Role == role && a.Principal == who })
	}
	if !held(n+"_team", n+"_app") || !held("attribute:SUPERUSER", n+"_root") {
		t.Error("memberships are missing")
	}
}

// Names of secrets and addresses that a workspace must not get at.
func TestWhereAReaderMayGo(t *testing.T) {
	for _, ref := range []string{"env:PATH", "env:NHI_READER_BIRCH__X", "env:NHI_READER_ACME__", "env:NHI_READER_ACME__x", "file:../x", "file:.hidden", "file:/etc/passwd", "sk_live_123", ""} {
		if CheckRef("acme", ref) == nil {
			t.Errorf("%q is allowed", ref)
		}
	}
	for _, a := range []string{"http://api.example.com", "https://127.0.0.1", "https://10.1.2.3", "https://[::1]", "https://169.254.169.254", "https://[fd00:ec2::254]", "https://100.64.1.1", "https://[::ffff:10.0.0.1]", "ftp://x", "nothing"} {
		if CheckAddress("kong", a, false) == nil {
			t.Errorf("%q is allowed", a)
		}
	}
	if CheckAddress("kong", "https://169.254.169.254", true) == nil {
		t.Error("the metadata service is allowed on private networks")
	}
	// a public name that leads to this machine is caught when it is dialled
	at := platform(t, func(*http.Request) bool { return true }, map[string]string{"/services": `{"data":[]}`})
	t.Setenv("NHI_READER_ACME__X", "good")
	c, err := (Target{Endpoint: strings.Replace(at, "127.0.0.1", "localhost", 1)}).client()
	if err != nil {
		t.Fatal(err)
	}
	if err := c.get(t.Context(), "/services", nil); err == nil || !strings.Contains(err.Error(), "private") {
		t.Errorf("a name for this machine was dialled: %v", err)
	}
	// a file is read from the workspace's own folder only
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "acme"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "acme", "token"), []byte("good\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if v, err := (Target{Ref: "file:token", Workspace: "acme", SecretDir: dir}).secret(); v != "good" || err != nil {
		t.Errorf("%q, %v", v, err)
	}
	if _, err := (Target{Ref: "file:token", Workspace: "birch", SecretDir: dir}).secret(); err == nil {
		t.Error("another workspace read it")
	}
}
