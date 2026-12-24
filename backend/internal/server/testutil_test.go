package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"musicx/internal/config"
	"musicx/internal/media"
	"musicx/internal/store"
)

type testEnv struct {
	t       *testing.T
	dir     string
	dataDir string
	webDir  string
	ffmpeg  string
	ffprobe string
	store   *store.Store
	scanner *media.Scanner
	covers  *media.Covers
	limiter *media.TranscodeLimiter
	srv     *Server
	ts      *httptest.Server
	root    string
}

// requireFFmpeg locates a real ffmpeg/ffprobe pair or skips the test.
func requireFFmpeg(t *testing.T) (string, string) {
	t.Helper()
	ffmpeg := os.Getenv("MUSICX_TEST_FFMPEG")
	if ffmpeg == "" {
		ffmpeg = "ffmpeg"
	}
	ffprobe := os.Getenv("MUSICX_TEST_FFPROBE")
	if ffprobe == "" {
		ffprobe = "ffprobe"
	}
	if _, err := exec.LookPath(ffmpeg); err != nil {
		t.Skipf("ffmpeg not available (set MUSICX_TEST_FFMPEG): %v", err)
	}
	if _, err := exec.LookPath(ffprobe); err != nil {
		t.Skipf("ffprobe not available (set MUSICX_TEST_FFPROBE): %v", err)
	}
	return ffmpeg, ffprobe
}

func newTestEnv(t *testing.T, ffmpeg, ffprobe string, allowOpenRegistration bool) *testEnv {
	t.Helper()
	dir := t.TempDir()
	dataDir := filepath.Join(dir, "data")
	webDir := filepath.Join(dir, "web")
	for _, d := range []string{dataDir, webDir} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", d, err)
		}
	}
	index := `<!doctype html><html><body><div id="root">SPA-INDEX-MUSICX</div></body></html>`
	if err := os.WriteFile(filepath.Join(webDir, "index.html"), []byte(index), 0o644); err != nil {
		t.Fatalf("write index.html: %v", err)
	}
	if err := os.MkdirAll(filepath.Join(webDir, "assets"), 0o755); err != nil {
		t.Fatalf("mkdir assets: %v", err)
	}
	if err := os.WriteFile(filepath.Join(webDir, "assets", "app-abc123.js"), []byte("console.log('musicx');"), 0o644); err != nil {
		t.Fatalf("write asset: %v", err)
	}

	st, err := store.Open(filepath.Join(dataDir, "music.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	scanner := media.NewScanner(st, &media.Prober{FFprobePath: ffprobe}, logger)
	covers := media.NewCovers(ffmpeg, dataDir)
	limiter := media.NewTranscodeLimiter(2, 1)

	cfg := config.Config{
		Addr:                  "127.0.0.1:0",
		DataDir:               dataDir,
		WebDir:                webDir,
		MediaDir:              filepath.Join(dir, "unused-media"),
		AdminUser:             "admin",
		AutoScan:              false,
		MaxTranscodes:         2,
		MaxTranscodesPerUser:  1,
		SessionTTLDays:        30,
		FFmpegPath:            ffmpeg,
		FFprobePath:           ffprobe,
		AllowOpenRegistration: allowOpenRegistration,
	}
	if ffmpeg == "" {
		cfg.FFmpegPath = "ffmpeg"
	}
	if ffprobe == "" {
		cfg.FFprobePath = "ffprobe"
	}

	srv := New(cfg, st, scanner, covers, limiter, logger)
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(func() {
		ts.Close()
		srv.Close()
		_ = st.Close()
	})

	return &testEnv{
		t:       t,
		dir:     dir,
		dataDir: dataDir,
		webDir:  webDir,
		ffmpeg:  cfg.FFmpegPath,
		ffprobe: cfg.FFprobePath,
		store:   st,
		scanner: scanner,
		covers:  covers,
		limiter: limiter,
		srv:     srv,
		ts:      ts,
		root:    ts.URL,
	}
}

// genAudio synthesizes a sine-wave audio fixture with the given encoder and metadata.
func (e *testEnv) genAudio(path, codec string, freq, duration int, extra ...string) {
	e.t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		e.t.Fatalf("mkdir for %s: %v", path, err)
	}
	args := []string{
		"-hide_banner", "-loglevel", "error", "-y",
		"-f", "lavfi", "-i", fmt.Sprintf("sine=frequency=%d:duration=%d", freq, duration),
		"-c:a", codec,
	}
	args = append(args, extra...)
	args = append(args, path)
	cmd := exec.Command(e.ffmpeg, args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		e.t.Fatalf("ffmpeg generate %s: %v\n%s", filepath.Base(path), err, strings.TrimSpace(string(out)))
	}
}

