package api

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

func TestKeep(t *testing.T) {
	a := &API{memo: newMemo()}
	one := &web.Ctx{Context: context.Background(), Tenant: &store.Tenant{ID: "one"}}
	two := &web.Ctx{Context: context.Background(), Tenant: &store.Tenant{ID: "two"}}
	var calls atomic.Int32
	ask := func(c *web.Ctx, what string, took time.Duration) {
		t.Helper()
		if _, err := a.keep(c, []any{what}, func(*web.Ctx) (any, error) { calls.Add(1); time.Sleep(took); return c.Tenant.ID, nil }); err != nil {
			t.Error(err)
		}
	}
	expect := func(why string, n int32) {
		t.Helper()
		if got := calls.Swap(0); got != n {
			t.Errorf("%s: worked out %d times, not %d", why, got, n)
		}
	}
	ask(one, "quick", 0)
	ask(one, "quick", 0)
	expect("quick answers are not kept", 2)

	var all sync.WaitGroup
	for range 20 {
		all.Go(func() { ask(one, "slow", 2*slow) })
	}
	all.Wait()
	expect("twenty people at once", 1)
	ask(two, "slow", 2*slow)
	expect("another company", 1)

	a.memo.touched("one")
	ask(two, "slow", 0)
	expect("somebody else changed something", 0)
	ask(one, "slow", 2*slow)
	expect("somebody here changed something", 1)
}
