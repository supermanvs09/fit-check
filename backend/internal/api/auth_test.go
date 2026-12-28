package api_test

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/deepalgorithms/nhi/internal/testkit"
)

type m = map[string]any

func TestWrongSignInsAllLookTheSame(t *testing.T) {
	k := testkit.New(t)
	k.User(k.Tenant("acme"), "ana@acme.example", "admin")
	k.User(k.Tenant("birch"), "bo@birch.example", "admin")
	want := ""
	for _, in := range []m{
		{"slug": "acme", "email": "ana@acme.example", "password": "wrong-password-1"},
		{"slug": "acme", "email": "nobody@acme.example", "password": testkit.Password},
		{"slug": "nosuch", "email": "ana@acme.example", "password": testkit.Password},
		{"slug": "birch", "email": "ana@acme.example", "password": testkit.Password}, // right password, not a member
		{"email": "nobody@acme.example", "password": testkit.Password},
		{"email": "ana@acme.example", "password": "wrong-password-1"},
	} {
		a := k.Call("", "POST", "/login", in)
		if want == "" {
			want = string(a.Raw)
		}
		if a.Status != 401 || string(a.Raw) != want {
			t.Errorf("%v: %d %s", in, a.Status, a.Raw)
		}
	}
	if a := k.Call("", "POST", "/login", m{"slug": "acme", "email": "ana@acme.example", "password": testkit.Password}); a.Status != 200 {
		t.Errorf("the right one: %d %s", a.Status, a.Raw)
	}
}

func TestManyWrongPasswordsLock(t *testing.T) {
	k := testkit.New(t)
	k.User(k.Tenant("acme"), "ana@acme.example", "admin")
	last := 0
	for range 14 {
		last = k.Call("", "POST", "/login", m{"slug": "acme", "email": "ana@acme.example", "password": "wrong-password-1"}).Status
	}
	if last != 429 {
		t.Errorf("still answering %d after 14 wrong tries", last)
	}
}

func TestWorkspacesAreNamedOnlyAfterThePassword(t *testing.T) {
	k := testkit.New(t)
	for _, s := range []string{"acme", "birch"} {
		k.User(k.Tenant(s), "ana@acme.example", "admin")
	}
	k.User(k.Tenant("cedar"), "bo@cedar.example", "admin")
	if a := k.Call("", "POST", "/login", m{"email": "ana@acme.example", "password": "wrong-password-1"}); strings.Contains(string(a.Raw), "acme\"") || a.Status != 401 {
		t.Errorf("%d %s", a.Status, a.Raw)
	}
	a := k.Call("", "POST", "/login", m{"email": "ana@acme.example", "password": testkit.Password})
	if a.Status != 409 || !strings.Contains(string(a.Raw), "birch") || strings.Contains(string(a.Raw), "cedar") {
		t.Errorf("%d %s", a.Status, a.Raw)
	}
}

func TestRefreshTurnsAndReuseEndsTheSession(t *testing.T) {
	k := testkit.New(t)
	k.User(k.Tenant("acme"), "ana@acme.example", "admin")
	in := k.Call("", "POST", "/login", m{"slug": "acme", "email": "ana@acme.example", "password": testkit.Password})
	first := in.Cookie()
	if strings.Contains(string(in.Raw), strings.TrimPrefix(first, first[:strings.Index(first, "=")+1])) {
		t.Error("the refresh token is in the body")
	}
	if h := in.Header.Get("Set-Cookie"); !strings.Contains(h, "HttpOnly") || !strings.Contains(h, "SameSite=Strict") {
		t.Errorf("cookie %q", regexp.MustCompile(`=[^;]+`).ReplaceAllString(h, "=…"))
	}
	second := k.Call("", "POST", "/refresh", nil, "Cookie", first)
	if second.Status != 200 || second.Cookie() == first {
		t.Fatalf("%d %s", second.Status, second.Raw)
	}
	if a := k.Call("", "POST", "/refresh", nil, "Cookie", first); a.Status != 200 {
		t.Errorf("another tab in the same moment: %d %s", a.Status, a.Raw)
	}
	k.Exec(k.DB.Registry.SQL("UPDATE {refresh_token} SET used_at = used_at - interval '1 minute' WHERE used_at IS NOT NULL"))
	if a := k.Call("", "POST", "/refresh", nil, "Cookie", first); a.Error != "REFRESH_REUSED" {
		t.Errorf("a copy: %d %s", a.Status, a.Raw)
	}
	if a := k.Call("", "POST", "/refresh", nil, "Cookie", second.Cookie()); a.Status != 401 {
		t.Errorf("the session is still open: %d", a.Status)
	}
	if a := k.Call(second.Data["token"].(string), "GET", "/me", nil); a.Status != 401 {
		t.Errorf("its access token still works: %d", a.Status)
	}
}

