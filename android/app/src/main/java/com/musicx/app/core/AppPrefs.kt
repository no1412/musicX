package com.musicx.app.core

import android.content.Context
import com.musicx.app.core.network.AppJson
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.encodeToString

class AppPrefs(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("musicx_prefs", Context.MODE_PRIVATE)
    val themeFlow = MutableStateFlow(prefs.getString("theme_mode", "system").orEmpty())

    var serverUrl: String
        get() = prefs.getString("server_url", "").orEmpty()
        set(value) = prefs.edit().putString("server_url", value).apply()

    var bitrateKbps: Int
        get() = prefs.getInt("bitrate_kbps", 0)
        set(value) = prefs.edit().putInt("bitrate_kbps", value).apply()

    var themeMode: String
        get() = prefs.getString("theme_mode", "system").orEmpty()
        set(value) {
            prefs.edit().putString("theme_mode", value).apply()
            themeFlow.value = value
        }

    var recentSearches: List<String>
        get() = runCatching {
            AppJson.decodeFromString<List<String>>(prefs.getString("recent_searches", "[]").orEmpty())
        }.getOrDefault(emptyList())
        set(value) = prefs.edit().putString("recent_searches", AppJson.encodeToString(value.take(12))).apply()

    fun addRecentSearch(query: String) {
        val q = query.trim()
        if (q.isEmpty()) return
        recentSearches = listOf(q) + recentSearches.filter { it != q }
    }

    fun clearLocalData() {
        prefs.edit().remove("recent_searches").apply()
    }
}
