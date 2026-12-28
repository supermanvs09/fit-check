package api

import (
	"context"
	"encoding/json"
	"log/slog"
	"sync"
	"time"

	"github.com/deepalgorithms/nhi/internal/web"
)

// Some answers add up a whole company: how many identities it has per
// platform, or how the score developed. In a small workspace that takes a few
// milliseconds and is worked out for every request. In a very large one it
// takes long enough to notice, so the answer is kept: people get it at once,
// and it is worked out again behind their back. Whatever somebody changes
// here makes the kept answers of that company invalid.
const (
	slow  = 120 * time.Millisecond // faster answers are never kept
	fresh = 20 * time.Second       // served as it is
	stale = 15 * time.Minute       // served, and renewed for the next one
)

type kept struct {
	raw  json.RawMessage
	at   time.Time
	took time.Duration
	busy bool
}

type memo struct {
	mu   sync.Mutex
	kept map[string]*kept
	rev  map[string]uint64 // per company, counts changes
	wait map[string]chan struct{}
}

func newMemo() *memo {
	return &memo{kept: map[string]*kept{}, rev: map[string]uint64{}, wait: map[string]chan struct{}{}}
}

// touched is called after somebody changed something.
func (m *memo) touched(tenant string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.rev[tenant]++
	for k := range m.kept {
		if len(k) > len(tenant) && k[:len(tenant)+1] == tenant+"|" {
			delete(m.kept, k)
		}
	}
}

// keep answers from memory if it may. what names the answer and everything it
// depends on: two requests with the same words must have the same answer.
func (a *API) keep(c *web.Ctx, what []any, f func(*web.Ctx) (any, error)) (any, error) {
	name, err := json.Marshal(what)
	if err != nil {
		return nil, err
	}
	m, key := a.memo, c.Tenant.ID+"|"+string(name)
	for {
		m.mu.Lock()
		if k := m.kept[key]; k != nil && time.Since(k.at) < stale {
			if time.Since(k.at) > max(fresh, 10*k.took) && !k.busy {
				k.busy = true
				go a.renew(c, key, f)
			}
			m.mu.Unlock()
			return k.raw, nil
		}
		other := m.wait[key]
		if other == nil { // nobody works on it yet
			m.wait[key] = make(chan struct{})
			m.mu.Unlock()
			break
		}
		m.mu.Unlock()
		select {
		case <-other:
		case <-c.Done():
			return nil, c.Err()
		}
		m.mu.Lock()
		if m.kept[key] == nil { // it was fast, or it failed
			m.mu.Unlock()
			return f(c)
		}
		m.mu.Unlock()
	}
	defer func() {
		m.mu.Lock()
		close(m.wait[key])
		delete(m.wait, key)
		m.mu.Unlock()
	}()
	return a.work(c, key, f)
}

// work gets the answer and keeps it if it took long.
func (a *API) work(c *web.Ctx, key string, f func(*web.Ctx) (any, error)) (any, error) {
	m := a.memo
	m.mu.Lock()
	rev := m.rev[c.Tenant.ID]
	m.mu.Unlock()
	start := time.Now()
	out, err := f(c)
	took := time.Since(start)
	if err != nil || took < slow {
		return out, err
	}
	raw, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.rev[c.Tenant.ID] == rev { // nothing changed meanwhile
		if len(m.kept) >= 5000 { // many people with many filters: forget the old ones
			for k, v := range m.kept {
				if time.Since(v.at) > fresh {
					delete(m.kept, k)
				}
			}
		}
		if len(m.kept) < 5000 {
			m.kept[key] = &kept{raw: raw, at: start, took: took}
		}
	}
	return json.RawMessage(raw), nil
}

func (a *API) renew(c *web.Ctx, key string, f func(*web.Ctx) (any, error)) {
	defer func() {
		if p := recover(); p != nil {
			slog.Error("renewing a kept answer", "panic", p)
		}
		a.memo.mu.Lock()
		if k := a.memo.kept[key]; k != nil {
			k.busy = false
		}
		a.memo.mu.Unlock()
	}()
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context), 30*time.Second)
	defer cancel()
	own := *c
	own.Context = ctx
	if _, err := a.work(&own, key, f); err != nil {
		slog.Warn("renewing a kept answer", "err", err)
	}
}

// together runs independent reads next to each other.
func together(fs ...func() error) error {
	errs := make(chan error, len(fs))
	for _, f := range fs {
		go func() {
			defer func() {
				if p := recover(); p != nil {
					slog.Error("reading", "panic", p)
					errs <- context.Canceled
				}
			}()
			errs <- f()
		}()
	}
	var first error
	for range fs {
		if err := <-errs; err != nil && first == nil {
			first = err
		}
	}
	return first
}
