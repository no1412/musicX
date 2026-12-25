package com.musicx.app

import android.os.ParcelFileDescriptor
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Optional on-device UI test for the now-playing optimizations:
 * search result retention, poster->lyrics toggle, simplified now-playing layout and
 * swipe-down-on-poster to go back. It launches MainActivity via shell so it also works
 * on ROMs that block instrumentation-started activities (when shell app start is allowed).
 * Requires: -e mxServer <url> -e mxUser <temp user> -e mxPass <password>
 */
@RunWith(AndroidJUnit4::class)
class UiOptimizationTest {
    private fun arg(key: String): String? = InstrumentationRegistry.getArguments().getString(key)

    private fun waitUntil(timeoutMs: Long, condition: () -> Boolean): Boolean {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            if (condition()) return true
            Thread.sleep(150)
        }
        return condition()
    }

    private fun shell(instrumentation: android.app.Instrumentation, cmd: String) {
        val pfd = instrumentation.uiAutomation.executeShellCommand(cmd)
        ParcelFileDescriptor.AutoCloseInputStream(pfd).use { it.readBytes() }
    }

    @Test
    fun searchRetainedAfterSwipeDownAndPosterTogglesLyrics() {
        val server = arg("mxServer")
        val user = arg("mxUser")
        val pass = arg("mxPass")
        assumeTrue("instrumentation args mxServer/mxUser/mxPass not provided", !server.isNullOrBlank() && !user.isNullOrBlank() && !pass.isNullOrBlank())

        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext as MusicXApp
        val session = app.container.session
        session.loginWithServer(server!!, user!!, pass!!)
        assertTrue("login failed: ${session.state.value.error}", waitUntil(30_000) { session.state.value.user != null })

        val device = UiDevice.getInstance(instrumentation)
        shell(instrumentation, "am start -n com.musicx.app/.MainActivity")
        assertTrue("home did not load", device.wait(Until.hasObject(By.text("搜索")), 20_000))
        device.waitForIdle()

        // Bottom nav -> search tab.
        device.findObject(By.text("搜索"))?.click()
        assertTrue("search field missing", device.wait(Until.hasObject(By.clazz("android.widget.EditText")), 10_000))
        val field = device.findObject(By.clazz("android.widget.EditText"))
        field.click()
        field.text = "10PM"
        device.waitForIdle()

        assertTrue("search result missing", device.wait(Until.hasObject(By.textContains("KBShinya")), 20_000))
        device.findObject(By.textContains("KBShinya"))?.click()
        assertTrue("now playing did not open", device.wait(Until.hasObject(By.text("正在播放")), 15_000))
        device.waitForIdle()
        Thread.sleep(2500)

        // Screenshot of the projector-framed now playing screen (best effort).
        runCatching {
            val dir = instrumentation.targetContext.getExternalFilesDir(null) ?: return@runCatching
            device.takeScreenshot(File(dir, "nowplaying_cover.png"))
        }

        // Swipe down on the poster returns to the search page with results retained.
        val w = device.displayWidth
        val h = device.displayHeight
        device.swipe(w / 2, (h * 0.24f).toInt(), w / 2, (h * 0.44f).toInt(), 25)
        assertTrue("swipe down did not return to search", device.wait(Until.hasObject(By.text("搜索")), 10_000))
        assertTrue("search results were lost", device.wait(Until.hasObject(By.textContains("KBShinya")), 10_000))
        val restoredField = device.findObject(By.clazz("android.widget.EditText"))
        assertTrue("search keyword was lost", restoredField != null && restoredField.text.orEmpty().contains("10PM"))

        // Play again, tap the vinyl record to switch to lyrics, then return to the record.
        device.findObject(By.textContains("KBShinya"))?.click()
        assertTrue("now playing did not reopen", device.wait(Until.hasObject(By.text("正在播放")), 15_000))
        device.waitForIdle()
        Thread.sleep(1500)
        device.click(w / 2, (h * 0.30f).toInt())
        assertTrue("record did not switch to lyrics", device.wait(Until.hasObject(By.text("唱片")), 8_000))
        device.waitForIdle()
        runCatching {
            val dir = instrumentation.targetContext.getExternalFilesDir(null) ?: return@runCatching
            device.takeScreenshot(File(dir, "nowplaying_lyrics.png"))
        }
        device.findObject(By.text("唱片"))?.click()
        assertTrue("lyrics did not switch back to record", device.wait(Until.gone(By.text("唱片")), 8_000))

        // Page-wide swipe down returns to search with results still intact.
        device.swipe(w / 2, (h * 0.45f).toInt(), w / 2, (h * 0.68f).toInt(), 25)
        assertTrue("page swipe down did not return to search", device.wait(Until.hasObject(By.text("搜索")), 10_000))
        assertTrue("search results lost after back", device.wait(Until.hasObject(By.textContains("KBShinya")), 10_000))

        app.container.playback.detach(save = false)
        session.logout()
        assertTrue(waitUntil(10_000) { session.state.value.user == null })
    }
}
