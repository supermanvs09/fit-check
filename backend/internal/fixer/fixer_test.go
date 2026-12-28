package fixer

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/connectors"
)

// A platform that answers from a list and remembers what it was asked.
type fake struct {
	*httptest.Server
	asked []string // "METHOD path body"
}

func platform(t *testing.T, answer func(method, path, body string) (int, string)) *fake {
	t.Helper()
	f := &fake{}
	f.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		path := r.URL.Path
		if r.URL.RawQuery != "" && r.Header.Get("X-Amz-Date") != "" { // S3 names what it wants in the query
			path += "?" + r.URL.RawQuery
		}
		if r.Method != http.MethodGet {
			f.asked = append(f.asked, r.Method+" "+path+" "+string(b))
		}
		w.Header().Set("Request-Id", "req-1")
		w.Header().Set("X-Amzn-Requestid", "req-aws")
		code, out := answer(r.Method, path, string(b))
		w.WriteHeader(code)
		_, _ = io.WriteString(w, out)
	}))
	t.Cleanup(f.Close)
	return f
}

func (f *fake) did(s string) bool {
	return slices.ContainsFunc(f.asked, func(x string) bool { return strings.Contains(x, s) })
}

func target(t *testing.T, platform, at, secret string) connectors.Target {
	t.Helper()
	t.Setenv("NHI_FIXER_ACME__X", secret)
	return connectors.Target{Platform: platform, Endpoint: at, Scope: "111122223333", Ref: "env:NHI_FIXER_ACME__X", Workspace: "acme", Private: true, Settings: map[string]any{"external_id": "ext"}}
}

// fix makes a change, gives the log and the state that was kept, and fails
// the test when anything was changed before the state was stored.
func fix(t *testing.T, h hand, f *fake, j Job, last string) (State, []string) {
	t.Helper()
	var kept State
	var log []string
	err := h.do(t.Context(), j, func(s State) error {
		if f != nil && f.did(last) {
			t.Error("something was changed before the state was stored")
		}
		b, _ := json.Marshal(s) // as the database gives it back
		kept = State{}
		return json.Unmarshal(b, &kept)
	}, func(what, id string) { log = append(log, what+"|"+id) })
	if err != nil {
		t.Fatalf("%s: %v", j.Action, err)
	}
	if kept == nil {
		t.Fatalf("%s kept nothing", j.Action)
	}
	return kept, log
}

func same(t *testing.T, h hand, j Job) {
	t.Helper()
	err := h.do(t.Context(), j, func(State) error { t.Error("kept a state for nothing"); return nil }, func(string, string) {})
	if !errors.Is(err, ErrSame) {
		t.Errorf("%s twice: %v", j.Action, err)
	}
}

func back(t *testing.T, h hand, j Job, s State) {
	t.Helper()
	if err := h.undo(t.Context(), j, s, func(string, string) {}); err != nil {
		t.Fatalf("undo %s: %v", j.Action, err)
	}
}

func must(t *testing.T, tg connectors.Target) hand {
	t.Helper()
	h, err := open(t.Context(), tg)
	if err != nil {
		t.Fatal(err)
	}
	return h
}

func TestKubernetes(t *testing.T) {
	auto := "null"
	f := platform(t, func(method, path, body string) (int, string) {
		switch {
		case strings.HasSuffix(path, "selfsubjectaccessreviews"):
			return 201, `{"status":{"allowed":true}}`
		case path != "/api/v1/namespaces/shop/serviceaccounts/cart":
			return 404, `{"message":"no"}`
		case method == "PATCH":
			auto = strings.TrimSuffix(strings.TrimPrefix(body, `{"automountServiceAccountToken":`), "}")
		}
		return 200, `{"automountServiceAccountToken":` + auto + `}`
	})
	tg := target(t, "kubernetes", f.URL, "good")
	if s := Check(t.Context(), tg); !OK(s) || len(s) != 4 {
		t.Errorf("%+v", s)
	}
	h, j := must(t, tg), Job{Action: "kubernetes.no_token", Platform: "kubernetes", Native: "system:serviceaccount:shop:cart"}
	kept, log := fix(t, h, f, j, "PATCH")
	if auto != "false" || len(log) != 2 {
		t.Errorf("%s %v", auto, log)
	}
	same(t, h, j)
	if back(t, h, j, kept); auto != "null" {
		t.Errorf("undo left %s", auto)
	}
	j.Native = "system:serviceaccount:shop:gone"
	if err := h.do(t.Context(), j, func(State) error { return nil }, func(string, string) {}); err == nil || !strings.Contains(err.Error(), "does not exist") {
		t.Error(err)
	}
}

