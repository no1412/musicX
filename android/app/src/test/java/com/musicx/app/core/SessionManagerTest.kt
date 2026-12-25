package com.musicx.app.core

import android.content.Context
import com.musicx.app.core.network.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SessionManagerTest {
    @Test
    fun normalizesServerUrlAndRejectsInvalidInput() {
        val context = RuntimeEnvironment.getApplication()
        context.getSharedPreferences("musicx_prefs", Context.MODE_PRIVATE).edit().clear().commit()
        context.getSharedPreferences("musicx_cookies", Context.MODE_PRIVATE).edit().clear().commit()
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val manager = SessionManager(context, ApiClient(context), AppPrefs(context), scope)
        try {
            assertEquals("http://192.168.1.12:8008", manager.normalizeServerUrl("192.168.1.12:8008"))
            assertEquals("http://192.168.1.12:8008", manager.normalizeServerUrl(" http://192.168.1.12:8008/api/v1?x=1#top "))
            assertEquals("https://music.example.com", manager.normalizeServerUrl("https://music.example.com/base"))
            assertEquals("http://192.168.1.12:8008", manager.normalizeServerUrl("HTTP://192.168.1.12:8008"))
            assertNull(manager.normalizeServerUrl(""))
            assertNull(manager.normalizeServerUrl("   "))
            assertNull(manager.normalizeServerUrl("ftp://192.168.1.12"))
            assertNull(manager.normalizeServerUrl("http://"))
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun invalidServerAndForgetServerUpdateStateWithoutNetwork() {
        val context = RuntimeEnvironment.getApplication()
        context.getSharedPreferences("musicx_prefs", Context.MODE_PRIVATE).edit().clear().commit()
        context.getSharedPreferences("musicx_cookies", Context.MODE_PRIVATE).edit().clear().commit()
        val prefs = AppPrefs(context)
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val manager = SessionManager(context, ApiClient(context), prefs, scope)
        try {
            assertFalse(manager.state.value.loading)

            manager.loginWithServer("", "user", "pass")
            assertNotNull(manager.state.value.error)
            assertNull(manager.state.value.user)

            prefs.serverUrl = "http://192.168.1.12:8008"
            manager.forgetServer()
            assertEquals("", prefs.serverUrl)
            assertEquals("", manager.state.value.serverUrl)
            assertFalse(manager.state.value.loading)
            assertTrue(manager.state.value.user == null)
        } finally {
            scope.cancel()
        }
    }
}