// genImage writes a solid-colour JPEG used as a sidecar cover.
func (e *testEnv) genImage(path, color string) {
	e.t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		e.t.Fatalf("mkdir for %s: %v", path, err)
	}
	cmd := exec.Command(e.ffmpeg,
		"-hide_banner", "-loglevel", "error", "-y",
		"-f", "lavfi", "-i", "color=c="+color+":s=300x300:d=1",
		"-frames:v", "1", path,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		e.t.Fatalf("ffmpeg generate image %s: %v\n%s", filepath.Base(path), err, strings.TrimSpace(string(out)))
	}
}

// probeFormat returns the ffprobe format_name and duration (seconds) of a media file.
func (e *testEnv) probeFormat(path string) (string, float64) {
	e.t.Helper()
	cmd := exec.Command(e.ffprobe, "-v", "error", "-print_format", "json", "-show_entries", "format=format_name,duration", path)
	out, err := cmd.Output()
	if err != nil {
		e.t.Fatalf("ffprobe %s: %v", filepath.Base(path), err)
	}
	var parsed struct {
		Format struct {
			FormatName string `json:"format_name"`
			Duration   string `json:"duration"`
		} `json:"format"`
	}
	if err := json.Unmarshal(out, &parsed); err != nil {
		e.t.Fatalf("parse ffprobe output: %v", err)
	}
	d, _ := strconv.ParseFloat(parsed.Format.Duration, 64)
	return parsed.Format.FormatName, d
}

// --- HTTP test client ---

type testClient struct {
	t    *testing.T
	root string
	hc   *http.Client
}

func newClient(t *testing.T, env *testEnv) *testClient {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatalf("cookiejar: %v", err)
	}
	return &testClient{t: t, root: env.root, hc: &http.Client{Jar: jar, Timeout: 60 * time.Second}}
}

func (c *testClient) api(path string) string { return c.root + "/api/v1" + path }

// request performs an API call. Non-GET calls include the CSRF header unless csrf is false.
func (c *testClient) request(method, path string, body any, headers map[string]string, csrf bool) *http.Response {
	c.t.Helper()
	var rdr io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			c.t.Fatalf("marshal request body: %v", err)
		}
		rdr = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.api(path), rdr)
	if err != nil {
		c.t.Fatalf("new request: %v", err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if csrf && method != http.MethodGet && method != http.MethodHead {
		req.Header.Set("X-Requested-With", "MusicX")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := c.hc.Do(req)
	if err != nil {
		c.t.Fatalf("%s %s: %v", method, path, err)
	}
	return resp
}

// do returns the status code and response body of an API call.
func (c *testClient) do(method, path string, body any) (int, []byte) {
	c.t.Helper()
	resp := c.request(method, path, body, nil, true)
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		c.t.Fatalf("read body of %s %s: %v", method, path, err)
	}
	return resp.StatusCode, data
}

func (c *testClient) mustStatus(want int, method, path string, body any) []byte {
	c.t.Helper()
	got, data := c.do(method, path, body)
	if got != want {
		c.t.Fatalf("%s %s: status = %d, want %d; body = %s", method, path, got, want, truncateForLog(string(data), 500))
	}
	return data
}

func (c *testClient) login(username, password string) {
	c.t.Helper()
	c.mustStatus(http.StatusOK, "POST", "/auth/login", map[string]string{"username": username, "password": password})
}

func truncateForLog(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

func decodeBody[T any](t *testing.T, data []byte) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatalf("decode json: %v; body = %s", err, truncateForLog(string(data), 500))
	}
	return v
}

