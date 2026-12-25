package com.musicx.app.core

import android.content.Context
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AppPrefsTest {
    private fun freshPrefs(): AppPrefs {
        val context = RuntimeEnvironment.getApplication()
        context.getSharedPreferences("musicx_prefs", Context.MODE_PRIVATE).edit().clear().commit()
        return AppPrefs(context)
    }

    @Test
    fun storesThemeBitrateAndRecentSearches() {
        val prefs = freshPrefs()
        assertEquals("system", prefs.themeMode)
        assertEquals(0, prefs.bitrateKbps)

        prefs.themeMode = "dark"
        prefs.bitrateKbps = 192
        prefs.serverUrl = "http://192.168.1.12:8008"
        assertEquals("dark", prefs.themeFlow.value)
        assertEquals("dark", AppPrefs(RuntimeEnvironment.getApplication()).themeMode)
        assertEquals(192, prefs.bitrateKbps)
        assertEquals("http://192.168.1.12:8008", prefs.serverUrl)

        prefs.addRecentSearch("  jazz  ")
        prefs.addRecentSearch("rock")
        prefs.addRecentSearch("")
        prefs.addRecentSearch("jazz")
        assertEquals(listOf("jazz", "rock"), prefs.recentSearches)

        for (i in 1..15) prefs.addRecentSearch("q$i")
        val recent = prefs.recentSearches
        assertEquals(12, recent.size)
        assertEquals("q15", recent.first())
        assertTrue("q3" !in recent)
    }

    @Test
    fun clearLocalDataOnlyClearsRecentSearches() {
        val prefs = freshPrefs()
        prefs.serverUrl = "http://192.168.1.12:8008"
        prefs.themeMode = "light"
        prefs.bitrateKbps = 320
        prefs.addRecentSearch("jazz")

        prefs.clearLocalData()

        assertTrue(prefs.recentSearches.isEmpty())
        assertEquals("http://192.168.1.12:8008", prefs.serverUrl)
        assertEquals("light", prefs.themeMode)
        assertEquals(320, prefs.bitrateKbps)
    }
}
