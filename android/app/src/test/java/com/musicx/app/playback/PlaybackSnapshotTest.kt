package com.musicx.app.playback

import com.musicx.app.core.model.Track
import com.musicx.app.core.network.AppJson
import kotlinx.serialization.encodeToString
import org.junit.Assert.assertEquals
import org.junit.Test

class PlaybackSnapshotTest {
    @Test
    fun snapshotRoundTripKeepsQueueAndTimeline() {
        val track = Track(
            id = "t1",
            title = "晴天",
            artistDisplay = "周杰伦",
            albumTitle = "叶惠美",
            durationMs = 269_000,
            format = "flac",
            hasCover = true,
            isFavorite = true,
        )
        val snapshot = PlaybackSnapshot(
            queue = listOf(track),
            originalQueue = listOf(track),
            index = 0,
            shuffle = true,
            repeat = "all",
            bitrateKbps = 192,
            positionMs = 42_000,
            mode = "transcode",
            transcodeStartMs = 42_000,
            lazySeed = 123,
            lazyTotal = 100,
            lazyLastPage = 2,
            currentTrack = track,
        )
        val encoded = AppJson.encodeToString(snapshot)
        val decoded = AppJson.decodeFromString<PlaybackSnapshot>(encoded)
        assertEquals(snapshot, decoded)
        assertEquals(true, decoded.queue.first().hasCover)
        assertEquals("transcode", decoded.mode)
    }

    @Test
    fun apiModelsUseSnakeCaseWireNames() {
        val track = com.musicx.app.core.model.Track(
            id = "t1",
            artistDisplay = "A",
            durationMs = 1000,
            albumId = "a1",
        )
        val json = AppJson.encodeToString(track)
        assertEquals(true, json.contains("\"artist_display\":\"A\""))
        assertEquals(true, json.contains("\"duration_ms\":1000"))
        assertEquals(true, json.contains("\"album_id\":\"a1\""))
    }
}
