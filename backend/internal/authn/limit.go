package authn

import (
	"sync"
	"time"
)

// limiter counts tries per key in a sliding window, in memory.
type limiter struct {
	mu   sync.Mutex
	max  int
	per  time.Duration
	hits map[string][]time.Time
}

func newLimiter(max int, per time.Duration) *limiter {
	return &limiter{max: max, per: per, hits: map[string][]time.Time{}}
}

// take counts a try and returns how many seconds to wait, 0 when it may go on.
func (l *limiter) take(key string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if len(l.hits) > 50_000 { // forget the finished ones before the map grows without end
		for k, v := range l.hits {
			if now.Sub(v[len(v)-1]) > l.per {
				delete(l.hits, k)
			}
		}
	}
	keep := l.hits[key][:0]
	for _, t := range l.hits[key] {
		if now.Sub(t) < l.per {
			keep = append(keep, t)
		}
	}
	if len(keep) >= l.max {
		l.hits[key] = keep
		return int(l.per.Seconds()-now.Sub(keep[0]).Seconds()) + 1
	}
	l.hits[key] = append(keep, now)
	return 0
}

func (l *limiter) forget(key string) {
	l.mu.Lock()
	delete(l.hits, key)
	l.mu.Unlock()
}
