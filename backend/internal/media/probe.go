// Package media wraps ffprobe/ffmpeg and library scanning.
package media

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"musicx/internal/store"
)

var audioExts = map[string]bool{
	".mp3": true, ".flac": true, ".m4a": true, ".aac": true, ".ogg": true, ".oga": true,
	".opus": true, ".wav": true, ".aiff": true, ".aif": true, ".wma": true, ".ape": true,
	".dsf": true, ".dff": true, ".mka": true, ".webm": true, ".mp4": false,
}

// probeVersion identifies the metadata extraction behavior. Bump it whenever
// probing changes so the scanner re-probes unchanged files once.
// v3: repair legacy GBK/GB18030/Big5 and misdecoded UTF-8 tag text.
// v4: also repair embedded lyrics and GBK/Big5 .lrc sidecars.
// v5: repair UTF-8 mojibake runs inside otherwise Unicode text.
const probeVersion = 5

// IsSupportedAudio reports whether path has a supported audio extension.
func IsSupportedAudio(path string) bool {
	ext := strings.ToLower(filepath.Ext(path))
	return audioExts[ext]
}

// Prober extracts technical metadata and tags from audio files.
type Prober struct {
	FFprobePath string
}

type ffprobeOutput struct {
	Format struct {
		FormatName string            `json:"format_name"`
		Duration   flexString        `json:"duration"`
		BitRate    flexString        `json:"bit_rate"`
		Tags       map[string]string `json:"tags"`
	} `json:"format"`
	Streams []struct {
		CodecType     string             `json:"codec_type"`
		CodecName     string             `json:"codec_name"`
		SampleRate    flexString         `json:"sample_rate"`
		Channels      flexInt            `json:"channels"`
		BitRate       flexString         `json:"bit_rate"`
		BitsPerSample flexInt            `json:"bits_per_sample"`
		BitsPerRaw    flexInt            `json:"bits_per_raw_sample"`
		Duration      flexString         `json:"duration"`
		Disposition   map[string]flexInt `json:"disposition"`
		Tags          map[string]string  `json:"tags"`
		SideDataList  []json.RawMessage  `json:"side_data_list"`
	} `json:"streams"`
}

// flexInt accepts either a JSON number or a numeric string; ffprobe is not
// consistent across versions and codecs (for example bits_per_raw_sample is
// emitted as a string by some builds and as a number by others).
type flexInt int

func (f *flexInt) UnmarshalJSON(b []byte) error {
	s := strings.Trim(strings.TrimSpace(string(b)), `"`)
	if s == "" || s == "null" || s == "N/A" {
		*f = 0
		return nil
	}
	if n, err := strconv.Atoi(s); err == nil {
		*f = flexInt(n)
		return nil
	}
	if fl, err := strconv.ParseFloat(s, 64); err == nil {
		*f = flexInt(int(fl))
		return nil
	}
	*f = 0
	return nil
}

// flexString accepts either a JSON string or a bare number.
type flexString string

func (f *flexString) UnmarshalJSON(b []byte) error {
	s := strings.TrimSpace(string(b))
	if s == "null" {
		*f = ""
		return nil
	}
	if len(s) >= 2 && s[0] == '"' {
		var str string
		if err := json.Unmarshal(b, &str); err != nil {
			return err
		}
		*f = flexString(str)
		return nil
	}
	*f = flexString(s)
	return nil
}

func atoiSafe(s string) int {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0
	}
	n, _ := strconv.Atoi(s)
	return n
}

func atofSafe(s string) float64 {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0
	}
	f, _ := strconv.ParseFloat(s, 64)
	return f
}

func lowerTags(in map[string]string) map[string]string {
	out := make(map[string]string, len(in))
	for k, v := range in {
		v = strings.TrimSpace(strings.Trim(v, "\x00"))
		if v == "" {
			continue
		}
		v = fixTagEncoding(v)
		key := strings.ToLower(strings.TrimSpace(k))
		if _, exists := out[key]; !exists {
			out[key] = v
		}
	}
	return out
}

// lyricsTagPriority ranks embedded lyrics tag keys. Besides the common
// syncedlyrics/lyrics names, ffprobe exposes ID3 USLT frames as
// "lyrics-<language>" (for example lyrics-XXX or lyrics-eng), so any key with
// a "lyrics" or "uslt" prefix is accepted. Keys such as "lyricist" do not match.
func lyricsTagPriority(key string) int {
	k := strings.ToLower(strings.TrimSpace(key))
	k = strings.ReplaceAll(k, "_", " ")
	k = strings.Join(strings.Fields(k), " ")
	switch k {
	case "syncedlyrics", "synced lyrics":
		return 50
	case "lyrics":
		return 40
	case "unsyncedlyrics", "unsynced lyrics":
		return 30
	case "uslt":
		return 25
	}
	switch {
	case strings.HasPrefix(k, "lyrics"):
		return 20
	case strings.HasPrefix(k, "uslt"):
		return 10
	}
	return 0
}

