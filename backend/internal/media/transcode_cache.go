package media

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	// DefaultTranscodeCacheMaxBytes is the default size cap for cached transcodes (4 GiB).
	DefaultTranscodeCacheMaxBytes int64 = 4 << 30
	// DefaultTranscodeCacheRetainDays is the default TTL for cached transcodes.
	DefaultTranscodeCacheRetainDays = 14
	cacheFileSuffix                 = ".cache"
	cacheTempPrefix                 = ".tmp-"
)

// TranscodeCacheStats is the JSON shape returned by the transcode cache settings API.
type TranscodeCacheStats struct {
	FileCount  int   `json:"file_count"`
	SizeBytes  int64 `json:"size_bytes"`
	MaxBytes   int64 `json:"max_bytes"`
	RetainDays int   `json:"retain_days"`
}

// TranscodeCache manages FFmpeg output files cached on disk.
type TranscodeCache struct {
	dir        string
	mu         sync.RWMutex
	maxBytes   int64
	retainDays int
	cleanupMu  sync.Mutex
}

// NewTranscodeCache creates a cache rooted at dir with default limits.
func NewTranscodeCache(dir string) *TranscodeCache {
	return &TranscodeCache{
		dir:        dir,
		maxBytes:   DefaultTranscodeCacheMaxBytes,
		retainDays: DefaultTranscodeCacheRetainDays,
	}
}

// Dir returns the cache directory path.
func (c *TranscodeCache) Dir() string { return c.dir }

// Configure updates the size cap and retention period. Non-positive values leave a field unchanged.
func (c *TranscodeCache) Configure(maxBytes int64, retainDays int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if maxBytes > 0 {
		c.maxBytes = maxBytes
	}
	if retainDays > 0 {
		c.retainDays = retainDays
	}
}

// Settings returns the active size cap and retention period.
func (c *TranscodeCache) Settings() (maxBytes int64, retainDays int) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.maxBytes, c.retainDays
}

// EntryName computes a deterministic, filesystem-safe cache filename for a transcode request.
func (c *TranscodeCache) EntryName(trackID, format string, bitrate int, startMS int64) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s|%s|%d|%d", trackID, format, bitrate, startMS)))
	return hex.EncodeToString(sum[:16]) + cacheFileSuffix
}

// Path returns the absolute cache file path for a transcode request.
func (c *TranscodeCache) Path(trackID, format string, bitrate int, startMS int64) string {
	return filepath.Join(c.dir, c.EntryName(trackID, format, bitrate, startMS))
}

// Touch marks a cached entry as recently used so TTL cleanup keeps it longer.
func (c *TranscodeCache) Touch(path string) {
	now := time.Now()
	_ = os.Chtimes(path, now, now)
}

// Stats reports current cache usage and configured limits.
func (c *TranscodeCache) Stats() TranscodeCacheStats {
	c.cleanupMu.Lock()
	defer c.cleanupMu.Unlock()
	maxBytes, retainDays := c.Settings()
	stats := TranscodeCacheStats{MaxBytes: maxBytes, RetainDays: retainDays}
	entries, err := os.ReadDir(c.dir)
	if err != nil {
		return stats
	}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), cacheFileSuffix) {
			continue
		}
		info, err := e.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		stats.FileCount++
		stats.SizeBytes += info.Size()
	}
	return stats
}

type cacheFileInfo struct {
	path    string
	size    int64
	modTime time.Time
}

// Cleanup removes entries older than the retention period and then evicts the oldest
// entries until the cache fits within the configured size limit.
func (c *TranscodeCache) Cleanup(now time.Time) (removedFiles int, freedBytes int64) {
	c.cleanupMu.Lock()
	defer c.cleanupMu.Unlock()
	entries, err := os.ReadDir(c.dir)
	if err != nil {
		return 0, 0
	}
	maxBytes, retainDays := c.Settings()
	cutoff := now.Add(-time.Duration(retainDays) * 24 * time.Hour)
	kept := make([]cacheFileInfo, 0, len(entries))
	var total int64
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		info, err := e.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		if strings.HasPrefix(name, cacheTempPrefix) {
			// Abandoned temp files from interrupted transcodes are safe to drop once stale.
			if now.Sub(info.ModTime()) > time.Hour {
				_ = os.Remove(filepath.Join(c.dir, name))
			}
			continue
		}
		if !strings.HasSuffix(name, cacheFileSuffix) {
			continue
		}
		path := filepath.Join(c.dir, name)
		if info.ModTime().Before(cutoff) {
			if err := os.Remove(path); err == nil {
				removedFiles++
				freedBytes += info.Size()
			}
			continue
		}
		kept = append(kept, cacheFileInfo{path: path, size: info.Size(), modTime: info.ModTime()})
		total += info.Size()
	}
	if maxBytes > 0 && total > maxBytes {
		sort.Slice(kept, func(i, j int) bool {
			if kept[i].modTime.Equal(kept[j].modTime) {
				return kept[i].path < kept[j].path
			}
			return kept[i].modTime.Before(kept[j].modTime)
		})
		for _, item := range kept {
			if total <= maxBytes {
				break
			}
			if err := os.Remove(item.path); err == nil {
				total -= item.size
				removedFiles++
				freedBytes += item.size
			}
		}
	}
	return removedFiles, freedBytes
}

// Clear removes every cached entry and abandoned temp file.
func (c *TranscodeCache) Clear() error {
	c.cleanupMu.Lock()
	defer c.cleanupMu.Unlock()
	entries, err := os.ReadDir(c.dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	var firstErr error
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		if !strings.HasSuffix(name, cacheFileSuffix) && !strings.HasPrefix(name, cacheTempPrefix) {
			continue
		}
		if err := os.Remove(filepath.Join(c.dir, name)); err != nil && !os.IsNotExist(err) && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}
