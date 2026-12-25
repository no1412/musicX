package com.musicx.app.ui.screens

import android.graphics.BitmapFactory
import android.widget.Toast
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Album
import androidx.compose.material.icons.filled.Bedtime
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Info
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
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.compose.ui.unit.sp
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
import androidx.palette.graphics.Palette
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs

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
    val queueSheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    val current = state.current
    val trackId = current?.id
    var showLyrics by remember(trackId) { mutableStateOf(false) }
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

    var backgroundSeed by remember(trackId) { mutableStateOf<Color?>(null) }
    LaunchedEffect(trackId) {
        backgroundSeed = null
        val id = trackId ?: return@LaunchedEffect
        val track = container.playback.state.value.current ?: return@LaunchedEffect
        if (!track.hasCover) return@LaunchedEffect
        val bytes = withContext(Dispatchers.IO) {
            container.api.coverBytes(trackCoverPath(id, 160))
        } ?: return@LaunchedEffect
        val rgb = withContext(Dispatchers.Default) {
            runCatching {
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return@runCatching null
                val palette = Palette.from(bitmap).clearFilters().maximumColorCount(16).generate()
                val color = palette.dominantSwatch?.rgb
                    ?: palette.vibrantSwatch?.rgb
                    ?: palette.mutedSwatch?.rgb
                bitmap.recycle()
                color
            }.getOrNull()
        }
        if (container.playback.state.value.current?.id == id && rgb != null) {
            backgroundSeed = Color(rgb)
        }
    }

    LaunchedEffect(showQueue, state.index, state.queue.size) {
        if (showQueue && state.queue.isNotEmpty()) {
            val target = (state.index - 2).coerceAtLeast(0).coerceAtMost(state.queue.lastIndex)
            queueListState.scrollToItem(target)
        }
    }

    if (current == null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
            Text("正在播放", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        }
        EmptyBox("当前没有正在播放的歌曲")
        return
    }

    val duration = state.durationMs.takeIf { it > 0 } ?: current.durationMs
    val coverUrl = remember(trackId, current.hasCover) {
        if (current.hasCover) container.api.absolute(trackCoverPath(current.id, 800)) else ""
    }

    val drawerShape = RoundedCornerShape(bottomStart = 26.dp, bottomEnd = 26.dp)
    val swipeThreshold = with(density) { 88.dp.toPx() }
    val drawerElevationPx = with(density) { 16.dp.toPx() }
    val background = MaterialTheme.colorScheme.background
    // Live drag value read only in graphicsLayer (no recomposition while dragging).
    var dragOffset by remember { mutableFloatStateOf(0f) }
    val dragJob = remember { mutableStateOf<Job?>(null) }

    LaunchedEffect(trackId) {
        dragJob.value?.cancel()
        dragOffset = 0f
    }

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .zIndex(1f),
    ) {
        val isDark = background.luminance() < 0.5f
        val seed = backgroundSeed ?: MaterialTheme.colorScheme.surfaceVariant
        val topTint = lerp(background, seed, if (isDark) 0.42f else 0.58f)
        val midTint = lerp(background, seed, if (isDark) 0.28f else 0.36f)
        val softTint = lerp(background, seed, 0.10f)
        val playerSize = minOf(maxWidth - 24.dp, maxHeight * 0.50f).coerceAtLeast(200.dp)

        Box(
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    translationY = dragOffset
                    // Keep clip/shape/shadow static while dragging; toggling them near
                    // offset 0 can invalidate the content layer and leave only its shadow.
                    shadowElevation = drawerElevationPx
                    shape = drawerShape
                    clip = true
                }
                .background(
                    Brush.verticalGradient(
                        listOf(topTint, midTint, softTint, background),
                    ),
                )
                .pointerInput(trackId, showLyrics) {
                    if (showLyrics) return@pointerInput
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        dragJob.value?.cancel()
                        val startOffset = dragOffset
                        val screenHeight = size.height.toFloat()
                        var totalY = 0f
                        var moved = false
                        while (true) {
                            val event = awaitPointerEvent(PointerEventPass.Initial)
                            val change = event.changes.firstOrNull { it.id == down.id } ?: break
                            if (!change.pressed) break
                            val dy = change.positionChange().y
                            if (dy != 0f) {
                                totalY += dy
                                if (!moved && totalY > viewConfiguration.touchSlop) moved = true
                                if (moved) {
                                    change.consume()
                                    dragOffset = (startOffset + totalY).coerceAtLeast(0f)
                                }
                            }
                        }
                        if (dragOffset > 0f) {
                            val dismiss = moved && dragOffset > swipeThreshold
                            val target = if (dismiss) screenHeight else 0f
                            dragJob.value = scope.launch {
                                val anim = Animatable(dragOffset)
                                anim.animateTo(
                                    targetValue = target,
                                    animationSpec = if (dismiss) {
                                        tween(160, easing = FastOutLinearInEasing)
                                    } else {
                                        tween(240, easing = FastOutSlowInEasing)
                                    },
                                ) {
                                    dragOffset = value
                                }
                                if (dismiss) onBack()
                            }
                        }
                    }
                }
                .statusBarsPadding()
                .navigationBarsPadding(),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 12.dp),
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

                if (!showLyrics) {
                    Spacer(Modifier.weight(1f))
                    VinylRecordPlayer(
                        playerSize = playerSize,
                        coverUrl = coverUrl,
                        playing = state.isPlaying,
                        onClick = { showLyrics = true },
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                    )
                    Spacer(Modifier.weight(1f))
                } else {
                    LyricsPanel(
                        lyricsText = lyricsText,
                        lyricsError = lyricsError,
                        positionMs = state.positionMs,
                        onRetry = {
                            lyricsText = null
                            lyricsError = null
                            lyricsRetry++
                        },
                        onShowRecord = { showLyrics = false },
                        modifier = Modifier.fillMaxWidth().weight(1f),
                    )
                }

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
    }

    if (showQueue) {
        ModalBottomSheet(
            onDismissRequest = { showQueue = false },
            sheetState = queueSheetState,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .fillMaxHeight(0.90f)
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 12.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val totalLabel = if (state.queueTotal > state.queue.size) "${state.queue.size}/${state.queueTotal}" else "${state.queue.size}"
                    Text(
                        "播放队列（$totalLabel）",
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
                    LazyColumn(
                        modifier = Modifier.fillMaxWidth().weight(1f),
                        state = queueListState,
                    ) {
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
                        if (state.hasMoreQueue) {
                            item(key = "queue_load_more") {
                                LaunchedEffect(state.queue.size) {
                                    if (!state.isLoadingMoreQueue) container.playback.loadMoreQueue()
                                }
                                if (state.isLoadingMoreQueue) {
                                    LoadingBox()
                                } else {
                                    TextButton(
                                        onClick = { container.playback.loadMoreQueue() },
                                        modifier = Modifier.fillMaxWidth(),
                                    ) { Text("加载更多歌曲") }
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
private fun VinylRecordPlayer(
    playerSize: Dp,
    coverUrl: String,
    playing: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val recordCenterY = playerSize * 0.56f
    val outerRadius = playerSize * 0.415f
    val vinylRadius = playerSize * 0.385f
    val labelSize = playerSize * 0.49f
    val labelOffsetX = playerSize * 0.5f - labelSize / 2f
    val labelOffsetY = recordCenterY - labelSize / 2f
    // Reference style: tonearm pivots at the top center; playing rests on the record,
    // pausing swings it up to the right and off the vinyl.
    val armAngle by animateFloatAsState(
        targetValue = if (playing) 0f else -30f,
        animationSpec = tween(durationMillis = 520, easing = FastOutSlowInEasing),
        label = "tonearmAngle",
    )
    val interactionSource = remember { MutableInteractionSource() }

    Box(
        modifier = modifier
            .size(playerSize)
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                onClick = onClick,
            ),
        contentAlignment = Alignment.TopStart,
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val center = Offset(size.width * 0.5f, size.height * 0.56f)
            // Soft drop shadow and outer charcoal platter ring.
            drawCircle(
                color = Color.Black.copy(alpha = 0.22f),
                radius = outerRadius.toPx() + 2.dp.toPx(),
                center = Offset(center.x, center.y + 3.dp.toPx()),
            )
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(Color(0xFF303033), Color(0xFF1F1F22)),
                    center = center,
                    radius = outerRadius.toPx(),
                ),
                radius = outerRadius.toPx(),
                center = center,
            )
            drawCircle(
                color = Color.White.copy(alpha = 0.06f),
                radius = outerRadius.toPx(),
                center = center,
                style = Stroke(width = 1.2.dp.toPx()),
            )
            // Inner black vinyl disc.
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(Color(0xFF1B1B1E), Color(0xFF0B0B0D)),
                    center = center,
                    radius = vinylRadius.toPx(),
                ),
                radius = vinylRadius.toPx(),
                center = center,
            )
            drawCircle(
                color = Color.Black.copy(alpha = 0.45f),
                radius = vinylRadius.toPx(),
                center = center,
                style = Stroke(width = 1.dp.toPx()),
            )
            // Subtle concentric grooves.
            for (factor in listOf(0.94f, 0.88f, 0.82f, 0.76f, 0.70f)) {
                drawCircle(
                    color = Color.White.copy(alpha = 0.045f),
                    radius = vinylRadius.toPx() * factor,
                    center = center,
                    style = Stroke(width = 0.9.dp.toPx()),
                )
            }
        }

        // Album cover as the large circular center label.
        Box(
            modifier = Modifier
                .offset(x = labelOffsetX, y = labelOffsetY)
                .size(labelSize)
                .clip(CircleShape),
        ) {
            CoverImage(url = coverUrl, modifier = Modifier.fillMaxSize(), corner = 0.dp)
            Box(Modifier.matchParentSize().border(1.5.dp, Color.Black.copy(alpha = 0.35f), CircleShape))
        }

        Canvas(Modifier.fillMaxSize()) {
            drawTonearm(armAngle)
        }
    }
}

private fun DrawScope.drawTonearm(angleDeg: Float) {
    val s = size.minDimension
    val pivot = Offset(s * 0.50f, s * 0.045f)
    val armWidth = s * 0.0135f
    val tipX = pivot.x + s * 0.155f
    val tipY = pivot.y + s * 0.29f

    val armPath = Path().apply {
        moveTo(pivot.x, pivot.y)
        cubicTo(
            pivot.x + s * 0.010f, pivot.y + s * 0.115f,
            pivot.x + s * 0.070f, pivot.y + s * 0.200f,
            tipX, tipY,
        )
    }

    rotate(degrees = angleDeg, pivot = pivot) {
        // Soft shadow under the arm.
        translate(left = 1.5.dp.toPx(), top = 2.dp.toPx()) {
            drawPath(
                path = armPath,
                color = Color.Black.copy(alpha = 0.35f),
                style = Stroke(width = armWidth * 1.35f, cap = StrokeCap.Round, join = StrokeJoin.Round),
            )
        }
        drawPath(
            path = armPath,
            color = Color(0xFFF2F2F3),
            style = Stroke(width = armWidth, cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
        // White headshell / cartridge aligned with the arm direction (~62 degrees).
        val tip = Offset(tipX, tipY)
        rotate(degrees = 62f, pivot = tip) {
            drawRoundRect(
                color = Color(0xFFF2F2F3),
                topLeft = Offset(tip.x - s * 0.018f, tip.y - armWidth * 0.95f),
                size = Size(s * 0.082f, armWidth * 1.9f),
                cornerRadius = CornerRadius(armWidth * 0.55f),
            )
            // Cartridge detail slots.
            drawLine(
                color = Color(0xFFBDBDC4),
                start = Offset(tip.x + s * 0.032f, tip.y - armWidth * 0.65f),
                end = Offset(tip.x + s * 0.032f, tip.y + armWidth * 0.65f),
                strokeWidth = s * 0.004f,
                cap = StrokeCap.Round,
            )
            drawLine(
                color = Color(0xFFBDBDC4),
                start = Offset(tip.x + s * 0.046f, tip.y - armWidth * 0.65f),
                end = Offset(tip.x + s * 0.046f, tip.y + armWidth * 0.65f),
                strokeWidth = s * 0.004f,
                cap = StrokeCap.Round,
            )
            // Stylus tip.
            drawLine(
                color = Color(0xFFE4E4E7),
                start = Offset(tip.x + s * 0.054f, tip.y),
                end = Offset(tip.x + s * 0.070f, tip.y + s * 0.022f),
                strokeWidth = s * 0.005f,
                cap = StrokeCap.Round,
            )
        }
    }

    // Pivot base and white knob on top.
    drawCircle(Color.Black.copy(alpha = 0.30f), radius = s * 0.039f, center = Offset(pivot.x, pivot.y + 1.5.dp.toPx()))
    drawCircle(Color(0xFF2B2B2F), radius = s * 0.038f, center = pivot)
    drawCircle(
        color = Color.White.copy(alpha = 0.10f),
        radius = s * 0.038f,
        center = pivot,
        style = Stroke(width = 1.dp.toPx()),
    )
    drawCircle(Color(0xFF141416), radius = s * 0.031f, center = pivot)
    drawCircle(Color(0xFFEEEEEF), radius = s * 0.024f, center = pivot)
    drawCircle(Color(0xFFC9C9CE), radius = s * 0.008f, center = pivot)
}

@Composable
private fun LyricsPanel(
    lyricsText: String?,
    lyricsError: String?,
    positionMs: Long,
    onRetry: () -> Unit,
    onShowRecord: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val lines = remember(lyricsText) { LrcParser.parse(lyricsText.orEmpty()) }
    val lastUserScrollAt = remember { longArrayOf(0L) }

    Box(modifier = modifier) {
        // Make the whole lyrics panel clickable to return to record on clicks outside text
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onShowRecord,
                )
                .padding(top = 44.dp, bottom = 16.dp),
            contentAlignment = Alignment.Center,
        ) {
            when {
                lyricsError != null -> {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(lyricsError, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                        TextButton(onClick = onRetry) { Text("重试") }
                    }
                }
                lyricsText == null -> {
                    CircularProgressIndicator(
                        modifier = Modifier.size(28.dp),
                        strokeWidth = 3.dp,
                    )
                }
                lines.isEmpty() -> {
                    val plain = lyricsText.trim()
                    if (plain.isEmpty()) {
                        Text(
                            "暂无歌词",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.bodyLarge,
                        )
                    } else {
                        Text(
                            plain,
                            color = MaterialTheme.colorScheme.onSurface,
                            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 17.sp, lineHeight = 27.sp),
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(horizontal = 8.dp),
                        )
                    }
                }
                else -> {
                    val currentIndex = LrcParser.currentIndex(lines, positionMs)
                    val listState = rememberLazyListState()
                    LaunchedEffect(currentIndex) {
                        if (currentIndex >= 0 && System.currentTimeMillis() - lastUserScrollAt[0] > 4000L) {
                            listState.animateScrollToItem((currentIndex - 2).coerceAtLeast(0))
                        }
                    }
                    SyncedLyricsList(
                        lines = lines,
                        currentIndex = currentIndex,
                        listState = listState,
                        onUserScroll = { lastUserScrollAt[0] = System.currentTimeMillis() },
                        onLineClick = onShowRecord,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
            }
        }

        Row(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 2.dp, end = 2.dp)
                .clip(RoundedCornerShape(50))
                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.85f))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onShowRecord,
                )
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                Icons.Default.Album,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(15.dp),
            )
            Spacer(Modifier.width(4.dp))
            Text(
                "唱片",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.labelSmall,
            )
        }
    }
}

@Composable
private fun SyncedLyricsList(
    lines: List<LrcLine>,
    currentIndex: Int,
    listState: LazyListState,
    onUserScroll: () -> Unit,
    onLineClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    LazyColumn(
        state = listState,
        modifier = modifier.pointerInput(Unit) {
            awaitPointerEventScope {
                while (true) {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    if (event.changes.any { it.pressed && abs(it.positionChange().y) > 0f }) {
                        onUserScroll()
                    }
                }
            }
        },
        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        itemsIndexed(lines) { index, line ->
            val active = index == currentIndex
            val interactionSource = remember { MutableInteractionSource() }
            Text(
                text = line.text.ifBlank { "♪" },
                color = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.78f),
                fontWeight = if (active) FontWeight.Bold else FontWeight.Normal,
                style = if (active) {
                    MaterialTheme.typography.titleMedium.copy(fontSize = 21.sp, lineHeight = 29.sp)
                } else {
                    MaterialTheme.typography.bodyLarge.copy(fontSize = 17.sp, lineHeight = 25.sp)
                },
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(
                        interactionSource = interactionSource,
                        indication = null,
                        onClick = onLineClick,
                    )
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