// pickEmbeddedLyrics chooses the best embedded lyrics value from one or more
// tag maps. Ties prefer the longer value, then the lexicographically smallest
// key, so the result is deterministic even though Go map iteration is not.
func pickEmbeddedLyrics(tagMaps ...map[string]string) string {
	bestScore := 0
	bestKey, bestVal := "", ""
	for _, m := range tagMaps {
		for k, v := range m {
			v = strings.TrimSpace(strings.Trim(v, "\x00"))
			if v == "" {
				continue
			}
			v = fixTagEncoding(v)
			score := lyricsTagPriority(k)
			if score == 0 {
				continue
			}
			if score > bestScore ||
				(score == bestScore && (len(v) > len(bestVal) || (len(v) == len(bestVal) && k < bestKey))) {
				bestScore = score
				bestKey = k
				bestVal = v
			}
		}
	}
	return bestVal
}

var (
	splitArtistsRe = regexp.MustCompile(`(?i)\s*(?:;|；|/|、|\s+feat\.?\s+|\s+ft\.?\s+)\s*`)
	leadingTrackRe = regexp.MustCompile(`^(\d{1,3})[\s._\-]+`)
	yearRe         = regexp.MustCompile(`\d{4}`)
)

// SplitArtists splits common multi-artist tag formats and de-duplicates names.
func SplitArtists(raw string) []string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	parts := splitArtistsRe.Split(raw, -1)
	out := make([]string, 0, len(parts))
	seen := map[string]bool{}
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		key := strings.ToLower(p)
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, p)
	}
	return out
}

func parseLeadingInt(s string) int {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0
	}
	if i := strings.IndexAny(s, "/"); i >= 0 {
		s = s[:i]
	}
	n, err := strconv.Atoi(strings.TrimSpace(s))
	if err != nil {
		return 0
	}
	return n
}

func parseYear(s string) int {
	if m := yearRe.FindString(s); m != "" {
		n, _ := strconv.Atoi(m)
		return n
	}
	return 0
}

var sidecarCoverNames = []string{"cover", "folder", "front", "album", "albumart", "albumartsmall"}
var sidecarCoverExts = []string{".jpg", ".jpeg", ".png", ".webp"}

