package com.musicx.app.ui

data class LrcLine(val timeMs: Long, val text: String)

/**
 * Parses LRC lyrics into time-sorted lines. Falls back to an empty list for plain
 * (non-timestamped) lyrics so the UI can display them as scrollable text.
 */
object LrcParser {
    private val timeTag = Regex("\\[(\\d{1,3}):(\\d{1,2})(?:[.:](\\d{1,3}))?]")
    private val offsetTag = Regex("\\[offset:\\s*([+-]?\\d+)\\s*]", RegexOption.IGNORE_CASE)

    fun parse(raw: String): List<LrcLine> {
        if (raw.isBlank()) return emptyList()
        val offsetMs = offsetTag.find(raw)?.groupValues?.getOrNull(1)?.toLongOrNull() ?: 0L
        val out = mutableListOf<LrcLine>()
        for (line in raw.lineSequence()) {
            val matches = timeTag.findAll(line).toList()
            if (matches.isEmpty()) continue
            val text = timeTag.replace(line, "").trim()
            for (m in matches) {
                val minutes = m.groupValues[1].toLongOrNull() ?: continue
                val seconds = m.groupValues[2].toLongOrNull() ?: continue
                val fracRaw = m.groupValues[3]
                val millis = when (fracRaw.length) {
                    0 -> 0L
                    1 -> (fracRaw.toLongOrNull() ?: 0L) * 100L
                    2 -> (fracRaw.toLongOrNull() ?: 0L) * 10L
                    else -> fracRaw.take(3).toLongOrNull() ?: 0L
                }
                val time = ((minutes * 60L + seconds) * 1000L + millis - offsetMs).coerceAtLeast(0L)
                out.add(LrcLine(timeMs = time, text = text))
            }
        }
        return out.sortedBy { it.timeMs }
    }

    /** Index of the last line whose timestamp is <= positionMs, or -1 before the first line. */
    fun currentIndex(lines: List<LrcLine>, positionMs: Long): Int {
        var lo = 0
        var hi = lines.lastIndex
        var answer = -1
        while (lo <= hi) {
            val mid = (lo + hi) ushr 1
            if (lines[mid].timeMs <= positionMs) {
                answer = mid
                lo = mid + 1
            } else {
                hi = mid - 1
            }
        }
        return answer
    }
}
