package media

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"

	"musicx/internal/store"
)

// Scheduler periodically scans libraries according to their scan_frequency and
// watches libraries set to "realtime" for filesystem changes.
type Scheduler struct {
	store   *store.Store
	scanner *Scanner
	log     *slog.Logger
	tick    time.Duration

	mu       sync.Mutex
	started  bool
	closed   bool
	watchers map[string]*libraryWatcher

	stopCh   chan struct{}
	notifyCh chan struct{}
	loopDone chan struct{}
	wg       sync.WaitGroup

	closeOnce sync.Once
}

type libraryWatcher struct {
	lib      store.Library
	fw       *fsnotify.Watcher
	stopCh   chan struct{}
	stopOnce sync.Once
}

func (w *libraryWatcher) stop() {
	w.stopOnce.Do(func() { close(w.stopCh) })
}

func NewScheduler(st *store.Store, scanner *Scanner, log *slog.Logger) *Scheduler {
	return &Scheduler{
		store:    st,
		scanner:  scanner,
		log:      log,
		tick:     15 * time.Second,
		watchers: map[string]*libraryWatcher{},
		stopCh:   make(chan struct{}),
		notifyCh: make(chan struct{}, 1),
		loopDone: make(chan struct{}),
	}
}

// Start launches the background scheduler loop.
func (s *Scheduler) Start() {
	s.mu.Lock()
	if s.started || s.closed {
		s.mu.Unlock()
		return
	}
	s.started = true
	s.mu.Unlock()
	go func() {
		defer close(s.loopDone)
		s.loop()
	}()
}

// Notify asks the scheduler to reconcile libraries immediately (for example
// after a library scan_frequency is changed through the admin API).
func (s *Scheduler) Notify() {
	select {
	case s.notifyCh <- struct{}{}:
	default:
	}
}

// Close stops the scheduler loop and all realtime directory watchers.
func (s *Scheduler) Close() {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.closed = true
		started := s.started
		s.mu.Unlock()
		close(s.stopCh)
		if started {
			<-s.loopDone
		}
		s.mu.Lock()
		watchers := make([]*libraryWatcher, 0, len(s.watchers))
		for id, w := range s.watchers {
			watchers = append(watchers, w)
			delete(s.watchers, id)
		}
		s.mu.Unlock()
		for _, w := range watchers {
			w.stop()
		}
		s.wg.Wait()
	})
}

func (s *Scheduler) loop() {
	select {
	case <-s.stopCh:
		return
	default:
	}
	s.sync()
	ticker := time.NewTicker(s.tick)
	defer ticker.Stop()
	for {
		select {
		case <-s.stopCh:
			return
		case <-s.notifyCh:
			s.sync()
		case <-ticker.C:
			s.sync()
		}
	}
}

// sync reconciles watchers and starts scans that are due.
func (s *Scheduler) sync() {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	libs, err := s.store.ListLibraries(ctx)
	if err != nil {
		s.log.Warn("scan scheduler list libraries failed", "error", err)
		return
	}
	now := time.Now().UnixMilli()

	// Reconcile realtime watchers first.
	desired := make(map[string]store.Library)
	for _, lib := range libs {
		if lib.ScanFrequency == store.ScanFrequencyRealtime {
			desired[lib.ID] = lib
		}
	}
	s.mu.Lock()
	var stale []*libraryWatcher
	for id, w := range s.watchers {
		want, ok := desired[id]
		if !ok || w.lib.RootPath != want.RootPath {
			stale = append(stale, w)
			delete(s.watchers, id)
		}
	}
	s.mu.Unlock()
	for _, w := range stale {
		w.stop()
	}

	for _, lib := range libs {
		switch lib.ScanFrequency {
		case store.ScanFrequencyRealtime:
			s.ensureWatcher(lib)
		default:
			interval := store.ScanFrequencyInterval(lib.ScanFrequency)
			if interval <= 0 || s.scanner.Scanning(lib.ID) {
				continue
			}
			last, err := s.store.LatestScanAt(ctx, lib.ID)
			if err != nil {
				s.log.Warn("scan scheduler latest scan lookup failed", "library", lib.Name, "error", err)
				continue
			}
			reference := last
			if reference == 0 {
				reference = lib.CreatedAt
			}
			if now-reference < interval.Milliseconds() {
				continue
			}
			job, err := s.scanner.Start(lib.ID)
			if err != nil {
				if !errors.Is(err, ErrScanRunning) && !errors.Is(err, store.ErrNotFound) {
					s.log.Warn("scheduled scan failed to start", "library", lib.Name, "error", err)
				}
				continue
			}
			s.log.Info("scheduled scan started", "library", lib.Name, "job", job.ID, "frequency", lib.ScanFrequency)
		}
	}
}

