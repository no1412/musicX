package media

import (
	"testing"

	"golang.org/x/text/encoding/simplifiedchinese"
)

func asLatin1(s string) string {
	out := make([]rune, 0, len(s))
	for i := 0; i < len(s); i++ {
		out = append(out, rune(s[i]))
	}
	return string(out)
}

func TestFixTagEncoding(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{"gbk artist", "¹¬Æé¿¥", "宫崎骏"},
		{"gbk album mixed ascii", "Tomohisa.Okudo¹¬Æé¿¥¶¯»\u00ad¸ÖÇÙºÏ¼¯", "Tomohisa.Okudo宫崎骏动画钢琴合集"},
		{"gbk title with japanese kana", "Carrying you(¾ý¤ò¤Î¤»¤Æ)", "Carrying you(君をのせて)"},
		{"gbk title mixed ascii", "·ÖÊÖ¿ìÀÖ(¶À³ª°æ)", "分手快乐(独唱版)"},
		{"gbk control byte", "The time of cherries(¤µ¤¯¤é¤ó¤Ü¤Î\u008cg¤ëÇê)", "The time of cherries(さくらんぼの実る顷)"},
		{"gbk artist", "³ÂÃÀ", "陈美"},
		{"utf8 misread as latin1", "CafÃ©", "Café"},
		{"utf8 chinese misread as latin1", asLatin1("中文"), "中文"},
		{"already chinese", "周杰伦", "周杰伦"},
		{"already utf8 accented", "Café", "Café"},
		{"western latin1 name untouched", "Björk", "Björk"},
		{"ascii untouched", "Always with me", "Always with me"},
		{"mixed chinese and utf8-misread latin1", "作词 : Yael Naim\nCombien de colÃ¨res\nJ'ai gardÃ© spÃ©cialement", "作词 : Yael Naim\nCombien de colères\nJ'ai gardé spécialement"},
		{"nbsp spacing preserved", "[00:22.39]你的爱\u00a0\u00a0告诉我", "[00:22.39]你的爱\u00a0\u00a0告诉我"},
		{"empty", "", ""},
	}
	for _, tc := range cases {
		if got := fixTagEncoding(tc.in); got != tc.want {
			t.Errorf("%s: fixTagEncoding(%q) = %q, want %q", tc.name, tc.in, got, tc.want)
		}
	}
}

func TestPickEmbeddedLyricsRepairsEncoding(t *testing.T) {
	if got := pickEmbeddedLyrics(map[string]string{"lyrics-XXX": asLatin1("我们坐在高高的谷堆旁边")}); got != "我们坐在高高的谷堆旁边" {
		t.Fatalf("embedded lyrics mojibake not repaired: %q", got)
	}
	mixed := "作词 : Yael Naim\nCombien de colÃ¨res"
	if got := pickEmbeddedLyrics(map[string]string{"lyrics-XXX": mixed}); got != "作词 : Yael Naim\nCombien de colères" {
		t.Fatalf("mixed embedded lyrics not repaired: %q", got)
	}
}

func TestDecodeLegacyBytes(t *testing.T) {
	gbk := []rune("我们坐在高高的谷堆旁边")
	raw, err := simplifiedchinese.GBK.NewEncoder().Bytes([]byte(string(gbk)))
	if err != nil {
		t.Fatal(err)
	}
	got, ok := decodeLegacyBytes(append([]byte{0xEF, 0xBB, 0xBF}, raw...))
	if !ok || got != string(gbk) {
		t.Fatalf("decodeLegacyBytes(GBK) = %q, %v", got, ok)
	}
	if _, ok := decodeLegacyBytes([]byte("plain utf8 lyrics")); ok {
		t.Fatal("plain ASCII should not decode as legacy Chinese")
	}
}

func TestLowerTagsRepairsValues(t *testing.T) {
	got := lowerTags(map[string]string{
		"TITLE":  "Always with me",
		"ARTIST": "¹¬Æé¿¥",
		"ALBUM":  "Tomohisa.Okudo¹¬Æé¿¥¶¯»\u00ad¸ÖÇÙºÏ¼¯",
		"GENRE":  "(12)",
		"EMPTY":  "   ",
	})
	if got["artist"] != "宫崎骏" || got["album"] != "Tomohisa.Okudo宫崎骏动画钢琴合集" {
		t.Fatalf("lowerTags did not repair legacy encoding: %#v", got)
	}
	if got["title"] != "Always with me" || got["genre"] != "(12)" {
		t.Fatalf("lowerTags changed ascii tags: %#v", got)
	}
	if _, ok := got["empty"]; ok {
		t.Fatalf("blank tag should be dropped: %#v", got)
	}
}
