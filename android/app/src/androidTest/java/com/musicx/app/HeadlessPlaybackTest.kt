package com.musicx.app

import android.app.Instrumentation
import android.os.ParcelFileDescriptor
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import com.musicx.app.playback.SourceMode
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Optional on-device playback integration test that avoids launching an Activity
 * (useful on ROMs that block instrumentation-started activities).
 * Requires: -e mxServer <url> -e mxUser <temp user> -e mxPass <password>
 */
@RunWith(AndroidJUnit4::class)
class HeadlessPlaybackTest {
    private fun arg(key: String): String? = InstrumentationRegistry.getArguments().getString(key)

    private fun waitUntil(timeoutMs: Long, condition: () -> Boolean): Boolean {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            if (condition()) return true
            Thread.sleep(150)
        }
        return condition()
    }

    private fun shell(instrumentation: Instrumentation, command: String): String {
        val pfd = instrumentation.uiAutomation.executeShellCommand(command)
        return ParcelFileDescriptor.AutoCloseInputStream(pfd).bufferedReader().use { it.readText() }
    }

    @Test
    fun loginAndPlayNativeAndTranscodedTracksWithSeek() {
        val server = arg("mxServer")
        val user = arg("mxUser")
        val pass = arg("mxPass")
        assumeTrue("instrumentation args mxServer/mxUser/mxPass not provided", !server.isNullOrBlank() && !user.isNullOrBlank() && !pass.isNullOrBlank())

        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext as MusicXApp
        val container = app.container
        val session = container.session
        val playback = container.playback
        fun onMain(block: () -> Unit) = instrumentation.runOnMainSync(block)

        // Single-page auth: connect + login + persisted cookie session.
        session.loginWithServer(server!!, user!!, pass!!)
        assertTrue("login failed: ${session.state.value.error}", waitUntil(30_000) { session.state.value.user != null })
        assertTrue("auth status missing", session.state.value.authStatus != null)
        val me = session.state.value
        assertNotNull(me.user)
        assertTrue(me.libraries.isNotEmpty())

        val home = runBlocking { container.api.home() }
        assertTrue(home.stats.tracks > 0)

        onMain { playback.attach(server, me.user!!.id) }

        // --- native stream (m4a/mp3) ---
        val nativeResults = runBlocking { container.api.search("10PM", limit = 20) }.tracks
        val nativeTrack = nativeResults.firstOrNull { it.title == "10PM" }
        assertNotNull("native sample track not found", nativeTrack)
        val native = nativeTrack!!
        onMain { playback.playTracks(listOf(native), 0) }
        assertTrue(
            "native playback did not start: ${playback.state.value}",
            waitUntil(35_000) {
                val s = playback.state.value
                s.current?.id == native.id && s.isPlaying && s.positionMs > 1500
            },
        )
        assertEquals(SourceMode.Native, playback.state.value.mode)
        val posNative = playback.state.value.positionMs
        assertTrue(posNative > 1500)

        onMain { playback.seekTo(60_000) }
        assertTrue(
            "native seek failed: ${playback.state.value}",
            waitUntil(25_000) {
                val s = playback.state.value
                s.isPlaying && s.positionMs >= 62_000 && s.positionMs < 95_000
            },
        )

        // Pause/resume.
        onMain { playback.togglePlayPause() }
        assertTrue("pause failed", waitUntil(8_000) { !playback.state.value.isPlaying })
        val pausedPos = playback.state.value.positionMs
        Thread.sleep(1200)
        assertTrue("position moved while paused", kotlin.math.abs(playback.state.value.positionMs - pausedPos) < 1500)
        // Progress flush is batched by the server every 4 seconds.
        Thread.sleep(6000)
        val synced = runBlocking { container.api.track(native.id) }
        assertTrue("progress not synced: ${synced.progressMs}", synced.progressMs in 50_000..95_000)
        onMain { playback.togglePlayPause() }
        assertTrue("resume failed", waitUntil(15_000) {
            playback.state.value.isPlaying && playback.state.value.positionMs > pausedPos + 800
        })

        // --- transcode stream (ape) ---
        val apeResults = runBlocking { container.api.search("Love is.. I", limit = 20) }.tracks
        val apeTrack = apeResults.firstOrNull { it.format.equals("ape", ignoreCase = true) }
        assertNotNull("ape sample track not found", apeTrack)
        val ape = apeTrack!!
        onMain { playback.playTracks(listOf(ape), 0) }
        assertTrue(
            "transcode playback did not start: ${playback.state.value}",
            waitUntil(40_000) {
                val s = playback.state.value
                s.current?.id == ape.id && s.mode == SourceMode.Transcode && s.isPlaying && s.positionMs > 1500
            },
        )
        assertEquals(SourceMode.Transcode, playback.state.value.mode)

        onMain { playback.seekTo(60_000) }
        val beforeSeek = System.currentTimeMillis()
        assertTrue(
            "transcode seek failed: ${playback.state.value}",
            waitUntil(45_000) {
                val s = playback.state.value
                s.isPlaying && s.positionMs >= 62_000 && s.positionMs < 95_000
            },
        )
        assertTrue("seek returned too quickly", System.currentTimeMillis() - beforeSeek > 1000)

        // Background playback + foreground media service + notification.
        UiDevice.getInstance(instrumentation).pressHome()
        Thread.sleep(2500)
        assertTrue("playback stopped in background: ${playback.state.value}", playback.state.value.isPlaying)

        val services = shell(instrumentation, "dumpsys activity services com.musicx.app")
        assertTrue("PlaybackService not running", services.contains("PlaybackService"))
        val sessionDump = shell(instrumentation, "dumpsys media_session")
        assertTrue("MediaSession not registered", sessionDump.contains("com.musicx.app"))
        val notifications = shell(instrumentation, "dumpsys notification --noredact")
        assertTrue("media notification not posted", notifications.contains("com.musicx.app"))
        assertTrue("media notification missing title", notifications.contains("Love is.. I"))

        // Queue clear stops playback and removes the service while keeping the account attached.
        onMain { playback.clearQueue() }
        assertTrue("queue not cleared", waitUntil(8_000) {
            playback.state.value.current == null && playback.state.value.queue.isEmpty() && !playback.state.value.isPlaying
        })

        onMain { playback.detach() }
        session.logout()
        assertTrue(waitUntil(10_000) { session.state.value.user == null })
    }
}
