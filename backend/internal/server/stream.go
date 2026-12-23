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

// handleTranscode pipes an FFmpeg-transcoded MP3/AAC stream for formats the browser cannot play natively.
// Query: format=mp3|aac, bitrate=128|192|256|320, start=<seconds>.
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

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	args := []string{"-hide_banner", "-loglevel", "error", "-nostdin"}
	if start > 0 {
		args = append(args, "-ss", strconv.FormatFloat(start, 'f', 3, 64))
	}
	args = append(args, "-i", t.FilePath, "-map", "0:a:0", "-vn", "-sn", "-dn", "-map_metadata", "-1")
	var contentType string
	if format == "mp3" {
		args = append(args, "-c:a", "libmp3lame", "-b:a", fmt.Sprintf("%dk", bitrate), "-f", "mp3")
		contentType = "audio/mpeg"
	} else {
		args = append(args, "-c:a", "aac", "-b:a", fmt.Sprintf("%dk", bitrate), "-f", "adts")
		contentType = "audio/aac"
	}
	args = append(args, "pipe:1")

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

	h := w.Header()
	h.Set("Content-Type", contentType)
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")
	h.Set("Content-Disposition", fmt.Sprintf("inline; filename=%q", url.QueryEscape(t.ID)+"."+format))
	w.WriteHeader(http.StatusOK)
	flusher, _ := w.(http.Flusher)
	if _, werr := w.Write(buf[:n]); werr != nil {
		return
	}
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
	if err := cmd.Wait(); err != nil {
		if msg := stderr.String(); msg != "" && r.Context().Err() == nil {
			s.log.Warn("transcode ended with error", "track", t.ID, "error", msg)
		}
	}
	waited = true
}
