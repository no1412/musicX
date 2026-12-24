package com.musicx.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.musicx.app.core.model.UpdateMeRequest
import com.musicx.app.core.network.ApiException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Optional on-device M4 personal-data integration test:
 * favorites, playlists CRUD/add/remove/reorder/cover, history/rankings, profile & password.
 * Requires: -e mxServer <url> -e mxUser <temp user> -e mxPass <password>
 */
@RunWith(AndroidJUnit4::class)
class HeadlessPersonalDataTest {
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
    fun favoritesPlaylistsHistoryProfileAndPasswordFlow() = runBlocking {
        val server = arg("mxServer")
        val user = arg("mxUser")
        val pass = arg("mxPass")
        assumeTrue("instrumentation args mxServer/mxUser/mxPass not provided", !server.isNullOrBlank() && !user.isNullOrBlank() && !pass.isNullOrBlank())

        val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as MusicXApp
        val container = app.container
        val session = container.session
        val api = container.api

        session.loginWithServer(server!!, user!!, pass!!)
        assertTrue("login failed: ${session.state.value.error}", waitUntil(30_000) { session.state.value.user != null })

        // Two sample tracks (one with cover).
        val t1 = api.search("10PM", limit = 20).tracks.firstOrNull { it.title == "10PM" }
        val t2 = api.search("10年後の君へ", limit = 20).tracks.firstOrNull()
        assertNotNull("sample track 1 missing", t1)
        assertNotNull("sample track 2 missing", t2)
        val track1 = t1!!
        val track2 = t2!!
        assertTrue("sample tracks should differ", track1.id != track2.id)

        // --- favorites ---
        api.favorite(track1.id)
        assertTrue(api.favorites(page = 1, pageSize = 100).items.any { it.id == track1.id })
        api.unfavorite(track1.id)
        assertFalse(api.favorites(page = 1, pageSize = 100).items.any { it.id == track1.id })

        // --- playlist CRUD / tracks / reorder / cover ---
        var playlist = api.createPlaylist("Android M4 测试", "初始简介")
        assertTrue(playlist.name == "Android M4 测试")
        playlist = api.updatePlaylist(playlist.id, "Android M4 歌单", "更新后的简介")
        assertEquals("Android M4 歌单", playlist.name)
        assertEquals("更新后的简介", playlist.description)

        api.addPlaylistTracks(playlist.id, listOf(track1.id, track2.id))
        playlist = api.playlist(playlist.id)
        assertEquals(2, playlist.tracks.size)
        assertEquals(track1.id, playlist.tracks[0].id)
        assertEquals(track2.id, playlist.tracks[1].id)
        assertTrue(api.playlists(page = 1, pageSize = 100, trackId = track1.id).items.first { it.id == playlist.id }.hasTrack)

        api.reorderPlaylist(playlist.id, listOf(track2.id, track1.id))
        playlist = api.playlist(playlist.id)
        assertEquals(track2.id, playlist.tracks[0].id)
        assertEquals(track1.id, playlist.tracks[1].id)

        api.setPlaylistCover(playlist.id, trackId = track1.id)
        playlist = api.playlist(playlist.id)
        assertEquals("track", playlist.coverSource)

        api.setPlaylistCover(playlist.id)
        playlist = api.playlist(playlist.id)
        assertEquals("auto", playlist.coverSource)

        api.removePlaylistTrack(playlist.id, track1.id)
        playlist = api.playlist(playlist.id)
        assertEquals(1, playlist.tracks.size)
        assertEquals(track2.id, playlist.tracks[0].id)

        api.deletePlaylist(playlist.id)
        val deletedError = runCatching { api.playlist(playlist.id) }.exceptionOrNull() as? ApiException
        assertNotNull("deleted playlist should return 404", deletedError)
        assertEquals(404, deletedError!!.status)

        // --- history / rankings ---
        api.played(track1.id, 5000, completed = false)
        val history = api.history(page = 1, pageSize = 100)
        assertTrue(history.items.any { it.track.id == track1.id })
        val ranking = api.rankings(page = 1, pageSize = 100)
        val ranked = ranking.items.firstOrNull { it.track.id == track1.id }
        assertNotNull("rankings should contain played track", ranked)
        assertTrue(ranked!!.playCount >= 1)
        api.clearHistory()
        assertEquals(0, api.history(page = 1, pageSize = 10).total)
        assertNotNull("clearing history must not clear rankings", api.rankings(page = 1, pageSize = 100).items.firstOrNull { it.track.id == track1.id })

        // --- profile: display name + avatar + reset ---
        val updatedName = api.updateMe(UpdateMeRequest(displayName = "Android M4"))
        assertEquals("Android M4", updatedName.user.displayName)
        val tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII="
        val withAvatar = api.updateMe(UpdateMeRequest(avatar = tinyPng))
        assertTrue(withAvatar.user.avatar.startsWith("data:image/png;base64,"))
        val resetAvatar = api.updateMe(UpdateMeRequest(avatar = ""))
        assertTrue(resetAvatar.user.avatar.isBlank())
        session.updateUser(resetAvatar.user)
        assertEquals("Android M4", session.state.value.user?.displayName)

        // --- password change keeps current session valid ---
        val newPass = "TestPass67890!"
        api.changePassword(pass!!, newPass)
        assertEquals(user, api.me().user.username) // current session stays valid
        api.changePassword(newPass, pass)

        // cleanup remote state for this temp account
        session.logout()
        assertTrue(waitUntil(10_000) { session.state.value.user == null })
    }
}
