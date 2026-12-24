package media

import (
	"bytes"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/encoding"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/encoding/traditionalchinese"
)

// Tag values from ffprobe are UTF-8 JSON strings, but legacy ID3v1/ID3v2 tags
// often store GBK/GB18030 or Big5 bytes while declaring ISO-8859-1. FFmpeg then
// maps each raw byte to the matching Unicode code point (U+0000..U+00FF), which
// surfaces as mojibake such as "¹¬Æé¿¥" for "宫崎骏". Some files also contain
// UTF-8 bytes that were misread as Latin-1 ("CafÃ©"). fixTagEncoding reverses
// those transforms when the result looks like real text.

func latin1Bytes(s string) ([]byte, bool) {
	buf := make([]byte, 0, len(s))
	for _, r := range s {
		if r > 0xFF {
			return nil, false
		}
		buf = append(buf, byte(r))
	}
	return buf, true
}

func hasHighByteRun(b []byte) bool {
	run := 0
	for _, c := range b {
		if c >= 0x80 {
			run++
			if run >= 2 {
				return true
			}
		} else {
			run = 0
		}
	}
	return false
}

func isCJKTextRune(r rune) bool {
	return unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul)
}

// validRepairedText rejects control characters, replacement characters and other
// non-printable output. Legacy CJK decodes must also contain at least one CJK rune.
func validRepairedText(s string, requireCJK bool) bool {
	if s == "" {
		return false
	}
	cjk := 0
	for _, r := range s {
		if r == utf8.RuneError || r == 0 {
			return false
		}
		if r < 0x20 && r != '\n' && r != '\r' && r != '\t' {
			return false
		}
		if r >= 0x7F && r < 0xA0 {
			return false
		}
		if !unicode.IsPrint(r) && !unicode.IsSpace(r) {
			return false
		}
		if isCJKTextRune(r) {
			cjk++
		}
	}
	return !requireCJK || cjk > 0
}

func decodeLegacyTag(raw []byte, enc encoding.Encoding) (string, bool) {
	decoded, err := enc.NewDecoder().Bytes(raw)
	if err != nil || len(decoded) == 0 {
		return "", false
	}
	text := strings.TrimSpace(string(decoded))
	if !utf8.ValidString(text) || !validRepairedText(text, true) {
		return "", false
	}
	return text, true
}

func utf8RepairText(original string, raw []byte) (string, bool) {
	if !utf8.Valid(raw) {
		return "", false
	}
	text := strings.TrimSpace(string(raw))
	if !validRepairedText(text, false) || strings.IndexFunc(text, func(r rune) bool { return r > 0x7F }) < 0 {
		return "", false
	}
	// Transformed CJK/kana is unambiguous; for Latin accents/emoji require the
	// classic UTF-8-as-Latin-1 markers so short GBK tags are not misdetected.
	if strings.IndexFunc(text, isCJKTextRune) >= 0 || strings.ContainsAny(original, "ÃÂâð") {
		return text, true
	}
	return "", false
}

// repairUTF8Runs finds short runs of U+0080..U+00FF characters inside an
// otherwise valid Unicode string whose bytes form valid UTF-8, and decodes
// them. This fixes mixed lyrics such as "colÃ¨res" -> "colères"
// while leaving genuine Latin-1 text and NBSP spacing untouched.
func repairUTF8Runs(s string) string {
	if s == "" {
		return s
	}
	runes := []rune(s)
	var b strings.Builder
	b.Grow(len(s))
	changed := false
	for i := 0; i < len(runes); {
		r := runes[i]
		if r < 0x80 || r > 0xFF {
			b.WriteRune(r)
			i++
			continue
		}
		j := i
		for j < len(runes) && runes[j] >= 0x80 && runes[j] <= 0xFF {
			j++
		}
		raw := make([]byte, j-i)
		for k := i; k < j; k++ {
			raw[k-i] = byte(runes[k])
		}
		for k := 0; k < len(raw); {
			dr, size := utf8.DecodeRune(raw[k:])
			if dr != utf8.RuneError && size > 1 && (unicode.IsPrint(dr) || dr == ' ') {
				b.WriteRune(dr)
				changed = true
				k += size
				continue
			}
			b.WriteRune(runes[i+k])
			k++
		}
		i = j
	}
	if !changed {
		return s
	}
	return b.String()
}

// decodeLegacyBytes decodes whole-file legacy Chinese text (for example a
// GBK-encoded .lrc sidecar). Modern UTF-8 files are handled by the caller.
func decodeLegacyBytes(raw []byte) (string, bool) {
	raw = bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})
	// A single-byte Latin-1-looking file is ambiguous, so only decode when
	// there is at least one run of high bytes; valid UTF-8 was checked already.
	if !hasHighByteRun(raw) {
		return "", false
	}
	for _, enc := range []encoding.Encoding{simplifiedchinese.GB18030, traditionalchinese.Big5} {
		if text, ok := decodeLegacyTag(raw, enc); ok {
			return text, true
		}
	}
	return "", false
}

func fixTagEncoding(s string) string {
	if s == "" {
		return s
	}
	if raw, ok := latin1Bytes(s); ok && hasHighByteRun(raw) {
		// UTF-8 bytes misdecoded as Latin-1: "CafÃ©" -> "Café".
		if text, ok := utf8RepairText(s, raw); ok {
			return text
		}
		// GBK/GB18030 is the most common encoding for legacy Chinese tags (and also
		// covers Japanese kana stored via GBK). Big5 is a fallback for traditional tags.
		for _, enc := range []encoding.Encoding{simplifiedchinese.GB18030, traditionalchinese.Big5} {
			if text, ok := decodeLegacyTag(raw, enc); ok {
				return text
			}
		}
	}
	// Mixed strings (for example a Chinese lyric line followed by a French line
	// whose UTF-8 was misread as Latin-1) cannot be decoded as a whole.
	return repairUTF8Runs(s)
}
