package media

import (
	"context"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"musicx/internal/store"
)

func newQuietLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func waitForScanJobs(t *testing.T, st *store.Store, jobs []*store.ScanJob) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) {
		done := 0
		for _, created := range jobs {
			job, err := st.GetScanJob(context.Background(), created.ID)
			if err != nil {
				t.Fatalf("get scan job %s: %v", created.ID, err)
			}
			switch job.Status {
			case "completed":
				done++
			case "failed":
				t.Fatalf("scan job %s failed: %s", job.ID, job.Message)
			}
		}
		if done == len(jobs) {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatalf("scan jobs did not complete within timeout")
}

func TestScannerStartAllQueuesLibraries(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "music.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	ctx := context.Background()
	for _, name := range []string{"a", "b", "c"} {
		root := filepath.Join(dir, "media", name)
		if err := os.MkdirAll(root, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", name, err)
		}
		if _, err := st.CreateLibrary(ctx, name, root); err != nil {
			t.Fatalf("create library %s: %v", name, err)
		}
	}

	scanner := NewScanner(st, &Prober{FFprobePath: "ffprobe"}, newQuietLogger())
	jobs, err := scanner.StartAll(ctx)
	if err != nil {
		t.Fatalf("StartAll: %v", err)
	}
	if len(jobs) != 3 {
		t.Fatalf("StartAll returned %d jobs, want 3", len(jobs))
	}
	waitForScanJobs(t, st, jobs)

	// A second round works once the queue has drained.
	jobs, err = scanner.StartAll(ctx)
	if err != nil {
		t.Fatalf("second StartAll: %v", err)
	}
	if len(jobs) != 3 {
		t.Fatalf("second StartAll returned %d jobs, want 3", len(jobs))
	}
	waitForScanJobs(t, st, jobs)
}

func TestSchedulerRealtimeCatchesUp(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "music.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()
	mediaDir := filepath.Join(dir, "media")
	if err := os.MkdirAll(mediaDir, 0o755); err != nil {
		t.Fatalf("mkdir media: %v", err)
	}
	lib, err := st.CreateLibrary(context.Background(), "实时库", mediaDir, store.ScanFrequencyRealtime)
	if err != nil {
		t.Fatalf("create realtime library: %v", err)
	}
	if lib.ScanFrequency != store.ScanFrequencyRealtime {
		t.Fatalf("scan frequency = %q", lib.ScanFrequency)
	}

	scanner := NewScanner(st, &Prober{FFprobePath: "ffprobe"}, newQuietLogger())
	scheduler := NewScheduler(st, scanner, newQuietLogger())
	scheduler.Start()
	defer scheduler.Close()

	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		jobs, err := st.ListScanJobs(context.Background(), lib.ID, 5)
		if err != nil {
			t.Fatalf("list scan jobs: %v", err)
		}
		if len(jobs) > 0 {
			switch jobs[0].Status {
			case "completed":
				return
			case "failed":
				t.Fatalf("realtime catch-up scan failed: %s", jobs[0].Message)
			}
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("realtime scheduler did not start the initial catch-up scan")
}

func TestScanFrequencyHelpers(t *testing.T) {
	for _, value := range []string{"off", "realtime", "30m", "6h", "12h", "24h"} {
		if !store.ValidScanFrequency(value) {
			t.Fatalf("ValidScanFrequency(%q) = false", value)
		}
	}
	for _, value := range []string{"", "weekly", "1h", "OFF"} {
		if store.ValidScanFrequency(value) {
			t.Fatalf("ValidScanFrequency(%q) = true", value)
		}
	}
	if got := store.ScanFrequencyInterval("30m"); got != 30*time.Minute {
		t.Fatalf("30m interval = %v", got)
	}
	if got := store.ScanFrequencyInterval("24h"); got != 24*time.Hour {
		t.Fatalf("24h interval = %v", got)
	}
	if got := store.ScanFrequencyInterval("realtime"); got != 0 {
		t.Fatalf("realtime interval = %v, want 0", got)
	}
}
