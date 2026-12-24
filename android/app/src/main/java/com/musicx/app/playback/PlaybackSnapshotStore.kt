package com.musicx.app.playback

import android.content.Context
import com.musicx.app.core.model.Track
import com.musicx.app.core.network.AppJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.io.File
import java.security.MessageDigest

@Serializable
data class PlaybackSnapshot(
    val queue: List<Track> = emptyList(),
    val originalQueue: List<Track> = emptyList(),
    val index: Int = -1,
    val shuffle: Boolean = false,
    val repeat: String = "off",
    val bitrateKbps: Int = 0,
    val positionMs: Long = 0,
    val mode: String = "native",
    val transcodeStartMs: Long = 0,
    val lazySeed: Long = 0,
    val lazyTotal: Int = 0,
    val lazyLastPage: Int = 0,
    val currentTrack: Track? = null,
)

class PlaybackSnapshotStore(context: Context) {
    private val dir = File(context.applicationContext.filesDir, "playback")

    private fun fileFor(server: String, userId: String): File {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$server|$userId".toByteArray())
            .joinToString("") { "%02x".format(it) }
            .take(24)
        if (!dir.exists()) dir.mkdirs()
        return File(dir, "snapshot_$digest.json")
    }

    fun load(server: String, userId: String): PlaybackSnapshot? {
        return runCatching {
            val file = fileFor(server, userId)
            if (!file.exists()) return null
            AppJson.decodeFromString<PlaybackSnapshot>(file.readText())
        }.getOrNull()
    }

    fun save(server: String, userId: String, snapshot: PlaybackSnapshot) {
        runCatching {
            val file = fileFor(server, userId)
            val tmp = File(file.parentFile, file.name + ".tmp")
            tmp.writeText(AppJson.encodeToString(snapshot))
            if (file.exists()) file.delete()
            tmp.renameTo(file)
        }
    }

    fun clear(server: String, userId: String) {
        runCatching { fileFor(server, userId).delete() }
    }
}
