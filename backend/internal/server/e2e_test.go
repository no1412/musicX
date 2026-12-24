package server

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"musicx/internal/store"
)

const (
	testAdminPassword = "admin12345"
	testAlicePassword = "alice12345"
	testBobPassword   = "bob1234567"
)

type e2e struct {
	env          *testEnv
	admin        *testClient
	rootID       string
	mainDir      string
	privDir      string
	libMain      store.Library
	libPriv      store.Library
	mainJob      store.ScanJob
	privJob      store.ScanJob
	all          map[string]store.Track // admin view of all 7 tracks, indexed by title
	secret       store.Track
	hiddenAlbum  string
	hiddenArtist string
	alice        *testClient
	aliceID      string
	bob          *testClient
	bobID        string
}

func createLibrary(c *testClient, name, root string, grantAll bool) store.Library {
	c.t.Helper()
	data := c.mustStatus(http.StatusCreated, "POST", "/admin/libraries", map[string]any{
		"name": name, "root_path": root, "grant_all_users": grantAll,
	})
	return decodeBody[store.Library](c.t, data)
}

func assertScanCounts(t *testing.T, job store.ScanJob, total, added, updated, skipped, missing, errs int) {
	t.Helper()
	if job.Status != "completed" {
		t.Fatalf("scan %s status = %q, want completed (message: %s)", job.ID, job.Status, job.Message)
	}
	got := [7]int{job.Total, job.Processed, job.Added, job.Updated, job.Skipped, job.Missing, job.Errors}
	want := [7]int{total, total, added, updated, skipped, missing, errs}
	if got != want {
		t.Fatalf("scan counts [total processed added updated skipped missing errors] = %v, want %v (message: %s)", got, want, job.Message)
	}
}

func (e *e2e) transcode(t *testing.T, c *testClient, trackID, query string) (*http.Response, []byte) {
	t.Helper()
	path := "/tracks/" + trackID + "/transcode"
	if query != "" {
		path += "?" + query
	}
	resp, body := c.raw("GET", path, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("transcode %s: status = %d, body = %s", query, resp.StatusCode, truncateForLog(string(body), 300))
	}
	return resp, body
}

func (e *e2e) writeTemp(t *testing.T, name string, data []byte) string {
	t.Helper()
	p := filepath.Join(e.env.dir, "transcoded-"+name)
	if err := os.WriteFile(p, data, 0o644); err != nil {
		t.Fatalf("write %s: %v", p, err)
	}
	return p
}

func setupE2E(t *testing.T) *e2e {
	t.Helper()
	ffmpeg, ffprobe := requireFFmpeg(t)
	env := newTestEnv(t, ffmpeg, ffprobe, false)
	admin := newClient(t, env)
	root := admin.setup("admin", testAdminPassword)

	mainDir := filepath.Join(env.dir, "media", "main")
	privDir := filepath.Join(env.dir, "media", "private")
	albumA := filepath.Join(mainDir, "Artist A", "Album A")
	albumB := filepath.Join(mainDir, "Artist B", "Album B")
	albumC := filepath.Join(mainDir, "Artist C", "Album C")

	// Main library fixtures: mp3 (embedded cover), flac, m4a, wma, ogg (sidecar cover), wav (sidecar lyrics), broken file.
	env.genMP3WithCover(filepath.Join(albumA, "01 - Dawn.mp3"),
		"title=晨光", "artist=Artist A", "album=Album A", "track=1", "date=2021", "genre=Pop")
	env.genAudio(filepath.Join(albumA, "02 - Sunrise.flac"), "flac", 550, 6,
		"-metadata", "title=Sunrise", "-metadata", "artist=Artist A", "-metadata", "album=Album A",
		"-metadata", "track=2", "-metadata", "date=2021")
	env.genAudio(filepath.Join(albumB, "01 - Night.m4a"), "aac", 660, 5, "-b:a", "128k",
		"-metadata", "title=夜的第七章", "-metadata", "artist=Artist B", "-metadata", "album=Album B",
		"-metadata", "track=1", "-metadata", "date=2022")
	env.genAudio(filepath.Join(albumB, "02 - Transcode.wma"), "wmav2", 770, 10, "-b:a", "128k",
		"-metadata", "title=转码测试曲", "-metadata", "artist=Artist B", "-metadata", "album=Album B",
		"-metadata", "track=2", "-metadata", "date=2022")
	env.genAudio(filepath.Join(albumC, "01 - Ogg.ogg"), "libvorbis", 880, 4, "-q:a", "4",
		"-metadata", "title=Ogg Song", "-metadata", "artist=Artist C", "-metadata", "album=Album C", "-metadata", "track=1")
	env.genImage(filepath.Join(albumC, "cover.jpg"), "0xaa5533")
	env.genAudio(filepath.Join(albumC, "02 - Wave.wav"), "pcm_s16le", 990, 4,
		"-metadata", "title=Wave Song", "-metadata", "artist=Artist C", "-metadata", "album=Album C", "-metadata", "track=2")
	writeFile(t, filepath.Join(albumC, "02 - Wave.lrc"), "[00:00.00]Hello MusicX\n[00:02.00]Second line")
	writeFile(t, filepath.Join(albumC, "broken.mp3"), "this is not an audio file")

	// Files/dirs the scanner must ignore.
	writeFile(t, filepath.Join(albumC, "notes.txt"), "not audio")
	writeFile(t, filepath.Join(mainDir, ".hidden.mp3"), "hidden file")
	writeFile(t, filepath.Join(mainDir, "@eaDir", "phantom.mp3"), "nas thumbnail dir")

	// Private library fixture.
	env.genAudio(filepath.Join(privDir, "Private", "01 - secret.mp3"), "libmp3lame", 330, 3, "-b:a", "128k",
		"-metadata", "title=Secret Song", "-metadata", "artist=Secret Artist", "-metadata", "album=Hidden Album", "-metadata", "track=1")

	libMain := createLibrary(admin, "主库", mainDir, false)
	mainJob := env.scanAndWait(admin, libMain.ID)
	libPriv := createLibrary(admin, "私有库", privDir, false)
	privJob := env.scanAndWait(admin, libPriv.ID)

	allPage := admin.listTracks("")
	if allPage.Total != 7 {
		t.Fatalf("admin tracks total = %d, want 7", allPage.Total)
	}
	all := tracksByTitle(allPage.Items)
	secret, ok := all["Secret Song"]
	if !ok {
		t.Fatalf("Secret Song missing from admin track list: %v", allPage.Items)
	}

	e := &e2e{
		env: env, admin: admin, rootID: root.ID,
		mainDir: mainDir, privDir: privDir,
		libMain: libMain, libPriv: libPriv,
		mainJob: mainJob, privJob: privJob,
		all: all, secret: secret,
	}

	// Resolve IDs that only exist in the private library (needed for authorization tests).
	hiddenAlbums := getJSON[apiPage[store.AlbumSummary]](t, admin, "/albums?q=Hidden%20Album")
	if len(hiddenAlbums.Items) != 1 {
		t.Fatalf("admin should see Hidden Album, got %d", len(hiddenAlbums.Items))
	}
	e.hiddenAlbum = hiddenAlbums.Items[0].ID
	hiddenArtists := getJSON[apiPage[store.ArtistSummary]](t, admin, "/artists?q=Secret%20Artist")
	if len(hiddenArtists.Items) != 1 {
		t.Fatalf("admin should see Secret Artist, got %d", len(hiddenArtists.Items))
	}
	e.hiddenArtist = hiddenArtists.Items[0].ID

	// A regular user with access to the main library only, and a user with no grants at all.
	alice := createUser(t, admin, "alice", "Alice", testAlicePassword, "user", []string{libMain.ID})
	e.aliceID = alice.ID
	e.alice = newClient(t, env)
	e.alice.login("alice", testAlicePassword)
	bob := createUser(t, admin, "bob", "Bob", testBobPassword, "user", nil)
	e.bobID = bob.ID
	e.bob = newClient(t, env)
	e.bob.login("bob", testBobPassword)
	return e
}

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir for %s: %v", path, err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func TestEndToEnd(t *testing.T) {
	e := setupE2E(t)
	e.verifyLibraryAndScan(t)
	e.verifyCatalogSearchAndLyrics(t)
	e.verifyRandomTracksAndLocation(t)
	e.verifyStreaming(t)
	e.verifyTranscoding(t)
	e.verifyTranscodeCache(t)
	e.verifyIsolationAndGrants(t)
	e.verifyFavoritesAndHistory(t)
	e.verifyPlaylists(t)
	e.verifyBackups(t)
	e.verifyAdminMisc(t)
	e.verifyUserDeletion(t)
}

type trackRandomResponse struct {
	Items    []store.Track `json:"items"`
	Total    int           `json:"total"`
	Page     int           `json:"page"`
	PageSize int           `json:"page_size"`
	Seed     int64         `json:"seed"`
}

type transcodeCacheResponse struct {
	FileCount  int   `json:"file_count"`
	SizeBytes  int64 `json:"size_bytes"`
	MaxBytes   int64 `json:"max_bytes"`
	MaxGB      int   `json:"max_gb"`
	RetainDays int   `json:"retain_days"`
}

