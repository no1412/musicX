package com.musicx.app.playback

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.session.MediaSession
import com.musicx.app.MainActivity
import com.musicx.app.core.AppPrefs
import com.musicx.app.core.model.Track
import com.musicx.app.core.network.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import java.util.Collections
import java.util.concurrent.atomic.AtomicBoolean

enum class RepeatMode { Off, All, One }

enum class QueueSourceKind { Tracks, Favorites, History, Rankings }

/**
 * Describes how to fetch additional queue pages for a non-random source when the
 * user scrolls to the bottom of the queue or playback approaches the loaded end.
 */
data class QueueSource(
    val kind: QueueSourceKind,
    val nextPage: Int,
    val pageSize: Int,
    val total: Int,
    val query: String? = null,
    val sort: String? = null,
)

data class PlaybackUiState(
    val current: Track? = null,
    val queue: List<Track> = emptyList(),
    val index: Int = -1,
    val isPlaying: Boolean = false,
    val isLoading: Boolean = false,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    val bufferedMs: Long = 0,
    val mode: SourceMode = SourceMode.Native,
    val bitrateKbps: Int = 0,
    val shuffle: Boolean = false,
    val repeat: RepeatMode = RepeatMode.Off,
    val error: String? = null,
    val isLazy: Boolean = false,
    val queueTotal: Int = 0,
    val hasMoreQueue: Boolean = false,
    val isLoadingMoreQueue: Boolean = false,
    val sleepTimerRemainingMs: Long = 0,
)

@OptIn(UnstableApi::class)
private class LogicalPlayer(
    player: Player,
    private val manager: PlaybackManager,
) : ForwardingPlayer(player) {
    override fun getCurrentPosition(): Long = manager.logicalPositionMs()
    override fun getDuration(): Long = manager.logicalDurationMs()
    override fun getBufferedPosition(): Long = manager.logicalBufferedMs()

    override fun seekTo(positionMs: Long) {
        manager.seekTo(positionMs)
    }

    override fun seekTo(mediaItemIndex: Int, positionMs: Long) {
        manager.seekTo(positionMs)
    }

    override fun seekToNextMediaItem() {
        manager.next()
    }

    override fun seekToPreviousMediaItem() {
        manager.previous()
    }

    override fun seekToNext() {
        manager.next()
    }

    override fun seekToPrevious() {
        manager.previous()
    }

    override fun getAvailableCommands(): Player.Commands {
        val builder = super.getAvailableCommands().buildUpon()
            .add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
            .add(Player.COMMAND_SEEK_TO_NEXT)
            .add(Player.COMMAND_SEEK_TO_PREVIOUS)
            .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
            .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
            .add(Player.COMMAND_GET_CURRENT_MEDIA_ITEM)
        return builder.build()
    }

    override fun isCommandAvailable(command: Int): Boolean {
        return when (command) {
            Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_NEXT,
            Player.COMMAND_SEEK_TO_PREVIOUS,
            Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
            -> true
            else -> super.isCommandAvailable(command)
        }
    }
}

