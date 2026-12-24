package media

import (
	"context"
	"testing"
	"time"
)

func TestTranscodeLimiterGlobalLimit(t *testing.T) {
	l := NewTranscodeLimiter(2, 5)

	r1, ok := l.Acquire(context.Background(), "alice", time.Second)
	if !ok {
		t.Fatal("alice first slot should be granted")
	}
	r2, ok := l.Acquire(context.Background(), "bob", time.Second)
	if !ok {
		t.Fatal("bob first slot should be granted")
	}

	// Global capacity is now full: another user must not get a slot.
	if _, ok := l.Acquire(context.Background(), "carol", 30*time.Millisecond); ok {
		t.Fatal("carol should be rejected while global capacity is full")
	}
	if g, c := l.Snapshot("carol"); g != 2 || c != 0 {
		t.Fatalf("snapshot after rejection: global=%d carol=%d, want 2/0", g, c)
	}

	// Releasing one slot lets carol in.
	r1()
	rc, ok := l.Acquire(context.Background(), "carol", time.Second)
	if !ok {
		t.Fatal("carol should acquire the freed slot")
	}
	if g, c := l.Snapshot("carol"); g != 2 || c != 1 {
		t.Fatalf("after carol acquire: global=%d carol=%d, want 2/1", g, c)
	}

	r2()
	rc()
	if g, a := l.Snapshot("alice"); g != 0 || a != 0 {
		t.Fatalf("after releasing everything: global=%d alice=%d, want 0/0", g, a)
	}
}

func TestTranscodeLimiterPerUserLimit(t *testing.T) {
	l := NewTranscodeLimiter(4, 1)

	r1, ok := l.Acquire(context.Background(), "alice", time.Second)
	if !ok {
		t.Fatal("alice first slot should be granted")
	}
	// Global capacity is still available, so only the per-user limit can reject this.
	if _, ok := l.Acquire(context.Background(), "alice", 30*time.Millisecond); ok {
		t.Fatal("alice second concurrent stream should hit the per-user limit")
	}
	r2, ok := l.Acquire(context.Background(), "bob", time.Second)
	if !ok {
		t.Fatal("bob should not be affected by alice's per-user limit")
	}
	if g, a := l.Snapshot("alice"); g != 2 || a != 1 {
		t.Fatalf("snapshot: global=%d alice=%d, want 2/1", g, a)
	}
	r1()
	r2()
	if g, a := l.Snapshot("alice"); g != 0 || a != 0 {
		t.Fatalf("after release: global=%d alice=%d, want 0/0", g, a)
	}
}

func TestTranscodeLimiterReleaseIsIdempotent(t *testing.T) {
	l := NewTranscodeLimiter(1, 1)
	first, ok := l.Acquire(context.Background(), "alice", time.Second)
	if !ok {
		t.Fatal("first acquire failed")
	}
	first()
	first()
	if g, a := l.Snapshot("alice"); g != 0 || a != 0 {
		t.Fatalf("snapshot after double release: global=%d alice=%d, want 0/0", g, a)
	}
	second, ok := l.Acquire(context.Background(), "alice", time.Second)
	if !ok {
		t.Fatal("slot should be reusable after release")
	}
	second()
}

func TestTranscodeLimiterWaiterWakesOnRelease(t *testing.T) {
	l := NewTranscodeLimiter(1, 1)
	held, ok := l.Acquire(context.Background(), "alice", time.Second)
	if !ok {
		t.Fatal("initial acquire failed")
	}

	type result struct {
		release func()
		ok      bool
		waited  time.Duration
	}
	done := make(chan result, 1)
	go func() {
		start := time.Now()
		rel, ok := l.Acquire(context.Background(), "alice", 2*time.Second)
		done <- result{release: rel, ok: ok, waited: time.Since(start)}
	}()

	// Give the waiter time to block, then free the slot.
	time.Sleep(50 * time.Millisecond)
	held()

	select {
	case res := <-done:
		if !res.ok {
			t.Fatal("waiter should get the slot after release")
		}
		if res.waited > time.Second {
			t.Fatalf("waiter woke too slowly: %v", res.waited)
		}
		res.release()
	case <-time.After(2 * time.Second):
		t.Fatal("waiter did not wake up")
	}
	if g, a := l.Snapshot("alice"); g != 0 || a != 0 {
		t.Fatalf("snapshot after waiter release: global=%d alice=%d, want 0/0", g, a)
	}
}

func TestTranscodeLimiterContextCancel(t *testing.T) {
	l := NewTranscodeLimiter(1, 1)
	held, ok := l.Acquire(context.Background(), "alice", time.Second)
	if !ok {
		t.Fatal("initial acquire failed")
	}
	defer held()

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(30 * time.Millisecond)
		cancel()
	}()
	start := time.Now()
	if _, ok := l.Acquire(ctx, "bob", 5*time.Second); ok {
		t.Fatal("acquire should fail when context is cancelled")
	}
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Fatalf("cancelled acquire took too long: %v", elapsed)
	}
}

func TestTranscodeLimiterDefaultsAndZeroWait(t *testing.T) {
	l := NewTranscodeLimiter(0, -3)
	rel, ok := l.Acquire(context.Background(), "alice", 0)
	if !ok {
		t.Fatal("first acquire with default limits should succeed")
	}
	if _, ok := l.Acquire(context.Background(), "alice", 0); ok {
		t.Fatal("second acquire should fail with zero wait")
	}
	rel()
	if g, _ := l.Snapshot("alice"); g != 0 {
		t.Fatalf("global after release = %d, want 0", g)
	}
}
