package media

import (
	"context"
	"errors"
	"fmt"
	"hash/fnv"
	"html"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"golang.org/x/sync/singleflight"

	"musicx/internal/store"
)

var ErrNoCover = errors.New("no cover")

// Covers extracts embedded artwork or resizes sidecar images to cached JPEG files.
type Covers struct {
	ffmpegPath string
	dir        string
	sf         singleflight.Group
}

func NewCovers(ffmpegPath, dataDir string) *Covers {
	return &Covers{ffmpegPath: ffmpegPath, dir: filepath.Join(dataDir, "covers")}
}

func NormalizeCoverSize(size int) int {
	switch {
	case size <= 0:
		return 300
	case size <= 150:
		return 100
	case size <= 400:
		return 300
	case size <= 800:
		return 600
	default:
		return 600
	}
}

// Get returns the path to a cached JPEG cover. track must have a cover source.
func (c *Covers) Get(ctx context.Context, t *store.Track, size int) (string, error) {
	size = NormalizeCoverSize(size)
	if !t.Embedded && strings.TrimSpace(t.CoverPath) == "" {
		return "", ErrNoCover
	}
	if err := os.MkdirAll(c.dir, 0o755); err != nil {
		return "", err
	}
	final := filepath.Join(c.dir, fmt.Sprintf("%s_%d_%d.jpg", t.ID, t.FileMtime, size))
	if st, err := os.Stat(final); err == nil && st.Size() > 0 {
		return final, nil
	}
	v, err, _ := c.sf.Do(final, func() (any, error) {
		if st, err := os.Stat(final); err == nil && st.Size() > 0 {
			return final, nil
		}
		input := t.CoverPath
		if t.Embedded {
			input = t.FilePath
		}
		if _, err := os.Stat(input); err != nil {
			return "", ErrNoCover
		}
		tmp := final + ".tmp.jpg"
		_ = os.Remove(tmp)
		cctx, cancel := context.WithTimeout(ctx, 25*time.Second)
		defer cancel()
		vf := fmt.Sprintf("scale='min(%d,iw)':-2", size)
		cmd := exec.CommandContext(cctx, c.ffmpegPath,
			"-hide_banner", "-loglevel", "error", "-nostdin", "-y",
			"-i", input, "-map", "0:v:0", "-frames:v", "1", "-vf", vf,
			"-c:v", "mjpeg", "-q:v", "4", "-f", "image2", tmp)
		if out, err := cmd.CombinedOutput(); err != nil {
			_ = os.Remove(tmp)
			msg := strings.TrimSpace(string(out))
			if len(msg) > 200 {
				msg = msg[:200]
			}
			return "", fmt.Errorf("cover extract failed: %s", msg)
		}
		if st, err := os.Stat(tmp); err != nil || st.Size() == 0 {
			_ = os.Remove(tmp)
			return "", ErrNoCover
		}
		if err := os.Rename(tmp, final); err != nil {
			// Windows can fail renaming over an existing file.
			_ = os.Remove(final)
			if err2 := os.Rename(tmp, final); err2 != nil {
				_ = os.Remove(tmp)
				return "", err2
			}
		}
		return final, nil
	})
	if err != nil {
		return "", err
	}
	return v.(string), nil
}

var placeholderPalettes = [][3]string{
	{"#16352f", "#2f7d68", "#b8f2dd"},
	{"#2b2145", "#6247aa", "#e7d6ff"},
	{"#3b2318", "#a4572c", "#ffd7ad"},
	{"#122a44", "#2e6fa8", "#c7e6ff"},
	{"#3a1f2b", "#9a3d5c", "#ffd0dd"},
	{"#2c3316", "#7a8f35", "#eff7c7"},
	{"#1c2f3a", "#3f7c88", "#d2f4f7"},
	{"#34261a", "#8a6933", "#f7e3b5"},
}

// PlaceholderSVG renders a deterministic gradient cover with initials.
func PlaceholderSVG(label string, size int) []byte {
	size = NormalizeCoverSize(size)
	label = strings.TrimSpace(label)
	if label == "" {
		label = "MusicX"
	}
	h := fnv.New32a()
	_, _ = h.Write([]byte(label))
	pal := placeholderPalettes[int(h.Sum32())%len(placeholderPalettes)]
	runes := []rune(label)
	initials := string(runes[0])
	if len(runes) > 1 {
		initials += string(runes[1])
	}
	initials = strings.ToUpper(initials)
	fontSize := int(float64(size) * 0.30)
	if len([]rune(initials)) == 1 {
		fontSize = int(float64(size) * 0.38)
	}
	svg := fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="%s"/><stop offset="0.58" stop-color="%s"/><stop offset="1" stop-color="%s"/>
</linearGradient>
<radialGradient id="r" cx="0.85" cy="0.12" r="0.75">
<stop offset="0" stop-color="#ffffff" stop-opacity="0.22"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="%d" height="%d" fill="url(#g)"/>
<rect width="%d" height="%d" fill="url(#r)"/>
<circle cx="%d" cy="%d" r="%d" fill="%s" fill-opacity="0.16"/>
<circle cx="%d" cy="%d" r="%d" fill="none" stroke="%s" stroke-opacity="0.28" stroke-width="%d"/>
<text x="50%%" y="54%%" text-anchor="middle" dominant-baseline="middle" font-family="'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-weight="700" font-size="%d" fill="%s" letter-spacing="2">%s</text>
</svg>`, size, size, size, size, pal[0], pal[1], pal[2], size, size, size, size,
		int(float64(size)*0.82), int(float64(size)*0.16), int(float64(size)*0.24), pal[2],
		int(float64(size)*0.94), int(float64(size)*0.92), int(float64(size)*0.36), pal[2], max(1, size/90),
		fontSize, pal[2], html.EscapeString(initials))
	return []byte(svg)
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// ParseBitrateParam maps a supported bitrate parameter to a validated kbps value.
// "original" or "0" returns 0, meaning the source track's bitrate should be used.
// Absent or garbled values keep the historical 192 kbps default; numeric values are
// clamped to the supported range.
func ParseBitrateParam(raw string) int {
	raw = strings.TrimSpace(strings.ToLower(raw))
	if raw == "original" || raw == "0" {
		return 0
	}
	n, err := strconv.Atoi(raw)
	if err != nil {
		return 192
	}
	if n <= 0 {
		return 0
	}
	switch n {
	case 128, 192, 256, 320:
		return n
	default:
		if n >= 320 {
			return 320
		}
		if n <= 128 {
			return 128
		}
		return 192
	}
}