@OptIn(UnstableApi::class)
class PlaybackManager(
    private val context: Context,
    private val api: ApiClient,
    private val prefs: AppPrefs,
    private val scope: CoroutineScope,
) {
    private val snapshotStore = PlaybackSnapshotStore(context)

    private val _state = MutableStateFlow(PlaybackUiState(bitrateKbps = prefs.bitrateKbps))
    val state: StateFlow<PlaybackUiState> = _state.asStateFlow()

    private val dataSourceFactory = OkHttpDataSource.Factory(api.okHttpClient)
        .setUserAgent("MusicX-Android/${com.musicx.app.BuildConfig.VERSION_NAME}")

    private val exo: ExoPlayer = ExoPlayer.Builder(context)
        .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
        .build()

    private var logicalPlayer: LogicalPlayer? = null
    private var mediaSession: MediaSession? = null

    private var attachedServer: String = ""
    private var attachedUser: String = ""
    private var attached: Boolean = false

    private var originalQueue: List<Track> = emptyList()
    private var hasSource: Boolean = false
    private var readyOnce: Boolean = false
    private var pendingStartMs: Long = 0
    private var offsetMs: Long = 0
    private var fallbackTried: Boolean = false
    private var retryCount: Int = 0
    private var loadSeq: Int = 0
    private var artworkBytes: ByteArray? = null
    private var playedReported: Boolean = false
    private var listenedMs: Long = 0
    private var lastTickPosMs: Long = -1
    private var lastProgressSentAt: Long = 0
    private var lastProgressSentPos: Long = -1
    private var lastSnapshotAt: Long = 0
    private var lazySeed: Long = 0
    private var lazyTotal: Int = 0
    private var lazyLastPage: Int = 0
    private var lazyLoading: Boolean = false
    private var queueSource: QueueSource? = null
    private var queueLoadingMore: Boolean = false
    private var seekJob: Job? = null
    private var retryJob: Job? = null
    private var sleepJob: Job? = null
    private var sleepTimerEndsAtMs: Long = 0L
    private var completionHandled: Boolean = false
    private var suppressFlushTrackId: String? = null

    init {
        val attrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()
        exo.setAudioAttributes(attrs, true)
        exo.setHandleAudioBecomingNoisy(true)
        exo.setWakeMode(C.WAKE_MODE_NETWORK)

        exo.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_READY) {
                    readyOnce = true
                    completionHandled = false
                    _state.update { it.copy(isLoading = false, error = null) }
                } else if (playbackState == Player.STATE_BUFFERING) {
                    _state.update { it.copy(isLoading = true) }
                } else if (playbackState == Player.STATE_ENDED) {
                    handleTrackEnded()
                }
                syncFlags()
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (!isPlaying) {
                    saveSnapshot()
                }
                syncFlags()
            }

            override fun onPlayerError(error: PlaybackException) {
                handlePlayerError(error)
            }
        })

        scope.launch {
            while (true) {
                delay(500)
                tick()
            }
        }
    }

    fun ensureMediaSession(): MediaSession {
        mediaSession?.let { return it }
        val player = LogicalPlayer(exo, this).also { logicalPlayer = it }
        val intent = Intent(context, MainActivity::class.java)
        val pendingIntent = PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val session = MediaSession.Builder(context, player)
            .setId("musicx")
            .setSessionActivity(pendingIntent)
            .build()
        mediaSession = session
        return session
    }

    private fun ensureService() {
        runCatching { context.startService(Intent(context, PlaybackService::class.java)) }
    }

    // --- attach / detach ---

    private fun parseRepeat(value: String): RepeatMode = runCatching {
        RepeatMode.valueOf(value.replaceFirstChar { it.uppercase() })
    }.getOrDefault(RepeatMode.Off)

    private fun parseMode(value: String): SourceMode? = runCatching {
        SourceMode.valueOf(value.replaceFirstChar { it.uppercase() })
    }.getOrNull()

    fun attach(serverUrl: String, userId: String) {
        if (attached && attachedServer == serverUrl && attachedUser == userId) return
        if (attached) saveSnapshot()
        attachedServer = serverUrl
        attachedUser = userId
        attached = true
        val snap = snapshotStore.load(serverUrl, userId)
        val bitrate = prefs.bitrateKbps
        if (snap != null && snap.queue.isNotEmpty() && snap.currentTrack != null) {
            originalQueue = if (snap.originalQueue.isNotEmpty()) snap.originalQueue else snap.queue
            val safeIndex = snap.index.coerceIn(0, snap.queue.lastIndex)
            val track = snap.queue.getOrNull(safeIndex) ?: snap.currentTrack
            val repeat = parseRepeat(snap.repeat)
            lazySeed = snap.lazySeed
            lazyTotal = snap.lazyTotal
            lazyLastPage = snap.lazyLastPage
            lazyLoading = false
            queueSource = null
            queueLoadingMore = false
            val mode = parseMode(snap.mode) ?: SourceResolver.modeFor(track.format)
            hasSource = false
            readyOnce = false
            val savedPos = snap.positionMs.coerceAtLeast(0)
            pendingStartMs = if (track.durationMs > 0 && savedPos >= track.durationMs - 8000) 0 else savedPos
            offsetMs = if (mode == SourceMode.Transcode) pendingStartMs else 0
            artworkBytes = null
            playedReported = false
            listenedMs = 0
            _state.value = PlaybackUiState(
                current = track,
                queue = snap.queue,
                index = safeIndex,
                isPlaying = false,
                isLoading = false,
                positionMs = pendingStartMs,
                durationMs = track.durationMs,
                mode = mode,
                bitrateKbps = bitrate,
                shuffle = snap.shuffle,
                repeat = repeat,
                error = null,
                isLazy = lazySeed > 0,
                queueTotal = if (lazySeed > 0) lazyTotal else snap.queue.size,
                hasMoreQueue = lazySeed > 0 && snap.queue.size < lazyTotal,
                isLoadingMoreQueue = false,
            )
        } else {
            originalQueue = emptyList()
            lazySeed = 0
            lazyTotal = 0
            lazyLastPage = 0
            lazyLoading = false
            queueSource = null
            queueLoadingMore = false
            _state.value = PlaybackUiState(bitrateKbps = bitrate)
        }
    }

    fun detach(save: Boolean = true) {
        if (attached && save) {
            flushProgress(force = true)
            saveSnapshot()
        }
        attached = false
        attachedServer = ""
        attachedUser = ""
        loadSeq++
        seekJob?.cancel()
        retryJob?.cancel()
        cancelSleepTimer()
        runCatching { exo.stop() }
        runCatching { exo.clearMediaItems() }
        runCatching { context.stopService(Intent(context, PlaybackService::class.java)) }
        hasSource = false
        readyOnce = false
        originalQueue = emptyList()
        lazySeed = 0
        lazyTotal = 0
        lazyLastPage = 0
        lazyLoading = false
        queueSource = null
        queueLoadingMore = false
        artworkBytes = null
        _state.value = PlaybackUiState(bitrateKbps = prefs.bitrateKbps)
    }

    fun clearLocalQueue() {
        val server = attachedServer
        val user = attachedUser
        detach(save = false)
        if (server.isNotBlank() && user.isNotBlank()) {
            snapshotStore.clear(server, user)
            attach(server, user)
        }
    }

    fun clearQueue() {
        val s = _state.value
        if (s.current != null) flushProgress(force = true)
        loadSeq++
        seekJob?.cancel()
        retryJob?.cancel()
        cancelSleepTimer()
        runCatching { exo.stop() }
        runCatching { exo.clearMediaItems() }
        runCatching { context.stopService(Intent(context, PlaybackService::class.java)) }
        hasSource = false
        readyOnce = false
        pendingStartMs = 0
        offsetMs = 0
        originalQueue = emptyList()
        lazySeed = 0
        lazyTotal = 0
        lazyLastPage = 0
        lazyLoading = false
        queueSource = null
        queueLoadingMore = false
        artworkBytes = null
        suppressFlushTrackId = null
        completionHandled = false
        _state.value = PlaybackUiState(bitrateKbps = prefs.bitrateKbps)
        saveSnapshot()
    }

    fun setSleepTimer(minutes: Int) {
        cancelSleepTimer()
        _state.update { it.copy(sleepTimerRemainingMs = 0) }
        if (minutes <= 0) return
        val durationMs = minutes * 60_000L
        val endAt = System.currentTimeMillis() + durationMs
        sleepTimerEndsAtMs = endAt
        _state.update { it.copy(sleepTimerRemainingMs = durationMs) }
        sleepJob = scope.launch {
            delay(durationMs)
            if (sleepTimerEndsAtMs == endAt) {
                pause()
                sleepTimerEndsAtMs = 0L
                sleepJob = null
                _state.update { it.copy(sleepTimerRemainingMs = 0) }
            }
        }
    }

    fun cancelSleepTimer() {
        sleepJob?.cancel()
        sleepJob = null
        sleepTimerEndsAtMs = 0L
    }

    fun setBitrate(kbps: Int) {
        prefs.bitrateKbps = kbps
        _state.update { it.copy(bitrateKbps = kbps) }
        if (attached) saveSnapshot()
    }

    fun clearError() {
        _state.update { it.copy(error = null) }
    }

    // --- logical timeline ---

    fun logicalPositionMs(): Long {
        val s = _state.value
        val track = s.current ?: return 0
        val duration = if (s.durationMs > 0) s.durationMs else track.durationMs
        if (!hasSource) return s.positionMs.coerceIn(0, duration.coerceAtLeast(0))
        if (!readyOnce) return pendingStartMs.coerceIn(0, duration.coerceAtLeast(0))
        val raw = when (s.mode) {
            SourceMode.Native -> exo.currentPosition
            SourceMode.Transcode -> offsetMs + exo.currentPosition
        }
        return if (duration > 0) raw.coerceIn(0, duration) else raw.coerceAtLeast(0)
    }

    fun logicalDurationMs(): Long {
        val s = _state.value
        if (s.durationMs > 0) return s.durationMs
        if (hasSource && readyOnce) {
            val d = exo.duration
            if (d != C.TIME_UNSET && d > 0) return d
        }
        return 0
    }

    fun logicalBufferedMs(): Long {
        val s = _state.value
        if (!hasSource || !readyOnce) return s.positionMs
        val raw = when (s.mode) {
            SourceMode.Native -> exo.bufferedPosition
            SourceMode.Transcode -> offsetMs + exo.bufferedPosition
        }
        val dur = logicalDurationMs()
        return if (dur > 0) raw.coerceIn(0, dur) else raw
    }

    private fun syncFlags() {
        val playbackState = exo.playbackState
        val loading = hasSource && (playbackState == Player.STATE_BUFFERING || playbackState == Player.STATE_IDLE)
        _state.update {
            it.copy(
                isPlaying = hasSource && exo.isPlaying,
                isLoading = loading,
                mode = currentMode(),
            )
        }
    }

    private fun currentMode(): SourceMode = _state.value.mode

    // --- queue / playback commands ---

    fun playTracks(
        tracks: List<Track>,
        startIndex: Int,
        shuffled: Boolean = false,
        startAtMs: Long = 0,
        source: QueueSource? = null,
    ) {
        if (tracks.isEmpty()) return
        val safeIndex = startIndex.coerceIn(0, tracks.lastIndex)
        val ordered: List<Track>
        val finalIndex: Int
        if (shuffled) {
            originalQueue = tracks
            ordered = tracks.shuffled()
            finalIndex = 0
        } else {
            ordered = tracks
            originalQueue = tracks
            finalIndex = safeIndex
        }
        lazySeed = 0
        lazyTotal = 0
        lazyLastPage = 0
        lazyLoading = false
        queueSource = source
        queueLoadingMore = false
        _state.update {
            it.copy(
                queue = ordered,
                index = finalIndex,
                shuffle = shuffled,
                isLazy = false,
                queueTotal = source?.total ?: ordered.size,
                hasMoreQueue = source != null && ordered.size < source.total,
                isLoadingMoreQueue = false,
            )
        }
        playAt(finalIndex, startAtMs)
    }

    fun resumePositionMs(savedMs: Long, durationMs: Long): Long {
        if (savedMs <= 3000) return 0
        if (durationMs > 0 && savedMs >= durationMs - 8000) return 0
        return savedMs
    }

    fun playRandomAll() {
        scope.launch {
            try {
                val res = api.randomTracks(page = 1, pageSize = 50, seed = null)
                if (res.items.isEmpty()) {
                    _state.update { it.copy(error = "音乐库中没有可播放的歌曲") }
                    return@launch
                }
                originalQueue = res.items
                lazySeed = res.seed
                lazyTotal = res.total
                lazyLastPage = 1
                lazyLoading = false
                queueSource = null
                queueLoadingMore = false
                _state.update {
                    it.copy(
                        queue = res.items,
                        index = 0,
                        shuffle = true,
                        isLazy = true,
                        queueTotal = res.total,
                        hasMoreQueue = res.items.size < res.total,
                        isLoadingMoreQueue = false,
                        error = null,
                    )
                }
                playAt(0)
            } catch (e: Exception) {
                _state.update { it.copy(error = e.message ?: "无法获取随机歌曲") }
            }
        }
    }

    fun playAt(index: Int, startAtMs: Long = 0) {
        val s = _state.value
        val track = s.queue.getOrNull(index) ?: return
        if (s.current != null) {
            flushProgress(force = true)
        }
        suppressFlushTrackId = null
        seekJob?.cancel()
        retryJob?.cancel()
        loadSeq++
        runCatching { exo.stop() }
        val mode = SourceResolver.modeFor(track.format)
        fallbackTried = mode == SourceMode.Transcode
        retryCount = 0
        playedReported = false
        listenedMs = 0
        lastTickPosMs = startAtMs
        lastProgressSentAt = 0
        lastProgressSentPos = -1
        completionHandled = false
        hasSource = false
        readyOnce = false
        pendingStartMs = startAtMs
        offsetMs = if (mode == SourceMode.Transcode) startAtMs else 0
        _state.update {
            it.copy(
                current = track,
                index = index,
                positionMs = startAtMs,
                durationMs = track.durationMs,
                mode = mode,
                isPlaying = false,
                isLoading = true,
                error = null,
            )
        }
        loadSource(track, startAtMs, mode, autoplay = true, fetchArtwork = true)
        saveSnapshot()
    }

    private fun loadSource(
        track: Track,
        startAtMs: Long,
        mode: SourceMode,
        autoplay: Boolean,
        fetchArtwork: Boolean,
    ) {
        val seq = ++loadSeq
        scope.launch {
            val art = if (fetchArtwork) {
                if (track.hasCover) {
                    withContext(Dispatchers.IO) {
                        api.coverBytes("/api/v1/tracks/${ApiClient.enc(track.id)}/cover?size=512")
                    }
                } else {
                    null
                }
            } else {
                artworkBytes
            }
            if (seq != loadSeq) return@launch
            artworkBytes = art
            setupExo(track, startAtMs, mode, autoplay, art)
        }
    }

    private fun setupExo(track: Track, startAtMs: Long, mode: SourceMode, autoplay: Boolean, art: ByteArray?) {
        val start = startAtMs.coerceAtLeast(0)
        val uri = when (mode) {
            SourceMode.Native -> api.absolute("/api/v1/tracks/${ApiClient.enc(track.id)}/stream")
            SourceMode.Transcode -> api.absolute(
                "/api/v1/tracks/${ApiClient.enc(track.id)}/transcode?format=mp3&bitrate=" +
                    (if (prefs.bitrateKbps > 0) prefs.bitrateKbps.toString() else "original") +
                    "&start=" + SourceResolver.timeToSeconds(start),
            )
        }
        val metadataBuilder = MediaMetadata.Builder()
            .setTitle(track.title.ifBlank { "未知歌曲" })
            .setArtist(track.artistDisplay.ifBlank { "未知歌手" })
            .setAlbumTitle(track.albumTitle)
        if (art != null) {
            metadataBuilder.setArtworkData(art, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
        }
        val item = MediaItem.Builder()
            .setMediaId(track.id)
            .setUri(uri)
            .setMediaMetadata(metadataBuilder.build())
            .build()

        pendingStartMs = start
        offsetMs = if (mode == SourceMode.Transcode) start else 0
        readyOnce = false
        hasSource = true
        completionHandled = false
        _state.update {
            it.copy(
                mode = mode,
                positionMs = start,
                durationMs = track.durationMs,
                isLoading = true,
                isPlaying = false,
                error = null,
            )
        }
        if (mode == SourceMode.Native) {
            exo.setMediaItem(item, start)
        } else {
            exo.setMediaItem(item)
        }
        exo.prepare()
        exo.playWhenReady = autoplay
        if (autoplay) ensureService()
    }

    fun togglePlayPause() {
        val s = _state.value
        val track = s.current ?: return
        if (s.error != null || !hasSource && exo.playbackState != Player.STATE_ENDED) {
            if (!hasSource) {
                val startAt = s.positionMs.coerceAtLeast(0)
                val mode = if (s.error != null) SourceResolver.modeFor(track.format) else s.mode
                fallbackTried = mode == SourceMode.Transcode
                retryCount = 0
                seekJob?.cancel()
                retryJob?.cancel()
                playedReported = false
                listenedMs = 0
                lastTickPosMs = startAt
                _state.update { it.copy(isLoading = true, error = null, mode = mode) }
                loadSource(track, startAt, mode, autoplay = true, fetchArtwork = artworkBytes == null)
                return
            }
        }
        if (exo.playbackState == Player.STATE_ENDED) {
            playAt(s.index.coerceAtLeast(0), 0)
            return
        }
        if (exo.playWhenReady) {
            exo.pause()
            _state.update { it.copy(isPlaying = false) }
            flushProgress(force = true)
            saveSnapshot()
        } else {
            exo.play()
            ensureService()
            _state.update { it.copy(isPlaying = true) }
        }
    }

    fun pause() {
        if (exo.playWhenReady) {
            exo.pause()
            _state.update { it.copy(isPlaying = false) }
            flushProgress(force = true)
            saveSnapshot()
        }
    }

    fun seekTo(positionMs: Long) {
        val s = _state.value
        val track = s.current ?: return
        val dur = if (s.durationMs > 0) s.durationMs else track.durationMs
        val target = if (dur > 0) positionMs.coerceIn(0, dur) else positionMs.coerceAtLeast(0)
        _state.update { it.copy(positionMs = target, error = null) }
        if (!hasSource) {
            pendingStartMs = target
            _state.update { it.copy(mode = SourceResolver.modeFor(track.format)) }
            return
        }
        if (s.mode == SourceMode.Native) {
            exo.seekTo(target)
            pendingStartMs = target
            lastTickPosMs = target
            return
        }
        // Transcode streams cannot seek natively on a cache miss. Re-request with a start offset.
        seekJob?.cancel()
        val wantPlay = exo.playWhenReady
        _state.update { it.copy(positionMs = target, error = null, isPlaying = false, isLoading = true) }
        seekJob = scope.launch {
            delay(120)
            retryJob?.cancel()
            retryCount = 0
            playedReported = false
            listenedMs = 0
            lastTickPosMs = target
            lastProgressSentPos = -1
            hasSource = false
            readyOnce = false
            pendingStartMs = target
            offsetMs = target
            runCatching { exo.stop() }
            loadSource(track, target, SourceMode.Transcode, autoplay = wantPlay, fetchArtwork = false)
        }
    }

    fun next() {
        val s = _state.value
        if (s.current == null) return
        flushProgress(force = true)
        val queue = s.queue
        val index = s.index
        if (index < queue.lastIndex) {
            playAt(index + 1)
            return
        }
        if (s.hasMoreQueue) {
            scope.launch {
                loadMoreInternal()
                val newState = _state.value
                if (newState.index < newState.queue.lastIndex) {
                    playAt(newState.index + 1)
                } else if (newState.repeat == RepeatMode.All && newState.queue.isNotEmpty()) {
                    playAt(0)
                }
            }
            return
        }
        if (s.repeat == RepeatMode.All && queue.isNotEmpty()) {
            playAt(0)
        }
    }

    fun previous() {
        val s = _state.value
        if (s.current == null) return
        if (logicalPositionMs() > 3000) {
            seekTo(0)
            return
        }
        flushProgress(force = true)
        if (s.index > 0) {
            playAt(s.index - 1)
        } else if (s.repeat == RepeatMode.All && s.queue.isNotEmpty()) {
            playAt(s.queue.lastIndex)
        } else {
            seekTo(0)
        }
    }

    fun toggleShuffle() {
        val s = _state.value
        val current = s.current
        if (s.shuffle) {
            if (lazySeed > 0) {
                lazySeed = 0
                lazyTotal = 0
                lazyLastPage = 0
                _state.update { it.copy(shuffle = false, isLazy = false) }
                syncQueueMeta()
                saveSnapshot()
                return
            }
            val newQueue = originalQueue.ifEmpty { s.queue }
            val newIndex = newQueue.indexOfFirst { it.id == current?.id }.let { if (it >= 0) it else s.index.coerceIn(0, newQueue.lastIndex.coerceAtLeast(0)) }
            _state.update { it.copy(queue = newQueue, index = newIndex, shuffle = false) }
        } else {
            val rest = s.queue.filterIndexed { index, _ -> index != s.index }
            val shuffled = rest.shuffled()
            val newQueue = if (current != null) listOf(current) + shuffled else shuffled
            val newIndex = if (current != null) 0 else 0
            _state.update { it.copy(queue = newQueue, index = newIndex, shuffle = true) }
        }
        syncQueueMeta()
        saveSnapshot()
    }

    fun cycleRepeat() {
        val next = when (_state.value.repeat) {
            RepeatMode.Off -> RepeatMode.All
            RepeatMode.All -> RepeatMode.One
            RepeatMode.One -> RepeatMode.Off
        }
        _state.update { it.copy(repeat = next) }
        saveSnapshot()
    }

    fun addToQueue(tracks: List<Track>) {
        if (tracks.isEmpty()) return
        val s = _state.value
        val newQueue = s.queue + tracks
        val newOriginal = originalQueue + tracks
        originalQueue = newOriginal
        if (s.current == null) {
            _state.update { it.copy(queue = newQueue) }
            playAt(0)
        } else {
            _state.update { it.copy(queue = newQueue) }
            syncQueueMeta()
            saveSnapshot()
        }
    }

    fun playNext(track: Track) {
        val s = _state.value
        if (s.current == null) {
            playTracks(listOf(track), 0)
            return
        }
        val mutable = s.queue.toMutableList()
        val insertAt = (s.index + 1).coerceIn(0, mutable.size)
        mutable.add(insertAt, track)
        originalQueue = originalQueue + track
        _state.update { it.copy(queue = mutable) }
        syncQueueMeta()
        saveSnapshot()
    }

    fun removeFromQueue(index: Int) {
        val s = _state.value
        val mutable = s.queue.toMutableList()
        if (index !in mutable.indices) return
        val removed = mutable.removeAt(index)
        originalQueue = originalQueue.filterNot { it.id == removed.id }
        if (mutable.isEmpty()) {
            detach()
            return
        }
        if (index == s.index) {
            val nextIndex = index.coerceAtMost(mutable.lastIndex)
            originalQueue = originalQueue.ifEmpty { mutable }
            _state.update { it.copy(queue = mutable, index = nextIndex) }
            playAt(nextIndex)
        } else {
            val newIndex = if (index < s.index) s.index - 1 else s.index
            _state.update { it.copy(queue = mutable, index = newIndex) }
            syncQueueMeta()
            saveSnapshot()
        }
    }

    fun updateFavorite(trackId: String, favorite: Boolean) {
        _state.update { s ->
            s.copy(
                current = s.current?.let { if (it.id == trackId) it.copy(isFavorite = favorite) else it },
                queue = s.queue.map { if (it.id == trackId) it.copy(isFavorite = favorite) else it },
            )
        }
        originalQueue = originalQueue.map { if (it.id == trackId) it.copy(isFavorite = favorite) else it }
        saveSnapshot()
    }

    // --- end / error handling ---

    private fun handleTrackEnded() {
        if (completionHandled) return
        completionHandled = true
        val s = _state.value
        val track = s.current ?: return
        val duration = logicalDurationMs().let { if (it > 0) it else track.durationMs }
        _state.update { it.copy(positionMs = duration, isPlaying = false, isLoading = false) }
        val id = track.id
        suppressFlushTrackId = id
        scope.launch { runCatching { api.progress(id, 0) } }
        if (!playedReported) {
            playedReported = true
            val ms = if (duration > 0) duration else listenedMs
            scope.launch { runCatching { api.played(id, ms, true) } }
        }
        scope.launch {
            delay(50)
            when (s.repeat) {
                RepeatMode.One -> playAt(s.index, 0)
                else -> {
                    if (s.index < s.queue.lastIndex) {
                        playAt(s.index + 1)
                    } else if (s.hasMoreQueue) {
                        loadMoreInternal()
                        val ns = _state.value
                        if (ns.index < ns.queue.lastIndex) playAt(ns.index + 1)
                        else if (s.repeat == RepeatMode.All && ns.queue.isNotEmpty()) playAt(0)
                        else stopAtEnd()
                    } else if (s.repeat == RepeatMode.All && s.queue.isNotEmpty()) {
                        playAt(0)
                    } else {
                        stopAtEnd()
                    }
                }
            }
        }
    }

    private fun stopAtEnd() {
        runCatching { exo.pause() }
        hasSource = false
        readyOnce = true
        _state.update {
            it.copy(isPlaying = false, isLoading = false, positionMs = it.durationMs)
        }
        saveSnapshot()
    }

    private fun handlePlayerError(error: PlaybackException) {
        val s = _state.value
        val track = s.current ?: return
        val cause = generateSequence<Throwable>(error) { it.cause }.firstOrNull { it is HttpDataSource.InvalidResponseCodeException }
        val code = (cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode
        val pos = s.positionMs.coerceAtLeast(0)
        val wantPlay = exo.playWhenReady || s.isPlaying

        if (code == 401) {
            _state.update { it.copy(error = "登录已失效，请重新登录", isLoading = false, isPlaying = false) }
            hasSource = false
            api.onUnauthorized?.invoke()
            return
        }
        if (code == 404) {
            _state.update { it.copy(error = "音频文件不存在或已被移动", isLoading = false, isPlaying = false) }
            hasSource = false
            return
        }
        if (code == 429 || code == 503 || code == 502) {
            if (code == 429 && retryCount < 3) {
                retryCount++
                _state.update { it.copy(isLoading = true, isPlaying = false, error = "服务器转码繁忙，正在重试…") }
                retryJob?.cancel()
                retryJob = scope.launch {
                    delay(2500)
                    hasSource = false
                    loadSource(track, pos, SourceMode.Transcode, autoplay = wantPlay, fetchArtwork = false)
                }
                return
            }
            val msg = if (code == 429) "服务器转码繁忙，请稍后重试" else "服务器无法转码该歌曲，请检查 FFmpeg 状态"
            _state.update { it.copy(error = msg, isLoading = false, isPlaying = false) }
            hasSource = false
            return
        }
        if (s.mode == SourceMode.Native && !fallbackTried) {
            fallbackTried = true
            _state.update { it.copy(mode = SourceMode.Transcode, error = null, isLoading = true, isPlaying = false) }
            hasSource = false
            loadSource(track, pos, SourceMode.Transcode, autoplay = wantPlay, fetchArtwork = false)
            return
        }
        _state.update {
            it.copy(
                error = "播放失败：文件可能已丢失，或服务器无法解码该格式",
                isLoading = false,
                isPlaying = false,
            )
        }
        hasSource = false
    }

    // --- tick / progress / persistence ---

    private fun tick() {
        if (!attached) return
        if (sleepTimerEndsAtMs > 0L) {
            val remaining = (sleepTimerEndsAtMs - System.currentTimeMillis()).coerceAtLeast(0L)
            if (_state.value.sleepTimerRemainingMs != remaining) {
                _state.update { it.copy(sleepTimerRemainingMs = remaining) }
            }
        }
        val s = _state.value
        if (s.current != null && hasSource) {
            val pos = logicalPositionMs()
            val buffered = logicalBufferedMs()
            _state.update {
                if (it.current != null) it.copy(
                    positionMs = pos,
                    bufferedMs = buffered,
                    durationMs = logicalDurationMs().let { d -> if (d > 0) d else it.durationMs },
                ) else it
            }
            if (exo.isPlaying) {
                val delta = if (lastTickPosMs >= 0) pos - lastTickPosMs else 0
                if (delta > 0 && delta < 5000) listenedMs += delta
                lastTickPosMs = pos
                reportProgressTick(pos, s.current, logicalDurationMs().let { if (it > 0) it else s.current.durationMs })
                val now = System.currentTimeMillis()
                if (now - lastSnapshotAt > 5000) saveSnapshot()
                maybePreloadQueue()
            }
        }
    }

    private fun reportProgressTick(positionMs: Long, track: Track, durationMs: Long) {
        val now = System.currentTimeMillis()
        if (now - lastProgressSentAt >= 4000 && kotlin.math.abs(positionMs - lastProgressSentPos) >= 1500) {
            lastProgressSentAt = now
            lastProgressSentPos = positionMs
            val id = track.id
            val pos = positionMs.coerceAtLeast(0)
            scope.launch { runCatching { api.progress(id, pos) } }
        }
        if (!playedReported) {
            val threshold = if (durationMs > 0) minOf(20_000L, durationMs / 2) else 3000L
            if (listenedMs >= threshold && listenedMs >= 3000) {
                playedReported = true
                val id = track.id
                scope.launch { runCatching { api.played(id, listenedMs, false) } }
            }
        }
    }

    private fun flushProgress(force: Boolean) {
        val s = _state.value
        val track = s.current ?: return
        if (!attached) return
        if (suppressFlushTrackId == track.id) {
            suppressFlushTrackId = null
            return
        }
        val pos = if (hasSource || s.error == null) logicalPositionMs() else s.positionMs
        if (pos <= 0) return
        if (force || kotlin.math.abs(pos - lastProgressSentPos) >= 1500) {
            lastProgressSentPos = pos
            lastProgressSentAt = System.currentTimeMillis()
            val id = track.id
            scope.launch { runCatching { api.progress(id, pos) } }
        }
    }

    private fun syncQueueMeta() {
        val s = _state.value
        val source = queueSource
        val total: Int
        val hasMore: Boolean
        when {
            lazySeed > 0 -> {
                total = lazyTotal
                hasMore = s.queue.size < lazyTotal
            }
            source != null -> {
                total = source.total
                hasMore = s.queue.size < source.total
            }
            else -> {
                total = s.queue.size
                hasMore = false
            }
        }
        _state.update { it.copy(queueTotal = total, hasMoreQueue = hasMore) }
    }

    /** Called by the queue sheet when the user scrolls near the bottom. */
    fun loadMoreQueue() {
        val s = _state.value
        if (!s.hasMoreQueue || s.isLoadingMoreQueue) return
        scope.launch { loadMoreInternal() }
    }

    private suspend fun loadMoreInternal(): Boolean {
        if (queueLoadingMore) return false
        if (lazySeed > 0) {
            if (lazyLoading) return false
            val before = _state.value.queue.size
            loadNextLazyPage()
            return _state.value.queue.size > before
        }
        val source = queueSource ?: return false
        val currentState = _state.value
        if (currentState.queue.size >= source.total) {
            queueSource = null
            syncQueueMeta()
            return false
        }
        queueLoadingMore = true
        _state.update { it.copy(isLoadingMoreQueue = true) }
        return try {
            val additions: List<Track> = when (source.kind) {
                QueueSourceKind.Tracks -> api.tracks(
                    page = source.nextPage,
                    pageSize = source.pageSize,
                    q = source.query,
                    sort = source.sort,
                ).items
                QueueSourceKind.Favorites -> api.favorites(
                    page = source.nextPage,
                    pageSize = source.pageSize,
                ).items
                QueueSourceKind.History -> api.history(
                    page = source.nextPage,
                    pageSize = source.pageSize,
                ).items.map { it.track }
                QueueSourceKind.Rankings -> api.rankings(
                    page = source.nextPage,
                    pageSize = source.pageSize,
                ).items.map { it.track }
            }
            if (additions.isEmpty()) {
                queueSource = null
                false
            } else {
                originalQueue = originalQueue + additions
                queueSource = source.copy(nextPage = source.nextPage + 1)
                _state.update { it.copy(queue = it.queue + additions) }
                syncQueueMeta()
                saveSnapshot()
                true
            }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            false
        } finally {
            queueLoadingMore = false
            _state.update { it.copy(isLoadingMoreQueue = false) }
            syncQueueMeta()
        }
    }

    private fun maybePreloadQueue() {
        val s = _state.value
        if (!s.hasMoreQueue || s.isLoadingMoreQueue) return
        if (s.index >= 0 && s.queue.size - s.index <= 6) {
            if (lazySeed > 0) {
                if (!lazyLoading) scope.launch { loadMoreInternal() }
            } else if (queueSource != null && !queueLoadingMore) {
                scope.launch { loadMoreInternal() }
            }
        }
    }

    private suspend fun loadNextLazyPage() {
        if (lazyLoading || lazySeed <= 0) return
        val s = _state.value
        if (s.queue.size >= lazyTotal) return
        lazyLoading = true
        _state.update { it.copy(isLoadingMoreQueue = true) }
        try {
            val page = lazyLastPage + 1
            val res = api.randomTracks(page = page, pageSize = 50, seed = lazySeed)
            if (res.items.isNotEmpty()) {
                val seen = s.queue.map { it.id }.toSet()
                val additions = res.items.filter { it.id !in seen }
                if (additions.isNotEmpty()) {
                    originalQueue = originalQueue + additions
                    _state.update { it.copy(queue = it.queue + additions, isLazy = true) }
                    lazyLastPage = page
                } else {
                    lazyLastPage = page
                }
            } else {
                lazyTotal = s.queue.size
            }
        } catch (_: Exception) {
            // network failure: keep current queue; next tick/footer retry will try again
        } finally {
            lazyLoading = false
            _state.update { it.copy(isLoadingMoreQueue = false) }
            syncQueueMeta()
        }
    }

    private fun saveSnapshot() {
        if (!attached || attachedServer.isBlank() || attachedUser.isBlank()) return
        val s = _state.value
        val track = s.current
        val snap = PlaybackSnapshot(
            queue = s.queue,
            originalQueue = originalQueue,
            index = s.index,
            shuffle = s.shuffle,
            repeat = s.repeat.name,
            bitrateKbps = prefs.bitrateKbps,
            positionMs = if (track != null) _state.value.positionMs.coerceAtLeast(0) else 0,
            mode = s.mode.name,
            transcodeStartMs = offsetMs,
            lazySeed = lazySeed,
            lazyTotal = lazyTotal,
            lazyLastPage = lazyLastPage,
            currentTrack = track,
        )
        lastSnapshotAt = System.currentTimeMillis()
        val server = attachedServer
        val user = attachedUser
        scope.launch(Dispatchers.IO) {
            snapshotStore.save(server, user, snap)
        }
    }
}
