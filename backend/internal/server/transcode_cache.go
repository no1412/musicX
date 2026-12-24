package server

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"musicx/internal/media"
)

const (
	settingTranscodeCacheMaxBytes   = "transcode_cache_max_bytes"
	settingTranscodeCacheRetainDays = "transcode_cache_retain_days"
	gib                             = int64(1) << 30
)

var allowedTranscodeCacheSizesGB = map[int]int64{
	1:  1 * gib,
	4:  4 * gib,
	8:  8 * gib,
	16: 16 * gib,
}

var allowedTranscodeCacheRetainDays = map[int]bool{
	7:  true,
	14: true,
	21: true,
}

// loadTranscodeCacheSettings restores persisted cache limits when the server starts.
func (s *Server) loadTranscodeCacheSettings() {
	if s.transcodeCache == nil || s.store == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	maxBytes := media.DefaultTranscodeCacheMaxBytes
	retainDays := media.DefaultTranscodeCacheRetainDays
	if raw, ok, err := s.store.GetSetting(ctx, settingTranscodeCacheMaxBytes); err != nil {
		s.log.Warn("load transcode cache max size failed", "error", err)
	} else if ok {
		if n, err := strconv.ParseInt(strings.TrimSpace(raw), 10, 64); err == nil && n > 0 {
			maxBytes = n
		}
	}
	if raw, ok, err := s.store.GetSetting(ctx, settingTranscodeCacheRetainDays); err != nil {
		s.log.Warn("load transcode cache retain days failed", "error", err)
	} else if ok {
		if n, err := strconv.Atoi(strings.TrimSpace(raw)); err == nil && n > 0 {
			retainDays = n
		}
	}
	s.transcodeCache.Configure(maxBytes, retainDays)
}

// CleanupTranscodeCache enforces the TTL and size limits; used by the periodic maintenance loop.
func (s *Server) CleanupTranscodeCache() (int, int64) {
	if s.transcodeCache == nil {
		return 0, 0
	}
	removed, freed := s.transcodeCache.Cleanup(time.Now())
	if removed > 0 {
		s.log.Info("transcode cache cleaned", "files", removed, "freed_bytes", freed)
	}
	return removed, freed
}

func (s *Server) transcodeCachePayload() map[string]any {
	stats := s.transcodeCache.Stats()
	maxGB := int(math.Round(float64(stats.MaxBytes) / float64(gib)))
	if maxGB < 1 {
		maxGB = 1
	}
	return map[string]any{
		"file_count":   stats.FileCount,
		"size_bytes":   stats.SizeBytes,
		"max_bytes":    stats.MaxBytes,
		"max_gb":       maxGB,
		"retain_days":  stats.RetainDays,
		"allowed_gb":   []int{1, 4, 8, 16},
		"allowed_days": []int{7, 14, 21},
	}
}

// handleGetTranscodeCache reports disk cache usage and the active global limits.
func (s *Server) handleGetTranscodeCache(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.transcodeCachePayload())
}

type updateTranscodeCacheRequest struct {
	MaxGB      *int `json:"max_gb"`
	RetainDays *int `json:"retain_days"`
}

// handleUpdateTranscodeCache (admin) persists the cache size cap and retention window.
func (s *Server) handleUpdateTranscodeCache(w http.ResponseWriter, r *http.Request) {
	var req updateTranscodeCacheRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if req.MaxGB == nil && req.RetainDays == nil {
		writeError(w, http.StatusBadRequest, "invalid_input", "请指定缓存上限或清理周期")
		return
	}
	updates := make(map[string]string, 2)
	var maxBytes int64
	var retainDays int
	if req.MaxGB != nil {
		bytes, ok := allowedTranscodeCacheSizesGB[*req.MaxGB]
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_input", "缓存上限仅支持 1GB、4GB、8GB 或 16GB")
			return
		}
		maxBytes = bytes
		updates[settingTranscodeCacheMaxBytes] = strconv.FormatInt(bytes, 10)
	}
	if req.RetainDays != nil {
		if !allowedTranscodeCacheRetainDays[*req.RetainDays] {
			writeError(w, http.StatusBadRequest, "invalid_input", "自动清理周期仅支持 7 天、14 天或 21 天")
			return
		}
		retainDays = *req.RetainDays
		updates[settingTranscodeCacheRetainDays] = strconv.Itoa(retainDays)
	}
	if err := s.store.SetSettings(r.Context(), updates); err != nil {
		s.writeStoreError(w, err)
		return
	}
	s.transcodeCache.Configure(maxBytes, retainDays)
	if maxBytes > 0 {
		// Shrinking the limit takes effect immediately instead of waiting for the next tick.
		s.CleanupTranscodeCache()
	}
	writeJSON(w, http.StatusOK, s.transcodeCachePayload())
}

// handleClearTranscodeCache (admin) deletes all cached transcode files.
func (s *Server) handleClearTranscodeCache(w http.ResponseWriter, r *http.Request) {
	if err := s.transcodeCache.Clear(); err != nil {
		s.log.Warn("clear transcode cache failed", "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "清理转码缓存失败")
		return
	}
	writeJSON(w, http.StatusOK, s.transcodeCachePayload())
}
