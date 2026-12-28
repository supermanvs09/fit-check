package api_test

import (
	"crypto/hmac"
	"crypto/sha1" //nolint:gosec // the standard for one-time codes
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/testkit"
)

func code(t *testing.T, secret string, step int64) string {
	t.Helper()
	key, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(secret)
	if err != nil {
		t.Fatal(err)
	}
	m := hmac.New(sha1.New, key)
	_ = binary.Write(m, binary.BigEndian, step)
	h := m.Sum(nil)
	o := h[19] & 15
	return fmt.Sprintf("%06d", (binary.BigEndian.Uint32(h[o:o+4])&0x7fffffff)%1_000_000)
}

func TestSecondStep(t *testing.T) {
	k := testkit.New(t)
	k.User(k.Tenant("acme"), "ana@acme.example", "admin")
	tok := k.Login("acme", "ana@acme.example")
	in := func(c string) testkit.Answer {
		return k.Call("", "POST", "/login", m{"slug": "acme", "email": "ana@acme.example", "password": testkit.Password, "mfa_code": c})
	}
	must(t, k.Call(tok, "POST", "/me/mfa/start", m{"password": "wrong-password-1"}), 403, "PASSWORD_WRONG")
	secret := must(t, k.Call(tok, "POST", "/me/mfa/start", m{"password": testkit.Password}), 200, "").Data["secret"].(string)
	must(t, in(""), 200, "") // not on before the first right code
	now := time.Now().Unix() / 30
	must(t, k.Call(tok, "POST", "/me/mfa/confirm", m{"code": "000000"}), 400, "MFA_INVALID")
	saved := must(t, k.Call(tok, "POST", "/me/mfa/confirm", m{"code": code(t, secret, now)}), 200, "").Data["recovery_codes"].([]any)
	if x := k.Text(k.DB.Registry.SQL("SELECT mfa_secret FROM {dashboard_user}")); strings.Contains(x, secret) {
		t.Error("the secret is stored in plain text")
	}
	must(t, in(""), 401, "MFA_REQUIRED")
	must(t, in("123456"), 401, "MFA_INVALID")
	must(t, in(code(t, secret, now)), 401, "MFA_INVALID") // used already
	must(t, in(code(t, secret, now+1)), 200, "")
	must(t, in(saved[0].(string)), 200, "")
	must(t, in(saved[0].(string)), 401, "MFA_INVALID") // a recovery code works once
}

func TestAWorkspaceThatAsksEveryoneForASecondStep(t *testing.T) {
	k := testkit.New(t)
	k.User(k.Tenant("acme"), "ana@acme.example", "admin")
	k.Exec(k.DB.Registry.SQL(`UPDATE {tenant} SET settings = '{"mfa_required": true}'`))
	in := func(c string) testkit.Answer {
		return k.Call("", "POST", "/login", m{"slug": "acme", "email": "ana@acme.example", "password": testkit.Password, "mfa_code": c})
	}
	secret := must(t, in(""), 401, "MFA_SETUP_REQUIRED").Data["secret"].(string)
	must(t, in(code(t, secret, time.Now().Unix()/30)), 200, "")
	must(t, in(""), 401, "MFA_REQUIRED")
}
