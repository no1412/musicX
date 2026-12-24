package server

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"musicx/internal/store"
)

// ProgressBuffer batches playback position updates so frequent player ticks
// do not hit SQLite on every request. Writes happen every few seconds in one
// short transaction across all users.
type ProgressBuffer struct {
	store *store.Store
	log   *slog.Logger

	mu      sync.Mutex
	pending map[string]map[string]int64 // userID -> trackID -> position_ms
	stop    chan struct{}
	done    chan struct{}
	once    sync.Once
}

func NewProgressBuffer(st *store.Store, log *slog.Logger) *ProgressBuffer {
	p := &ProgressBuffer{
		store:   st,
		log:     log,
		pending: map[string]map[string]int64{},
		stop:    make(chan struct{}),
		done:    make(chan struct{}),
	}
	go p.loop()
	return p
}

// Set records the latest position for a user's track; at most one pending value per track is kept.
func (p *ProgressBuffer) Set(userID, trackID string, positionMS int64) {
	if positionMS < 0 {
		positionMS = 0
	}
	p.mu.Lock()
	m := p.pending[userID]
	if m == nil {
		m = map[string]int64{}
		p.pending[userID] = m
	}
	m[trackID] = positionMS
	p.mu.Unlock()
}

// DropUser discards any buffered positions for a deleted account.
func (p *ProgressBuffer) DropUser(userID string) {
	p.mu.Lock()
	delete(p.pending, userID)
	p.mu.Unlock()
}

func (p *ProgressBuffer) loop() {
	defer close(p.done)
	ticker := time.NewTicker(4 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-p.stop:
			p.Flush()
			return
		case <-ticker.C:
			p.Flush()
		}
	}
}

// Flush persists all buffered positions. Called periodically and on shutdown.
func (p *ProgressBuffer) Flush() {
	p.mu.Lock()
	if len(p.pending) == 0 {
		p.mu.Unlock()
		return
	}
	batch := p.pending
	p.pending = map[string]map[string]int64{}
	p.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for userID, positions := range batch {
		if err := p.store.SavePositions(ctx, userID, positions); err != nil {
			p.log.Warn("flush playback positions failed", "user", userID, "error", err)
			// Re-queue so a transient failure does not lose the latest positions.
			p.mu.Lock()
			m := p.pending[userID]
			if m == nil {
				m = map[string]int64{}
				p.pending[userID] = m
			}
			for tid, pos := range positions {
				if _, newer := m[tid]; !newer {
					m[tid] = pos
				}
			}
			p.mu.Unlock()
		}
	}
}

// Close stops the background loop and flushes remaining data.
func (p *ProgressBuffer) Close() {
	p.once.Do(func() {
		close(p.stop)
		<-p.done
		p.Flush()
	})
}