func (e *e2e) verifyLibraryAndScan(t *testing.T) {
	t.Helper()
	c := e.admin

	// First scan of the main library: 6 valid tracks, 1 unreadable file.
	assertScanCounts(t, e.mainJob, 7, 6, 0, 0, 0, 1)
	assertScanCounts(t, e.privJob, 1, 1, 0, 0, 0, 0)

	// Scan detail exposes per-file errors.
	detail := getJSON[scanDetailResponse](t, c, "/admin/scans/"+e.mainJob.ID)
	if detail.Job.ID != e.mainJob.ID || detail.Job.Status != "completed" {
		t.Fatalf("scan detail job = %+v", detail.Job)
	}
	if len(detail.Errors) != 1 {
		t.Fatalf("scan errors = %d, want 1: %+v", len(detail.Errors), detail.Errors)
	}
	if errPath := detail.Errors[0].Path; !strings.HasSuffix(errPath, "broken.mp3") || detail.Errors[0].Message == "" {
		t.Fatalf("unexpected scan error row: %+v", detail.Errors[0])
	}
	errList := getJSON[apiList[store.ScanError]](t, c, "/admin/scans/"+e.mainJob.ID+"/errors")
	if len(errList.Items) != 1 {
		t.Fatalf("scan error list len = %d, want 1", len(errList.Items))
	}

	// Scan history is newest-first and reports no active scan when idle.
	scans := getJSON[scanListResponse](t, c, "/admin/scans?limit=5")
	if scans.ActiveLibrary != "" {
		t.Fatalf("active_library = %q, want empty", scans.ActiveLibrary)
	}
	if len(scans.Items) < 2 || scans.Items[0].ID != e.privJob.ID || scans.Items[1].ID != e.mainJob.ID {
		t.Fatalf("scan history order unexpected: %+v", scans.Items)
	}
	limited := getJSON[scanListResponse](t, c, "/admin/scans?limit=1")
	if len(limited.Items) != 1 {
		t.Fatalf("limit=1 returned %d scans", len(limited.Items))
	}
	byLib := getJSON[scanListResponse](t, c, "/admin/scans?library_id="+e.libMain.ID)
	for _, job := range byLib.Items {
		if job.LibraryID != e.libMain.ID {
			t.Fatalf("library_id filter leaked job from %s", job.LibraryID)
		}
	}
	if len(byLib.Items) == 0 {
		t.Fatal("library_id filter returned no jobs")
	}

	// Library list shows counts and idle state.
	libs := getJSON[apiList[store.Library]](t, c, "/admin/libraries")
	if len(libs.Items) != 2 {
		t.Fatalf("admin libraries = %d, want 2", len(libs.Items))
	}
	libByID := map[string]store.Library{}
	for _, l := range libs.Items {
		libByID[l.ID] = l
	}
	if l := libByID[e.libMain.ID]; l.TrackCount != 6 || l.Scanning || l.RootPath != e.mainDir || l.Name != "主库" {
		t.Fatalf("main library = %+v", l)
	}
	if l := libByID[e.libPriv.ID]; l.TrackCount != 1 || l.Scanning {
		t.Fatalf("private library = %+v", l)
	}

	// Track metadata extracted by ffprobe.
	for _, title := range []string{"晨光", "Sunrise", "夜的第七章", "转码测试曲", "Ogg Song", "Wave Song"} {
		if _, ok := e.all[title]; !ok {
			t.Fatalf("expected track %q in admin track list", title)
		}
	}
	dawn := e.all["晨光"]
	if dawn.AlbumTitle != "Album A" || dawn.ArtistDisplay != "Artist A" || dawn.AlbumArtist != "Artist A" ||
		dawn.TrackNo != 1 || dawn.Year != 2021 || dawn.Format != "mp3" || dawn.Genre != "Pop" ||
		dawn.LibraryID != e.libMain.ID || !dawn.HasCover || dawn.IsFavorite || dawn.ProgressMS != 0 {
		t.Fatalf("unexpected 晨光 metadata: %+v", dawn)
	}
	if len(dawn.Artists) != 1 || dawn.Artists[0] != "Artist A" {
		t.Fatalf("晨光 artists = %v", dawn.Artists)
	}
	if len(dawn.ArtistIDs) != len(dawn.Artists) || dawn.ArtistIDs[0] == "" {
		t.Fatalf("晨光 artist_ids = %v (artists=%v)", dawn.ArtistIDs, dawn.Artists)
	}
	if dawn.DurationMS < 7000 || dawn.DurationMS > 9000 {
		t.Fatalf("晨光 duration_ms = %d, want ~8000", dawn.DurationMS)
	}
	if dawn.SampleRate != 44100 || dawn.Channels != 1 || dawn.Bitrate <= 0 {
		t.Fatalf("晨光 technical fields unexpected: %+v", dawn)
	}

	sunrise := e.all["Sunrise"]
	if sunrise.Format != "flac" || sunrise.Codec != "flac" || sunrise.BitDepth != 16 || sunrise.TrackNo != 2 || sunrise.HasCover ||
		sunrise.Year != 2021 || sunrise.AlbumTitle != "Album A" {
		t.Fatalf("unexpected Sunrise metadata: %+v", sunrise)
	}
	if sunrise.DurationMS < 5500 || sunrise.DurationMS > 7000 {
		t.Fatalf("Sunrise duration_ms = %d, want ~6000", sunrise.DurationMS)
	}

	night := e.all["夜的第七章"]
	if night.Format != "m4a" || night.Codec != "aac" || night.AlbumTitle != "Album B" || night.TrackNo != 1 || night.Year != 2022 || night.HasCover {
		t.Fatalf("unexpected m4a metadata: %+v", night)
	}
	wma := e.all["转码测试曲"]
	if wma.Format != "wma" || wma.DurationMS < 9000 || wma.DurationMS > 11000 || wma.TrackNo != 2 {
		t.Fatalf("unexpected wma metadata: %+v", wma)
	}
	ogg := e.all["Ogg Song"]
	if ogg.Format != "ogg" || ogg.Codec != "vorbis" || !ogg.HasCover {
		t.Fatalf("Ogg Song should use the sidecar cover.jpg: %+v", ogg)
	}
	wave := e.all["Wave Song"]
	// The album-level sidecar cover.jpg applies to every track in the folder, including the wav.
	if wave.Format != "wav" || wave.Codec != "pcm_s16le" || !wave.HasCover || wave.AlbumTitle != "Album C" {
		t.Fatalf("unexpected wav metadata: %+v", wave)
	}
	if secret := e.secret; secret.LibraryID != e.libPriv.ID || secret.AlbumID != e.hiddenAlbum || len(secret.Artists) != 1 {
		t.Fatalf("unexpected secret metadata: %+v", secret)
	}

	// Track detail endpoint.
	got := getJSON[store.Track](t, c, "/tracks/"+dawn.ID)
	if got.ID != dawn.ID || got.Title != "晨光" || len(got.Artists) != 1 {
		t.Fatalf("GET /tracks/{id} = %+v", got)
	}
	c.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/no-such-track", nil)

	// Pagination and sorting.
	p1 := getJSON[apiPage[store.Track]](t, c, "/tracks?page=1&page_size=2&sort=artist")
	p2 := getJSON[apiPage[store.Track]](t, c, "/tracks?page=2&page_size=2&sort=artist")
	if p1.Total != 7 || p1.Page != 1 || p1.PageSize != 2 || len(p1.Items) != 2 || len(p2.Items) != 2 || p2.Page != 2 {
		t.Fatalf("pagination broken: p1=%+v p2=%+v", p1, p2)
	}
	if p1.Items[0].ID == p2.Items[0].ID {
		t.Fatalf("page 1 and page 2 overlap: %s", p1.Items[0].ID)
	}
	alb := getJSON[apiPage[store.Track]](t, c, "/tracks?sort=album&page_size=50")
	// Album A tracks come first, in track order.
	if alb.Items[0].Title != "晨光" || alb.Items[1].Title != "Sunrise" {
		t.Fatalf("sort=album order unexpected: %q, %q", alb.Items[0].Title, alb.Items[1].Title)
	}
	recent := getJSON[apiPage[store.Track]](t, c, "/tracks?sort=recent&page_size=50")
	if recent.Total != 7 || len(recent.Items) != 7 {
		t.Fatalf("sort=recent returned total=%d len=%d", recent.Total, len(recent.Items))
	}
	// Query filter on the plain list endpoint.
	q := getJSON[apiPage[store.Track]](t, c, "/tracks?q=Sunrise")
	if q.Total != 1 || q.Items[0].Title != "Sunrise" {
		t.Fatalf("tracks?q=Sunrise = %+v", q)
	}
	// Out-of-range paging parameters are normalized.
	norm := getJSON[apiPage[store.Track]](t, c, "/tracks?page=0&page_size=9999")
	if norm.Page != 1 || norm.PageSize != 200 {
		t.Fatalf("normalized paging = page %d size %d, want 1/200", norm.Page, norm.PageSize)
	}
	// album_id / artist_id filters.
	byAlbum := getJSON[apiPage[store.Track]](t, c, "/tracks?album_id="+dawn.AlbumID)
	if byAlbum.Total != 2 {
		t.Fatalf("tracks?album_id=Album A total = %d, want 2", byAlbum.Total)
	}

	// Home dashboard for the admin.
	home := getJSON[homeResponse](t, c, "/home")
	if home.Stats.Tracks != 7 || home.Stats.Albums != 4 || home.Stats.Artists != 4 || home.Stats.Playlists != 0 {
		t.Fatalf("admin home stats = %+v", home.Stats)
	}
	if len(home.RecentTracks) != 7 || len(home.Albums) != 4 || len(home.Playlists) != 0 || len(home.History) != 0 || len(home.ContinueListening) != 0 {
		t.Fatalf("admin home lists: recent=%d albums=%d playlists=%d history=%d continue=%d",
			len(home.RecentTracks), len(home.Albums), len(home.Playlists), len(home.History), len(home.ContinueListening))
	}
}