func TestEntra(t *testing.T) {
	audience, enabled, secrets := "AzureADMultipleOrgs", true, `{"keyId":"k1"},{"keyId":"k2"}`
	claims := base64.RawURLEncoding.EncodeToString([]byte(`{"roles":["Application.ReadWrite.All"]}`))
	f := platform(t, func(method, path, body string) (int, string) {
		switch {
		case strings.HasSuffix(path, "/oauth2/v2.0/token"):
			v, _ := url.ParseQuery(body)
			if v.Get("client_id") != "app" || v.Get("client_secret") != "p:w" {
				return 401, `{}`
			}
			return 200, `{"access_token":"x.` + claims + `.y"}`
		case method == "PATCH" && strings.Contains(body, "signInAudience"):
			audience = map[bool]string{true: "AzureADMyOrg", false: "AzureADMultipleOrgs"}[strings.Contains(body, "MyOrg")]
			return 204, ""
		case method == "PATCH":
			enabled = strings.Contains(body, "true")
			return 204, ""
		case strings.HasSuffix(path, "/removePassword"):
			secrets = `{"keyId":"k2"}`
			return 204, ""
		case strings.HasPrefix(path, "/users/"):
			b, _ := json.Marshal(enabled)
			return 200, `{"accountEnabled":` + string(b) + `}`
		}
		return 200, `{"signInAudience":"` + audience + `","passwordCredentials":[` + secrets + `]}`
	})
	was := loginHost
	loginHost = f.URL
	t.Cleanup(func() { loginHost = was })
	tg := target(t, "entra", f.URL, "app:p:w")
	if s := Check(t.Context(), tg); OK(s) || len(s) != 4 || !s[2].OK || s[3].OK { // it may not switch accounts off
		t.Errorf("%+v", s)
	}
	h := must(t, tg)
	j := Job{Action: "entra.own_tenant_only", Native: "app-1"}
	kept, _ := fix(t, h, f, j, "PATCH")
	same(t, h, j)
	if back(t, h, j, kept); audience != "AzureADMultipleOrgs" {
		t.Error(audience)
	}
	f.asked = nil
	j = Job{Action: "entra.disable_user", Native: "u-1"}
	kept, _ = fix(t, h, f, j, "PATCH")
	if same(t, h, j); enabled {
		t.Error("the account is still on")
	}
	if back(t, h, j, kept); !enabled {
		t.Error("the account is still off")
	}
	j = Job{Action: "entra.remove_secret", Native: "k1", Owner: "app-1"}
	fix(t, h, f, j, "removePassword")
	same(t, h, j)
}

func TestOkta(t *testing.T) {
	status, tokens := "ACTIVE", 1
	f := platform(t, func(method, path, _ string) (int, string) {
		switch {
		case path == "/api/v1/users/me":
			return 200, `{"profile":{"login":"nhi-fixer"}}`
		case strings.HasSuffix(path, "/lifecycle/suspend"):
			status = "SUSPENDED"
		case strings.HasSuffix(path, "/lifecycle/unsuspend"):
			status = "ACTIVE"
		case method == "DELETE" && tokens == 0:
			return 404, `{"errorSummary":"not found"}`
		case method == "DELETE":
			tokens--
			return 204, ""
		}
		return 200, `{"status":"` + status + `"}`
	})
	tg := target(t, "okta", f.URL, "good")
	if s := Check(t.Context(), tg); !OK(s) {
		t.Errorf("%+v", s)
	}
	h, j := must(t, tg), Job{Action: "okta.suspend_user", Native: "00u1"}
	kept, _ := fix(t, h, f, j, "suspend")
	same(t, h, j)
	if back(t, h, j, kept); status != "ACTIVE" {
		t.Error(status)
	}
	status = "STAGED"
	if err := h.do(t.Context(), j, func(State) error { return nil }, func(string, string) {}); err == nil || errors.Is(err, ErrSame) {
		t.Error("changed an account that is not active")
	}
	fix(t, h, f, Job{Action: "okta.revoke_token", Native: "00T1"}, "DELETE")
}

