package com.musicx.app.playback

import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.musicx.app.MusicXApp

@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
    private var mediaSession: MediaSession? = null
    private var manager: PlaybackManager? = null

    override fun onCreate() {
        super.onCreate()
        val container = (application as MusicXApp).container
        manager = container.playback
        val session = container.playback.ensureMediaSession()
        mediaSession = session
        if (!isSessionAdded(session)) {
            addSession(session)
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession ?: manager?.ensureMediaSession()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return super.onStartCommand(intent, flags, startId)
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = mediaSession?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        mediaSession?.let { session ->
            runCatching { if (isSessionAdded(session)) removeSession(session) }
        }
        super.onDestroy()
        mediaSession = null
    }
}