func (e *e2e) verifyCatalogSearchAndLyrics(t *testing.T) {
	t.Helper()
	c := e.admin
	dawn := e.all["晨光"]
	sunrise := e.all["Sunrise"]
	ogg := e.all["Ogg Song"]
	wave := e.all["Wave Song"]

	// --- covers ---
	resp, body := c.raw("GET", "/tracks/"+dawn.ID+"/cover?size=300", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/jpeg" {
		t.Fatalf("embedded cover: status=%d content-type=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	if len(body) < 4 || body[0] != 0xFF || body[1] != 0xD8 {
		t.Fatalf("embedded cover is not a JPEG (len=%d, prefix=% x)", len(body), body[:min(4, len(body))])
	}
	if etag := resp.Header.Get("ETag"); etag == "" {
		t.Fatal("JPEG cover should carry an ETag")
	}
	if cc := resp.Header.Get("Cache-Control"); !strings.Contains(cc, "max-age=") {
		t.Fatalf("cover Cache-Control = %q", cc)
	}

	resp, body = c.raw("GET", "/tracks/"+sunrise.ID+"/cover", nil)
	if resp.StatusCode != http.StatusOK || !strings.HasPrefix(resp.Header.Get("Content-Type"), "image/svg+xml") {
		t.Fatalf("placeholder cover: status=%d content-type=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	if !bytes.Contains(body, []byte("<svg")) || !strings.Contains(string(body), `width="300"`) || !strings.Contains(string(body), `height="300"`) {
		t.Fatalf("placeholder SVG malformed: %s", truncateForLog(string(body), 200))
	}
	resp, body = c.raw("GET", "/tracks/"+sunrise.ID+"/cover?size=600", nil)
	if !strings.Contains(string(body), `width="600"`) || !strings.Contains(string(body), `height="600"`) {
		t.Fatalf("size=600 placeholder did not honor size: %s", truncateForLog(string(body), 160))
	}

	resp, body = c.raw("GET", "/tracks/"+ogg.ID+"/cover", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/jpeg" || len(body) < 2 || body[0] != 0xFF || body[1] != 0xD8 {
		t.Fatalf("sidecar cover failed: status=%d ct=%q len=%d", resp.StatusCode, resp.Header.Get("Content-Type"), len(body))
	}

	c.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/nope/cover", nil)

	// --- albums ---
	albums := getJSON[apiPage[store.AlbumSummary]](t, c, "/albums")
	if albums.Total != 4 || len(albums.Items) != 4 {
		t.Fatalf("albums total=%d len=%d, want 4 (incl. Hidden Album)", albums.Total, len(albums.Items))
	}
	albumByTitle := map[string]store.AlbumSummary{}
	for _, a := range albums.Items {
		albumByTitle[a.Title] = a
	}
	albumB, okB := albumByTitle["Album B"]
	if !okB {
		t.Fatalf("Album B missing: %+v", albums.Items)
	}
	albumA, okA := albumByTitle["Album A"]
	if !okA || albumA.TrackCount != 2 || albumA.AlbumArtist != "Artist A" || albumA.Year != 2021 || albumA.DurationMS < 13000 {
		t.Fatalf("Album A summary = %+v (found=%v)", albumA, okA)
	}
	if albumB.TrackCount != 2 || albumByTitle["Album C"].TrackCount != 2 {
		t.Fatalf("album counts wrong: %+v", albumByTitle)
	}

	albumDetail := getJSON[albumDetailResponse](t, c, "/albums/"+albumA.ID)
	if albumDetail.Album.ID != albumA.ID || len(albumDetail.Tracks) != 2 {
		t.Fatalf("album detail = %+v", albumDetail)
	}
	if albumDetail.Tracks[0].Title != "晨光" || albumDetail.Tracks[1].Title != "Sunrise" {
		t.Fatalf("album track order = %q, %q", albumDetail.Tracks[0].Title, albumDetail.Tracks[1].Title)
	}
	if len(albumDetail.Tracks[0].Artists) != 1 || albumDetail.Tracks[0].Artists[0] != "Artist A" {
		t.Fatalf("album track artists not populated: %+v", albumDetail.Tracks[0].Artists)
	}

	resp, body = c.raw("GET", "/albums/"+albumA.ID+"/cover?size=300", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/jpeg" || len(body) < 2 || body[0] != 0xFF {
		t.Fatalf("Album A cover should use the embedded track cover: status=%d ct=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	resp, body = c.raw("GET", "/albums/"+albumB.ID+"/cover", nil)
	if resp.StatusCode != http.StatusOK || !strings.HasPrefix(resp.Header.Get("Content-Type"), "image/svg+xml") || !bytes.Contains(body, []byte(">AL</text>")) {
		t.Fatalf("Album B cover should be a labelled placeholder: status=%d ct=%q body=%s", resp.StatusCode, resp.Header.Get("Content-Type"), truncateForLog(string(body), 200))
	}
	albumsQ := getJSON[apiPage[store.AlbumSummary]](t, c, "/albums?q=Album%20B")
	if albumsQ.Total != 1 || albumsQ.Items[0].Title != "Album B" {
		t.Fatalf("albums?q=Album B = %+v", albumsQ)
	}
	c.expectError(http.StatusNotFound, "not_found", "GET", "/albums/nope", nil)
	c.expectError(http.StatusNotFound, "not_found", "GET", "/albums/nope/cover", nil)

	// --- artists ---
	artists := getJSON[apiPage[store.ArtistSummary]](t, c, "/artists")
	if artists.Total != 4 || len(artists.Items) != 4 {
		t.Fatalf("artists total=%d len=%d, want 4 (incl. Secret Artist)", artists.Total, len(artists.Items))
	}
	artistByName := map[string]store.ArtistSummary{}
	for _, a := range artists.Items {
		artistByName[a.Name] = a
	}
	artistA, ok := artistByName["Artist A"]
	if !ok || artistA.TrackCount != 2 || artistA.AlbumCount != 1 {
		t.Fatalf("Artist A summary = %+v (found=%v)", artistA, ok)
	}
	artistDetail := getJSON[artistDetailResponse](t, c, "/artists/"+artistA.ID)
	if artistDetail.Artist.ID != artistA.ID || len(artistDetail.Albums) != 1 || len(artistDetail.Tracks) != 2 {
		t.Fatalf("artist detail = %+v", artistDetail)
	}
	resp, body = c.raw("GET", "/artists/"+artistA.ID+"/cover", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/jpeg" || len(body) < 2 || body[0] != 0xFF {
		t.Fatalf("Artist A cover should reuse the album cover: status=%d ct=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	resp, _ = c.raw("GET", "/artists/"+artistByName["Artist B"].ID+"/cover", nil)
	if resp.StatusCode != http.StatusOK || !strings.HasPrefix(resp.Header.Get("Content-Type"), "image/svg+xml") {
		t.Fatalf("Artist B cover should be a placeholder: status=%d ct=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	artistsQ := getJSON[apiPage[store.ArtistSummary]](t, c, "/artists?q=Artist%20C")
	if artistsQ.Total != 1 || artistsQ.Items[0].Name != "Artist C" {
		t.Fatalf("artists?q=Artist C = %+v", artistsQ)
	}
	c.expectError(http.StatusNotFound, "not_found", "GET", "/artists/nope", nil)
	c.expectError(http.StatusNotFound, "not_found", "GET", "/artists/nope/cover", nil)

	// --- lyrics ---
	type lyricsResp struct {
		TrackID string `json:"track_id"`
		Lyrics  string `json:"lyrics"`
	}
	ly := getJSON[lyricsResp](t, c, "/tracks/"+wave.ID+"/lyrics")
	if ly.TrackID != wave.ID || ly.Lyrics != "[00:00.00]Hello MusicX\n[00:02.00]Second line" {
		t.Fatalf("lyrics = %+v", ly)
	}
	noLy := getJSON[lyricsResp](t, c, "/tracks/"+dawn.ID+"/lyrics")
	if noLy.Lyrics != "" {
		t.Fatalf("dawn lyrics should be empty, got %q", noLy.Lyrics)
	}
	c.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/nope/lyrics", nil)

	// --- search ---
	cases := []struct {
		q         string
		wantTitle string
	}{
		{"晨光", "晨光"},
		{"晨", "晨光"}, // single CJK char must go through the LIKE fallback
		{"Ogg", "Ogg Song"},
		{"rise", "Sunrise"},
		{"secret song", "Secret Song"},
	}
	for _, tc := range cases {
		res := getJSON[searchResponse](t, c, "/search?q="+urlQueryEscape(tc.q))
		if len(res.Tracks) != 1 || res.Tracks[0].Title != tc.wantTitle {
			t.Fatalf("search %q tracks = %v, want [%s]", tc.q, trackTitles(res.Tracks), tc.wantTitle)
		}
		if res.Query != tc.q {
			t.Fatalf("search %q echoed query %q", tc.q, res.Query)
		}
	}
	albSearch := getJSON[searchResponse](t, c, "/search?q=Album")
	if len(albSearch.Albums) != 4 {
		t.Fatalf("admin search Album albums = %d, want 4 (incl. Hidden Album)", len(albSearch.Albums))
	}
	// Every track belongs to an album whose title contains "Album", so track search matches all 7.
	if len(albSearch.Tracks) != 7 {
		t.Fatalf("admin search Album tracks = %d, want 7", len(albSearch.Tracks))
	}
	artistSearch := getJSON[searchResponse](t, c, "/search?q=Artist%20A")
	if len(artistSearch.Artists) != 1 || artistSearch.Artists[0].Name != "Artist A" {
		t.Fatalf("search 'Artist A' artists = %+v", artistSearch.Artists)
	}
	none := getJSON[searchResponse](t, c, "/search?q=zzzznotfound")
	if len(none.Tracks) != 0 || len(none.Albums) != 0 || len(none.Artists) != 0 {
		t.Fatalf("search miss returned results: %+v", none)
	}
	// LIKE wildcards in user input must be treated literally, not as pattern syntax.
	pct := getJSON[searchResponse](t, c, "/search?q=%25")
	if len(pct.Tracks) != 0 || len(pct.Albums) != 0 || len(pct.Artists) != 0 {
		t.Fatalf("search '%%' should match nothing: tracks=%v", trackTitles(pct.Tracks))
	}
	empty := getJSON[searchResponse](t, c, "/search?q=")
	if empty.Query != "" || empty.Tracks == nil || empty.Albums == nil || empty.Artists == nil {
		t.Fatalf("empty search should return empty arrays: %+v", empty)
	}
	if len(empty.Tracks)+len(empty.Albums)+len(empty.Artists) != 0 {
		t.Fatalf("empty search returned results: %+v", empty)
	}
	limitedSearch := getJSON[searchResponse](t, c, "/search?q=Album&limit=1")
	if len(limitedSearch.Albums) != 1 {
		t.Fatalf("search limit=1 returned %d albums", len(limitedSearch.Albums))
	}
}

func trackTitles(tracks []store.Track) []string {
	out := make([]string, 0, len(tracks))
	for _, t := range tracks {
		out = append(out, t.Title)
	}
	return out
}

func urlQueryEscape(s string) string {
	// Small local helper so test cases stay readable; net/url is intentionally avoided in assertions.
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		ch := s[i]
		if (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_' || ch == '.' || ch == '~' {
			b.WriteByte(ch)
		} else {
			b.WriteString("%")
			const hex = "0123456789ABCDEF"
			b.WriteByte(hex[ch>>4])
			b.WriteByte(hex[ch&0x0F])
		}
	}
	return b.String()
}

func (e *e2e) verifyStreaming(t *testing.T) {
	t.Helper()
	c := e.admin
	dawn := e.all["晨光"]
	wave := e.all["Wave Song"]
	night := e.all["夜的第七章"]
	flac := e.all["Sunrise"]

	dawnFile, err := os.ReadFile(filepath.Join(e.mainDir, "Artist A", "Album A", "01 - Dawn.mp3"))
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}

	// Full native stream.
	resp, body := c.raw("GET", "/tracks/"+dawn.ID+"/stream", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("full stream status = %d", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "audio/mpeg" {
		t.Fatalf("mp3 stream content-type = %q", ct)
	}
	if ar := resp.Header.Get("Accept-Ranges"); ar != "bytes" {
		t.Fatalf("Accept-Ranges = %q, want bytes", ar)
	}
	if !bytes.Equal(body, dawnFile) {
		t.Fatalf("full stream body differs from source file (got %d bytes, want %d)", len(body), len(dawnFile))
	}

	// Content types per container.
	for _, tc := range []struct {
		track store.Track
		want  string
	}{
		{wave, "audio/wav"},
		{flac, "audio/flac"},
		{night, "audio/mp4"},
		{e.all["转码测试曲"], "audio/x-ms-wma"},
	} {
		resp, _ := c.raw("GET", "/tracks/"+tc.track.ID+"/stream", nil)
		if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != tc.want {
			t.Fatalf("%s stream: status=%d content-type=%q, want %q", tc.track.Format, resp.StatusCode, resp.Header.Get("Content-Type"), tc.want)
		}
	}

	// Byte range requests.
	resp, body = c.raw("GET", "/tracks/"+dawn.ID+"/stream", map[string]string{"Range": "bytes=100-299"})
	if resp.StatusCode != http.StatusPartialContent {
		t.Fatalf("range stream status = %d, want 206", resp.StatusCode)
	}
	if len(body) != 200 || !bytes.Equal(body, dawnFile[100:300]) {
		t.Fatalf("range body mismatch: len=%d", len(body))
	}
	wantCR := "bytes 100-299/" + itoa(len(dawnFile))
	if cr := resp.Header.Get("Content-Range"); cr != wantCR {
		t.Fatalf("Content-Range = %q, want %q", cr, wantCR)
	}
	if cl := resp.Header.Get("Content-Length"); cl != "200" {
		t.Fatalf("range Content-Length = %q, want 200", cl)
	}

	resp, body = c.raw("GET", "/tracks/"+dawn.ID+"/stream", map[string]string{"Range": "bytes=190000-"})
	if resp.StatusCode != http.StatusPartialContent || len(body) != len(dawnFile)-190000 || !bytes.Equal(body, dawnFile[190000:]) {
		t.Fatalf("open-ended range: status=%d len=%d", resp.StatusCode, len(body))
	}
	resp, _ = c.raw("GET", "/tracks/"+dawn.ID+"/stream", map[string]string{"Range": "bytes=0-0"})
	if resp.StatusCode != http.StatusPartialContent || resp.Header.Get("Content-Range") != "bytes 0-0/"+itoa(len(dawnFile)) {
		t.Fatalf("single-byte range: status=%d content-range=%q", resp.StatusCode, resp.Header.Get("Content-Range"))
	}
	resp, _ = c.raw("GET", "/tracks/"+dawn.ID+"/stream", map[string]string{"Range": "bytes=999999999-"})
	if resp.StatusCode != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("unsatisfiable range status = %d, want 416", resp.StatusCode)
	}

	// Download mode forces an attachment disposition and disables caching.
	resp, _ = c.raw("GET", "/tracks/"+dawn.ID+"/stream?download=1", nil)
	if cd := resp.Header.Get("Content-Disposition"); !strings.HasPrefix(cd, "attachment") {
		t.Fatalf("download Content-Disposition = %q", cd)
	}
	if cc := resp.Header.Get("Cache-Control"); cc != "private, no-store" {
		t.Fatalf("download Cache-Control = %q", cc)
	}

	// A track whose file vanished reports file_missing.
	gone := e.all["Ogg Song"]
	gonePath := filepath.Join(e.mainDir, "Artist C", "Album C", "01 - Ogg.ogg")
	if err := os.Rename(gonePath, gonePath+".bak"); err != nil {
		t.Fatalf("rename fixture: %v", err)
	}
	c.expectError(http.StatusNotFound, "file_missing", "GET", "/tracks/"+gone.ID+"/stream", nil)
	c.expectError(http.StatusNotFound, "file_missing", "GET", "/tracks/"+gone.ID+"/transcode?format=mp3", nil)
	if err := os.Rename(gonePath+".bak", gonePath); err != nil {
		t.Fatalf("restore fixture: %v", err)
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var digits []byte
	for n > 0 {
		digits = append([]byte{byte('0' + n%10)}, digits...)
		n /= 10
	}
	return string(digits)
}

func (e *e2e) verifyTranscoding(t *testing.T) {
	t.Helper()
	c := e.admin
	wma := e.all["转码测试曲"]

	// Default transcode: MP3 192k from the beginning.
	resp, body := e.transcode(t, c, wma.ID, "")
	if ct := resp.Header.Get("Content-Type"); ct != "audio/mpeg" {
		t.Fatalf("default transcode Content-Type = %q", ct)
	}
	if cc := resp.Header.Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("transcode Cache-Control = %q", cc)
	}
	if cd := resp.Header.Get("Content-Disposition"); !strings.Contains(cd, "inline") || !strings.HasSuffix(cd, `.mp3"`) {
		t.Fatalf("transcode Content-Disposition = %q", cd)
	}
	fullPath := e.writeTemp(t, "full.mp3", body)
	fmtName, fullDur := e.env.probeFormat(fullPath)
	if !strings.Contains(fmtName, "mp3") {
		t.Fatalf("default transcode format = %q, want mp3", fmtName)
	}
	if fullDur < 8.5 || fullDur > 11.5 {
		t.Fatalf("default transcode duration = %.2fs, want ~10s", fullDur)
	}

	// Explicit MP3 from the start: full length again.
	resp, body = e.transcode(t, c, wma.ID, "format=mp3&bitrate=192&start=0")
	if resp.Header.Get("Content-Type") != "audio/mpeg" {
		t.Fatalf("mp3 transcode Content-Type = %q", resp.Header.Get("Content-Type"))
	}
	_, dur0 := e.env.probeFormat(e.writeTemp(t, "start0.mp3", body))
	if dur0 < 8.5 || dur0 > 11.5 {
		t.Fatalf("start=0 duration = %.2fs, want ~10s", dur0)
	}

	// Seeking via the start offset yields a shorter stream.
	resp, body = e.transcode(t, c, wma.ID, "format=mp3&bitrate=128&start=5")
	if resp.Header.Get("Content-Type") != "audio/mpeg" {
		t.Fatalf("mp3 start=5 Content-Type = %q", resp.Header.Get("Content-Type"))
	}
	_, dur5 := e.env.probeFormat(e.writeTemp(t, "start5.mp3", body))
	if dur5 < 3.0 || dur5 > 7.0 {
		t.Fatalf("start=5 duration = %.2fs, want ~5s", dur5)
	}
	if dur0-dur5 < 2.0 {
		t.Fatalf("start offset did not shorten output: full=%.2fs, start5=%.2fs", dur0, dur5)
	}

	// AAC output in ADTS container.
	resp, body = e.transcode(t, c, wma.ID, "format=aac&bitrate=128")
	if ct := resp.Header.Get("Content-Type"); ct != "audio/aac" {
		t.Fatalf("aac transcode Content-Type = %q", ct)
	}
	if cd := resp.Header.Get("Content-Disposition"); !strings.HasSuffix(cd, `.aac"`) {
		t.Fatalf("aac Content-Disposition = %q", cd)
	}
	aacFmt, aacDur := e.env.probeFormat(e.writeTemp(t, "out.aac", body))
	if !strings.Contains(aacFmt, "aac") {
		t.Fatalf("aac transcode format = %q, want aac", aacFmt)
	}
	if aacDur < 8.5 || aacDur > 11.5 {
		t.Fatalf("aac transcode duration = %.2fs, want ~10s", aacDur)
	}

	// A garbled start value is treated as 0; the bitrate is clamped to a supported value.
	resp, body = e.transcode(t, c, wma.ID, "start=not-a-number&bitrate=64")
	if resp.Header.Get("Content-Type") != "audio/mpeg" {
		t.Fatalf("garbled params Content-Type = %q", resp.Header.Get("Content-Type"))
	}
	_, durGarbled := e.env.probeFormat(e.writeTemp(t, "garbled.mp3", body))
	if durGarbled < 8.5 || durGarbled > 11.5 {
		t.Fatalf("garbled start duration = %.2fs, want full ~10s", durGarbled)
	}

	// Unsupported output formats and unknown tracks.
	c.expectError(http.StatusBadRequest, "bad_format", "GET", "/tracks/"+wma.ID+"/transcode?format=flac", nil)
	c.expectError(http.StatusBadRequest, "bad_format", "GET", "/tracks/"+wma.ID+"/transcode?format=wav", nil)
	c.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/nope/transcode?format=mp3", nil)

	// Per-user concurrency cap: while the admin already holds a slot, another transcode waits and then gets 429.
	release, ok := e.env.limiter.Acquire(context.Background(), e.rootID, time.Second)
	if !ok {
		t.Fatal("failed to reserve a transcode slot for the busy test")
	}
	started := time.Now()
	resp, _ = c.raw("GET", "/tracks/"+wma.ID+"/transcode?format=mp3", nil)
	release()
	if resp.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("busy transcode status = %d, want 429", resp.StatusCode)
	}
	if waited := time.Since(started); waited < 4*time.Second {
		t.Fatalf("busy transcode returned too early (%v), limiter wait was skipped?", waited)
	}
	if ra := resp.Header.Get("Retry-After"); ra != "2" {
		t.Fatalf("Retry-After = %q, want 2", ra)
	}
	if g, u := e.env.limiter.Snapshot(e.rootID); g != 0 || u != 0 {
		t.Fatalf("limiter snapshot after test = %d/%d, want 0/0", g, u)
	}
	// The slot is free again.
	e.transcode(t, c, wma.ID, "format=mp3&start=8")
}

func (e *e2e) verifyTranscodeCache(t *testing.T) {
	t.Helper()
	admin := e.admin
	alice := e.alice
	wma := e.all["转码测试曲"]

	// Previous transcodes populated the disk cache; usage and defaults are reported to users.
	stats := getJSON[transcodeCacheResponse](t, admin, "/settings/transcode-cache")
	if stats.FileCount < 2 || stats.SizeBytes <= 0 || stats.MaxGB != 4 || stats.MaxBytes != 4<<30 || stats.RetainDays != 14 {
		t.Fatalf("initial transcode cache stats = %+v", stats)
	}
	aliceStats := getJSON[transcodeCacheResponse](t, alice, "/settings/transcode-cache")
	if aliceStats.FileCount != stats.FileCount || aliceStats.SizeBytes != stats.SizeBytes {
		t.Fatalf("alice cache stats = %+v, admin = %+v", aliceStats, stats)
	}

	// First request misses and stores the entry; the second is served from disk byte-for-byte.
	firstResp, firstBody := e.transcode(t, admin, wma.ID, "format=aac&bitrate=256&start=2")
	if got := firstResp.Header.Get("X-Transcode-Cache"); got != "miss" {
		t.Fatalf("first transcode X-Transcode-Cache = %q, want miss", got)
	}
	secondResp, secondBody := e.transcode(t, admin, wma.ID, "format=aac&bitrate=256&start=2")
	if got := secondResp.Header.Get("X-Transcode-Cache"); got != "hit" {
		t.Fatalf("second transcode X-Transcode-Cache = %q, want hit", got)
	}
	if !bytes.Equal(firstBody, secondBody) {
		t.Fatalf("cached response differs from original (len %d vs %d)", len(firstBody), len(secondBody))
	}
	if cc := secondResp.Header.Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("cached transcode Cache-Control = %q, want no-store", cc)
	}
	if cd := secondResp.Header.Get("Content-Disposition"); !strings.HasSuffix(cd, `.aac"`) {
		t.Fatalf("cached transcode Content-Disposition = %q", cd)
	}
	after := getJSON[transcodeCacheResponse](t, admin, "/settings/transcode-cache")
	if after.FileCount < stats.FileCount+1 {
		t.Fatalf("cache file count did not grow: before=%d after=%d", stats.FileCount, after.FileCount)
	}

	// Cache settings are admin-only and validated.
	alice.expectError(http.StatusForbidden, "forbidden", "PUT", "/admin/settings/transcode-cache", map[string]any{"max_gb": 1})
	alice.expectError(http.StatusForbidden, "forbidden", "DELETE", "/admin/settings/transcode-cache", nil)
	admin.expectError(http.StatusBadRequest, "invalid_input", "PUT", "/admin/settings/transcode-cache", map[string]any{})
	admin.expectError(http.StatusBadRequest, "invalid_input", "PUT", "/admin/settings/transcode-cache", map[string]any{"max_gb": 2})
	admin.expectError(http.StatusBadRequest, "invalid_input", "PUT", "/admin/settings/transcode-cache", map[string]any{"retain_days": 10})
	updated := decodeBody[transcodeCacheResponse](t, admin.mustStatus(http.StatusOK, "PUT", "/admin/settings/transcode-cache", map[string]any{
		"max_gb": 8, "retain_days": 21,
	}))
	if updated.MaxGB != 8 || updated.MaxBytes != 8<<30 || updated.RetainDays != 21 {
		t.Fatalf("updated transcode cache settings = %+v", updated)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if v, ok, err := e.env.store.GetSetting(ctx, "transcode_cache_max_bytes"); err != nil || !ok || v != "8589934592" {
		t.Fatalf("persisted max bytes = %q ok=%v err=%v", v, ok, err)
	}
	if v, ok, err := e.env.store.GetSetting(ctx, "transcode_cache_retain_days"); err != nil || !ok || v != "21" {
		t.Fatalf("persisted retain days = %q ok=%v err=%v", v, ok, err)
	}
	if maxBytes, retainDays := e.env.srv.transcodeCache.Settings(); maxBytes != 8<<30 || retainDays != 21 {
		t.Fatalf("live cache settings = %d/%d", maxBytes, retainDays)
	}

	// Clearing deletes all entries but keeps the configured limits.
	cleared := decodeBody[transcodeCacheResponse](t, admin.mustStatus(http.StatusOK, "DELETE", "/admin/settings/transcode-cache", nil))
	if cleared.FileCount != 0 || cleared.SizeBytes != 0 || cleared.MaxGB != 8 || cleared.RetainDays != 21 {
		t.Fatalf("cleared transcode cache = %+v", cleared)
	}
	postClear := getJSON[transcodeCacheResponse](t, admin, "/settings/transcode-cache")
	if postClear.FileCount != 0 || postClear.SizeBytes != 0 {
		t.Fatalf("transcode cache after clear = %+v", postClear)
	}
}

func (e *e2e) verifyRandomTracksAndLocation(t *testing.T) {
	t.Helper()
	admin := e.admin
	alice := e.alice
	bob := e.bob
	dawn := e.all["晨光"]
	secret := e.secret

	// Track detail includes display-only location info and never leaks the raw server root.
	resp, rawBody := admin.raw("GET", "/tracks/"+dawn.ID, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("track detail status = %d", resp.StatusCode)
	}
	if bytes.Contains(rawBody, []byte(e.mainDir)) {
		t.Fatalf("track detail leaked root path: %s", rawBody)
	}
	detail := decodeBody[store.Track](t, rawBody)
	if detail.LibraryName != e.libMain.Name || detail.RelPath != "Artist A/Album A/01 - Dawn.mp3" {
		t.Fatalf("track detail location = %q / %q", detail.LibraryName, detail.RelPath)
	}
	secretDetail := getJSON[store.Track](t, admin, "/tracks/"+secret.ID)
	if secretDetail.LibraryName != e.libPriv.Name || secretDetail.RelPath != "Private/01 - secret.mp3" {
		t.Fatalf("secret location = %q / %q", secretDetail.LibraryName, secretDetail.RelPath)
	}
	aliceDetail := getJSON[store.Track](t, alice, "/tracks/"+dawn.ID)
	if aliceDetail.LibraryName != e.libMain.Name || aliceDetail.RelPath != "Artist A/Album A/01 - Dawn.mp3" {
		t.Fatalf("alice track detail location = %q / %q", aliceDetail.LibraryName, aliceDetail.RelPath)
	}
	alice.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/"+secret.ID, nil)

	// Random ordering covers all accessible tracks, is stable across pages for one seed, and varies by seed.
	first := getJSON[trackRandomResponse](t, admin, "/tracks/random?seed=12345&page=1&page_size=3")
	if first.Total != 7 || first.Page != 1 || first.PageSize != 3 || first.Seed != 12345 || len(first.Items) != 3 {
		t.Fatalf("random page 1 = %+v", first)
	}
	second := getJSON[trackRandomResponse](t, admin, "/tracks/random?seed=12345&page=2&page_size=3")
	third := getJSON[trackRandomResponse](t, admin, "/tracks/random?seed=12345&page=3&page_size=3")
	seen := map[string]bool{}
	var orderedIDs []string
	for _, page := range []trackRandomResponse{first, second, third} {
		if page.Total != 7 || page.Seed != 12345 {
			t.Fatalf("random page metadata = %+v", page)
		}
		for _, tr := range page.Items {
			if seen[tr.ID] {
				t.Fatalf("random paging returned duplicate track %s", tr.ID)
			}
			seen[tr.ID] = true
			orderedIDs = append(orderedIDs, tr.ID)
		}
	}
	if len(orderedIDs) != 7 || len(second.Items) != 3 || len(third.Items) != 1 {
		t.Fatalf("random paging sizes: first=%d second=%d third=%d totalUnique=%d", len(first.Items), len(second.Items), len(third.Items), len(orderedIDs))
	}
	otherSeed := getJSON[trackRandomResponse](t, admin, "/tracks/random?seed=98765&page=1&page_size=7")
	if otherSeed.Total != 7 || len(otherSeed.Items) != 7 || otherSeed.Seed != 98765 {
		t.Fatalf("random other seed = %+v", otherSeed)
	}
	sameOrder := true
	for i := range otherSeed.Items {
		if otherSeed.Items[i].ID != orderedIDs[i] {
			sameOrder = false
			break
		}
	}
	if sameOrder {
		t.Fatal("different seeds produced the same order")
	}

	// Excluding the previous first track keeps the same ordering minus that track and lowers the total.
	excludedID := orderedIDs[0]
	avoid := getJSON[trackRandomResponse](t, admin, "/tracks/random?seed=12345&page=1&page_size=20&exclude="+excludedID)
	if avoid.Total != 6 || len(avoid.Items) != 6 {
		t.Fatalf("excluded random = total %d len %d, want 6/6", avoid.Total, len(avoid.Items))
	}
	for i, tr := range avoid.Items {
		if tr.ID == excludedID {
			t.Fatalf("excluded track %s still returned", excludedID)
		}
		if tr.ID != orderedIDs[i+1] {
			t.Fatalf("excluded ordering changed at %d: got %s want %s", i, tr.ID, orderedIDs[i+1])
		}
	}

	// Regular users only receive tracks from libraries they can access.
	aliceRandom := getJSON[trackRandomResponse](t, alice, "/tracks/random?seed=555&page_size=50")
	if aliceRandom.Total != 6 || len(aliceRandom.Items) != 6 || aliceRandom.Seed != 555 {
		t.Fatalf("alice random = total %d len %d", aliceRandom.Total, len(aliceRandom.Items))
	}
	for _, tr := range aliceRandom.Items {
		if tr.ID == secret.ID || tr.LibraryID == e.libPriv.ID {
			t.Fatalf("alice random leaked private track %+v", tr)
		}
	}
	bobRandom := getJSON[trackRandomResponse](t, bob, "/tracks/random?page_size=10")
	if bobRandom.Total != 0 || len(bobRandom.Items) != 0 || bobRandom.Seed <= 0 {
		t.Fatalf("bob random = %+v, want empty with generated seed", bobRandom)
	}
	// Without an explicit seed the server generates a positive one each time.
	gen1 := getJSON[trackRandomResponse](t, alice, "/tracks/random?page_size=1")
	gen2 := getJSON[trackRandomResponse](t, alice, "/tracks/random?page_size=1")
	if gen1.Seed <= 0 || gen2.Seed <= 0 || len(gen1.Items) != 1 || len(gen2.Items) != 1 {
		t.Fatalf("generated random seeds invalid: %+v / %+v", gen1, gen2)
	}
}

func (e *e2e) verifyIsolationAndGrants(t *testing.T) {
	t.Helper()
	alice := e.alice
	admin := e.admin
	secret := e.secret

	// Alice's profile and library view.
	me := alice.me()
	if me.User.ID != e.aliceID || me.User.Role != "user" || me.User.PasswordHash != "" {
		t.Fatalf("alice /me user = %+v", me.User)
	}
	if len(me.Libraries) != 1 || me.Libraries[0].ID != e.libMain.ID || me.Libraries[0].RootPath != "" || len(me.Libraries[0].UserIDs) != 0 {
		t.Fatalf("alice /me libraries = %+v", me.Libraries)
	}
	myLibs := getJSON[apiList[store.Library]](t, alice, "/libraries")
	if len(myLibs.Items) != 1 || myLibs.Items[0].ID != e.libMain.ID || myLibs.Items[0].RootPath != "" {
		t.Fatalf("alice /libraries = %+v", myLibs.Items)
	}
	// Admin still sees the real root path.
	adminMe := admin.me()
	if len(adminMe.Libraries) != 2 || adminMe.Libraries[0].RootPath == "" {
		t.Fatalf("admin /me libraries = %+v", adminMe.Libraries)
	}

	// Lists, filters and search never include the private library.
	tracks := alice.listTracks("")
	if tracks.Total != 6 || len(tracks.Items) != 6 {
		t.Fatalf("alice tracks total=%d len=%d, want 6", tracks.Total, len(tracks.Items))
	}
	for _, tr := range tracks.Items {
		if tr.LibraryID != e.libMain.ID || tr.Title == "Secret Song" {
			t.Fatalf("alice track list leaked private library track: %+v", tr)
		}
	}
	for _, q := range []string{"q=Secret", "q=Secret%20Song", "q=Hidden", "album_id=" + e.hiddenAlbum, "artist_id=" + e.hiddenArtist} {
		page := alice.listTracks(q)
		if page.Total != 0 || len(page.Items) != 0 {
			t.Fatalf("alice /tracks?%s leaked %d tracks: %v", q, page.Total, trackTitles(page.Items))
		}
	}
	albums := getJSON[apiPage[store.AlbumSummary]](t, alice, "/albums")
	if albums.Total != 3 {
		t.Fatalf("alice albums total = %d, want 3", albums.Total)
	}
	for _, a := range albums.Items {
		if a.Title == "Hidden Album" {
			t.Fatalf("alice album list leaked %q", a.Title)
		}
	}
	artists := getJSON[apiPage[store.ArtistSummary]](t, alice, "/artists")
	if artists.Total != 3 {
		t.Fatalf("alice artists total = %d, want 3", artists.Total)
	}
	for _, a := range artists.Items {
		if a.Name == "Secret Artist" {
			t.Fatalf("alice artist list leaked %q", a.Name)
		}
	}

	// Direct object access to private-library resources is indistinguishable from "does not exist".
	secretProbe := []struct{ method, path string }{
		{"GET", "/tracks/" + secret.ID},
		{"GET", "/tracks/" + secret.ID + "/stream"},
		{"GET", "/tracks/" + secret.ID + "/cover"},
		{"GET", "/tracks/" + secret.ID + "/lyrics"},
		{"GET", "/tracks/" + secret.ID + "/transcode?format=mp3"},
		{"PUT", "/tracks/" + secret.ID + "/favorite"},
		{"DELETE", "/tracks/" + secret.ID + "/favorite"},
		{"POST", "/tracks/" + secret.ID + "/progress"},
		{"POST", "/tracks/" + secret.ID + "/played"},
		{"GET", "/albums/" + e.hiddenAlbum},
		{"GET", "/albums/" + e.hiddenAlbum + "/cover"},
		{"GET", "/artists/" + e.hiddenArtist},
		{"GET", "/artists/" + e.hiddenArtist + "/cover"},
	}
	for _, probe := range secretProbe {
		var body any
		if probe.method == "POST" {
			body = map[string]any{"position_ms": 1000, "ms_played": 1000, "completed": false}
		}
		alice.expectError(http.StatusNotFound, "not_found", probe.method, probe.path, body)
	}

	// Search never returns inaccessible content, while the admin still finds it.
	for _, q := range []string{"Secret", "Hidden", "secret%20song"} {
		res := getJSON[searchResponse](t, alice, "/search?q="+q)
		if len(res.Tracks) != 0 || len(res.Albums) != 0 || len(res.Artists) != 0 {
			t.Fatalf("alice search %q leaked: tracks=%v albums=%d artists=%d", q, trackTitles(res.Tracks), len(res.Albums), len(res.Artists))
		}
	}
	res := getJSON[searchResponse](t, alice, "/search?q=Album")
	if len(res.Albums) != 3 {
		t.Fatalf("alice search Album albums = %d, want 3", len(res.Albums))
	}
	if adminRes := getJSON[searchResponse](t, admin, "/search?q=Secret"); len(adminRes.Tracks) != 1 || adminRes.Tracks[0].Title != "Secret Song" {
		t.Fatalf("admin search Secret = %v", trackTitles(adminRes.Tracks))
	}

	// Alice's home only counts accessible content.
	home := getJSON[homeResponse](t, alice, "/home")
	if home.Stats.Tracks != 6 || home.Stats.Albums != 3 || home.Stats.Artists != 3 {
		t.Fatalf("alice home stats = %+v", home.Stats)
	}

	// Bob has no grants at all.
	if bobTracks := e.bob.listTracks(""); bobTracks.Total != 0 {
		t.Fatalf("bob should see no tracks, got %d", bobTracks.Total)
	}
	bobHome := getJSON[homeResponse](t, e.bob, "/home")
	if bobHome.Stats.Tracks != 0 || bobHome.Stats.Albums != 0 || bobHome.Stats.Artists != 0 || len(bobHome.RecentTracks) != 0 {
		t.Fatalf("bob home should be empty: %+v", bobHome)
	}
	if bobAlbums := getJSON[apiPage[store.AlbumSummary]](t, e.bob, "/albums"); bobAlbums.Total != 0 {
		t.Fatalf("bob albums total = %d, want 0", bobAlbums.Total)
	}
	if bobArtists := getJSON[apiPage[store.ArtistSummary]](t, e.bob, "/artists"); bobArtists.Total != 0 {
		t.Fatalf("bob artists total = %d, want 0", bobArtists.Total)
	}
	if bobMe := e.bob.me(); len(bobMe.Libraries) != 0 {
		t.Fatalf("bob libraries = %+v, want none", bobMe.Libraries)
	}
	e.bob.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/"+secret.ID, nil)
	e.bob.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/"+secret.ID+"/stream", nil)

	// Regular users are locked out of every admin endpoint.
	adminProbes := []struct {
		method, path string
		body         any
	}{
		{"GET", "/admin/users", nil},
		{"POST", "/admin/users", map[string]any{"username": "mallory", "password": "mallory12345", "role": "admin"}},
		{"PATCH", "/admin/users/" + e.aliceID, map[string]any{"role": "admin"}},
		{"PATCH", "/admin/users/" + e.aliceID, map[string]any{"library_ids": []string{e.libPriv.ID}}},
		{"GET", "/admin/libraries", nil},
		{"POST", "/admin/libraries", map[string]any{"name": "x", "root_path": e.privDir}},
		{"PATCH", "/admin/libraries/" + e.libMain.ID, map[string]any{"name": "hacked"}},
		{"DELETE", "/admin/libraries/" + e.libPriv.ID, nil},
		{"POST", "/admin/libraries/" + e.libPriv.ID + "/scan", nil},
		{"GET", "/admin/scans", nil},
		{"GET", "/admin/scans/" + e.privJob.ID, nil},
		{"GET", "/admin/scans/" + e.privJob.ID + "/errors", nil},
		{"GET", "/admin/backups", nil},
		{"POST", "/admin/backups", nil},
	}
	for _, probe := range adminProbes {
		alice.expectError(http.StatusForbidden, "forbidden", probe.method, probe.path, probe.body)
	}
	// Nothing changed after the failed escalation attempts.
	if me := alice.me(); me.User.Role != "user" || len(me.Libraries) != 1 {
		t.Fatalf("alice state changed after forbidden admin calls: %+v", me.User)
	}
	if users := getJSON[apiList[store.User]](t, admin, "/admin/users"); len(users.Items) != 3 {
		t.Fatalf("admin users after forbidden create = %d, want 3", len(users.Items))
	}

	// Granting the private library makes it visible immediately (no re-login required).
	data := admin.mustStatus(http.StatusOK, "PATCH", "/admin/users/"+e.aliceID, map[string]any{
		"library_ids": []string{e.libMain.ID, e.libPriv.ID},
	})
	updated := decodeBody[store.User](t, data)
	if len(updated.LibraryIDs) != 2 {
		t.Fatalf("alice library_ids after grant = %v", updated.LibraryIDs)
	}
	if tracks := alice.listTracks(""); tracks.Total != 7 {
		t.Fatalf("alice tracks after grant = %d, want 7", tracks.Total)
	}
	if got := getJSON[store.Track](t, alice, "/tracks/"+secret.ID); got.ID != secret.ID || got.Title != "Secret Song" {
		t.Fatalf("alice should read granted track, got %+v", got)
	}
	resp, body := alice.raw("GET", "/tracks/"+secret.ID+"/stream", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "audio/mpeg" || len(body) == 0 {
		t.Fatalf("alice granted stream: status=%d ct=%q len=%d", resp.StatusCode, resp.Header.Get("Content-Type"), len(body))
	}
	if res := getJSON[searchResponse](t, alice, "/search?q=Secret"); len(res.Tracks) != 1 {
		t.Fatalf("alice should find granted track, got %v", trackTitles(res.Tracks))
	}

	// Revoking access takes effect immediately as well.
	admin.mustStatus(http.StatusOK, "PATCH", "/admin/users/"+e.aliceID, map[string]any{
		"library_ids": []string{e.libMain.ID},
	})
	if tracks := alice.listTracks(""); tracks.Total != 6 {
		t.Fatalf("alice tracks after revoke = %d, want 6", tracks.Total)
	}
	for _, path := range []string{"/tracks/" + secret.ID, "/tracks/" + secret.ID + "/stream", "/tracks/" + secret.ID + "/cover"} {
		alice.expectError(http.StatusNotFound, "not_found", "GET", path, nil)
	}
	if res := getJSON[searchResponse](t, alice, "/search?q=Secret"); len(res.Tracks) != 0 {
		t.Fatalf("alice still finds revoked track: %v", trackTitles(res.Tracks))
	}
	if me := alice.me(); len(me.Libraries) != 1 {
		t.Fatalf("alice libraries after revoke = %+v", me.Libraries)
	}

	// Granting an unknown library ID is rejected as a whole (no partial update).
	admin.expectError(http.StatusNotFound, "not_found", "PATCH", "/admin/users/"+e.bobID, map[string]any{
		"library_ids": []string{e.libPriv.ID, "00000000-0000-0000-0000-000000000000"},
	})
	bobAfter := getJSON[apiList[store.User]](t, admin, "/admin/users")
	for _, u := range bobAfter.Items {
		if u.Username == "bob" && len(u.LibraryIDs) != 0 {
			t.Fatalf("failed SetUserLibraries must not partially grant access: %v", u.LibraryIDs)
		}
	}
}

func (e *e2e) verifyFavoritesAndHistory(t *testing.T) {
	t.Helper()
	alice := e.alice
	admin := e.admin
	dawn := e.all["晨光"]
	sunrise := e.all["Sunrise"]
	secret := e.secret

	// Favorites are per user.
	alice.mustStatus(http.StatusNoContent, "PUT", "/tracks/"+dawn.ID+"/favorite", nil)
	alice.mustStatus(http.StatusNoContent, "PUT", "/tracks/"+dawn.ID+"/favorite", nil) // idempotent
	favs := getJSON[apiPage[store.Track]](t, alice, "/favorites")
	if favs.Total != 1 || len(favs.Items) != 1 || favs.Items[0].ID != dawn.ID || !favs.Items[0].IsFavorite {
		t.Fatalf("alice favorites = %+v", favs)
	}
	if list := alice.listTracks("favorite=true"); list.Total != 1 || list.Items[0].ID != dawn.ID {
		t.Fatalf("alice /tracks?favorite=true = %+v", list)
	}
	if adminFavs := getJSON[apiPage[store.Track]](t, admin, "/favorites"); adminFavs.Total != 0 {
		t.Fatalf("admin should not see alice's favorites: %+v", adminFavs)
	}
	if admTrack := getJSON[store.Track](t, admin, "/tracks/"+dawn.ID); admTrack.IsFavorite {
		t.Fatalf("admin's view of the track should not inherit alice's favorite flag")
	}
	if bobFavs := getJSON[apiPage[store.Track]](t, e.bob, "/favorites"); bobFavs.Total != 0 {
		t.Fatalf("bob favorites = %+v", bobFavs)
	}

	// Admin favoriting the same track does not affect alice's list; admin favoriting the private track
	// cannot be undone by alice.
	admin.mustStatus(http.StatusNoContent, "PUT", "/tracks/"+dawn.ID+"/favorite", nil)
	admin.mustStatus(http.StatusNoContent, "PUT", "/tracks/"+secret.ID+"/favorite", nil)
	if favs := getJSON[apiPage[store.Track]](t, alice, "/favorites"); favs.Total != 1 || favs.Items[0].ID != dawn.ID {
		t.Fatalf("alice favorites after admin favorite = %+v", favs)
	}
	alice.expectError(http.StatusNotFound, "not_found", "DELETE", "/tracks/"+secret.ID+"/favorite", nil)
	if got := getJSON[store.Track](t, admin, "/tracks/"+secret.ID); !got.IsFavorite {
		t.Fatal("alice must not be able to clear admin's favorite on an inaccessible track")
	}
	alice.expectError(http.StatusNotFound, "not_found", "PUT", "/tracks/"+secret.ID+"/favorite", nil)
	alice.expectError(http.StatusNotFound, "not_found", "PUT", "/tracks/no-such-track/favorite", nil)
	alice.expectError(http.StatusNotFound, "not_found", "DELETE", "/tracks/no-such-track/favorite", nil)

	// Unfavoriting only affects the caller.
	alice.mustStatus(http.StatusNoContent, "DELETE", "/tracks/"+dawn.ID+"/favorite", nil)
	alice.mustStatus(http.StatusNoContent, "DELETE", "/tracks/"+dawn.ID+"/favorite", nil) // idempotent
	if favs := getJSON[apiPage[store.Track]](t, alice, "/favorites"); favs.Total != 0 {
		t.Fatalf("alice favorites after unfavorite = %d, want 0", favs.Total)
	}
	if got := getJSON[store.Track](t, admin, "/tracks/"+dawn.ID); !got.IsFavorite {
		t.Fatal("alice unfavoriting should not clear admin's favorite")
	}
	admin.mustStatus(http.StatusNoContent, "DELETE", "/tracks/"+dawn.ID+"/favorite", nil)
	admin.mustStatus(http.StatusNoContent, "DELETE", "/tracks/"+secret.ID+"/favorite", nil)
	if favs := getJSON[apiPage[store.Track]](t, admin, "/favorites"); favs.Total != 0 {
		t.Fatalf("admin favorites after cleanup = %d, want 0", favs.Total)
	}

	// Progress is buffered in memory and flushed to the user's row only.
	alice.mustStatus(http.StatusNoContent, "POST", "/tracks/"+dawn.ID+"/progress", map[string]any{"position_ms": 2500})
	if got := getJSON[store.Track](t, alice, "/tracks/"+dawn.ID); got.ProgressMS != 0 {
		t.Fatalf("progress should be buffered before flush, got %d", got.ProgressMS)
	}
	e.env.srv.progress.Flush()
	if got := getJSON[store.Track](t, alice, "/tracks/"+dawn.ID); got.ProgressMS != 2500 {
		t.Fatalf("alice progress after flush = %d, want 2500", got.ProgressMS)
	}
	if got := getJSON[store.Track](t, admin, "/tracks/"+dawn.ID); got.ProgressMS != 0 {
		t.Fatalf("admin progress for same track = %d, want 0", got.ProgressMS)
	}
	aliceHome := getJSON[homeResponse](t, alice, "/home")
	if len(aliceHome.ContinueListening) != 1 || aliceHome.ContinueListening[0].ID != dawn.ID || aliceHome.ContinueListening[0].ProgressMS != 2500 {
		t.Fatalf("alice continue_listening = %+v", aliceHome.ContinueListening)
	}
	if adminHome := getJSON[homeResponse](t, admin, "/home"); len(adminHome.ContinueListening) != 0 || len(adminHome.History) != 0 {
		t.Fatalf("admin home should not contain alice's activity: continue=%d history=%d", len(adminHome.ContinueListening), len(adminHome.History))
	}

	// Positions beyond the track length are clamped.
	alice.mustStatus(http.StatusNoContent, "POST", "/tracks/"+dawn.ID+"/progress", map[string]any{"position_ms": 10_000_000})
	e.env.srv.progress.Flush()
	if got := getJSON[store.Track](t, alice, "/tracks/"+dawn.ID); got.ProgressMS != dawn.DurationMS {
		t.Fatalf("clamped progress = %d, want duration %d", got.ProgressMS, dawn.DurationMS)
	}

	// Play history records one row per play and is per user.
	alice.mustStatus(http.StatusNoContent, "POST", "/tracks/"+dawn.ID+"/progress", map[string]any{"position_ms": 2500})
	alice.mustStatus(http.StatusNoContent, "POST", "/tracks/"+dawn.ID+"/played", map[string]any{"ms_played": 3000, "completed": false})
	e.env.srv.progress.Flush()
	hist := getJSON[apiPage[store.HistoryEntry]](t, alice, "/history")
	if hist.Total != 1 || len(hist.Items) != 1 {
		t.Fatalf("alice history = %+v", hist)
	}
	if h := hist.Items[0]; h.Track.ID != dawn.ID || h.Track.Title != "晨光" || h.MSPlayed != 3000 || h.PlayedAt <= 0 || h.Track.ProgressMS != 2500 {
		t.Fatalf("alice history entry = %+v", h)
	}
	if adminHist := getJSON[apiPage[store.HistoryEntry]](t, admin, "/history"); adminHist.Total != 0 {
		t.Fatalf("admin history = %d, want 0", adminHist.Total)
	}
	if bobHist := getJSON[apiPage[store.HistoryEntry]](t, e.bob, "/history"); bobHist.Total != 0 {
		t.Fatalf("bob history = %d, want 0", bobHist.Total)
	}

	// Completing a track resets the saved position; the history entry is kept.
	time.Sleep(15 * time.Millisecond)
	alice.mustStatus(http.StatusNoContent, "POST", "/tracks/"+dawn.ID+"/played", map[string]any{"ms_played": 8000, "completed": true})
	e.env.srv.progress.Flush()
	if got := getJSON[store.Track](t, alice, "/tracks/"+dawn.ID); got.ProgressMS != 0 {
		t.Fatalf("progress after completed play = %d, want 0", got.ProgressMS)
	}
	hist = getJSON[apiPage[store.HistoryEntry]](t, alice, "/history")
	if hist.Total != 2 || len(hist.Items) != 2 {
		t.Fatalf("alice history after second play = %+v", hist)
	}
	if hist.Items[0].MSPlayed != 8000 || hist.Items[1].MSPlayed != 3000 {
		t.Fatalf("history should be newest first: %d, %d", hist.Items[0].MSPlayed, hist.Items[1].MSPlayed)
	}
	aliceHome = getJSON[homeResponse](t, alice, "/home")
	if len(aliceHome.ContinueListening) != 0 {
		t.Fatalf("completed track should not appear in continue_listening: %+v", aliceHome.ContinueListening)
	}
	if len(aliceHome.History) != 2 {
		t.Fatalf("alice home history len = %d, want 2", len(aliceHome.History))
	}

	// Rankings aggregate all-time plays per track (highest count first) and stay per user.
	ranking := getJSON[apiPage[store.HistoryRanking]](t, alice, "/history/rankings")
	if ranking.Total != 1 || len(ranking.Items) != 1 {
		t.Fatalf("alice ranking after two plays = %+v", ranking)
	}
	if top := ranking.Items[0]; top.Track.ID != dawn.ID || top.Track.Title != "晨光" || top.PlayCount != 2 ||
		top.TotalMSPlayed != 11000 || top.LastPlayedAt <= 0 || top.Track.ProgressMS != 0 {
		t.Fatalf("alice ranking top = %+v", top)
	}
	alice.mustStatus(http.StatusNoContent, "POST", "/tracks/"+sunrise.ID+"/played", map[string]any{"ms_played": 1500})
	ranking = getJSON[apiPage[store.HistoryRanking]](t, alice, "/history/rankings")
	if ranking.Total != 2 || len(ranking.Items) != 2 {
		t.Fatalf("alice ranking after second track = %+v", ranking)
	}
	if ranking.Items[0].Track.ID != dawn.ID || ranking.Items[0].PlayCount != 2 ||
		ranking.Items[1].Track.ID != sunrise.ID || ranking.Items[1].PlayCount != 1 || ranking.Items[1].TotalMSPlayed != 1500 {
		t.Fatalf("alice ranking order = %+v", ranking.Items)
	}
	if adminRank := getJSON[apiPage[store.HistoryRanking]](t, admin, "/history/rankings"); adminRank.Total != 0 {
		t.Fatalf("admin ranking should be empty, got %+v", adminRank)
	}
	if bobRank := getJSON[apiPage[store.HistoryRanking]](t, e.bob, "/history/rankings"); bobRank.Total != 0 {
		t.Fatalf("bob ranking should be empty, got %+v", bobRank)
	}

	// Clearing history is per user and keeps all-time rankings intact.
	alice.mustStatus(http.StatusNoContent, "DELETE", "/history", nil)
	if hist := getJSON[apiPage[store.HistoryEntry]](t, alice, "/history"); hist.Total != 0 {
		t.Fatalf("alice history after clear = %d, want 0", hist.Total)
	}
	ranking = getJSON[apiPage[store.HistoryRanking]](t, alice, "/history/rankings")
	if ranking.Total != 2 || len(ranking.Items) != 2 {
		t.Fatalf("alice ranking after clear = %+v, want 2 tracks", ranking)
	}
	if ranking.Items[0].Track.ID != dawn.ID || ranking.Items[0].PlayCount != 2 || ranking.Items[0].TotalMSPlayed != 11000 ||
		ranking.Items[1].Track.ID != sunrise.ID || ranking.Items[1].PlayCount != 1 || ranking.Items[1].TotalMSPlayed != 1500 {
		t.Fatalf("alice ranking after clear = %+v", ranking.Items)
	}
	alice.mustStatus(http.StatusNoContent, "DELETE", "/history", nil)

	// The recent-play list only exposes the latest 100 records, while rankings keep counting.
	for i := 0; i < 105; i++ {
		alice.mustStatus(http.StatusNoContent, "POST", "/tracks/"+sunrise.ID+"/played", map[string]any{"ms_played": 1000})
	}
	hist = getJSON[apiPage[store.HistoryEntry]](t, alice, "/history?page_size=200")
	if hist.Total != 100 || len(hist.Items) != 100 {
		t.Fatalf("recent history should be capped at 100: total=%d len=%d", hist.Total, len(hist.Items))
	}
	if hist.Items[0].MSPlayed != 1000 || hist.Items[99].MSPlayed != 1000 {
		t.Fatalf("unexpected recent history items: first=%+v last=%+v", hist.Items[0], hist.Items[99])
	}
	fourth := getJSON[apiPage[store.HistoryEntry]](t, alice, "/history?page=4&page_size=40")
	if fourth.Total != 100 || len(fourth.Items) != 0 {
		t.Fatalf("history beyond 100 entries should be empty: total=%d len=%d", fourth.Total, len(fourth.Items))
	}
	ranking = getJSON[apiPage[store.HistoryRanking]](t, alice, "/history/rankings")
	if ranking.Total != 2 || ranking.Items[0].Track.ID != sunrise.ID || ranking.Items[0].PlayCount != 106 || ranking.Items[0].TotalMSPlayed != 106500 {
		t.Fatalf("ranking should include all plays beyond the 100-entry list: %+v", ranking.Items)
	}
	alice.mustStatus(http.StatusNoContent, "DELETE", "/history", nil)
	if hist := getJSON[apiPage[store.HistoryEntry]](t, alice, "/history"); hist.Total != 0 {
		t.Fatalf("alice history after second clear = %d, want 0", hist.Total)
	}
	ranking = getJSON[apiPage[store.HistoryRanking]](t, alice, "/history/rankings")
	if ranking.Total != 2 || ranking.Items[0].Track.ID != sunrise.ID || ranking.Items[0].PlayCount != 106 {
		t.Fatalf("ranking after second clear = %+v", ranking.Items)
	}

	// Played/progress validation.
	alice.expectError(http.StatusBadRequest, "bad_request", "POST", "/tracks/"+dawn.ID+"/progress", map[string]string{"position_ms": "abc"})
	alice.expectError(http.StatusBadRequest, "bad_request", "POST", "/tracks/"+dawn.ID+"/played", map[string]string{"ms_played": "abc"})
}

func (e *e2e) verifyPlaylists(t *testing.T) {
	t.Helper()
	alice := e.alice
	admin := e.admin
	bob := e.bob
	dawn := e.all["晨光"]
	sunrise := e.all["Sunrise"]
	secret := e.secret

	p1 := decodeBody[store.PlaylistSummary](t, alice.mustStatus(http.StatusCreated, "POST", "/playlists", map[string]any{
		"name": "Alice 私藏", "description": "only for alice",
	}))
	if p1.ID == "" || p1.Name != "Alice 私藏" || p1.TrackCount != 0 || p1.Description != "only for alice" {
		t.Fatalf("created playlist = %+v", p1)
	}

	// Validation.
	alice.expectError(http.StatusBadRequest, "invalid_input", "POST", "/playlists", map[string]string{"name": "   "})
	alice.expectError(http.StatusBadRequest, "invalid_input", "POST", "/playlists", map[string]string{"name": strings.Repeat("歌", 81)})
	alice.expectError(http.StatusBadRequest, "invalid_input", "POST", "/playlists", map[string]string{"name": "ok", "description": strings.Repeat("字", 501)})
	alice.expectError(http.StatusBadRequest, "invalid_input", "POST", "/playlists", map[string]string{})

	// Adding tracks: accessible ones succeed; inaccessible/unknown ones are rejected as not found.
	alice.mustStatus(http.StatusNoContent, "POST", "/playlists/"+p1.ID+"/tracks", map[string]any{"track_id": dawn.ID})
	alice.expectError(http.StatusNotFound, "not_found", "POST", "/playlists/"+p1.ID+"/tracks", map[string]any{"track_id": secret.ID})
	alice.expectError(http.StatusNotFound, "not_found", "POST", "/playlists/"+p1.ID+"/tracks", map[string]any{"track_id": "no-such-track"})
	alice.mustStatus(http.StatusNoContent, "POST", "/playlists/"+p1.ID+"/tracks", map[string]any{"track_id": sunrise.ID})
	alice.mustStatus(http.StatusNoContent, "POST", "/playlists/"+p1.ID+"/tracks", map[string]any{"track_id": dawn.ID}) // duplicate is a no-op
	// The batch endpoint allows adding several tracks at once.
	alice.mustStatus(http.StatusNoContent, "POST", "/playlists/"+p1.ID+"/tracks", map[string]any{"track_ids": []string{e.all["Ogg Song"].ID}})
	alice.expectError(http.StatusBadRequest, "bad_request", "POST", "/playlists/"+p1.ID+"/tracks", map[string]any{})

	got := getJSON[store.Playlist](t, alice, "/playlists/"+p1.ID)
	if got.ID != p1.ID || got.TrackCount != 3 || len(got.Tracks) != 3 {
		t.Fatalf("playlist after adds: count=%d tracks=%d", got.TrackCount, len(got.Tracks))
	}
	if got.Tracks[0].Title != "晨光" || got.Tracks[1].Title != "Sunrise" || got.Tracks[2].Title != "Ogg Song" {
		t.Fatalf("playlist order after adds = %v", trackTitles(got.Tracks))
	}
	if got.Tracks[0].Artists == nil || len(got.Tracks[0].ArtistIDs) != len(got.Tracks[0].Artists) || got.Tracks[0].ArtistIDs[0] == "" ||
		got.Tracks[0].ArtistDisplay != "Artist A" || got.Tracks[0].AlbumTitle != "Album A" {
		t.Fatalf("playlist track details incomplete: %+v", got.Tracks[0])
	}

	// Cover comes from the first track with artwork; an empty playlist gets a labelled placeholder.
	resp, body := alice.raw("GET", "/playlists/"+p1.ID+"/cover?size=300", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/jpeg" || len(body) < 2 || body[0] != 0xFF {
		t.Fatalf("playlist cover with art: status=%d ct=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}

	p2 := decodeBody[store.PlaylistSummary](t, alice.mustStatus(http.StatusCreated, "POST", "/playlists", map[string]any{"name": "Road Trip"}))
	resp, body = alice.raw("GET", "/playlists/"+p2.ID+"/cover", nil)
	if resp.StatusCode != http.StatusOK || !strings.HasPrefix(resp.Header.Get("Content-Type"), "image/svg+xml") || !bytes.Contains(body, []byte(">RO</text>")) {
		t.Fatalf("empty playlist cover should be a labelled SVG: status=%d ct=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}

	// Manual playlist cover: choose a track poster, upload an image, then reset to auto.
	ogg := e.all["Ogg Song"]
	picked := decodeBody[store.PlaylistSummary](t, alice.mustStatus(http.StatusOK, "PUT", "/playlists/"+p1.ID+"/cover", map[string]any{"track_id": ogg.ID}))
	if picked.CoverSource != "track" || picked.CoverTrackID != ogg.ID {
		t.Fatalf("playlist cover after choosing track = %+v", picked)
	}
	resp, body = alice.raw("GET", "/playlists/"+p1.ID+"/cover?size=300", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/jpeg" || len(body) < 2 || body[0] != 0xFF {
		t.Fatalf("chosen track cover: status=%d ct=%q len=%d", resp.StatusCode, resp.Header.Get("Content-Type"), len(body))
	}
	// A track without artwork or outside the playlist cannot be used as its cover.
	alice.expectError(http.StatusBadRequest, "invalid_input", "PUT", "/playlists/"+p1.ID+"/cover", map[string]any{"track_id": sunrise.ID})
	alice.expectError(http.StatusNotFound, "not_found", "PUT", "/playlists/"+p1.ID+"/cover", map[string]any{"track_id": secret.ID})
	tinyCover := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte{137, 80, 78, 71, 13, 10, 26, 10})
	alice.expectError(http.StatusBadRequest, "invalid_input", "PUT", "/playlists/"+p1.ID+"/cover", map[string]any{"track_id": ogg.ID, "image": tinyCover})
	alice.expectError(http.StatusBadRequest, "invalid_input", "PUT", "/playlists/"+p1.ID+"/cover", map[string]any{"image": "not-a-data-url"})
	uploaded := decodeBody[store.PlaylistSummary](t, alice.mustStatus(http.StatusOK, "PUT", "/playlists/"+p1.ID+"/cover", map[string]any{"image": tinyCover}))
	if uploaded.CoverSource != "image" || uploaded.CoverTrackID != "" {
		t.Fatalf("playlist cover after upload = %+v", uploaded)
	}
	resp, body = alice.raw("GET", "/playlists/"+p1.ID+"/cover?size=300", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/png" ||
		!bytes.Equal(body, []byte{137, 80, 78, 71, 13, 10, 26, 10}) {
		t.Fatalf("uploaded cover: status=%d ct=%q body=%v", resp.StatusCode, resp.Header.Get("Content-Type"), body)
	}
	autoCover := decodeBody[store.PlaylistSummary](t, alice.mustStatus(http.StatusOK, "PUT", "/playlists/"+p1.ID+"/cover", map[string]any{}))
	if autoCover.CoverSource != "auto" || autoCover.CoverTrackID == "" {
		t.Fatalf("playlist cover after reset = %+v", autoCover)
	}
	resp, body = alice.raw("GET", "/playlists/"+p1.ID+"/cover?size=300", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/jpeg" || len(body) < 2 || body[0] != 0xFF {
		t.Fatalf("auto playlist cover after reset: status=%d ct=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}

	// Playlists are private to their owner, even from admins.
	if list := getJSON[apiList[store.PlaylistSummary]](t, admin, "/playlists"); len(list.Items) != 0 {
		t.Fatalf("admin should not list alice's playlists: %+v", list.Items)
	}
	if list := getJSON[apiList[store.PlaylistSummary]](t, bob, "/playlists"); len(list.Items) != 0 {
		t.Fatalf("bob should not list alice's playlists: %+v", list.Items)
	}
	for _, other := range []*testClient{admin, bob} {
		other.expectError(http.StatusNotFound, "not_found", "GET", "/playlists/"+p1.ID, nil)
		other.expectError(http.StatusNotFound, "not_found", "GET", "/playlists/"+p1.ID+"/cover", nil)
		other.expectError(http.StatusNotFound, "not_found", "PATCH", "/playlists/"+p1.ID, map[string]any{"name": "hacked"})
		other.expectError(http.StatusNotFound, "not_found", "DELETE", "/playlists/"+p1.ID, nil)
		other.expectError(http.StatusNotFound, "not_found", "POST", "/playlists/"+p1.ID+"/tracks", map[string]any{"track_id": sunrise.ID})
		other.expectError(http.StatusNotFound, "not_found", "PUT", "/playlists/"+p1.ID+"/order", map[string]any{"track_ids": []string{sunrise.ID}})
		other.expectError(http.StatusNotFound, "not_found", "DELETE", "/playlists/"+p1.ID+"/tracks/"+sunrise.ID, nil)
		other.expectError(http.StatusNotFound, "not_found", "PUT", "/playlists/"+p1.ID+"/cover", map[string]any{"track_id": ogg.ID})
	}
	// Bob cannot create a track in someone else's playlist either; and p1 is untouched.
	got = getJSON[store.Playlist](t, alice, "/playlists/"+p1.ID)
	if got.Name != "Alice 私藏" || len(got.Tracks) != 3 {
		t.Fatalf("alice playlist changed by other users: %+v", got.PlaylistSummary)
	}

	// Reordering only applies to tracks actually in the playlist.
	alice.mustStatus(http.StatusNoContent, "PUT", "/playlists/"+p1.ID+"/order", map[string]any{
		"track_ids": []string{e.all["Ogg Song"].ID, "unknown-id", dawn.ID},
	})
	got = getJSON[store.Playlist](t, alice, "/playlists/"+p1.ID)
	if titles := trackTitles(got.Tracks); len(titles) != 3 || titles[0] != "Ogg Song" || titles[1] != "晨光" || titles[2] != "Sunrise" {
		t.Fatalf("order after reorder = %v", titles)
	}

	// Removing a track.
	alice.mustStatus(http.StatusNoContent, "DELETE", "/playlists/"+p1.ID+"/tracks/"+sunrise.ID, nil)
	got = getJSON[store.Playlist](t, alice, "/playlists/"+p1.ID)
	if got.TrackCount != 2 || len(got.Tracks) != 2 || got.Tracks[0].Title != "Ogg Song" || got.Tracks[1].Title != "晨光" {
		t.Fatalf("playlist after remove: count=%d tracks=%v", got.TrackCount, trackTitles(got.Tracks))
	}

	// Editing metadata.
	patched := decodeBody[store.PlaylistSummary](t, alice.mustStatus(http.StatusOK, "PATCH", "/playlists/"+p1.ID, map[string]any{
		"name": "Alice 精选", "description": "updated",
	}))
	if patched.Name != "Alice 精选" || patched.Description != "updated" {
		t.Fatalf("patched playlist = %+v", patched)
	}
	alice.expectError(http.StatusBadRequest, "invalid_input", "PATCH", "/playlists/"+p1.ID, map[string]string{"name": ""})
	alice.expectError(http.StatusNotFound, "not_found", "PATCH", "/playlists/no-such-playlist", map[string]string{"name": "x"})
	alice.expectError(http.StatusNotFound, "not_found", "GET", "/playlists/no-such-playlist", nil)
	alice.expectError(http.StatusNotFound, "not_found", "GET", "/playlists/no-such-playlist/cover", nil)

	// Listing and search.
	list := getJSON[apiList[store.PlaylistSummary]](t, alice, "/playlists")
	if len(list.Items) != 2 {
		t.Fatalf("alice playlists = %d, want 2", len(list.Items))
	}
	byID := map[string]store.PlaylistSummary{}
	for _, p := range list.Items {
		byID[p.ID] = p
	}
	if p := byID[p1.ID]; p.Name != "Alice 精选" || p.TrackCount != 2 {
		t.Fatalf("listed p1 = %+v", p)
	}
	if p := byID[p2.ID]; p.Name != "Road Trip" || p.TrackCount != 0 {
		t.Fatalf("listed p2 = %+v", p)
	}
	searched := getJSON[apiList[store.PlaylistSummary]](t, alice, "/playlists?q=Road")
	if len(searched.Items) != 1 || searched.Items[0].ID != p2.ID {
		t.Fatalf("playlists?q=Road = %+v", searched.Items)
	}
	// Playlist listing supports additive pagination for infinite scroll.
	page1 := getJSON[apiPage[store.PlaylistSummary]](t, alice, "/playlists?page=1&page_size=1")
	page2 := getJSON[apiPage[store.PlaylistSummary]](t, alice, "/playlists?page=2&page_size=1")
	if page1.Total != 2 || page1.Page != 1 || page1.PageSize != 1 || len(page1.Items) != 1 {
		t.Fatalf("playlists page 1 = %+v", page1)
	}
	if page2.Total != 2 || page2.Page != 2 || len(page2.Items) != 1 || page2.Items[0].ID == page1.Items[0].ID {
		t.Fatalf("playlists page 2 = %+v (page1=%+v)", page2, page1)
	}
	searchedPage := getJSON[apiPage[store.PlaylistSummary]](t, alice, "/playlists?q=Road&page=1&page_size=50")
	if searchedPage.Total != 1 || len(searchedPage.Items) != 1 || searchedPage.Items[0].ID != p2.ID {
		t.Fatalf("playlists searched page = %+v", searchedPage)
	}

	// Home reflects playlist counts for the owner only.
	aliceHome := getJSON[homeResponse](t, alice, "/home")
	if aliceHome.Stats.Playlists != 2 || len(aliceHome.Playlists) != 2 {
		t.Fatalf("alice home playlists: stats=%d list=%d, want 2/2", aliceHome.Stats.Playlists, len(aliceHome.Playlists))
	}
	if adminHome := getJSON[homeResponse](t, admin, "/home"); adminHome.Stats.Playlists != 0 || len(adminHome.Playlists) != 0 {
		t.Fatalf("admin home playlists = %d/%d, want 0/0", adminHome.Stats.Playlists, len(adminHome.Playlists))
	}

	// Adding a track does not move its playlist in the list, and track_id flags membership.
	beforeAdd := getJSON[apiList[store.PlaylistSummary]](t, alice, "/playlists")
	if len(beforeAdd.Items) != 2 || beforeAdd.Items[0].ID != p1.ID || beforeAdd.Items[1].ID != p2.ID {
		t.Fatalf("playlist order before add = %+v", beforeAdd.Items)
	}
	memberships := getJSON[apiList[store.PlaylistSummary]](t, alice, "/playlists?track_id="+dawn.ID)
	for _, p := range memberships.Items {
		switch p.ID {
		case p1.ID:
			if !p.HasTrack {
				t.Fatalf("p1 should report has_track for dawn: %+v", p)
			}
		case p2.ID:
			if p.HasTrack {
				t.Fatalf("p2 should not report has_track for dawn: %+v", p)
			}
		}
	}
	alice.mustStatus(http.StatusNoContent, "POST", "/playlists/"+p2.ID+"/tracks", map[string]any{"track_id": sunrise.ID})
	afterAdd := getJSON[apiList[store.PlaylistSummary]](t, alice, "/playlists")
	if len(afterAdd.Items) != 2 || afterAdd.Items[0].ID != p1.ID || afterAdd.Items[1].ID != p2.ID {
		t.Fatalf("playlist order changed after adding track = %+v", afterAdd.Items)
	}
	sunriseMembership := getJSON[apiList[store.PlaylistSummary]](t, alice, "/playlists?track_id="+sunrise.ID)
	for _, p := range sunriseMembership.Items {
		if p.ID == p2.ID && !p.HasTrack {
			t.Fatalf("p2 should report has_track after add: %+v", p)
		}
		if p.ID == p1.ID && p.HasTrack {
			t.Fatalf("p1 should not report has_track for removed sunrise: %+v", p)
		}
	}

	// Deleting a playlist.
	alice.mustStatus(http.StatusNoContent, "DELETE", "/playlists/"+p2.ID, nil)
	alice.expectError(http.StatusNotFound, "not_found", "GET", "/playlists/"+p2.ID, nil)
	alice.expectError(http.StatusNotFound, "not_found", "DELETE", "/playlists/"+p2.ID, nil)
	if list := getJSON[apiList[store.PlaylistSummary]](t, alice, "/playlists"); len(list.Items) != 1 || list.Items[0].ID != p1.ID {
		t.Fatalf("alice playlists after delete = %+v", list.Items)
	}
}

func (e *e2e) verifyBackups(t *testing.T) {
	t.Helper()
	admin := e.admin
	firstRaw := admin.mustStatus(http.StatusCreated, "POST", "/admin/backups", nil)
	first := decodeBody[backupInfoResponse](t, firstRaw)
	if !regexp.MustCompile(`^musicx-\d{8}-\d{6}\.db$`).MatchString(first.Name) {
		t.Fatalf("backup name = %q", first.Name)
	}
	backupPath := filepath.Join(e.env.dataDir, "backups", first.Name)
	data, err := os.ReadFile(backupPath)
	if err != nil {
		t.Fatalf("read backup: %v", err)
	}
	if len(data) < 100 || !bytes.HasPrefix(data, []byte("SQLite format 3\x00")) {
		t.Fatalf("backup is not a SQLite database (len=%d)", len(data))
	}
	if int64(len(data)) != first.SizeBytes || first.SizeBytes <= 0 || first.CreatedAt <= 0 {
		t.Fatalf("backup metadata = %+v, file size = %d", first, len(data))
	}

	second := decodeBody[backupInfoResponse](t, admin.mustStatus(http.StatusCreated, "POST", "/admin/backups", nil))
	if second.Name == first.Name || !strings.HasSuffix(second.Name, ".db") {
		t.Fatalf("second backup name = %q, first = %q", second.Name, first.Name)
	}
	if _, err := os.Stat(filepath.Join(e.env.dataDir, "backups", second.Name)); err != nil {
		t.Fatalf("second backup file missing: %v", err)
	}

	list := getJSON[apiList[backupInfoResponse]](t, admin, "/admin/backups")
	if len(list.Items) != 2 {
		t.Fatalf("backups list len = %d, want 2", len(list.Items))
	}
	seen := map[string]bool{}
	for _, b := range list.Items {
		seen[b.Name] = true
		if b.SizeBytes <= 0 || b.CreatedAt <= 0 {
			t.Fatalf("backup list entry incomplete: %+v", b)
		}
	}
	if !seen[first.Name] || !seen[second.Name] {
		t.Fatalf("backups list missing entries: %+v", list.Items)
	}

	// Regular users cannot create or list backups.
	e.alice.expectError(http.StatusForbidden, "forbidden", "POST", "/admin/backups", nil)
	e.alice.expectError(http.StatusForbidden, "forbidden", "GET", "/admin/backups", nil)
	e.bob.expectError(http.StatusForbidden, "forbidden", "POST", "/admin/backups", nil)
}

func (e *e2e) verifyAdminMisc(t *testing.T) {
	t.Helper()
	admin := e.admin
	alice := e.alice

	// --- library validation ---
	admin.expectError(http.StatusBadRequest, "invalid_input", "POST", "/admin/libraries", map[string]any{"name": "rel", "root_path": "relative/music"})
	admin.expectError(http.StatusBadRequest, "invalid_input", "POST", "/admin/libraries", map[string]any{"name": "empty", "root_path": ""})
	admin.expectError(http.StatusBadRequest, "invalid_input", "POST", "/admin/libraries", map[string]any{
		"name": "missing", "root_path": filepath.Join(e.env.dir, "does-not-exist"),
	})
	admin.expectError(http.StatusBadRequest, "invalid_input", "POST", "/admin/libraries", map[string]any{
		"name": "nested", "root_path": filepath.Join(e.mainDir, "Artist A"),
	})
	admin.expectError(http.StatusBadRequest, "invalid_input", "POST", "/admin/libraries", map[string]any{
		"name": "duplicate", "root_path": e.mainDir,
	})
	// A parent directory of an existing library is also rejected (nested in the other direction).
	admin.expectError(http.StatusBadRequest, "invalid_input", "POST", "/admin/libraries", map[string]any{
		"name": "parent", "root_path": filepath.Join(e.env.dir, "media"),
	})
	admin.expectError(http.StatusNotFound, "not_found", "POST", "/admin/libraries/no-such-library/scan", nil)
	admin.expectError(http.StatusNotFound, "not_found", "GET", "/admin/scans/no-such-job", nil)

	// Creating, renaming and deleting an extra (empty) library.
	extraDir := filepath.Join(e.env.dir, "media", "extra")
	if err := os.MkdirAll(extraDir, 0o755); err != nil {
		t.Fatalf("mkdir extra: %v", err)
	}
	extra := createLibrary(admin, "", extraDir, false)
	if extra.Name != "extra" || extra.RootPath != extraDir || extra.TrackCount != 0 || extra.Scanning || extra.ScanFrequency != "off" {
		t.Fatalf("extra library = %+v", extra)
	}
	renamed := decodeBody[store.Library](t, admin.mustStatus(http.StatusOK, "PATCH", "/admin/libraries/"+extra.ID, map[string]any{"name": "空库"}))
	if renamed.Name != "空库" {
		t.Fatalf("renamed library = %+v", renamed)
	}
	admin.expectError(http.StatusBadRequest, "invalid_input", "PATCH", "/admin/libraries/"+extra.ID, map[string]any{"name": "  "})
	admin.expectError(http.StatusNotFound, "not_found", "PATCH", "/admin/libraries/no-such-library", map[string]any{"name": "x"})

	// Scan frequency validation, partial update and persistence.
	admin.expectError(http.StatusBadRequest, "invalid_input", "POST", "/admin/libraries", map[string]any{
		"name": "badfreq", "root_path": extraDir, "scan_frequency": "weekly",
	})
	admin.expectError(http.StatusBadRequest, "invalid_input", "PATCH", "/admin/libraries/"+extra.ID, map[string]any{"scan_frequency": "weekly"})
	freqUpdated := decodeBody[store.Library](t, admin.mustStatus(http.StatusOK, "PATCH", "/admin/libraries/"+extra.ID, map[string]any{"scan_frequency": "6h"}))
	if freqUpdated.Name != "空库" || freqUpdated.ScanFrequency != "6h" {
		t.Fatalf("library after scan_frequency update = %+v", freqUpdated)
	}
	freqUpdated = decodeBody[store.Library](t, admin.mustStatus(http.StatusOK, "PATCH", "/admin/libraries/"+extra.ID, map[string]any{"scan_frequency": "off"}))
	if freqUpdated.Name != "空库" || freqUpdated.ScanFrequency != "off" {
		t.Fatalf("library after resetting scan_frequency = %+v", freqUpdated)
	}

	// Scanning an empty library succeeds with zero counts.
	emptyJob := e.env.scanAndWait(admin, extra.ID)
	assertScanCounts(t, emptyJob, 0, 0, 0, 0, 0, 0)

	// grant_all_users gives existing non-admin users access to the new library.
	sharedDir := filepath.Join(e.env.dir, "media", "shared")
	if err := os.MkdirAll(sharedDir, 0o755); err != nil {
		t.Fatalf("mkdir shared: %v", err)
	}
	sharedLib := decodeBody[store.Library](t, admin.mustStatus(http.StatusCreated, "POST", "/admin/libraries", map[string]any{
		"name": "共享库", "root_path": sharedDir, "grant_all_users": true, "scan_frequency": "30m",
	}))
	if sharedLib.ScanFrequency != "30m" || !sharedLib.GrantAllUsers {
		t.Fatalf("shared library = %+v, want scan_frequency 30m and grant_all_users", sharedLib)
	}
	users := getJSON[apiList[store.User]](t, admin, "/admin/users")
	for _, u := range users.Items {
		for _, id := range u.LibraryIDs {
			if id == sharedLib.ID {
				t.Fatalf("grant_all_users must not create library_users rows, got %s -> %v", u.Username, u.LibraryIDs)
			}
		}
	}
	if me := alice.me(); len(me.Libraries) != 2 {
		t.Fatalf("alice should see main + shared libraries, got %d", len(me.Libraries))
	}
	if me := e.bob.me(); len(me.Libraries) != 1 || me.Libraries[0].ID != sharedLib.ID || me.Libraries[0].RootPath != "" {
		t.Fatalf("bob libraries after shared grant = %+v", me.Libraries)
	}
	// Ordinary users created after the library is opened can see it without explicit grants.
	createUser(t, admin, "future", "Future", "future12345", "user", nil)
	futureClient := newClient(t, e.env)
	futureClient.login("future", "future12345")
	if me := futureClient.me(); len(me.Libraries) != 1 || me.Libraries[0].ID != sharedLib.ID || me.Libraries[0].RootPath != "" {
		t.Fatalf("future ordinary user libraries = %+v, want shared library only", me.Libraries)
	}

	// Existing libraries can toggle public visibility for all ordinary users from the editor.
	grantedExtra := decodeBody[store.Library](t, admin.mustStatus(http.StatusOK, "PATCH", "/admin/libraries/"+extra.ID, map[string]any{
		"grant_all_users": true,
	}))
	if !grantedExtra.GrantAllUsers || len(grantedExtra.UserIDs) != 0 {
		t.Fatalf("extra library after grant_all_users = %+v", grantedExtra)
	}
	if me := alice.me(); len(me.Libraries) != 3 {
		t.Fatalf("alice libraries after extra grant = %+v", me.Libraries)
	}
	revokedExtra := decodeBody[store.Library](t, admin.mustStatus(http.StatusOK, "PATCH", "/admin/libraries/"+extra.ID, map[string]any{
		"grant_all_users": false,
	}))
	if revokedExtra.GrantAllUsers || len(revokedExtra.UserIDs) != 0 {
		t.Fatalf("extra library after revoking grant_all_users = %+v", revokedExtra)
	}
	if me := alice.me(); len(me.Libraries) != 2 {
		t.Fatalf("alice libraries after extra revoke = %+v", me.Libraries)
	}

	// Public libraries expose their tracks to ordinary users without per-user grants.
	publicHidden := decodeBody[store.Library](t, admin.mustStatus(http.StatusOK, "PATCH", "/admin/libraries/"+e.libPriv.ID, map[string]any{
		"grant_all_users": true,
	}))
	if !publicHidden.GrantAllUsers || len(publicHidden.UserIDs) != 0 {
		t.Fatalf("private library after public toggle = %+v", publicHidden)
	}
	if page := e.bob.listTracks(""); page.Total != 1 || len(page.Items) != 1 || page.Items[0].ID != e.secret.ID {
		t.Fatalf("bob tracks after public toggle = %+v, want only Secret Song", page)
	}
	e.bob.mustStatus(http.StatusOK, "GET", "/tracks/"+e.secret.ID, nil)
	admin.mustStatus(http.StatusOK, "PATCH", "/admin/libraries/"+e.libPriv.ID, map[string]any{"grant_all_users": false})
	if page := e.bob.listTracks(""); page.Total != 0 {
		t.Fatalf("bob tracks after public revoke = %+v, want 0", page)
	}
	e.bob.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/"+e.secret.ID, nil)

	// One-click scan-all queues every library and processes them sequentially.
	alice.expectError(http.StatusForbidden, "forbidden", "POST", "/admin/libraries/scan-all", nil)
	allResp := decodeBody[scanAllResponse](t, admin.mustStatus(http.StatusAccepted, "POST", "/admin/libraries/scan-all", nil))
	if allResp.Count != len(allResp.Items) || allResp.Count != 4 {
		t.Fatalf("scan-all response = count %d items %d, want 4", allResp.Count, len(allResp.Items))
	}
	for _, job := range allResp.Items {
		done := e.env.waitScan(admin, job.ID)
		if done.Status != "completed" {
			t.Fatalf("scan-all job %s status = %q (%s)", job.ID, done.Status, done.Message)
		}
	}

	// Deleting libraries removes their grants and catalog entries.
	admin.mustStatus(http.StatusNoContent, "DELETE", "/admin/libraries/"+sharedLib.ID, nil)
	admin.expectError(http.StatusNotFound, "not_found", "DELETE", "/admin/libraries/"+sharedLib.ID, nil)
	if me := e.bob.me(); len(me.Libraries) != 0 {
		t.Fatalf("bob libraries after shared delete = %+v", me.Libraries)
	}
	if me := alice.me(); len(me.Libraries) != 1 || me.Libraries[0].ID != e.libMain.ID {
		t.Fatalf("alice libraries after shared delete = %+v", me.Libraries)
	}
	admin.mustStatus(http.StatusNoContent, "DELETE", "/admin/libraries/"+extra.ID, nil)
	libs := getJSON[apiList[store.Library]](t, admin, "/admin/libraries")
	if len(libs.Items) != 2 {
		t.Fatalf("libraries after cleanup = %d, want 2", len(libs.Items))
	}

	// Deleting a library that still holds tracks hides them from every view.
	privateTracks := getJSON[apiPage[store.Track]](t, admin, "/tracks?q=Secret")
	if privateTracks.Total != 1 {
		t.Fatalf("admin should see 1 secret track before delete, got %d", privateTracks.Total)
	}
	admin.mustStatus(http.StatusNoContent, "DELETE", "/admin/libraries/"+e.libPriv.ID, nil)
	if page := getJSON[apiPage[store.Track]](t, admin, "/tracks?q=Secret"); page.Total != 0 {
		t.Fatalf("deleted library tracks still listed: %d", page.Total)
	}
	admin.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/"+e.secret.ID, nil)
	admin.expectError(http.StatusNotFound, "not_found", "GET", "/albums/"+e.hiddenAlbum, nil)
	admin.expectError(http.StatusNotFound, "not_found", "GET", "/artists/"+e.hiddenArtist, nil)
	if home := getJSON[homeResponse](t, admin, "/home"); home.Stats.Tracks != 6 || home.Stats.Albums != 3 || home.Stats.Artists != 3 {
		t.Fatalf("admin home after deleting private library = %+v", home.Stats)
	}
	libs = getJSON[apiList[store.Library]](t, admin, "/admin/libraries")
	if len(libs.Items) != 1 || libs.Items[0].ID != e.libMain.ID || libs.Items[0].TrackCount != 6 {
		t.Fatalf("libraries after deleting private library = %+v", libs.Items)
	}
	if users := getJSON[apiList[store.User]](t, admin, "/admin/users"); len(users.Items) != 4 {
		t.Fatalf("users = %d, want 4", len(users.Items))
	}
}

func (e *e2e) verifyUserDeletion(t *testing.T) {
	t.Helper()
	admin := e.admin
	alice := e.alice
	dawn := e.all["晨光"]

	// The current account cannot delete itself; regular users cannot delete anyone.
	admin.expectError(http.StatusBadRequest, "cannot_delete_self", "DELETE", "/admin/users/"+e.rootID, nil)
	alice.expectError(http.StatusForbidden, "forbidden", "DELETE", "/admin/users/"+e.bobID, nil)
	admin.expectError(http.StatusNotFound, "not_found", "DELETE", "/admin/users/no-such-user", nil)

	// Create a disposable user with activity across every per-user table.
	temp := createUser(t, admin, "tempdel", "Temp Delete", "tempdel12345", "user", []string{e.libMain.ID})
	tempClient := newClient(t, e.env)
	tempClient.login("tempdel", "tempdel12345")
	tempClient.mustStatus(http.StatusOK, "GET", "/me", nil)
	tempClient.mustStatus(http.StatusNoContent, "PUT", "/tracks/"+dawn.ID+"/favorite", nil)
	pl := decodeBody[store.PlaylistSummary](t, tempClient.mustStatus(http.StatusCreated, "POST", "/playlists", map[string]any{"name": "临时歌单"}))
	tempClient.mustStatus(http.StatusNoContent, "POST", "/playlists/"+pl.ID+"/tracks", map[string]any{"track_id": dawn.ID})
	tempClient.mustStatus(http.StatusNoContent, "POST", "/tracks/"+dawn.ID+"/progress", map[string]any{"position_ms": 1200})
	e.env.srv.progress.Flush()
	tempClient.mustStatus(http.StatusNoContent, "POST", "/tracks/"+dawn.ID+"/played", map[string]any{"ms_played": 2000})
	if hist := getJSON[apiPage[store.HistoryEntry]](t, tempClient, "/history"); hist.Total != 1 {
		t.Fatalf("temp user history = %+v", hist)
	}
	if rank := getJSON[apiPage[store.HistoryRanking]](t, tempClient, "/history/rankings"); rank.Total != 1 {
		t.Fatalf("temp user ranking = %+v", rank)
	}
	// A second session confirms all sessions are removed on delete.
	tempClient2 := newClient(t, e.env)
	tempClient2.login("tempdel", "tempdel12345")

	admin.mustStatus(http.StatusNoContent, "DELETE", "/admin/users/"+temp.ID, nil)
	tempClient.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/me", nil)
	tempClient2.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/me", nil)
	tempClient.expectError(http.StatusUnauthorized, "invalid_credentials", "POST", "/auth/login", map[string]string{
		"username": "tempdel", "password": "tempdel12345",
	})
	for _, u := range getJSON[apiList[store.User]](t, admin, "/admin/users").Items {
		if u.ID == temp.ID {
			t.Fatalf("deleted user still listed: %+v", u)
		}
	}

	// Verify every associated row was removed from SQLite.
	db, err := sql.Open("sqlite", e.env.store.Path())
	if err != nil {
		t.Fatalf("open db for cascade check: %v", err)
	}
	defer db.Close()
	checks := []struct {
		name  string
		query string
		args  []any
	}{
		{"users", `SELECT COUNT(1) FROM users WHERE id = ?`, []any{temp.ID}},
		{"sessions", `SELECT COUNT(1) FROM sessions WHERE user_id = ?`, []any{temp.ID}},
		{"library_users", `SELECT COUNT(1) FROM library_users WHERE user_id = ?`, []any{temp.ID}},
		{"playlists", `SELECT COUNT(1) FROM playlists WHERE user_id = ?`, []any{temp.ID}},
		{"playlist_tracks", `SELECT COUNT(1) FROM playlist_tracks WHERE playlist_id = ?`, []any{pl.ID}},
		{"favorites", `SELECT COUNT(1) FROM favorites WHERE user_id = ?`, []any{temp.ID}},
		{"play_history", `SELECT COUNT(1) FROM play_history WHERE user_id = ?`, []any{temp.ID}},
		{"playback_positions", `SELECT COUNT(1) FROM playback_positions WHERE user_id = ?`, []any{temp.ID}},
		{"play_rankings", `SELECT COUNT(1) FROM play_rankings WHERE user_id = ?`, []any{temp.ID}},
	}
	for _, c := range checks {
		var n int
		if err := db.QueryRow(c.query, c.args...).Scan(&n); err != nil {
			t.Fatalf("count %s: %v", c.name, err)
		}
		if n != 0 {
			t.Fatalf("%s still has %d rows for deleted user", c.name, n)
		}
	}
}
