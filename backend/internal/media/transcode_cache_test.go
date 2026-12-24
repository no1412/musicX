package media

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestParseBitrateOriginal(t *testing.T) {
	cases := map[string]int{
		"original": 0,
		"ORIGINAL": 0,
		"0":        0,
		"-1":       0,
		"abc":      192,
		"320":      320,
		"64":       128,
	}
	for raw, want := range cases {
		if got := ParseBitrateParam(raw); got != want {
			t.Errorf("ParseBitrateParam(%q) = %d, want %d", raw, got, want)
		}
	}
}

func TestTranscodeCacheDefaults(t *testing.T) {
	if DefaultTranscodeCacheMaxBytes != 4<<30 || DefaultTranscodeCacheRetainDays != 14 {
		t.Fatalf("unexpected cache defaults: %d / %d", DefaultTranscodeCacheMaxBytes, DefaultTranscodeCacheRetainDays)
	}
}

func TestTranscodeCacheStatsCleanupAndClear(t *testing.T) {
	dir := t.TempDir()
	cache := NewTranscodeCache(dir)
	now := time.Now()

	writeEntry := func(name string, size int, mod time.Time) string {
		t.Helper()
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, make([]byte, size), 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
		if err := os.Chtimes(p, mod, mod); err != nil {
			t.Fatalf("chtimes %s: %v", name, err)
		}
		return p
	}

	oldEntry := writeEntry("old.cache", 100, now.Add(-20*24*time.Hour))
	newEntry := writeEntry("new.cache", 100, now.Add(-24*time.Hour))
	otherEntry := writeEntry("other.cache", 100, now.Add(-2*24*time.Hour))
	if err := os.WriteFile(filepath.Join(dir, "ignored.txt"), []byte("x"), 0o644); err != nil {
		t.Fatalf("write ignored: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".tmp-stale"), make([]byte, 10), 0o644); err != nil {
		t.Fatalf("write stale temp: %v", err)
	}
	staleTemp := filepath.Join(dir, ".tmp-stale")
	if err := os.Chtimes(staleTemp, now.Add(-2*time.Hour), now.Add(-2*time.Hour)); err != nil {
		t.Fatalf("chtimes stale temp: %v", err)
	}

	stats := cache.Stats()
	if stats.FileCount != 3 || stats.SizeBytes != 300 || stats.MaxBytes != DefaultTranscodeCacheMaxBytes || stats.RetainDays != DefaultTranscodeCacheRetainDays {
		t.Fatalf("stats = %+v", stats)
	}

	cache.Configure(150, 14)
	removed, freed := cache.Cleanup(now)
	// old.cache expires by TTL; then other.cache (older than new.cache) is evicted to fit 150 bytes.
	if removed != 2 || freed != 200 {
		t.Fatalf("cleanup removed=%d freed=%d, want 2/200", removed, freed)
	}
	if _, err := os.Stat(oldEntry); !os.IsNotExist(err) {
		t.Fatalf("expired entry still exists: %v", err)
	}
	if _, err := os.Stat(otherEntry); !os.IsNotExist(err) {
		t.Fatalf("evicted entry still exists: %v", err)
	}
	if _, err := os.Stat(newEntry); err != nil {
		t.Fatalf("newest entry should remain: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "ignored.txt")); err != nil {
		t.Fatalf("non-cache file should remain: %v", err)
	}
	if _, err := os.Stat(staleTemp); !os.IsNotExist(err) {
		t.Fatalf("stale temp file should be removed: %v", err)
	}
	stats = cache.Stats()
	if stats.FileCount != 1 || stats.SizeBytes != 100 || stats.MaxBytes != 150 || stats.RetainDays != 14 {
		t.Fatalf("stats after cleanup = %+v", stats)
	}

	if err := cache.Clear(); err != nil {
		t.Fatalf("clear: %v", err)
	}
	stats = cache.Stats()
	if stats.FileCount != 0 || stats.SizeBytes != 0 {
		t.Fatalf("stats after clear = %+v", stats)
	}
	if _, err := os.Stat(filepath.Join(dir, "ignored.txt")); err != nil {
		t.Fatalf("clear must not delete unrelated files: %v", err)
	}
	if err := cache.Clear(); err != nil {
		t.Fatalf("clearing an empty cache should be a no-op: %v", err)
	}
	// Missing cache directory behaves like an empty cache.
	missing := NewTranscodeCache(filepath.Join(dir, "does-not-exist"))
	if st := missing.Stats(); st.FileCount != 0 || st.SizeBytes != 0 {
		t.Fatalf("missing dir stats = %+v", st)
	}
	if removed, freed := missing.Cleanup(now); removed != 0 || freed != 0 {
		t.Fatalf("missing dir cleanup = %d/%d", removed, freed)
	}
	if err := missing.Clear(); err != nil {
		t.Fatalf("missing dir clear: %v", err)
	}
}

func TestTranscodeCacheEntryName(t *testing.T) {
	cache := NewTranscodeCache(t.TempDir())
	a := cache.EntryName("track-1", "mp3", 192, 5000)
	b := cache.EntryName("track-1", "mp3", 192, 5000)
	c := cache.EntryName("track-1", "mp3", 128, 5000)
	d := cache.EntryName("track-1", "aac", 192, 5000)
	e := cache.EntryName("track-1", "mp3", 192, 6000)
	if a != b || a == c || a == d || a == e {
		t.Fatalf("entry names not distinct/stable: %q %q %q %q %q", a, b, c, d, e)
	}
	if filepath.Ext(a) != ".cache" || filepath.Base(cache.Path("track-1", "mp3", 192, 5000)) != a {
		t.Fatalf("unexpected entry path/name: %q", a)
	}
}
