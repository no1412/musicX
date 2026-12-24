package com.musicx.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LrcParserTest {
    @Test
    fun parsesTimedLinesSortsAndFindsCurrentLine() {
        val raw = """
            [ti:Test Song]
            [ar:Artist]
            [00:12.50]第二句
            [00:01.05]第一句
            [00:20.123]第三句
        """.trimIndent()
        val lines = LrcParser.parse(raw)
        assertEquals(3, lines.size)
        assertEquals(1050L, lines[0].timeMs)
        assertEquals("第一句", lines[0].text)
        assertEquals(12500L, lines[1].timeMs)
        assertEquals(20123L, lines[2].timeMs)

        assertEquals(-1, LrcParser.currentIndex(lines, 500))
        assertEquals(0, LrcParser.currentIndex(lines, 1050))
        assertEquals(0, LrcParser.currentIndex(lines, 12_000))
        assertEquals(1, LrcParser.currentIndex(lines, 12_500))
        assertEquals(2, LrcParser.currentIndex(lines, 60_000))
    }

    @Test
    fun supportsMultipleTagsOnOneLineAndOffset() {
        val lines = LrcParser.parse("[offset:500]\n[00:01.00][00:05.00]重复歌词")
        assertEquals(2, lines.size)
        assertEquals(500L, lines[0].timeMs)
        assertEquals(4500L, lines[1].timeMs)
        assertEquals("重复歌词", lines[0].text)
    }

    @Test
    fun plainTextLyricsReturnNoTimedLines() {
        assertTrue(LrcParser.parse("这是一段没有时间标签的歌词\n第二行").isEmpty())
        assertTrue(LrcParser.parse("").isEmpty())
    }
}
