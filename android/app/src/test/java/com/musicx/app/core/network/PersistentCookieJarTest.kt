package com.musicx.app.core.network

import okhttp3.Cookie
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PersistentCookieJarTest {
    @Test
    fun cookieSurvivesJarRecreationAndCookieJarContract() {
        val context = RuntimeEnvironment.getApplication()
        val url = "http://192.168.1.12:8008/api/v1/me".toHttpUrl()
        val cookie = Cookie.Builder()
            .name("musicx_session")
            .value("session-token")
            .hostOnlyDomain("192.168.1.12")
            .path("/")
            .expiresAt(System.currentTimeMillis() + 3600_000)
            .httpOnly()
            .build()
        val jar = PersistentCookieJar(context)
        jar.clear()
        jar.saveFromResponse(url, listOf(cookie))

        val recreated = PersistentCookieJar(context)
        val loaded = recreated.loadForRequest(url)
        assertEquals(1, loaded.size)
        assertEquals("musicx_session", loaded.first().name)
        assertEquals("session-token", loaded.first().value)
        assertTrue(loaded.first().httpOnly)

        recreated.clear()
        assertTrue(PersistentCookieJar(context).loadForRequest(url).isEmpty())
    }

    @Test
    fun expiredCookiesAreNotLoaded() {
        val context = RuntimeEnvironment.getApplication()
        val url = "http://192.168.1.12:8008/".toHttpUrl()
        val expired = Cookie.Builder()
            .name("musicx_session")
            .value("old")
            .hostOnlyDomain("192.168.1.12")
            .path("/")
            .expiresAt(System.currentTimeMillis() - 1000)
            .build()
        val jar = PersistentCookieJar(context)
        jar.clear()
        jar.saveFromResponse(url, listOf(expired))
        assertTrue(jar.loadForRequest(url).isEmpty())
    }
}
