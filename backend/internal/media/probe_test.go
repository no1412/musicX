package media

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestSplitArtists(t *testing.T) {
	cases := []struct {
		in   string
		want []string
	}{
		{"", nil},
		{"   ", nil},
		{"周杰伦", []string{"周杰伦"}},
		{"Artist A; Artist B", []string{"Artist A", "Artist B"}},
		{"Artist A / Artist B / artist a", []string{"Artist A", "Artist B"}},
		{"甲、乙、丙", []string{"甲", "乙", "丙"}},
		{"Artist A feat. Artist B", []string{"Artist A", "Artist B"}},
		{"Artist A ft. Artist B", []string{"Artist A", "Artist B"}},
		{"Artist A；Artist B", []string{"Artist A", "Artist B"}},
	}
	for _, tc := range cases {
		got := SplitArtists(tc.in)
		if !reflect.DeepEqual(got, tc.want) {
			t.Errorf("SplitArtists(%q) = %#v, want %#v", tc.in, got, tc.want)
		}
	}
}

func TestPickEmbeddedLyrics(t *testing.T) {
	// ID3 USLT frames are exposed by ffprobe as "lyrics-<language>".
	if got := pickEmbeddedLyrics(map[string]string{
		"lyrics-XXX": "[00:08.71]Can not say I miss you",
		"lyricist":   "Someone Else",
	}); got != "[00:08.71]Can not say I miss you" {
		t.Fatalf("lyrics-XXX not picked: %q", got)
	}
	if got := pickEmbeddedLyrics(map[string]string{"lyrics-eng": "hello"}); got != "hello" {
		t.Fatalf("lyrics-eng not picked: %q", got)
	}
	// lyricist alone must never be treated as lyrics.
	if got := pickEmbeddedLyrics(map[string]string{"lyricist": "Someone"}); got != "" {
		t.Fatalf("lyricist should not be treated as lyrics: %q", got)
	}
	// Prefer explicit synced lyrics over language-tagged frames.
	if got := pickEmbeddedLyrics(
		map[string]string{"lyrics-XXX": "plain"},
		map[string]string{"syncedlyrics": "[00:01.00]synced"},
	); got != "[00:01.00]synced" {
		t.Fatalf("syncedlyrics priority wrong: %q", got)
	}
	// Exact lyrics tag wins over a language-tagged variant.
	if got := pickEmbeddedLyrics(map[string]string{"lyrics-XXX": "fallback", "lyrics": "primary"}); got != "primary" {
		t.Fatalf("exact lyrics priority wrong: %q", got)
	}
	// Equal priority picks the longer value deterministically.
	if got := pickEmbeddedLyrics(map[string]string{"lyrics-eng": "short", "lyrics-XXX": "a much longer value"}); got != "a much longer value" {
		t.Fatalf("tie-breaker wrong: %q", got)
	}
	// Underscore spelling variants.
	if got := pickEmbeddedLyrics(map[string]string{"unsynced_lyrics": "plain"}); got != "plain" {
		t.Fatalf("unsynced_lyrics not picked: %q", got)
	}
	if got := pickEmbeddedLyrics(map[string]string{"lyrics-XXX": "   "}); got != "" {
		t.Fatalf("blank lyrics should be ignored: %q", got)
	}
}

func TestParseBitrateParam(t *testing.T) {
	cases := map[string]int{
		"":    192,
		"abc": 192,
		"128": 128,
		"192": 192,
		"256": 256,
		"320": 320,
		"999": 320,
		"64":  128,
		"200": 192,
	}
	for in, want := range cases {
		if got := ParseBitrateParam(in); got != want {
			t.Errorf("ParseBitrateParam(%q) = %d, want %d", in, got, want)
		}
	}
}

func TestNormalizeCoverSize(t *testing.T) {
	cases := map[int]int{0: 300, -5: 300, 100: 100, 150: 100, 300: 300, 400: 300, 600: 600, 1200: 600}
	for in, want := range cases {
		if got := NormalizeCoverSize(in); got != want {
			t.Errorf("NormalizeCoverSize(%d) = %d, want %d", in, got, want)
		}
	}
}

