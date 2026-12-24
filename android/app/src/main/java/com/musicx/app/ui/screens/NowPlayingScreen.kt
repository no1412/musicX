package com.musicx.app.ui.screens

import android.widget.Toast
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Bedtime
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Lyrics
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.PlaylistAdd
import androidx.compose.material.icons.filled.QueueMusic
import androidx.compose.material.icons.filled.Repeat
import androidx.compose.material.icons.filled.RepeatOne
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.musicx.app.playback.RepeatMode
import com.musicx.app.playback.SourceMode
import com.musicx.app.ui.LrcLine
import com.musicx.app.ui.LrcParser
import com.musicx.app.ui.components.AddToPlaylistSheet
import com.musicx.app.ui.components.CoverImage
import com.musicx.app.ui.components.EmptyBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.SimpleSeekBar
import com.musicx.app.ui.components.TrackInfoDialog
import com.musicx.app.ui.components.trackCoverPath
import com.musicx.app.ui.formatDuration
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NowPlayingScreen(onBack: () -> Unit) {
    val container = LocalAppContainer.current
    val state by container.playback.state.collectAsState()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val density = LocalDensity.current

    var showQueue by remember { mutableStateOf(false) }
    var showAdd by remember { mutableStateOf(false) }
    var showInfo by remember { mutableStateOf(false) }
    var showSleepTimer by remember { mutableStateOf(false) }
    var confirmClearQueue by remember { mutableStateOf(false) }
    val queueListState = rememberLazyListState()

    val current = state.current
    val trackId = current?.id
    var showLyricsOnPoster by remember(trackId) { mutableStateOf(false) }
    var lyricsText by remember(trackId) { mutableStateOf<String?>(null) }
    var lyricsError by remember(trackId) { mutableStateOf<String?>(null) }
    var lyricsRetry by remember(trackId) { mutableStateOf(0) }

    LaunchedEffect(trackId, lyricsRetry) {
        val id = trackId ?: return@LaunchedEffect
        lyricsError = null
        try {
            lyricsText = container.api.lyrics(id).lyrics
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            lyricsError = e.message ?: "歌词加载失败"
        }
    }

    LaunchedEffect(showQueue, state.index, state.queue.size) {
        if (showQueue && state.queue.isNotEmpty()) {
            val target = (state.index - 2).coerceAtLeast(0).coerceAtMost(state.queue.lastIndex)
            queueListState.scrollToItem(target)
        }
    }

    if (current == null) {
        Column(Modifier.fillMaxSize()) {
            Row(Modifier.padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
                Text("正在播放", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
            EmptyBox("当前没有正在播放的歌曲")
        }
        return
    }

    val duration = state.durationMs.takeIf { it > 0 } ?: current.durationMs
    val coverUrl = remember(trackId, current.hasCover) {
        if (current.hasCover) container.api.absolute(trackCoverPath(current.id, 800)) else ""
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val posterSize = minOf(maxWidth - 32.dp, maxHeight * 0.40f).coerceAtLeast(190.dp)
        val swipeThreshold = with(density) { 88.dp.toPx() }
        var dragOffset by remember(trackId) { mutableStateOf(0f) }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 20.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
                Text(
                    "正在播放",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(48.dp))
            }
            Spacer(Modifier.height(4.dp))

            val posterDragModifier = if (showLyricsOnPoster) {
                Modifier
            } else {
                Modifier
                    .offset { IntOffset(0, dragOffset.roundToInt()) }
                    .graphicsLayer { alpha = (1f - dragOffset / (swipeThreshold * 3f)).coerceIn(0.55f, 1f) }
                    .pointerInput(trackId, showLyricsOnPoster) {
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false)
                            var totalY = 0f
                            var moved = false
                            while (true) {
                                val event = awaitPointerEvent()
                                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                                if (!change.pressed) break
                                val dy = change.positionChange().y
                                if (dy != 0f) {
                                    totalY += dy
                                    if (!moved && abs(totalY) > viewConfiguration.touchSlop) moved = true
                                    if (moved) {
                                        change.consume()
                                        dragOffset = (dragOffset + dy).coerceAtLeast(0f)
                                    }
                                }
                            }
                            if (moved) {
                                val shouldDismiss = dragOffset > swipeThreshold
                                dragOffset = 0f
                                if (shouldDismiss) onBack()
                            } else {
                                showLyricsOnPoster = !showLyricsOnPoster
                            }
                        }
                    }
            }

            ProjectorPosterFrame(
                modifier = Modifier
                    .width(posterSize)
                    .align(Alignment.CenterHorizontally)
                    .then(posterDragModifier),
            ) {
                if (!showLyricsOnPoster) {
                    CoverImage(
                        url = coverUrl,
                        modifier = Modifier.fillMaxSize(),
                        corner = 0.dp,
                    )
                } else {
                    PosterLyrics(
                        lyricsText = lyricsText,
                        lyricsError = lyricsError,
                        positionMs = state.positionMs,
                        onToggle = { showLyricsOnPoster = false },
                        onRetry = {
                            lyricsText = null
                            lyricsError = null
                            lyricsRetry++
                        },
                        modifier = Modifier.fillMaxSize(),
                    )
                }
                Row(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(8.dp)
                        .clip(RoundedCornerShape(50))
                        .background(Color.Black.copy(alpha = 0.55f))
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        if (showLyricsOnPoster) Icons.Default.Image else Icons.Default.Lyrics,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(14.dp),
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        if (showLyricsOnPoster) "封面" else "歌词",
                        color = Color.White,
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
            }

            Spacer(Modifier.weight(1f))

            // --- song info + controls anchored to the bottom ---
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(
                        current.title.ifBlank { "未知歌曲" },
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        listOf(current.artistDisplay.ifBlank { "未知歌手" }, current.albumTitle)
                            .filter { it.isNotBlank() }
                            .joinToString(" · "),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                IconButton(onClick = {
                    val target = !current.isFavorite
                    scope.launch {
                        try {
                            if (target) container.api.favorite(current.id) else container.api.unfavorite(current.id)
                            container.playback.updateFavorite(current.id, target)
                        } catch (e: Exception) {
                            Toast.makeText(context, e.message ?: "操作失败", Toast.LENGTH_SHORT).show()
                        }
                    }
                }) {
                    Icon(
                        if (current.isFavorite) Icons.Default.Favorite else Icons.Default.FavoriteBorder,
                        contentDescription = if (current.isFavorite) "取消收藏" else "收藏",
                        tint = if (current.isFavorite) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            Spacer(Modifier.height(4.dp))
            SimpleSeekBar(
                positionMs = state.positionMs,
                bufferedMs = state.bufferedMs,
                durationMs = duration,
                onSeek = { container.playback.seekTo(it) },
            )
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    formatDuration(state.positionMs),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val errorText = state.error
                    if (errorText != null) {
                        TextButton(onClick = { container.playback.togglePlayPause() }) { Text("重试") }
                    } else if (state.isLoading || state.mode == SourceMode.Transcode) {
                        Text(
                            text = when {
                                state.isLoading && state.mode == SourceMode.Transcode -> "转码加载中…"
                                state.isLoading -> "缓冲中…"
                                else -> "转码播放 · MP3"
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.padding(end = 8.dp),
                        )
                    }
                    Text(
                        formatDuration(duration),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            val errorText = state.error
            if (errorText != null) {
                Text(
                    errorText,
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                    textAlign = TextAlign.Center,
                )
            }

            Spacer(Modifier.height(4.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceEvenly,
            ) {
                IconButton(onClick = { container.playback.toggleShuffle() }) {
                    Icon(
                        Icons.Default.Shuffle,
                        contentDescription = "随机播放",
                        tint = if (state.shuffle) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                IconButton(onClick = { container.playback.previous() }, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Default.SkipPrevious, contentDescription = "上一首", modifier = Modifier.size(34.dp))
                }
                FilledIconButton(
                    onClick = { container.playback.togglePlayPause() },
                    modifier = Modifier.size(64.dp),
                    colors = IconButtonDefaults.filledIconButtonColors(containerColor = MaterialTheme.colorScheme.primary),
                ) {
                    if (state.isLoading) {
                        CircularProgressIndicator(color = MaterialTheme.colorScheme.onPrimary, strokeWidth = 3.dp, modifier = Modifier.size(26.dp))
                    } else {
                        Icon(
                            if (state.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                            contentDescription = if (state.isPlaying) "暂停" else "播放",
                            modifier = Modifier.size(36.dp),
                        )
                    }
                }
                IconButton(onClick = { container.playback.next() }, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Default.SkipNext, contentDescription = "下一首", modifier = Modifier.size(34.dp))
                }
                IconButton(onClick = { container.playback.cycleRepeat() }) {
                    Icon(
                        if (state.repeat == RepeatMode.One) Icons.Default.RepeatOne else Icons.Default.Repeat,
                        contentDescription = "循环模式",
                        tint = if (state.repeat != RepeatMode.Off) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                horizontalArrangement = Arrangement.SpaceEvenly,
            ) {
                IconButton(onClick = { showAdd = true }) { Icon(Icons.Default.PlaylistAdd, contentDescription = "添加到歌单") }
                IconButton(onClick = { showSleepTimer = true }) {
                    Icon(
                        Icons.Default.Bedtime,
                        contentDescription = "定时关闭",
                        tint = if (state.sleepTimerRemainingMs > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                IconButton(onClick = { showQueue = true }) { Icon(Icons.Default.QueueMusic, contentDescription = "播放队列") }
                IconButton(onClick = { showInfo = true }) { Icon(Icons.Default.Info, contentDescription = "歌曲信息") }
            }
            Spacer(Modifier.height(10.dp))
        }
    }

    if (showQueue) {
        ModalBottomSheet(onDismissRequest = { showQueue = false }) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 24.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "播放队列（${state.queue.size}）",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f),
                    )
                    if (state.isLazy) {
                        Text("随机队列", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                    }
                    if (state.queue.isNotEmpty()) {
                        TextButton(onClick = { confirmClearQueue = true }) {
                            Text("清空", color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
                if (state.queue.isEmpty()) {
                    EmptyBox("队列为空")
                } else {
                    LazyColumn(Modifier.heightIn(max = 520.dp), state = queueListState) {
                        itemsIndexed(state.queue, key = { index, t -> "${t.id}_$index" }) { index, qTrack ->
                            val isCurrent = index == state.index
                            val cover = remember(qTrack.id) {
                                if (qTrack.hasCover) container.api.absolute(trackCoverPath(qTrack.id, 120)) else ""
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { container.playback.playAt(index) }
                                    .padding(vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CoverImage(cover, Modifier.size(44.dp), corner = 6.dp)
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        qTrack.title.ifBlank { "未知歌曲" },
                                        fontWeight = if (isCurrent) FontWeight.Bold else FontWeight.Normal,
                                        color = if (isCurrent) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        qTrack.artistDisplay.ifBlank { "未知歌手" },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                IconButton(onClick = { container.playback.removeFromQueue(index) }) {
                                    Icon(Icons.Default.Close, contentDescription = "移除")
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAdd) {
        AddToPlaylistSheet(track = current, onDismiss = { showAdd = false })
    }
    if (showInfo) {
        TrackInfoDialog(track = current, onDismiss = { showInfo = false })
    }
    if (showSleepTimer) {
        SleepTimerSheet(
            remainingMs = state.sleepTimerRemainingMs,
            onDismiss = { showSleepTimer = false },
            onSelect = {
                container.playback.setSleepTimer(it)
                showSleepTimer = false
                Toast.makeText(
                    context,
                    if (it > 0) "将在 $it 分钟后暂停播放" else "已关闭定时关闭",
                    Toast.LENGTH_SHORT,
                ).show()
            },
        )
    }
    if (confirmClearQueue) {
        AlertDialog(
            onDismissRequest = { confirmClearQueue = false },
            title = { Text("清空播放队列") },
            text = { Text("将停止当前播放并清空队列，确定继续吗？") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClearQueue = false
                    showQueue = false
                    container.playback.clearQueue()
                }) { Text("清空", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmClearQueue = false }) { Text("取消") } },
        )
    }
}

@Composable
private fun ProjectorPosterFrame(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    Column(
        modifier = modifier
            .shadow(14.dp, RoundedCornerShape(18.dp), clip = false)
            .clip(RoundedCornerShape(18.dp))
            .background(Color(0xFF111114))
            .border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(18.dp))
            .padding(vertical = 7.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        FilmStrip(Modifier.fillMaxWidth().padding(horizontal = 6.dp))
        Spacer(Modifier.height(6.dp))
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp)
                .aspectRatio(1f)
                .clip(RoundedCornerShape(10.dp)),
            content = content,
        )
        Spacer(Modifier.height(6.dp))
        FilmStrip(Modifier.fillMaxWidth().padding(horizontal = 6.dp))
    }
}

@Composable
private fun FilmStrip(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier.height(14.dp)) {
        val holeWidth = 10.dp.toPx()
        val holeHeight = 6.dp.toPx()
        val gap = 7.dp.toPx()
        val corner = CornerRadius(2.dp.toPx())
        val y = (size.height - holeHeight) / 2f
        var x = 4.dp.toPx()
        while (x + holeWidth <= size.width) {
            drawRoundRect(
                color = Color(0xFF4A4A52),
                topLeft = Offset(x, y),
                size = Size(holeWidth, holeHeight),
                cornerRadius = corner,
            )
            x += holeWidth + gap
        }
    }
}

@Composable
private fun PosterLyrics(
    lyricsText: String?,
    lyricsError: String?,
    positionMs: Long,
    onToggle: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val lines = remember(lyricsText) { LrcParser.parse(lyricsText.orEmpty()) }
    val background = Color(0xFF141417)

    if (lyricsError != null) {
        Box(
            modifier = modifier.background(background).clickable(onClick = onToggle),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(lyricsError, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                TextButton(onClick = onRetry) { Text("重试") }
            }
        }
        return
    }
    if (lyricsText == null) {
        Box(
            modifier = modifier.background(background),
            contentAlignment = Alignment.Center,
        ) {
            CircularProgressIndicator(modifier = Modifier.size(28.dp), strokeWidth = 3.dp)
        }
        return
    }
    if (lines.isEmpty()) {
        val plain = lyricsText.trim()
        if (plain.isEmpty()) {
            Box(
                modifier = modifier.background(background).clickable(onClick = onToggle),
                contentAlignment = Alignment.Center,
            ) {
                Text("暂无歌词", color = Color.White.copy(alpha = 0.65f))
            }
        } else {
            Box(
                modifier = modifier
                    .background(background)
                    .verticalScroll(rememberScrollState())
                    .clickable(onClick = onToggle)
                    .padding(18.dp),
            ) {
                Text(
                    plain,
                    color = Color.White.copy(alpha = 0.88f),
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        return
    }

    val currentIndex = LrcParser.currentIndex(lines, positionMs)
    val listState = rememberLazyListState()
    LaunchedEffect(currentIndex) {
        if (currentIndex >= 0) {
            listState.animateScrollToItem((currentIndex - 2).coerceAtLeast(0))
        }
    }
    SyncedLyricsList(
        lines = lines,
        currentIndex = currentIndex,
        listState = listState,
        onToggle = onToggle,
        modifier = modifier.background(background),
    )
}

@Composable
private fun SyncedLyricsList(
    lines: List<LrcLine>,
    currentIndex: Int,
    listState: androidx.compose.foundation.lazy.LazyListState,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    LazyColumn(
        state = listState,
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 48.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        itemsIndexed(lines) { index, line ->
            val active = index == currentIndex
            Text(
                text = line.text.ifBlank { "♪" },
                color = if (active) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.55f),
                fontWeight = if (active) FontWeight.Bold else FontWeight.Normal,
                style = if (active) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggle)
                    .padding(vertical = 2.dp),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SleepTimerSheet(remainingMs: Long, onDismiss: () -> Unit, onSelect: (Int) -> Unit) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 28.dp)) {
            Text("定时关闭", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            Text(
                if (remainingMs > 0) "剩余 ${formatDuration(remainingMs)} 后自动暂停播放"
                else "到点后自动暂停播放，不会清空队列",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(10.dp))
            listOf(0 to "关闭定时", 15 to "15 分钟", 30 to "30 分钟", 45 to "45 分钟", 60 to "60 分钟").forEach { (minutes, label) ->
                TextButton(
                    onClick = { onSelect(minutes) },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(label) }
            }
        }
    }
}
