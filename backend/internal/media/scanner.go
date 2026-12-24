package media

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"musicx/internal/store"
)

// ErrScanRunning is returned when a scan is already in progress.
var ErrScanRunning = errors.New("已有扫描任务正在运行，请等待完成")

type fileEntry struct {
	path  string
	size  int64
	mtime int64
}

type parseResult struct {
	path  string
	track store.ScannedTrack
	err   error
}

type queuedScan struct {
	jobID string
	lib   *store.Library
}

// Scanner runs library scans sequentially and persists progress in short, throttled writes.
type Scanner struct {
	store  *store.Store
	prober *Prober
	log    *slog.Logger

	mu            sync.Mutex
	running       bool
	activeLibrary string
	activeJob     string
	queue         []queuedScan
	queued        map[string]bool
}

func NewScanner(st *store.Store, prober *Prober, log *slog.Logger) *Scanner {
	return &Scanner{store: st, prober: prober, log: log, queued: map[string]bool{}}
}

// Scanning reports whether the library currently has a running or queued scan.
func (s *Scanner) Scanning(libraryID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return (s.running && s.activeLibrary == libraryID) || s.queued[libraryID]
}

// ActiveLibrary returns the library currently being scanned, if any.
func (s *Scanner) ActiveLibrary() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.running {
		return ""
	}
	return s.activeLibrary
}

func (s *Scanner) launchLocked(lib *store.Library, jobID string) {
	s.running = true
	s.activeLibrary = lib.ID
	s.activeJob = jobID
	go s.run(jobID, lib)
}

// Start creates a durable job row and launches the scan in the background.
func (s *Scanner) Start(libraryID string) (*store.ScanJob, error) {
	lib, err := s.store.GetLibrary(context.Background(), libraryID)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running {
		return nil, ErrScanRunning
	}
	job, err := s.store.CreateScanJob(context.Background(), libraryID)
	if err != nil {
		return nil, err
	}
	s.launchLocked(lib, job.ID)
	return job, nil
}

// StartAll queues scans for all libraries. The first library starts immediately;
// if another scan is already running it is skipped and the remaining libraries
// wait in the queue. Libraries already queued are skipped to avoid duplicates.
func (s *Scanner) StartAll(ctx context.Context) ([]*store.ScanJob, error) {
	libs, err := s.store.ListLibraries(ctx)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	jobs := make([]*store.ScanJob, 0, len(libs))
	for i := range libs {
		lib := libs[i]
		if s.running && s.activeLibrary == lib.ID {
			continue
		}
		if s.queued[lib.ID] {
			continue
		}
		job, err := s.store.CreateScanJob(ctx, lib.ID)
		if err != nil {
			return jobs, err
		}
		jobs = append(jobs, job)
		if !s.running {
			s.launchLocked(&lib, job.ID)
			continue
		}
		s.queue = append(s.queue, queuedScan{jobID: job.ID, lib: &lib})
		s.queued[lib.ID] = true
	}
	return jobs, nil
}

func skipDir(name string) bool {
	if name == "" || strings.HasPrefix(name, ".") || strings.HasPrefix(name, "@") {
		return true
	}
	switch strings.ToLower(name) {
	case "#recycle", "$recycle.bin", "lost+found", "system volume information", "__macosx":
		return true
	}
	return false
}