func TestPlaceholderSVGDeterministicAndEscaped(t *testing.T) {
	a := string(PlaceholderSVG("Album A", 300))
	b := string(PlaceholderSVG("Album A", 300))
	if a != b {
		t.Fatal("placeholder SVG must be deterministic for the same input")
	}
	if !strings.HasPrefix(a, "<svg ") || !strings.Contains(a, `width="300"`) {
		t.Fatalf("unexpected placeholder SVG: %s", a[:min(60, len(a))])
	}
	escaped := string(PlaceholderSVG(`<script>alert(1)</script>`, 100))
	if strings.Contains(escaped, "<script>") {
		t.Fatal("placeholder SVG must escape label content")
	}
	if !strings.Contains(escaped, "&lt;") {
		t.Fatalf("expected escaped prefix in initials, got: %s", escaped)
	}
	other := string(PlaceholderSVG("Completely Different", 300))
	if a == other {
		t.Fatal("different labels should normally produce different placeholders")
	}
}

func TestFlexJSONTypes(t *testing.T) {
	// Older ffprobe builds emit bits_per_raw_sample as a string while newer ones emit a number.
	raw := `{
		"format": {"duration": "12.5", "bit_rate": 192000, "tags": {"title": "T"}},
		"streams": [
			{"codec_type": "audio", "sample_rate": 44100, "channels": 2, "bits_per_sample": 16, "bits_per_raw_sample": "24", "duration": "12.5", "disposition": {"attached_pic": 0}},
			{"codec_type": "video", "disposition": {"attached_pic": "1"}}
		]
	}`
	var out ffprobeOutput
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if string(out.Format.Duration) != "12.5" || atoiSafe(string(out.Format.BitRate)) != 192000 {
		t.Fatalf("format fields parsed wrong: %+v", out.Format)
	}
	if len(out.Streams) != 2 {
		t.Fatalf("streams = %d, want 2", len(out.Streams))
	}
	a := out.Streams[0]
	if atoiSafe(string(a.SampleRate)) != 44100 || int(a.Channels) != 2 || int(a.BitsPerSample) != 16 || int(a.BitsPerRaw) != 24 {
		t.Fatalf("stream fields parsed wrong: %+v", a)
	}
	if a.Disposition["attached_pic"] != 0 {
		t.Fatal("audio attached_pic should be 0")
	}
	if out.Streams[1].Disposition["attached_pic"] == 0 {
		t.Fatal("video attached_pic string \"1\" should decode as non-zero")
	}
}

func TestSkipDir(t *testing.T) {
	skipped := []string{"", ".hidden", "@eaDir", "#recycle", "$RECYCLE.BIN", "lost+found", "System Volume Information", "__MACOSX"}
	for _, name := range skipped {
		if !skipDir(name) {
			t.Errorf("skipDir(%q) = false, want true", name)
		}
	}
	for _, name := range []string{"Music", "Albums", "CD1", "周杰伦"} {
		if skipDir(name) {
			t.Errorf("skipDir(%q) = true, want false", name)
		}
	}
}

func TestIsSupportedAudio(t *testing.T) {
	supported := []string{"a.mp3", "a.FLAC", "a.m4a", "a.aac", "a.ogg", "a.oga", "a.opus", "a.wav", "a.aiff", "a.aif", "a.wma", "a.ape", "a.dsf", "a.dff", "a.mka", "a.webm"}
	for _, name := range supported {
		if !IsSupportedAudio(name) {
			t.Errorf("IsSupportedAudio(%q) = false, want true", name)
		}
	}
	for _, name := range []string{"a.mp4", "a.lrc", "a.jpg", "a.txt", "a"} {
		if IsSupportedAudio(name) {
			t.Errorf("IsSupportedAudio(%q) = true, want false", name)
		}
	}
}