func findSidecarCover(audioPath string) string {
	dir := filepath.Dir(audioPath)
	base := strings.TrimSuffix(filepath.Base(audioPath), filepath.Ext(audioPath))
	// Prefer images named after the audio file.
	for _, ext := range []string{".jpg", ".jpeg", ".png", ".webp"} {
		p := filepath.Join(dir, base+ext)
		if fileExists(p) {
			return p
		}
	}
	for _, name := range sidecarCoverNames {
		for _, ext := range sidecarCoverExts {
			p := filepath.Join(dir, name+ext)
			if fileExists(p) {
				return p
			}
			// Case-insensitive fallback (e.g. Cover.JPG).
			p2 := filepath.Join(dir, name+strings.ToUpper(ext))
			if fileExists(p2) {
				return p2
			}
		}
	}
	return ""
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func readTextFileLimited(path string, maxBytes int64) string {
	st, err := os.Stat(path)
	if err != nil || st.IsDir() || st.Size() > maxBytes {
		return ""
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	// Sidecar lyrics in legacy Chinese libraries are often GBK/GB18030 or Big5
	// instead of UTF-8. Decode them when possible before falling back to
	// stripping invalid bytes.
	s := string(b)
	if utf8.Valid(b) {
		// Strip UTF-8 BOM.
		s = strings.TrimPrefix(s, "\uFEFF")
	} else if decoded, ok := decodeLegacyBytes(b); ok {
		s = decoded
	} else {
		s = strings.ToValidUTF8(s, "")
	}
	s = strings.ReplaceAll(s, "\x00", "")
	return strings.TrimSpace(s)
}

func findSidecarLyrics(audioPath string) string {
	dir := filepath.Dir(audioPath)
	base := strings.TrimSuffix(filepath.Base(audioPath), filepath.Ext(audioPath))
	for _, ext := range []string{".lrc", ".LRC"} {
		if s := readTextFileLimited(filepath.Join(dir, base+ext), 512*1024); s != "" {
			return s
		}
	}
	return ""
}

// Probe inspects one audio file and returns its normalized metadata.
func (p *Prober) Probe(ctx context.Context, root, path string) (store.ScannedTrack, error) {
	var out store.ScannedTrack
	st, err := os.Stat(path)
	if err != nil {
		return out, err
	}
	pctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(pctx, p.FFprobePath, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", "--", path)
	raw, err := cmd.Output()
	if err != nil {
		msg := err.Error()
		var ee *exec.ExitError
		if errors.As(err, &ee) && len(ee.Stderr) > 0 {
			msg = strings.TrimSpace(string(ee.Stderr))
			if len(msg) > 300 {
				msg = msg[:300]
			}
		}
		return out, fmt.Errorf("ffprobe 失败: %s", msg)
	}
	var parsed ffprobeOutput
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return out, fmt.Errorf("解析 ffprobe 输出失败: %w", err)
	}
	audioIdx := -1
	for i, st := range parsed.Streams {
		if st.CodecType == "audio" {
			audioIdx = i
			break
		}
	}
	if audioIdx < 0 {
		return out, errors.New("文件中没有音频流")
	}
	as := parsed.Streams[audioIdx]
	tags := lowerTags(parsed.Format.Tags)
	streamTags := lowerTags(as.Tags)
	pickTag := func(keys ...string) string {
		for _, k := range keys {
			if v := tags[k]; v != "" {
				return v
			}
			if v := streamTags[k]; v != "" {
				return v
			}
		}
		return ""
	}

	ext := strings.ToLower(filepath.Ext(path))
	format := strings.TrimPrefix(ext, ".")
	if format == "aif" {
		format = "aiff"
	} else if format == "oga" {
		format = "ogg"
	}
	durationSec := atofSafe(string(parsed.Format.Duration))
	if durationSec <= 0 {
		durationSec = atofSafe(string(as.Duration))
	}
	bitrate := atoiSafe(string(parsed.Format.BitRate))
	if bitrate == 0 {
		bitrate = atoiSafe(string(as.BitRate))
	}
	bitDepth := int(as.BitsPerRaw)
	if bitDepth == 0 {
		bitDepth = int(as.BitsPerSample)
	}
	base := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))

	title := pickTag("title")
	if title == "" {
		title = base
	}
	rawArtist := pickTag("artist", "album_artist", "albumartist")
	artists := SplitArtists(rawArtist)
	if len(artists) == 0 {
		artists = []string{"未知歌手"}
	}
	albumArtist := pickTag("album_artist", "albumartist")
	if albumArtist == "" {
		albumArtist = artists[0]
	}
	albumTitle := pickTag("album")
	if albumTitle == "" {
		parent := filepath.Dir(path)
		if filepath.Clean(parent) != filepath.Clean(root) {
			albumTitle = filepath.Base(parent)
			// Handle common disc subdirectories such as "CD1" / "Disc 1".
			lower := strings.ToLower(albumTitle)
			if strings.HasPrefix(lower, "cd") || strings.HasPrefix(lower, "disc") || strings.HasPrefix(lower, "disk") {
				gp := filepath.Dir(parent)
				if filepath.Clean(gp) != filepath.Clean(root) {
					albumTitle = filepath.Base(gp)
				}
			}
		} else {
			albumTitle = "未知专辑"
		}
	}
	trackNo := parseLeadingInt(pickTag("track", "tracknumber"))
	if trackNo == 0 {
		if m := leadingTrackRe.FindStringSubmatch(base); len(m) == 2 {
			trackNo, _ = strconv.Atoi(m[1])
		}
	}
	discNo := parseLeadingInt(pickTag("disc", "discnumber"))
	if discNo == 0 {
		discNo = 1
	}
	year := parseYear(pickTag("date", "year", "originaldate"))

	embedded := false
	for _, s := range parsed.Streams {
		if s.CodecType == "video" && s.Disposition["attached_pic"] != 0 {
			embedded = true
			break
		}
	}
	coverPath := ""
	if !embedded {
		coverPath = findSidecarCover(path)
	}
	lyrics := pickEmbeddedLyrics(tags, streamTags)
	if side := findSidecarLyrics(path); side != "" {
		lyrics = side
	}
	if !utf8.ValidString(lyrics) {
		lyrics = strings.ToValidUTF8(lyrics, "")
	}
	if len(lyrics) > 512*1024 {
		lyrics = lyrics[:512*1024]
	}

	// Prefer format-level artist for display, but keep album artist distinct when tag present.
	displayArtists := artists
	if rawArtist == "" && albumArtist != "" {
		displayArtists = []string{albumArtist}
	}
	out = store.ScannedTrack{
		FilePath:      path,
		FileSize:      st.Size(),
		FileMtime:     st.ModTime().UnixMilli(),
		Format:        format,
		Codec:         as.CodecName,
		SampleRate:    atoiSafe(string(as.SampleRate)),
		BitDepth:      bitDepth,
		Bitrate:       bitrate,
		Channels:      int(as.Channels),
		DurationMS:    int64(durationSec*1000 + 0.5),
		Title:         strings.TrimSpace(title),
		Artists:       displayArtists,
		AlbumTitle:    strings.TrimSpace(albumTitle),
		AlbumArtist:   strings.TrimSpace(albumArtist),
		DiscNo:        discNo,
		TrackNo:       trackNo,
		Year:          year,
		Genre:         pickTag("genre"),
		Lyrics:        lyrics,
		CoverPath:     coverPath,
		EmbeddedCover: embedded,
		ProbeVersion:  probeVersion,
	}
	if out.Title == "" {
		out.Title = base
	}
	return out, nil
}