func TestVault(t *testing.T) {
	alive := true
	f := platform(t, func(_, path, body string) (int, string) {
		switch path {
		case "/v1/auth/token/lookup-self":
			return 200, `{"data":{"accessor":"mine","display_name":"nhi-fixer"}}`
		case "/v1/sys/capabilities-self":
			return 200, `{"auth/token/revoke-accessor":["update"]}`
		case "/v1/auth/token/revoke-accessor":
			alive = false
			return 204, ""
		}
		if !alive {
			return 403, `{"errors":["invalid accessor"]}`
		}
		return 200, `{"request_id":"r-1","data":{"display_name":"root"}}`
	})
	tg := target(t, "vault", f.URL, "good")
	if s := Check(t.Context(), tg); !OK(s) || len(s) != 3 {
		t.Errorf("%+v", s)
	}
	h := must(t, tg)
	if err := h.do(t.Context(), Job{Action: "vault.revoke_token", Native: "mine"}, func(State) error { return nil }, func(string, string) {}); err == nil || !alive {
		t.Error("it revoked its own token")
	}
	f.asked = nil
	fix(t, h, f, Job{Action: "vault.revoke_token", Native: "acc-1"}, "/v1/auth/token/revoke-accessor")
	if alive {
		t.Error("the token still works")
	}
}

func TestRabbitMQ(t *testing.T) {
	const hash = "aGFzaCBvZiBhIHBhc3N3b3Jk"
	tags := `["administrator","monitoring"]`
	f := platform(t, func(method, path, body string) (int, string) {
		if path == "/api/whoami" {
			return 200, `{"name":"nhi-fixer","tags":["administrator"]}`
		}
		if method == "PUT" {
			var v struct{ Tags, Password_hash string }
			if json.Unmarshal([]byte(body), &v) != nil || v.Password_hash != hash {
				t.Error("the password would be lost: " + body)
			}
			b, _ := json.Marshal(strings.Split(v.Tags, ","))
			tags = string(b)
			return 204, ""
		}
		return 200, `{"name":"mailer","password_hash":"` + hash + `","hashing_algorithm":"rabbit_password_hashing_sha256","tags":` + tags + `}`
	})
	tg := target(t, "rabbitmq", f.URL, "nhi-fixer:good")
	if s := Check(t.Context(), tg); !OK(s) {
		t.Errorf("%+v", s)
	}
	h, j := must(t, tg), Job{Action: "rabbitmq.no_admin", Native: "mailer"}
	kept, log := fix(t, h, f, j, "PUT")
	if tags != `["monitoring"]` {
		t.Error(tags)
	}
	if b, _ := json.Marshal([]any{kept, log}); strings.Contains(string(b), hash) {
		t.Error("the hash of the password was stored")
	}
	same(t, h, j)
	if back(t, h, j, kept); tags != `["administrator","monitoring"]` {
		t.Error(tags)
	}
	if err := h.do(t.Context(), Job{Action: "rabbitmq.delete_guest", Native: "mailer"}, func(State) error { return nil }, func(string, string) {}); err == nil {
		t.Error("deleted a user that is not guest")
	}
}

func TestKong(t *testing.T) {
	f := platform(t, func(string, string, string) (int, string) { return 204, "" })
	fix(t, must(t, target(t, "kong", f.URL, "good")), f, Job{Action: "kong.delete_key", Native: "k1", Owner: "c1"}, "DELETE")
	if !f.did("DELETE /111122223333/consumers/c1/key-auth/k1") {
		t.Error(f.asked)
	}
}

const xmlTop = `<?xml version="1.0"?>`

