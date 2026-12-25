package com.musicx.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.musicx.app.playback.QueueSource
import com.musicx.app.playback.QueueSourceKind
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Optional on-device queue pagination test:
 * verifies list-backed queues and random-playall queues append extra pages on demand.
 * Requires: -e mxServer <url> -e mxUser <temp user> -e mxPass <password>
 */
@RunWith(AndroidJUnit4::class)
class HeadlessQueuePagingTest {
    private fun arg(key: String): String? = InstrumentationRegistry.getArguments().getString(key)

    private fun waitUntil(timeoutMs: Long, condition: () -> Boolean): Boolean {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            if (condition()) return true
            Thread.sleep(150)
        }
        return condition()
    }

    @Test
    fun listQueueAndRandomQueueLoadMorePagesOnDemand() {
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

        session.loginWithServer(server!!, user!!, pass!!)
        assertTrue("login failed: ${session.state.value.error}", waitUntil(30_000) { session.state.value.user != null })
        val me = session.state.value
        onMain { playback.attach(server, me.user!!.id) }

        // List-backed queue (library tracks paging by 20, sorted recent).
        val firstPage = runBlocking { container.api.tracks(page = 1, pageSize = 20, sort = "recent") }
        val secondPage = runBlocking { container.api.tracks(page = 2, pageSize = 20, sort = "recent") }
        assertTrue("need more than one page of tracks", firstPage.total > 20 && firstPage.items.size == 20 && secondPage.items.size == 20)
        onMain {
            playback.playTracks(
                tracks = firstPage.items,
                startIndex = 0,
                source = QueueSource(
                    kind = QueueSourceKind.Tracks,
                    nextPage = 2,
                    pageSize = 20,
                    total = firstPage.total,
                    sort = "recent",
                ),
            )
        }
        assertTrue(
            "list queue initial metadata wrong: ${playback.state.value.copy(queue = emptyList())}",
            waitUntil(8_000) {
                val s = playback.state.value
                s.queue.size == 20 && s.queueTotal == firstPage.total && s.hasMoreQueue
            },
        )
        onMain { playback.loadMoreQueue() }
        assertTrue(
            "list queue did not load second page: ${playback.state.value.copy(queue = emptyList())}",
            waitUntil(20_000) {
                val s = playback.state.value
                s.queue.size == 40 && s.hasMoreQueue && !s.isLoadingMoreQueue
            },
        )
        assertEquals(firstPage.total, playback.state.value.queueTotal)
        assertEquals(
            (firstPage.items + secondPage.items).map { it.id },
            playback.state.value.queue.map { it.id },
        )

        // Random play-all lazy queue.
        onMain { playback.playRandomAll() }
        assertTrue(
            "random queue did not initialize",
            waitUntil(20_000) {
                val s = playback.state.value
                s.isLazy && s.queue.isNotEmpty() && s.queueTotal >= s.queue.size
            },
        )
        val randomInitial = playback.state.value.queue.size
        assertTrue("random queue should have more pages", playback.state.value.hasMoreQueue)
        onMain { playback.loadMoreQueue() }
        assertTrue(
            "random queue did not load more pages: loaded=$randomInitial state=${playback.state.value.copy(queue = emptyList())}",
            waitUntil(20_000) {
                val s = playback.state.value
                s.queue.size > randomInitial && !s.isLoadingMoreQueue
            },
        )

        onMain { playback.clearQueue() }
        session.logout()
        assertTrue(waitUntil(10_000) { session.state.value.user == null })
    }
}