func (s *Scheduler) ensureWatcher(lib store.Library) {
	s.mu.Lock()
	if _, ok := s.watchers[lib.ID]; ok {
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()

	fw, err := fsnotify.NewWatcher()
	if err != nil {
		s.log.Warn("create library watcher failed", "library", lib.Name, "error", err)
		return
	}
	if err := addWatchTree(fw, lib.RootPath); err != nil {
		s.log.Warn("watch library directory failed", "library", lib.Name, "root", lib.RootPath, "error", err)
		_ = fw.Close()
		return
	}
	w := &libraryWatcher{lib: lib, fw: fw, stopCh: make(chan struct{})}

	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		_ = fw.Close()
		return
	}
	if _, ok := s.watchers[lib.ID]; ok {
		s.mu.Unlock()
		_ = fw.Close()
		return
	}
	s.watchers[lib.ID] = w
	s.mu.Unlock()

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.watchLoop(w)
	}()
}

func addWatchTree(fw *fsnotify.Watcher, root string) error {
	return filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			if path == root {
				return err
			}
			return nil
		}
		if !d.IsDir() {
			return nil
		}
		if path != root && skipDir(d.Name()) {
			return filepath.SkipDir
		}
		if werr := fw.Add(path); werr != nil && path == root {
			return werr
		}
		return nil
	})
}

func watchedFileRelevant(path string) bool {
	if IsSupportedAudio(path) {
		return true
	}
	switch strings.ToLower(filepath.Ext(path)) {
	case ".lrc", ".jpg", ".jpeg", ".png", ".webp", ".bmp":
		return true
	default:
		return false
	}
}

func (s *Scheduler) watchLoop(w *libraryWatcher) {
	lib := w.lib
	defer func() {
		_ = w.fw.Close()
		s.mu.Lock()
		if cur, ok := s.watchers[lib.ID]; ok && cur == w {
			delete(s.watchers, lib.ID)
		}
		s.mu.Unlock()
	}()

	const debounce = 3 * time.Second
	timer := time.NewTimer(debounce)
	if !timer.Stop() {
		select {
		case <-timer.C:
		default:
		}
	}
	defer timer.Stop()
	var timerC <-chan time.Time
	reset := func(d time.Duration) {
		if !timer.Stop() {
			select {
			case <-timer.C:
			default:
			}
		}
		timer.Reset(d)
		timerC = timer.C
	}

	// Catch up on changes that may have happened while the service was stopped.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	last, err := s.store.LatestScanAt(ctx, lib.ID)
	cancel()
	if err == nil && (last == 0 || time.Now().UnixMilli()-last > int64(5*time.Minute/time.Millisecond)) {
		reset(2 * time.Second)
	}

	for {
		select {
		case <-w.stopCh:
			return
		case <-s.stopCh:
			return
		case ev, ok := <-w.fw.Events:
			if !ok {
				return
			}
			if ev.Op&(fsnotify.Create|fsnotify.Write|fsnotify.Rename|fsnotify.Remove) == 0 {
				continue
			}
			if ev.Op&fsnotify.Create != 0 {
				if info, statErr := os.Stat(ev.Name); statErr == nil && info.IsDir() {
					_ = addWatchTree(w.fw, ev.Name)
					reset(debounce)
					continue
				}
			}
			if !watchedFileRelevant(ev.Name) {
				continue
			}
			reset(debounce)
		case err, ok := <-w.fw.Errors:
			if !ok {
				return
			}
			s.log.Warn("library watcher error", "library", lib.Name, "error", err)
		case <-timerC:
			timerC = nil
			if _, err := s.scanner.Start(lib.ID); err != nil {
				switch {
				case errors.Is(err, ErrScanRunning):
					reset(10 * time.Second)
				case errors.Is(err, store.ErrNotFound):
					return
				default:
					s.log.Warn("realtime scan failed to start", "library", lib.Name, "error", err)
					reset(15 * time.Second)
				}
			} else {
				s.log.Info("realtime scan started", "library", lib.Name)
			}
		}
	}
}
