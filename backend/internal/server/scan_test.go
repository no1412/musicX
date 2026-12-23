package server

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"musicx/internal/store"
)

func TestIncrementalScan(t *testing.T) {
	ffmpeg, ffprobe := requireFFmpeg(t)
	env := newTestEnv(t, ffmpeg, ffprobe, false)
	admin := newClient(t, env)
	admin.setup("admin", testAdminPassword)

	libDir := filepath.Join(env.dir, "media", "inc")
	aPath := filepath.Join(libDir, "a.mp3")
	bPath := filepath.Join(libDir, "b.mp3")
	cPath := filepath.Join(libDir, "c.flac")
	dPath := filepath.Join(libDir, "d.mp3")

	env.genAudio(aPath, "libmp3lame", 440, 3, "-b:a", "128k", "-metadata", "title=Alpha", "-metadata", "artist=Tester", "-metadata", "album=Inc")
	env.genAudio(bPath, "libmp3lame", 550, 3, "-b:a", "128k", "-metadata", "title=Beta", "-metadata", "artist=Tester", "-metadata", "album=Inc")
	env.genAudio(cPath, "flac", 660, 3, "-metadata", "title=Gamma", "-metadata", "artist=Tester", "-metadata", "album=Inc")

	lib := createLibrary(admin, "增量库", libDir, false)

	// --- first scan: everything is new ---
	job1 := env.scanAndWait(admin, lib.ID)
	assertScanCounts(t, job1, 3, 3, 0, 0, 0, 0)
	first := admin.listTracks("")
	if first.Total != 3 || len(first.Items) != 3 {
		t.Fatalf("tracks after first scan = %d/%d, want 3", first.Total, len(first.Items))
	}
	byTitle := tracksByTitle(first.Items)
	alpha, beta, gamma := byTitle["Alpha"], byTitle["Beta"], byTitle["Gamma"]
	if alpha.ID == "" || beta.ID == "" || gamma.ID == "" || alpha.ID == beta.ID {
		t.Fatalf("unexpected track ids after first scan: %+v", byTitle)
	}
	if gamma.Format != "flac" {
		t.Fatalf("Gamma format = %q", gamma.Format)
	}

	// --- second scan without changes: all files skipped by size+mtime ---
	job2 := env.scanAndWait(admin, lib.ID)
	assertScanCounts(t, job2, 3, 0, 0, 3, 0, 0)
	if got := admin.listTracks("").Total; got != 3 {
		t.Fatalf("tracks after unchanged scan = %d, want 3", got)
	}

	// --- modify one file, remove one, add one ---
	time.Sleep(60 * time.Millisecond)
	env.genAudio(aPath, "libmp3lame", 440, 5, "-b:a", "128k", "-metadata", "title=Alpha Updated", "-metadata", "artist=Tester", "-metadata", "album=Inc")
	if err := os.Remove(bPath); err != nil {
		t.Fatalf("remove b.mp3: %v", err)
	}
	env.genAudio(dPath, "libmp3lame", 770, 2, "-b:a", "128k", "-metadata", "title=Delta", "-metadata", "artist=Tester", "-metadata", "album=Inc")

	job3 := env.scanAndWait(admin, lib.ID)
	assertScanCounts(t, job3, 3, 1, 1, 1, 1, 0)
	second := admin.listTracks("")
	if second.Total != 3 {
		t.Fatalf("tracks after incremental scan = %d, want 3: %v", second.Total, trackTitles(second.Items))
	}
	byTitle = tracksByTitle(second.Items)
	if _, stillThere := byTitle["Beta"]; stillThere {
		t.Fatal("missing track Beta should not be listed")
	}
	updatedAlpha, ok := byTitle["Alpha Updated"]
	if !ok {
		t.Fatalf("updated track not found: %v", trackTitles(second.Items))
	}
	if updatedAlpha.ID != alpha.ID {
		t.Fatalf("updated track should keep its id: got %s, want %s", updatedAlpha.ID, alpha.ID)
	}
	if updatedAlpha.DurationMS < 4500 || updatedAlpha.DurationMS > 6000 {
		t.Fatalf("updated track duration = %d, want ~5000", updatedAlpha.DurationMS)
	}
	if byTitle["Gamma"].ID != gamma.ID || byTitle["Delta"].ID == "" {
		t.Fatalf("unexpected track ids after incremental scan: %+v", byTitle)
	}

	// Missing tracks are hidden and inaccessible.
	admin.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/"+beta.ID, nil)
	admin.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/"+beta.ID+"/stream", nil)
	admin.expectError(http.StatusNotFound, "not_found", "GET", "/tracks/"+beta.ID+"/lyrics", nil)
	if got := admin.listTracks("q=Beta"); got.Total != 0 {
		t.Fatalf("missing track still matches list query: %d", got.Total)
	}
	if res := getJSON[searchResponse](t, admin, "/search?q=Beta"); len(res.Tracks) != 0 {
		t.Fatalf("missing track still searchable: %v", trackTitles(res.Tracks))
	}

	// Library stats and home reflect the current state only.
	libs := getJSON[apiList[store.Library]](t, admin, "/admin/libraries")
	if len(libs.Items) != 1 || libs.Items[0].TrackCount != 3 || libs.Items[0].Scanning {
		t.Fatalf("library after incremental scan = %+v", libs.Items)
	}
	home := getJSON[homeResponse](t, admin, "/home")
	if home.Stats.Tracks != 3 || home.Stats.Albums != 1 || home.Stats.Artists != 1 {
		t.Fatalf("home stats after incremental scan = %+v", home.Stats)
	}

	// --- unreadable file: counted as error, other files unaffected ---
	writeFile(t, filepath.Join(libDir, "broken.mp3"), "definitely not audio")
	job4 := env.scanAndWait(admin, lib.ID)
	assertScanCounts(t, job4, 4, 0, 0, 3, 0, 1)
	detail := getJSON[scanDetailResponse](t, admin, "/admin/scans/"+job4.ID)
	if len(detail.Errors) != 1 || !strings.HasSuffix(detail.Errors[0].Path, "broken.mp3") || detail.Errors[0].Message == "" {
		t.Fatalf("scan 4 errors = %+v", detail.Errors)
	}

	// --- restoring the removed file brings the track back with the same id ---
	env.genAudio(bPath, "libmp3lame", 550, 3, "-b:a", "128k", "-metadata", "title=Beta", "-metadata", "artist=Tester", "-metadata", "album=Inc")
	job5 := env.scanAndWait(admin, lib.ID)
	// Candidate files: a (skipped), b (restored/updated), c (skipped), d (skipped), broken (error).
	assertScanCounts(t, job5, 5, 0, 1, 3, 0, 1)
	third := admin.listTracks("")
	if third.Total != 4 {
		t.Fatalf("tracks after restore = %d, want 4: %v", third.Total, trackTitles(third.Items))
	}
	restored, ok := tracksByTitle(third.Items)["Beta"]
	if !ok || restored.ID != beta.ID {
		t.Fatalf("restored track = %+v (found=%v), want id %s", restored, ok, beta.ID)
	}

	// --- scan history is complete and newest first ---
	scans := getJSON[scanListResponse](t, admin, "/admin/scans?limit=10")
	if len(scans.Items) != 5 {
		t.Fatalf("scan history length = %d, want 5", len(scans.Items))
	}
	if scans.Items[0].ID != job5.ID || scans.Items[4].ID != job1.ID {
		t.Fatalf("scan history order wrong: first=%s last=%s", scans.Items[0].ID, scans.Items[4].ID)
	}
	for _, j := range scans.Items {
		if j.LibraryName != "增量库" || j.Status != "completed" {
			t.Fatalf("scan history entry unexpected: %+v", j)
		}
	}
}
