package com.musicx.app.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SourceResolverTest {
    @Test
    fun nativeFormatsAreCaseInsensitiveAndAllowLeadingDot() {
        assertTrue(SourceResolver.canPlayNative("MP3"))
        assertTrue(SourceResolver.canPlayNative(".flac"))
        assertTrue(SourceResolver.canPlayNative(" m4a "))
        assertEquals(SourceMode.Native, SourceResolver.modeFor("WAV"))
    }

    @Test
    fun unsupportedFormatsUseTranscode() {
        assertFalse(SourceResolver.canPlayNative("ape"))
        assertFalse(SourceResolver.canPlayNative("dsf"))
        assertFalse(SourceResolver.canPlayNative("wma"))
        assertEquals(SourceMode.Transcode, SourceResolver.modeFor("APE"))
        assertEquals(SourceMode.Transcode, SourceResolver.modeFor(""))
    }

    @Test
    fun transcodeStartSecondsFormatting() {
        assertEquals("0.000", SourceResolver.timeToSeconds(0))
        assertEquals("12.345", SourceResolver.timeToSeconds(12345))
        assertEquals("0.000", SourceResolver.timeToSeconds(-5))
    }
}
