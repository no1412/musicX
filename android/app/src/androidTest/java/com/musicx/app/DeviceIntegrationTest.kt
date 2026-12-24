package com.musicx.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.filter
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import com.musicx.app.playback.SourceMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Optional on-device end-to-end test. Requires instrumentation arguments:
 *   -e mxServer http://192.168.1.12:8008 -e mxUser <temp user> -e mxPass <password>
 * The test is skipped when these arguments are missing, so normal CI stays offline.
 */
@RunWith(AndroidJUnit4::class)
class DeviceIntegrationTest {
    @get:Rule
    val compose = createAndroidComposeRule<MainActivity>()

    private fun arg(key: String): String? = InstrumentationRegistry.getArguments().getString(key)

    @Test
    fun loginBrowsePlayNativeSeekAndTranscode() {
        val server = arg("mxServer")
        val user = arg("mxUser")
        val pass = arg("mxPass")
        assumeTrue("instrumentation args mxServer/mxUser/mxPass not provided", !server.isNullOrBlank() && !user.isNullOrBlank() && !pass.isNullOrBlank())

        val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as MusicXApp
        val playback = app.container.playback

        // Server setup screen.
        compose.waitUntil(20_000) { compose.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
        compose.onAllNodes(hasSetTextAction())[0].performTextReplacement(server!!)
        compose.onNodeWithText("连接服务器").performClick()

        // Login form.
        compose.waitUntil(20_000) { compose.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().size >= 2 }
        compose.onAllNodes(hasSetTextAction())[0].performTextInput(user!!)
        compose.onAllNodes(hasSetTextAction())[1].performTextInput(pass!!)
        compose.onAllNodes(hasText("登录") and hasClickAction())[0].performClick()
        compose.waitUntil(30_000) { compose.onAllNodesWithText("随机播放全部").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("随机播放全部").assertIsDisplayed()

        // Search a native (m4a) track and play it.
        compose.onAllNodes(hasText("搜索") and hasClickAction())[0].performClick()
        compose.waitUntil(15_000) { compose.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
        compose.onAllNodes(hasSetTextAction())[0].performTextInput("10PM")
        compose.waitUntil(25_000) {
            compose.onAllNodes(hasText("10PM") and hasText("KBShinya", substring = true) and hasClickAction())
                .fetchSemanticsNodes().isNotEmpty()
        }
        compose.onAllNodes(hasText("10PM") and hasText("KBShinya", substring = true) and hasClickAction())[0].performClick()

        compose.waitUntil(20_000) { compose.onAllNodesWithText("正在播放").fetchSemanticsNodes().isNotEmpty() }
        compose.waitUntil(30_000) {
            playback.state.value.current?.title == "10PM" && playback.state.value.isPlaying && playback.state.value.positionMs > 1500
        }
        val nativeState = playback.state.value
        assertEquals(SourceMode.Native, nativeState.mode)
        assertTrue(nativeState.positionMs > 1500)

        // Native seek uses ExoPlayer directly.
        playback.seekTo(60_000)
        compose.waitUntil(25_000) { playback.state.value.positionMs >= 60_000 && playback.state.value.isPlaying }
        assertTrue(playback.state.value.positionMs >= 59_000)

        // Back to search and play an APE track (server-side transcode).
        compose.onNodeWithContentDescription("返回").performClick()
        compose.waitUntil(15_000) { compose.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
        compose.onAllNodes(hasSetTextAction())[0].performTextReplacement("Love is.. I")
        compose.waitUntil(25_000) {
            compose.onAllNodes(hasText("Love is.. I") and hasText("The Daydream", substring = true) and hasClickAction())
                .fetchSemanticsNodes().isNotEmpty()
        }
        compose.onAllNodes(hasText("Love is.. I") and hasText("The Daydream", substring = true) and hasClickAction())[0].performClick()
        compose.waitUntil(30_000) {
            playback.state.value.current?.format.equals("ape", ignoreCase = true) &&
                playback.state.value.mode == SourceMode.Transcode &&
                playback.state.value.isPlaying &&
                playback.state.value.positionMs > 1500
        }
        assertEquals(SourceMode.Transcode, playback.state.value.mode)

        // Transcode seek restarts the stream with the start offset and keeps playing.
        playback.seekTo(60_000)
        compose.waitUntil(40_000) {
            playback.state.value.positionMs >= 60_000 &&
                playback.state.value.positionMs < 90_000 &&
                playback.state.value.isPlaying
        }
        assertTrue(playback.state.value.positionMs >= 59_000)

        // Background playback: going home must keep audio playing in the foreground service.
        UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()).pressHome()
        Thread.sleep(3000)
        assertTrue("playback should continue in background", playback.state.value.isPlaying)

        playback.detach(save = false)
    }
}
