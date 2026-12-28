package worker

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/testkit"
)

// From a new connection to a score, and what happens when the platform
// refuses the sign-in later.
func TestARoundReadsAndScores(t *testing.T) {
	k := testkit.New(t)
	k.Cfg.PrivateTargets = true
	ten := k.Tenant("acme")
	var refuse atomic.Bool
	kong := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if refuse.Load() {
			w.WriteHeader(401)
			return
		}
		body := map[string]string{"/consumers": `{"data":[{"id":"c1","username":"shop-app","created_at":1600000000}]}`, "/services": `{"data":[{"id":"s1","name":"open"}]}`, "/routes": `{"data":[]}`, "/plugins": `{"data":[]}`,
			"/key-auths": `{"data":[{"id":"k1","key":"abc","consumer":{"id":"c1"},"created_at":1600000000}]}`}[r.URL.Path]
		if body == "" {
			w.WriteHeader(404)
			return
		}
		_, _ = w.Write([]byte(body))
	}))
	defer kong.Close()
	t.Setenv("NHI_READER_ACME__KONG", "good")
	k.Connect(ten, "gw", "kong", "default")
	s := ten.Schema
	k.Exec(s.SQL("UPDATE {platform_connection} SET endpoint_url = $1, credential_ref = 'env:NHI_READER_ACME__KONG'"), kong.URL)
	w := New(k.Cfg, k.DB)
	round := func() {
		t.Helper()
		if err := w.Round(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	round()
	if x := k.Text(s.SQL("SELECT string_agg(status, ',') FROM {sync_run}")); x != "complete" {
		t.Fatalf("sync runs: %s %s", x, k.Text(s.SQL("SELECT min(error_detail::text) FROM {sync_run}")))
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {ispm_subject_posture}")); n != 3 {
		t.Errorf("%d subjects scored, want 3", n)
	}
	open := k.Int(s.SQL("SELECT count(*) FROM {ispm_nhi_findings} WHERE status = 'open'"))
	if open == 0 {
		t.Error("an old key without an end date has no finding")
	}
	round()
	if n := k.Int(s.SQL("SELECT count(*) FROM {sync_run}")); n != 1 {
		t.Errorf("%d runs, but the next one is not due", n)
	}
	refuse.Store(true)
	k.Exec(s.SQL("UPDATE {platform_connection} SET last_full_sync = now() - interval '2 days'"))
	k.Exec(s.SQL("UPDATE {sync_run} SET started_at = now() - interval '2 days', finished_at = now() - interval '2 days'"))
	round()
	if x := k.Text(s.SQL("SELECT status FROM {platform_connection}")); x != "auth_failed" {
		t.Errorf("the connection is %s", x)
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {alert} WHERE kind = 'sync_failed' AND status = 'open'")); n != 1 {
		t.Errorf("%d alerts about it", n)
	}
	if n := k.Int(s.SQL("SELECT count(*) FROM {ispm_nhi_findings} WHERE status = 'open'")); n != open {
		t.Errorf("%d open findings after a failed sync, want the %d from before", n, open)
	}
	// a reader that died gives its run back
	k.Exec(s.SQL("UPDATE {sync_run} SET status = 'running', finished_at = NULL, locked_until = $1 WHERE status = 'failed'"), time.Now().Add(-time.Minute))
	round()
	if n := k.Int(s.SQL("SELECT count(*) FROM {sync_run} WHERE status = 'running'")); n != 0 {
		t.Errorf("%d runs hang", n)
	}
}