func errorCode(t *testing.T, data []byte) string {
	t.Helper()
	env := decodeBody[apiErrorEnvelope](t, data)
	return env.Error.Code
}

// --- response shapes mirrored from the API handlers ---

type apiErrorEnvelope struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

type apiList[T any] struct {
	Items []T `json:"items"`
}

type apiPage[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"page_size"`
}

type meResponse struct {
	User      store.User      `json:"user"`
	Libraries []store.Library `json:"libraries"`
}

type homeResponse struct {
	Stats             store.HomeStats         `json:"stats"`
	RecentTracks      []store.Track           `json:"recent_tracks"`
	Albums            []store.AlbumSummary    `json:"albums"`
	Playlists         []store.PlaylistSummary `json:"playlists"`
	History           []store.HistoryEntry    `json:"history"`
	ContinueListening []store.Track           `json:"continue_listening"`
}

type searchResponse struct {
	Query   string                `json:"query"`
	Tracks  []store.Track         `json:"tracks"`
	Albums  []store.AlbumSummary  `json:"albums"`
	Artists []store.ArtistSummary `json:"artists"`
}

type albumDetailResponse struct {
	Album  store.AlbumSummary `json:"album"`
	Tracks []store.Track      `json:"tracks"`
}

type artistDetailResponse struct {
	Artist store.ArtistSummary  `json:"artist"`
	Albums []store.AlbumSummary `json:"albums"`
	Tracks []store.Track        `json:"tracks"`
}

type scanDetailResponse struct {
	Job    store.ScanJob     `json:"job"`
	Errors []store.ScanError `json:"errors"`
}

type scanListResponse struct {
	Items         []store.ScanJob `json:"items"`
	ActiveLibrary string          `json:"active_library"`
}

type scanAllResponse struct {
	Items []store.ScanJob `json:"items"`
	Count int             `json:"count"`
}

type backupInfoResponse struct {
	Name      string `json:"name"`
	SizeBytes int64  `json:"size_bytes"`
	CreatedAt int64  `json:"created_at"`
}

// --- scan helpers ---

func (e *testEnv) startScan(c *testClient, libraryID string) store.ScanJob {
	e.t.Helper()
	data := c.mustStatus(http.StatusAccepted, "POST", "/admin/libraries/"+libraryID+"/scan", nil)
	return decodeBody[store.ScanJob](e.t, data)
}

func (e *testEnv) waitScan(c *testClient, jobID string) store.ScanJob {
	e.t.Helper()
	deadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(deadline) {
		data := c.mustStatus(http.StatusOK, "GET", "/admin/scans/"+jobID, nil)
		detail := decodeBody[scanDetailResponse](e.t, data)
		switch detail.Job.Status {
		case "completed", "failed":
			return detail.Job
		}
		time.Sleep(80 * time.Millisecond)
	}
	e.t.Fatalf("scan job %s did not finish within 60s", jobID)
	return store.ScanJob{}
}

func (e *testEnv) scanAndWait(c *testClient, libraryID string) store.ScanJob {
	e.t.Helper()
	job := e.startScan(c, libraryID)
	if job.Status != "queued" && job.Status != "running" {
		e.t.Fatalf("start scan returned unexpected status %q", job.Status)
	}
	return e.waitScan(c, job.ID)
}

// --- convenience helpers used across tests ---

type userEnvelope struct {
	User store.User `json:"user"`
}

// setup creates the first admin account via the public setup endpoint and returns it.
func (c *testClient) setup(username, password string) store.User {
	c.t.Helper()
	data := c.mustStatus(http.StatusCreated, "POST", "/auth/setup", map[string]string{
		"username": username, "display_name": "管理员", "password": password,
	})
	return decodeBody[userEnvelope](c.t, data).User
}

func (c *testClient) me() meResponse {
	c.t.Helper()
	data := c.mustStatus(http.StatusOK, "GET", "/me", nil)
	return decodeBody[meResponse](c.t, data)
}

func createUser(t *testing.T, admin *testClient, username, displayName, password, role string, libraryIDs []string) store.User {
	t.Helper()
	body := map[string]any{
		"username": username, "display_name": displayName, "password": password, "role": role,
	}
	if libraryIDs != nil {
		body["library_ids"] = libraryIDs
	}
	data := admin.mustStatus(http.StatusCreated, "POST", "/admin/users", body)
	return decodeBody[store.User](t, data)
}

// listTracks fetches one large page of tracks with an optional extra query fragment.
func (c *testClient) listTracks(extra string) apiPage[store.Track] {
	c.t.Helper()
	path := "/tracks?page_size=200"
	if extra != "" {
		path += "&" + extra
	}
	data := c.mustStatus(http.StatusOK, "GET", path, nil)
	return decodeBody[apiPage[store.Track]](c.t, data)
}

func (c *testClient) expectError(wantStatus int, wantCode, method, path string, body any) {
	c.t.Helper()
	got, data := c.do(method, path, body)
	if got != wantStatus {
		c.t.Fatalf("%s %s: status = %d, want %d; body = %s", method, path, got, wantStatus, truncateForLog(string(data), 500))
	}
	if wantCode != "" {
		if code := errorCode(c.t, data); code != wantCode {
			c.t.Fatalf("%s %s: error code = %q, want %q; body = %s", method, path, code, wantCode, truncateForLog(string(data), 500))
		}
	}
}

// tracksByTitle indexes tracks by title for convenient assertions.
func tracksByTitle(tracks []store.Track) map[string]store.Track {
	out := make(map[string]store.Track, len(tracks))
	for _, t := range tracks {
		out[t.Title] = t
	}
	return out
}

func getJSON[T any](t *testing.T, c *testClient, path string) T {
	t.Helper()
	data := c.mustStatus(http.StatusOK, "GET", path, nil)
	return decodeBody[T](t, data)
}

// raw performs a bodyless request (optionally with extra headers) and returns the response and full body.
func (c *testClient) raw(method, path string, headers map[string]string) (*http.Response, []byte) {
	c.t.Helper()
	resp := c.request(method, path, nil, headers, true)
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		c.t.Fatalf("read body of %s %s: %v", method, path, err)
	}
	return resp, data
}

// genMP3WithCover synthesizes an MP3 with an embedded JPEG cover and the given key=value tags.
func (e *testEnv) genMP3WithCover(path string, tags ...string) {
	e.t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		e.t.Fatalf("mkdir for %s: %v", path, err)
	}
	args := []string{
		"-hide_banner", "-loglevel", "error", "-y",
		"-f", "lavfi", "-i", "sine=frequency=440:duration=8",
		"-f", "lavfi", "-i", "color=c=0x2f7d68:s=320x320:d=1",
		"-map", "0:a", "-map", "1:v",
		"-c:a", "libmp3lame", "-b:a", "192k", "-c:v", "mjpeg", "-disposition:v", "attached_pic",
		"-id3v2_version", "3",
		"-metadata:s:v", "title=Album cover", "-metadata:s:v", "comment=Cover (front)",
	}
	for _, kv := range tags {
		args = append(args, "-metadata", kv)
	}
	args = append(args, path)
	cmd := exec.Command(e.ffmpeg, args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		e.t.Fatalf("ffmpeg generate cover mp3 %s: %v\n%s", filepath.Base(path), err, strings.TrimSpace(string(out)))
	}
}
