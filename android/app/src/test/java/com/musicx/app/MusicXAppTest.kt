package com.musicx.app

import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class MusicXAppTest {
    @Test
    fun applicationCreatesContainerAndStartsLoggedOut() {
        val app = RuntimeEnvironment.getApplication() as MusicXApp
        assertNotNull(app.container)
        assertNotNull(app.container.playback)
        assertNotNull(app.container.session)
        assertTrue(app.container.prefs.serverUrl.isBlank())
    }
}
