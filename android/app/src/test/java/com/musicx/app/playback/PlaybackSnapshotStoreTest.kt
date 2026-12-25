package com.musicx.app.playback

import com.musicx.app.core.model.Track
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PlaybackSnapshotStoreTest {
    private fun track(id: String) = Track(
        id = id,
        title = "Title $id",
        artistDisplay = "Artist",
        durationMs = 180_000,
        format = "flac",
        hasCover = true,
    )

    @Test
    fun savesLoadsIsolatesByServerAndAccountAndClearsOnlyTarget() {
        val store = PlaybackSnapshotStore(RuntimeEnvironment.getApplication())
        val marker = System.nanoTime().toString()
        val serverA = "http://server-a-$marker:8008"
        val serverB = "http://server-b-$marker:8008"
        val userA = "user-a-$marker"
        val userB = "user-b-$marker"
        val snapA = PlaybackSnapshot(
            queue = listOf(track("a")),
            originalQueue = listOf(track("a")),
            index = 0,
            positionMs = 12_000,
            mode = "native",
            currentTrack = track("a"),
        )
        val snapB = PlaybackSnapshot(
            queue = listOf(track("b")),
            originalQueue = listOf(track("b")),
            index = 0,
            positionMs = 34_000,
            mode = "transcode",
            transcodeStartMs = 34_000,
            currentTrack = track("b"),
        )
        val snapC = PlaybackSnapshot(
            queue = listOf(track("c")),
            index = 0,
            positionMs = 56_000,
            currentTrack = track("c"),
        )
        try {
            assertNull(store.load(serverA, userA))
            store.save(serverA, userA, snapA)
            store.save(serverB, userA, snapB)
            store.save(serverA, userB, snapC)

            assertEquals(snapA, store.load(serverA, userA))
            assertEquals(snapB, store.load(serverB, userA))
            assertEquals(snapC, store.load(serverA, userB))
            assertNotEquals(store.load(serverA, userA), store.load(serverB, userA))

            store.clear(serverA, userA)
            assertNull(store.load(serverA, userA))
            assertEquals(snapB, store.load(serverB, userA))
            assertEquals(snapC, store.load(serverA, userB))
        } finally {
            store.clear(serverA, userA)
            store.clear(serverB, userA)
            store.clear(serverA, userB)
        }
    }

    @Test
    fun savingAgainReplacesPreviousSnapshot() {
        val store = PlaybackSnapshotStore(RuntimeEnvironment.getApplication())
        val marker = System.nanoTime().toString()
        val server = "http://server-$marker:8008"
        val user = "user-$marker"
        val first = PlaybackSnapshot(queue = listOf(track("first")), index = 0)
        val second = PlaybackSnapshot(queue = listOf(track("second")), index = 0, positionMs = 90_000)
        try {
            store.save(server, user, first)
            store.save(server, user, second)
            assertEquals(second, store.load(server, user))
        } finally {
            store.clear(server, user)
        }
    }
}
