package media

import (
	"context"
	"sync"
	"time"
)

// TranscodeLimiter caps concurrent FFmpeg streams globally and per user.
// Waiters are woken on release so a user switching tracks (which closes the
// previous HTTP stream) does not immediately hit a 429.
type TranscodeLimiter struct {
	mu           sync.Mutex
	globalActive int
	active       map[string]int
	globalMax    int
	perMax       int
	notify       chan struct{}
}

func NewTranscodeLimiter(globalMax, perUserMax int) *TranscodeLimiter {
	if globalMax < 1 {
		globalMax = 1
	}
	if perUserMax < 1 {
		perUserMax = 1
	}
	return &TranscodeLimiter{
		active:    map[string]int{},
		globalMax: globalMax,
		perMax:    perUserMax,
		notify:    make(chan struct{}),
	}
}

// Acquire reserves a transcode slot, waiting up to maxWait for one to free up.
// The returned release function is idempotent. ok is false when ctx ended or the wait expired.
func (l *TranscodeLimiter) Acquire(ctx context.Context, userID string, maxWait time.Duration) (release func(), ok bool) {
	deadline := time.Now().Add(maxWait)
	for {
		l.mu.Lock()
		if l.globalActive < l.globalMax && l.active[userID] < l.perMax {
			l.globalActive++
			l.active[userID]++
			l.mu.Unlock()
			var once sync.Once
			return func() {
				once.Do(func() {
					l.mu.Lock()
					l.globalActive--
					l.active[userID]--
					if l.active[userID] <= 0 {
						delete(l.active, userID)
					}
					close(l.notify)
					l.notify = make(chan struct{})
					l.mu.Unlock()
				})
			}, true
		}
		wake := l.notify
		l.mu.Unlock()

		remaining := time.Until(deadline)
		if remaining <= 0 {
			return nil, false
		}
		timer := time.NewTimer(remaining)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, false
		case <-wake:
			timer.Stop()
		case <-timer.C:
			return nil, false
		}
	}
}

// Snapshot returns the number of active streams globally and for a user (used in tests / diagnostics).
func (l *TranscodeLimiter) Snapshot(userID string) (global int, perUser int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.globalActive, l.active[userID]
}
