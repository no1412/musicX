package com.musicx.app.playback

import com.musicx.app.core.AppPrefs
import com.musicx.app.core.model.Track
import com.musicx.app.core.network.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PlaybackManagerRestoreTest {
    @Test
    fun restoresSavedQueuePausedWithLogicalPosition() {
        val context = RuntimeEnvironment.getApplication()
        val prefs = AppPrefs(context)
        val api = ApiClient(context)
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        val store = PlaybackSnapshotStore(context)
        val track = Track(id = "restore-track", title = "Test", format = "ape", durationMs = 200_000)
        store.save(
            "http://192.168.1.12:8008",
            "user-a",
            PlaybackSnapshot(
                queue = listOf(track),
                originalQueue = listOf(track),
                index = 0,
                shuffle = true,
                repeat = "all",
                positionMs = 42_000,
                mode = "transcode",
                currentTrack = track,
            ),
        )
        val manager = PlaybackManager(context, api, prefs, scope)
        manager.attach("http://192.168.1.12:8008", "user-a")
        val state = manager.state.value
        assertEquals("restore-track", state.current?.id)
        assertEquals(SourceMode.Transcode, state.mode)
        assertFalse(state.isPlaying)
        assertEquals(42_000, state.positionMs)
        assertTrue(state.shuffle)
        assertEquals(RepeatMode.All, state.repeat)

        // Clearing the queue stops the track and leaves no active queue.
        manager.clearQueue()
        assertNull(manager.state.value.current)
        assertTrue(manager.state.value.queue.isEmpty())
        assertFalse(manager.state.value.isPlaying)

        // Position at the very end should restart from the beginning rather than resume at EOF.
        store.save(
            "http://192.168.1.12:8008",
            "user-b",
            PlaybackSnapshot(
                queue = listOf(track),
                originalQueue = listOf(track),
                index = 0,
                positionMs = 198_000,
                mode = "native",
                currentTrack = track,
            ),
        )
        manager.attach("http://192.168.1.12:8008", "user-b")
        assertEquals(0, manager.state.value.positionMs)
        manager.detach(save = false)
    }

    @Test
    fun resumePositionRules() {
        val context = RuntimeEnvironment.getApplication()
        val manager = PlaybackManager(
            context,
            ApiClient(context),
            AppPrefs(context),
            CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
        )
        assertEquals(0, manager.resumePositionMs(2_000, 200_000))
        assertEquals(42_000, manager.resumePositionMs(42_000, 200_000))
        assertEquals(0, manager.resumePositionMs(195_000, 200_000))
        manager.detach(save = false)
    }

    @Test
    fun sleepTimerCanBeSetAndCancelled() {
        val context = RuntimeEnvironment.getApplication()
        val manager = PlaybackManager(
            context,
            ApiClient(context),
            AppPrefs(context),
            CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
        )
        manager.setSleepTimer(30)
        assertTrue(manager.state.value.sleepTimerRemainingMs in (29 * 60_000L)..(30 * 60_000L))
        manager.setSleepTimer(0)
        assertEquals(0L, manager.state.value.sleepTimerRemainingMs)
        manager.detach(save = false)
    }
}