func (s *Scanner) run(jobID string, lib *store.Library) {
	ctx := context.Background()
	job := &store.ScanJob{ID: jobID, LibraryID: lib.ID, Status: "running", StartedAt: store.NowMS(), CreatedAt: store.NowMS()}
	lastPersist := time.Time{}
	if err := s.store.UpdateScanJob(ctx, job); err != nil {
		s.log.Warn("mark scan job running failed", "job", jobID, "error", err)
	}

	finish := func(status, message string) {
		job.Status = status
		job.Message = message
		job.FinishedAt = store.NowMS()
		job.CurrentPath = ""
		if err := s.store.UpdateScanJob(ctx, job); err != nil {
			s.log.Error("update scan job failed", "job", jobID, "error", err)
		}
	}
	defer func() {
		if r := recover(); r != nil {
			s.log.Error("scan panic", "job", jobID, "panic", r)
			finish("failed", fmt.Sprintf("扫描器异常: %v", r))
		}
		s.mu.Lock()
		s.activeLibrary = ""
		s.activeJob = ""
		if len(s.queue) > 0 {
			next := s.queue[0]
			s.queue = s.queue[1:]
			delete(s.queued, next.lib.ID)
			s.launchLocked(next.lib, next.jobID)
		} else {
			s.running = false
		}
		s.mu.Unlock()
	}()

	persist := func(force bool) {
		if !force && time.Since(lastPersist) < 700*time.Millisecond {
			return
		}
		lastPersist = time.Now()
		if err := s.store.UpdateScanJob(ctx, job); err != nil {
			s.log.Warn("persist scan progress failed", "job", jobID, "error", err)
		}
	}

	// 1. Collect candidate files.
	var files []fileEntry
	walkErrs := 0
	walkErr := filepath.WalkDir(lib.RootPath, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			if path == lib.RootPath {
				return err
			}
			walkErrs++
			_ = s.store.AddScanError(ctx, jobID, path, "无法访问: "+err.Error())
			return nil
		}
		if d.IsDir() {
			if path != lib.RootPath && skipDir(d.Name()) {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		name := d.Name()
		if strings.HasPrefix(name, ".") {
			return nil
		}
		if !IsSupportedAudio(path) {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			walkErrs++
			_ = s.store.AddScanError(ctx, jobID, path, "读取文件信息失败: "+err.Error())
			return nil
		}
		files = append(files, fileEntry{path: path, size: info.Size(), mtime: info.ModTime().UnixMilli()})
		return nil
	})
	if walkErr != nil {
		finish("failed", "无法读取媒体目录: "+walkErr.Error())
		return
	}
	job.Total = len(files)
	job.Errors = walkErrs
	persist(true)

	existing, err := s.store.LibraryFiles(ctx, lib.ID)
	if err != nil {
		finish("failed", "读取现有歌曲记录失败: "+err.Error())
		return
	}
	seen := make(map[string]bool, len(files))
	for _, f := range files {
		seen[f.path] = true
	}

	workers := runtime.NumCPU()
	if workers > 4 {
		workers = 4
	}
	if workers < 2 {
		workers = 2
	}

	const chunkSize = 100
	for start := 0; start < len(files); start += chunkSize {
		end := start + chunkSize
		if end > len(files) {
			end = len(files)
		}
		chunk := files[start:end]
		toParse := make([]fileEntry, 0, len(chunk))
		for _, f := range chunk {
			if ex, ok := existing[f.path]; ok && !ex.Missing && ex.Size == f.size && ex.Mtime == f.mtime && ex.ProbeVersion == probeVersion {
				job.Skipped++
				job.Processed++
				continue
			}
			toParse = append(toParse, f)
		}
		if len(toParse) > 0 {
			results := make(chan parseResult, len(toParse))
			work := make(chan fileEntry)
			var wg sync.WaitGroup
			for i := 0; i < workers; i++ {
				wg.Add(1)
				go func() {
					defer wg.Done()
					for fe := range work {
						tr, err := s.prober.Probe(ctx, lib.RootPath, fe.path)
						results <- parseResult{path: fe.path, track: tr, err: err}
					}
				}()
			}
			go func() {
				for _, fe := range toParse {
					work <- fe
				}
				close(work)
				wg.Wait()
				close(results)
			}()

			pending := make([]store.ScannedTrack, 0, len(toParse))
			for r := range results {
				job.Processed++
				job.CurrentPath = r.path
				if r.err != nil {
					job.Errors++
					_ = s.store.AddScanError(ctx, jobID, r.path, r.err.Error())
					continue
				}
				pending = append(pending, r.track)
			}
			if len(pending) > 0 {
				added, updated, err := s.store.UpsertScannedTracks(ctx, lib.ID, pending)
				if err != nil {
					s.log.Error("upsert scanned tracks failed", "job", jobID, "error", err)
					finish("failed", "写入歌曲数据失败: "+err.Error())
					return
				}
				job.Added += added
				job.Updated += updated
			}
		}
		persist(false)
	}

	missing, err := s.store.MarkLibraryMissing(ctx, lib.ID, seen)
	if err != nil {
		finish("failed", "更新缺失歌曲状态失败: "+err.Error())
		return
	}
	job.Missing = missing
	job.Processed = job.Total
	if err := s.store.CleanupOrphanEntities(ctx); err != nil {
		s.log.Warn("cleanup orphan albums/artists failed", "job", jobID, "error", err)
	}
	finish("completed", fmt.Sprintf("扫描完成：新增 %d，更新 %d，跳过 %d，缺失 %d，错误 %d", job.Added, job.Updated, job.Skipped, job.Missing, job.Errors))
	s.log.Info("scan completed", "library", lib.Name, "job", jobID, "total", job.Total, "added", job.Added, "updated", job.Updated, "skipped", job.Skipped, "missing", job.Missing, "errors", job.Errors)
}

// Ensure root directory exists (used for the default library).
func EnsureDir(path string) error {
	st, err := os.Stat(path)
	if err == nil {
		if !st.IsDir() {
			return fmt.Errorf("%s 不是目录", path)
		}
		return nil
	}
	if os.IsNotExist(err) {
		return os.MkdirAll(path, 0o755)
	}
	return err
}
