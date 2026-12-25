package com.musicx.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class FormatTest {
    @Test
    fun durationFormatting() {
        assertEquals("0:00", formatDuration(0))
        assertEquals("0:05", formatDuration(5_000))
        assertEquals("3:21", formatDuration(201_000))
        assertEquals("1:01:01", formatDuration(3_661_000))
    }

    @Test
    fun bitrateFormatting() {
        assertEquals("", formatBitrate(0))
        assertEquals("320kbps", formatBitrate(320))
    }
}
