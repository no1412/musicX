package server

import (
	"bytes"
	"context"
	"fmt"
	"mime"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"musicx/internal/media"
)

var audioContentTypes = map[string]string{
	".mp3":  "audio/mpeg",
	".flac": "audio/flac",
	".m4a":  "audio/mp4",
	".aac":  "audio/aac",
	".ogg":  "audio/ogg",
	".oga":  "audio/ogg",
	".opus": "audio/ogg",
	".wav":  "audio/wav",
	".aiff": "audio/aiff",
	".aif":  "audio/aiff",
	".wma":  "audio/x-ms-wma",
	".ape":  "audio/x-ape",
	".dsf":  "audio/x-dsf",
	".dff":  "audio/x-dff",
	".mka":  "audio/x-matroska",
	".webm": "audio/webm",
	".mp4":  "audio/mp4",
}

// handleStream serves the original file with HTTP Range support (http.ServeContent).
func (s *Server) handleStream(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	t, err := s.store.GetTrack(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	f, err := os.Open(t.FilePath)
	if err != nil {
		if os.IsNotExist(err) {
			writeError(w, http.StatusNotFound, "file_missing", "音频文件不存在或已被移动，请重新扫描媒体库")
			return
		}
		s.log.Warn("open audio file failed", "track", t.ID, "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "无法读取音频文件")
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || st.IsDir() {
		writeError(w, http.StatusNotFound, "file_missing", "音频文件不可用")
		return
	}
	ext := strings.ToLower(filepath.Ext(t.FilePath))
	ct := audioContentTypes[ext]
	if ct == "" {
		ct = "application/octet-stream"
	}
	h := w.Header()
	h.Set("Content-Type", ct)
	h.Set("Cache-Control", "private, max-age=3600")
	h.Set("Accept-Ranges", "bytes")
	if queryBool(r, "download") {
		name := t.ArtistDisplay + " - " + t.Title + ext
		name = strings.Map(func(r rune) rune {
			if r < 32 || strings.ContainsRune(`/\:*?"<>|`, r) {
				return '_'
			}
			return r
		}, name)
		if cd := mime.FormatMediaType("attachment", map[string]string{"filename": name}); cd != "" {
			h.Set("Content-Disposition", cd)
		}
		h.Del("Cache-Control")
		h.Set("Cache-Control", "private, no-store")
	}
	http.ServeContent(w, r, filepath.Base(t.FilePath), st.ModTime(), f)
}

type limitedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
	max int
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.max <= 0 {
		b.max = 2048
	}
	if remaining := b.max - b.buf.Len(); remaining > 0 {
		if len(p) > remaining {
			b.buf.Write(p[:remaining])
		} else {
			b.buf.Write(p)
		}
	}
	return len(p), nil
}

func (b *limitedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return strings.TrimSpace(b.buf.String())
}

// resolveTranscodeBitrate picks the effective encoder bitrate. An explicit value wins;
// when the caller asks for "original" (0), the source track's probed bitrate is snapped to
// the nearest standard encoder bitrate, capped at 320k. Unknown source bitrate returns 0,
// which lets FFmpeg use its default.
func resolveTranscodeBitrate(requested, source int) int {
	if requested > 0 {
		return requested
	}
	if source <= 0 {
		return 0
	}
	standard := [...]int{64, 96, 128, 160, 192, 224, 256, 320}
	if source >= 320 {
		return 320
	}
	if source <= 64 {
		return 64
	}
	best := standard[0]
	bestDiff := source - best
	for _, c := range standard[1:] {
		d := source - c
		if d < 0 {
			d = -d
		}
		if d < bestDiff {
			best = c
			bestDiff = d
		}
	}
	return best
}

func writeTranscodeHeaders(w http.ResponseWriter, trackID, format, contentType, cacheState string) {
	h := w.Header()
	h.Set("Content-Type", contentType)
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")
	h.Set("Content-Disposition", fmt.Sprintf("inline; filename=%q", url.QueryEscape(trackID)+"."+format))
	if cacheState != "" {
		h.Set("X-Transcode-Cache", cacheState)
	}
}

// serveCachedTranscode serves a completed cache entry when present. The caller still holds
// a limiter slot so concurrency behaviour is identical to a freshly transcoded stream.
func (s *Server) serveCachedTranscode(w http.ResponseWriter, r *http.Request, trackID, format, contentType, cachePath string) bool {
	f, err := os.Open(cachePath)
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || st.Size() == 0 {
		return false
	}
	s.transcodeCache.Touch(cachePath)
	writeTranscodeHeaders(w, trackID, format, contentType, "hit")
	http.ServeContent(w, r, trackID+"."+format, st.ModTime(), f)
	return true
}

// handleTranscode pipes an FFmpeg-transcoded MP3/AAC stream for formats the browser cannot play natively.
// Query: format=mp3|aac, bitrate=original|128|192|256|320, start=<seconds>.
// Completed streams are cached on disk and reused until evicted by size or age limits.
func (s *Server) handleTranscode(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	t, err := s.store.GetTrack(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	q := r.URL.Query()
	format := strings.ToLower(strings.TrimSpace(q.Get("format")))
	if format == "" {
		format = "mp3"
	}
	if format != "mp3" && format != "aac" {
		writeError(w, http.StatusBadRequest, "bad_format", "不支持的转码格式，仅支持 mp3 或 aac")
		return
	}
	bitrate := media.ParseBitrateParam(q.Get("bitrate"))
	start := 0.0
	if raw := strings.TrimSpace(q.Get("start")); raw != "" {
		if v, err := strconv.ParseFloat(raw, 64); err == nil && v > 0 && v < 1e7 {
			start = v
		}
	}
	if _, err := os.Stat(t.FilePath); err != nil {
		writeError(w, http.StatusNotFound, "file_missing", "音频文件不存在或已被移动，请重新扫描媒体库")
		return
	}
	if _, err := exec.LookPath(s.cfg.FFmpegPath); err != nil {
		writeError(w, http.StatusServiceUnavailable, "ffmpeg_unavailable", "服务器未安装 FFmpeg，无法转码该格式")
		return
	}

	// Wait briefly for a slot so switching tracks (which closes the previous stream) succeeds.
	release, ok := s.limiter.Acquire(r.Context(), u.ID, 5*time.Second)
	if !ok {
		if r.Context().Err() != nil {
			return
		}
		w.Header().Set("Retry-After", "2")
		writeError(w, http.StatusTooManyRequests, "transcode_busy", "同时转码的歌曲过多，请稍后再试")
		return
	}
	defer release()

	effectiveBitrate := resolveTranscodeBitrate(bitrate, t.Bitrate)
	startMS := int64(start*1000 + 0.5)
	contentType := "audio/mpeg"
	if format == "aac" {
		contentType = "audio/aac"
	}

	var cachePath string
	if s.transcodeCache != nil {
		// Including mtime and size invalidates entries when the underlying file is replaced.
		cacheTrack := fmt.Sprintf("%s:%d:%d", t.ID, t.FileMtime, t.FileSize)
		cachePath = s.transcodeCache.Path(cacheTrack, format, effectiveBitrate, startMS)
		if s.serveCachedTranscode(w, r, t.ID, format, contentType, cachePath) {
			return
		}
	}

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	args := []string{"-hide_banner", "-loglevel", "error", "-nostdin"}
	if start > 0 {
		args = append(args, "-ss", strconv.FormatFloat(start, 'f', 3, 64))
	}
	args = append(args, "-i", t.FilePath, "-map", "0:a:0", "-vn", "-sn", "-dn", "-map_metadata", "-1")
	if format == "mp3" {
		args = append(args, "-c:a", "libmp3lame")
		if effectiveBitrate > 0 {
			args = append(args, "-b:a", fmt.Sprintf("%dk", effectiveBitrate))
		}
		args = append(args, "-f", "mp3")
	} else {
		args = append(args, "-c:a", "aac")
		if effectiveBitrate > 0 {
			args = append(args, "-b:a", fmt.Sprintf("%dk", effectiveBitrate))
		}
		args = append(args, "-f", "adts")
	}
	args = append(args, "pipe:1")

	// Prepare the cache temp file before streaming; it is promoted atomically once FFmpeg exits cleanly.
	var tmpFile *os.File
	var tmpPath string
	if cachePath != "" {
		if err := os.MkdirAll(s.transcodeCache.Dir(), 0o755); err == nil {
			if f, err := os.CreateTemp(s.transcodeCache.Dir(), ".tmp-*"); err == nil {
				tmpFile, tmpPath = f, f.Name()
			} else {
				s.log.Warn("create transcode cache temp failed", "error", err)
			}
		} else {
			s.log.Warn("create transcode cache dir failed", "error", err)
		}
	}
	defer func() {
		if tmpFile != nil {
			_ = tmpFile.Close()
			_ = os.Remove(tmpPath)
		}
	}()
	writeCacheChunk := func(p []byte) {
		if tmpFile == nil {
			return
		}
		if _, err := tmpFile.Write(p); err != nil {
			_ = tmpFile.Close()
			tmpFile = nil
			_ = os.Remove(tmpPath)
		}
	}
	finishCache := func(commit bool) {
		if tmpFile == nil || tmpPath == "" {
			return
		}
		if !commit {
			_ = tmpFile.Close()
			tmpFile = nil
			_ = os.Remove(tmpPath)
			tmpPath = ""
			return
		}
		closeErr := tmpFile.Close()
		tmpFile = nil
		if closeErr != nil {
			_ = os.Remove(tmpPath)
			tmpPath = ""
			return
		}
		if err := os.Rename(tmpPath, cachePath); err != nil {
			// Windows does not replace an existing destination; retry after removing the stale entry.
			_ = os.Remove(cachePath)
			if err2 := os.Rename(tmpPath, cachePath); err2 != nil {
				_ = os.Remove(tmpPath)
				tmpPath = ""
				s.log.Debug("store transcode cache entry failed", "error", err2)
				return
			}
		}
		tmpPath = ""
		s.transcodeCache.Cleanup(time.Now())
	}

	cmd := exec.CommandContext(ctx, s.cfg.FFmpegPath, args...)
	stderr := &limitedBuffer{max: 2048}
	cmd.Stderr = stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "无法启动转码")
		return
	}
	if err := cmd.Start(); err != nil {
		s.log.Error("start ffmpeg failed", "error", err, "ffmpeg", s.cfg.FFmpegPath)
		writeError(w, http.StatusServiceUnavailable, "ffmpeg_unavailable", "无法启动 FFmpeg 转码进程")
		return
	}
	waited := false
	defer func() {
		cancel()
		if !waited {
			_ = cmd.Wait()
		}
	}()

	// Read the first chunk before committing a 200 response so immediate failures surface as JSON errors.
	buf := make([]byte, 32*1024)
	n, readErr := stdout.Read(buf)
	if n == 0 {
		cancel()
		waitErr := cmd.Wait()
		waited = true
		msg := stderr.String()
		if msg == "" && waitErr != nil {
			msg = waitErr.Error()
		}
		if len(msg) > 300 {
			msg = msg[:300]
		}
		s.log.Warn("transcode produced no output", "track", t.ID, "error", msg)
		writeError(w, http.StatusBadGateway, "transcode_failed", "转码失败："+msg)
		return
	}

	writeTranscodeHeaders(w, t.ID, format, contentType, "miss")
	w.WriteHeader(http.StatusOK)
	flusher, _ := w.(http.Flusher)
	if _, werr := w.Write(buf[:n]); werr != nil {
		return
	}
	writeCacheChunk(buf[:n])
	if flusher != nil {
		flusher.Flush()
	}
	if readErr == nil {
		for {
			n, rerr := stdout.Read(buf)
			if n > 0 {
				if _, werr := w.Write(buf[:n]); werr != nil {
					return
				}
				writeCacheChunk(buf[:n])
				if flusher != nil {
					flusher.Flush()
				}
			}
			if rerr != nil {
				break
			}
		}
	}
	// Normal completion (or client disconnect): reap ffmpeg exactly once.
	waitErr := cmd.Wait()
	waited = true
	if waitErr != nil {
		if msg := stderr.String(); msg != "" && r.Context().Err() == nil {
			s.log.Warn("transcode ended with error", "track", t.ID, "error", msg)
		}
		finishCache(false)
		return
	}
	if r.Context().Err() != nil {
		finishCache(false)
		return
	}
	finishCache(true)
}
