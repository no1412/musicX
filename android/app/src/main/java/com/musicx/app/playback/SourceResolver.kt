package com.musicx.app.playback

enum class SourceMode { Native, Transcode }

object SourceResolver {
    private val nativeFormats = setOf(
        "mp3", "flac", "m4a", "mp4", "aac", "ogg", "oga", "opus", "wav", "webm",
    )

    fun normalizeFormat(format: String): String =
        format.trim().lowercase().trimStart('.')

    fun canPlayNative(format: String): Boolean = normalizeFormat(format) in nativeFormats

    fun modeFor(format: String): SourceMode =
        if (canPlayNative(format)) SourceMode.Native else SourceMode.Transcode

    fun timeToSeconds(ms: Long): String {
        val sec = ms.coerceAtLeast(0) / 1000.0
        return String.format(java.util.Locale.US, "%.3f", sec)
    }
}