func TestLogoutAndSwitchedOffAccounts(t *testing.T) {
	k := testkit.New(t)
	ten := k.Tenant("acme")
	k.User(ten, "ana@acme.example", "admin")
	k.User(ten, "bo@acme.example", "analyst")
	in := k.Call("", "POST", "/login", m{"slug": "acme", "email": "ana@acme.example", "password": testkit.Password})
	bo := k.Login("acme", "bo@acme.example")
	ana := in.Data["token"].(string)
	id := k.Text(k.DB.Registry.SQL("SELECT id FROM {dashboard_user} WHERE email = 'bo@acme.example'"))
	if a := k.Call(ana, "PATCH", "/users/"+id, m{"is_active": false}); a.Status != 200 {
		t.Fatalf("%d %s", a.Status, a.Raw)
	}
	if a := k.Call(bo, "GET", "/me", nil); a.Status != 401 && a.Status != 403 {
		t.Errorf("a switched-off account still reads: %d", a.Status)
	}
	me := k.Text(k.DB.Registry.SQL("SELECT id FROM {dashboard_user} WHERE email = 'ana@acme.example'"))
	if a := k.Call(ana, "PATCH", "/users/"+me, m{"role": "viewer"}); a.Error != "LAST_ADMIN" {
		t.Errorf("the last administrator could step down: %d %s", a.Status, a.Raw)
	}
	if a := k.Call("", "POST", "/logout", nil, "Cookie", in.Cookie()); a.Status != 200 {
		t.Errorf("%d", a.Status)
	}
	if a := k.Call(ana, "GET", "/me", nil); a.Status != 401 {
		t.Errorf("signed out, and still reads: %d", a.Status)
	}
}

func TestTokensThatWeDidNotSign(t *testing.T) {
	k := testkit.New(t)
	k.User(k.Tenant("acme"), "ana@acme.example", "viewer")
	good := k.Login("acme", "ana@acme.example")
	raw, _ := base64.RawURLEncoding.DecodeString(strings.Split(good, ".")[1])
	claims := jwt.MapClaims{}
	if err := json.Unmarshal(raw, &claims); err != nil {
		t.Fatal(err)
	}
	none, _ := jwt.NewWithClaims(jwt.SigningMethodNone, claims).SignedString(jwt.UnsafeAllowNoneSignatureType)
	other, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(strings.Repeat("x", 48)))
	claims["exp"] = time.Now().Add(-time.Minute).Unix()
	old, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(k.Cfg.JWTSecret)
	for name, tok := range map[string]string{"none": none, "other key": other, "expired": old, "empty": "", "words": "hello"} {
		if a := k.Call(tok, "GET", "/me", nil); a.Status != 401 {
			t.Errorf("%s: %d", name, a.Status)
		}
	}
	// the role comes from the database, not from the token
	k.Exec(k.DB.Registry.SQL("UPDATE {dashboard_user} SET role = 'admin'"))
	if a := k.Call(good, "GET", "/users", nil); a.Status != 200 {
		t.Errorf("promoted, and refused: %d", a.Status)
	}
}

// Every address of the API, tried with every role.
func TestRoles(t *testing.T) {
	k := testkit.New(t)
	ten := k.Tenant("acme")
	roles := []string{"admin", "operator", "analyst", "viewer"}
	tok := map[string]string{}
	for _, r := range roles {
		k.User(ten, r+"@acme.example", r)
		tok[r] = k.Login("acme", r+"@acme.example")
	}
	may := map[string]string{"Read": "admin operator analyst viewer", "Export": "admin operator analyst viewer", "Write": "admin analyst", "Operate": "admin analyst",
		"Approve": "admin operator", "Policies": "admin operator", "Integrations": "admin", "Exposure": "admin", "Users": "admin"}
	src, err := os.ReadFile("api.go")
	if err != nil {
		t.Fatal(err)
	}
	routes := regexp.MustCompile(`on\("(\w+) (/[^"]+)", authz\.(\w+)`).FindAllStringSubmatch(string(src), -1)
	if len(routes) < 80 {
		t.Fatalf("only %d addresses found", len(routes))
	}
	for _, r := range routes {
		path := regexp.MustCompile(`\{\w+\}`).ReplaceAllString(r[2], "none")
		if a := k.Call("", r[1], path, nil); a.Status != 401 {
			t.Errorf("%s %s without a token: %d", r[1], r[2], a.Status)
		}
		for _, role := range roles {
			if r[2] == "/me/sessions/{id}" || r[2] == "/posture/scan" && strings.Contains(may[r[3]], role) {
				continue
			}
			a := k.Call(tok[role], r[1], path, nil)
			if allowed := strings.Contains(may[r[3]], role); (a.Error != "FORBIDDEN") != allowed {
				t.Errorf("%s %s as %s: %d %s", r[1], r[2], role, a.Status, a.Error)
			}
			if a.Status >= 500 {
				t.Errorf("%s %s as %s broke: %s", r[1], r[2], role, a.Raw)
			}
		}
	}
}
