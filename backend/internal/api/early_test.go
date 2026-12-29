package api_test

import (
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/testkit"
)

// What is taken from memory to be quick must never be what is answered when it
// is not true any more, even if another server or a script changed it.
func TestWhatIsKnownFromBeforeIsMadeSure(t *testing.T) {
	k := testkit.New(t)
	one, tokens := workspace(k, "early")
	count := func() float64 {
		t.Helper()
		a := k.Call(tokens["admin"], "GET", "/identities", nil)
		if a.Status != 200 {
			t.Fatalf("%d %s", a.Status, a.Raw)
		}
		return a.Data["pagination"].(map[string]any)["total_count"].(float64)
	}
	all := count()
	if all == 0 {
		t.Fatal("nothing to look at")
	}
	set := func(platforms string) {
		k.Exec(one.Schema.SQL("INSERT INTO {user_settings} (user_id, selected_platforms) SELECT id, "+platforms+" FROM "+k.DB.Registry.SQL("{dashboard_user}")+" WHERE tenant_id = $1 AND role = 'admin' ON CONFLICT (user_id) DO UPDATE SET selected_platforms = excluded.selected_platforms"), one.ID)
	}
	set("ARRAY['nowhere']")
	if n := count(); n != 0 {
		t.Errorf("%v identities of a platform nobody has", n)
	}
	set("'{}'")
	if n := count(); n != all {
		t.Errorf("%v identities, not %v", n, all)
	}

	// the rest waits until a session has to be read again
	if a := k.Call(tokens["admin"], "GET", "/users", nil); a.Status != 200 {
		t.Fatalf("%d %s", a.Status, a.Raw)
	}
	k.Call(tokens["viewer"], "GET", "/identities", nil)
	time.Sleep(10500 * time.Millisecond)
	k.Exec(k.DB.Registry.SQL("UPDATE {dashboard_user} SET role = 'viewer' WHERE tenant_id = $1 AND role = 'admin'"), one.ID)
	if a := k.Call(tokens["admin"], "GET", "/users", nil); a.Status != 403 {
		t.Errorf("somebody who is no administrator any more: %d", a.Status)
	}
	k.Exec(k.DB.Registry.SQL("UPDATE {user_session} SET revoked_at = now() WHERE tenant_id = $1"), one.ID)
	if a := k.Call(tokens["viewer"], "GET", "/identities", nil); a.Status != 401 || len(a.Data) > 0 {
		t.Errorf("a session that was ended: %d", a.Status)
	}
}