func TestAWS(t *testing.T) {
	for k, v := range map[string]string{"AWS_ACCESS_KEY_ID": "AKIDEXAMPLE", "AWS_SECRET_ACCESS_KEY": "example", "AWS_EC2_METADATA_DISABLED": "true", "AWS_CONFIG_FILE": "/dev/null", "AWS_SHARED_CREDENTIALS_FILE": "/dev/null"} {
		t.Setenv(k, v)
	}
	key, tokens, account := "Active", "optional", "111122223333"
	policies, block := map[string]string{}, ""
	f := platform(t, func(method, path, body string) (int, string) {
		v, _ := url.ParseQuery(body)
		if strings.Contains(path, "publicAccessBlock") {
			switch method {
			case "PUT":
				block = body
				return 200, ""
			case "DELETE":
				block = ""
				return 204, ""
			}
			if block == "" {
				return 404, xmlTop + `<Error><Code>NoSuchPublicAccessBlockConfiguration</Code><Message>none</Message></Error>`
			}
			return 200, block
		}
		name := v.Get("PolicyName")
		switch v.Get("Action") {
		case "AssumeRole":
			if v.Get("ExternalId") != "ext" || v.Get("RoleArn") != "arn:aws:iam::111122223333:role/nhi-fixer" {
				return 403, `<ErrorResponse><Error><Code>AccessDenied</Code><Message>no</Message></Error></ErrorResponse>`
			}
			return 200, `<AssumeRoleResponse><AssumeRoleResult><Credentials><AccessKeyId>ASIA</AccessKeyId><SecretAccessKey>s</SecretAccessKey><SessionToken>t</SessionToken><Expiration>2099-01-01T00:00:00Z</Expiration></Credentials></AssumeRoleResult></AssumeRoleResponse>`
		case "GetCallerIdentity":
			return 200, `<GetCallerIdentityResponse><GetCallerIdentityResult><Account>` + account + `</Account></GetCallerIdentityResult></GetCallerIdentityResponse>`
		case "ListAccessKeys":
			return 200, `<ListAccessKeysResponse><ListAccessKeysResult><AccessKeyMetadata><member><AccessKeyId>AKIA1</AccessKeyId><Status>` + key + `</Status></member></AccessKeyMetadata></ListAccessKeysResult></ListAccessKeysResponse>`
		case "UpdateAccessKey":
			key = v.Get("Status")
			return 200, `<UpdateAccessKeyResponse/>`
		case "GetRolePolicy":
			if p, ok := policies[name]; ok {
				return 200, `<GetRolePolicyResponse><GetRolePolicyResult><PolicyDocument>` + url.QueryEscape(p) + `</PolicyDocument></GetRolePolicyResult></GetRolePolicyResponse>`
			}
			return 404, `<ErrorResponse><Error><Code>NoSuchEntity</Code><Message>none</Message></Error></ErrorResponse>`
		case "PutRolePolicy":
			policies[name] = v.Get("PolicyDocument")
			return 200, `<PutRolePolicyResponse/>`
		case "DeleteRolePolicy":
			delete(policies, name)
			return 200, `<DeleteRolePolicyResponse/>`
		case "DescribeInstances":
			return 200, `<DescribeInstancesResponse><reservationSet><item><instancesSet><item><instanceId>i-1</instanceId><metadataOptions><httpTokens>` + tokens + `</httpTokens></metadataOptions></item></instancesSet></item></reservationSet></DescribeInstancesResponse>`
		case "ModifyInstanceMetadataOptions":
			if v.Get("DryRun") == "true" {
				return 412, `<Response><Errors><Error><Code>DryRunOperation</Code><Message>would have worked</Message></Error></Errors></Response>`
			}
			tokens = v.Get("HttpTokens")
			return 200, `<ModifyInstanceMetadataOptionsResponse/>`
		}
		t.Errorf("unexpected %s %s %s", method, path, body)
		return 500, ""
	})
	awsEndpoint = f.URL
	t.Cleanup(func() { awsEndpoint = "" })
	tg := target(t, "aws", "https://sts.amazonaws.com", "")
	tg.Ref = "arn:aws:iam::111122223333:role/nhi-fixer"
	if s := Check(t.Context(), tg); !OK(s) || len(s) != 4 {
		t.Errorf("%+v", s)
	}
	h := must(t, tg)
	role := "arn:aws:iam::111122223333:role/ci/deployer"
	for _, x := range []struct {
		j    Job
		last string
		now  func() string
		want string
		was  string
	}{
		{Job{Action: "aws.deactivate_key", Native: "AKIA1", Owner: "arn:aws:iam::111122223333:user/ci"}, "UpdateAccessKey", func() string { return key }, "Inactive", "Active"},
		{Job{Action: "aws.quarantine", Native: role}, "PutRolePolicy", func() string { return policies["NHI-Quarantine"] }, `{"Statement":[{"Action":"*","Effect":"Deny","Resource":"*"}],"Version":"2012-10-17"}`, ""},
		{Job{Action: "aws.deny_escalation", Native: role, Actions: []string{"iam:PutRolePolicy"}}, "PutRolePolicy", func() string { return policies["NHI-DenyEscalation"] }, `{"Statement":[{"Action":["iam:PutRolePolicy"],"Effect":"Deny","Resource":"*"}],"Version":"2012-10-17"}`, ""},
		{Job{Action: "aws.deny_pass_role", Native: role, Targets: []string{role + "2"}}, "PutRolePolicy", func() string { return policies["NHI-DenyPassRole"] }, `{"Statement":[{"Action":"iam:PassRole","Effect":"Deny","Resource":["` + role + `2"]}],"Version":"2012-10-17"}`, ""},
		{Job{Action: "aws.require_imdsv2", Native: "arn:aws:ec2:eu-west-1:111122223333:instance/i-1"}, "DryRun=false", func() string { return tokens }, "required", "optional"},
		{Job{Action: "aws.block_public_bucket", Native: "arn:aws:s3:::photos", Region: "eu-west-1"}, "PUT ", func() string {
			return map[bool]string{true: "blocked", false: "open"}[strings.Count(block, ">true<") == 4]
		}, "blocked", "open"},
	} {
		f.asked = nil
		kept, log := fix(t, h, f, x.j, x.last)
		if got := x.now(); got != x.want {
			t.Errorf("%s: %s", x.j.Action, got)
		}
		if len(log) == 0 || !strings.HasSuffix(log[len(log)-1], "|req-aws") && x.j.Action != "aws.block_public_bucket" && x.j.Action != "aws.require_imdsv2" {
			t.Errorf("%s: no request number in %v", x.j.Action, log)
		}
		same(t, h, x.j)
		if back(t, h, x.j, kept); x.now() != x.was {
			t.Errorf("undo %s left %q", x.j.Action, x.now())
		}
	}
	for _, native := range []string{tg.Ref, "arn:aws:iam::111122223333:role/aws-service-role/x/y", "arn:aws:iam::111122223333:group/g"} {
		if err := h.do(t.Context(), Job{Action: "aws.quarantine", Native: native}, func(State) error { return nil }, func(string, string) {}); err == nil {
			t.Errorf("%s was locked", native)
		}
	}
	account = "999999999999"
	if err := h.do(t.Context(), Job{Action: "aws.quarantine", Native: role}, func(State) error { return nil }, func(string, string) {}); err == nil || len(policies) != 0 {
		t.Error("it worked in another account")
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
	ok := false
	if err := db.QueryRow(t.Context(), "SELECT rolsuper FROM pg_roles WHERE rolname = current_user").Scan(&ok); err != nil || !ok {
		t.Skip("the test database does not let us make roles")
	}
	const role = `nhi "odd" role`
	name := pgx.Identifier{role}.Sanitize()
	exec := func(q string) {
		t.Helper()
		if _, err := db.Exec(t.Context(), q); err != nil {
			t.Fatal(err)
		}
	}
	exec("DROP ROLE IF EXISTS " + name)
	exec("DROP ROLE IF EXISTS nhi_fixer_test")
	exec("CREATE ROLE " + name + " LOGIN SUPERUSER CREATEROLE")
	exec("CREATE ROLE nhi_fixer_test LOGIN SUPERUSER PASSWORD 'p'")
	t.Cleanup(func() {
		c, err := pgx.Connect(t.Context(), at)
		if err == nil {
			defer c.Close(t.Context())
			_, _ = c.Exec(t.Context(), "DROP ROLE IF EXISTS "+name)
			_, _ = c.Exec(t.Context(), "DROP ROLE IF EXISTS nhi_fixer_test")
		}
	})
	defer func() { exec("DROP ROLE " + name); exec("DROP ROLE nhi_fixer_test") }()
	u, _ := url.Parse(at)
	tg := target(t, "postgres", "postgres://"+u.Host+u.Path+"?sslmode=disable", "nhi_fixer_test:p")
	if s := Check(t.Context(), tg); !OK(s) || len(s) != 3 {
		t.Errorf("%+v", s)
	}
	now := func() (s string) {
		if err := db.QueryRow(t.Context(), "SELECT concat(rolsuper, rolcreaterole, rolbypassrls) FROM pg_roles WHERE rolname = $1", role).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	h, j := must(t, tg), Job{Action: "postgres.no_superuser", Native: role}
	kept, _ := fix(t, h, nil, j, "")
	if now() != "fff" {
		t.Error(now())
	}
	same(t, h, j)
	if back(t, h, j, kept); now() != "ttf" {
		t.Error("undo left " + now())
	}
	j.Native = "nhi_fixer_test"
	if err := h.do(t.Context(), j, func(State) error { return nil }, func(string, string) {}); err == nil {
		t.Error("it took its own rights away")
	}
}

// Every change on the list has to be answered by a platform, and only by one.
func TestEveryChangeIsKnown(t *testing.T) {
	for _, q := range catalog.Quicks {
		if len(q.Needs) == 0 || q.Stops == "" || !slices.Contains([]string{"low", "medium", "high"}, q.Risk) || !strings.HasPrefix(q.Key, q.Platform+".") {
			t.Errorf("%s is not complete", q.Key)
		}
		if !slices.ContainsFunc(catalog.QuickMatches, func(m catalog.QuickMatch) bool { return m.Key == q.Key }) {
			t.Errorf("%s answers no control", q.Key)
		}
		if s := SetupFor(q.Platform, "111122223333", "ext", "acme", []string{q.Key}); s == nil || s.Text == "" {
			t.Errorf("nobody says how to set %s up", q.Platform)
		}
	}
}
