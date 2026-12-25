package com.musicx.app.ui

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

fun formatDuration(ms: Long): String {
    if (ms <= 0) return "0:00"
    val totalSec = ms / 1000
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, s)
    else String.format(Locale.US, "%d:%02d", m, s)
}

fun formatDateTime(ms: Long): String {
    if (ms <= 0) return ""
    return SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault()).format(Date(ms))
}

fun formatCount(n: Int): String = when {
    n >= 10000 -> String.format(Locale.US, "%.1f万", n / 10000.0)
    else -> n.toString()
}

fun formatBitrate(kbps: Int): String = if (kbps > 0) "${kbps}kbps" else ""
