package com.musicx.app.ui.screens

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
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
import androidx.compose.material3.Slider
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.musicx.app.playback.RepeatMode
import com.musicx.app.playback.SourceMode
import com.musicx.app.ui.components.AddToPlaylistSheet
import com.musicx.app.ui.components.CoverImage
import com.musicx.app.ui.components.EmptyBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.TrackInfoDialog
import com.musicx.app.ui.components.trackCoverPath
import com.musicx.app.ui.formatDuration
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NowPlayingScreen(onBack: () -> Unit) {
    val container = LocalAppContainer.current
    val state by container.playback.state.collectAsState()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var showQueue by remember { mutableStateOf(false) }
    var showLyrics by remember { mutableStateOf(false) }
    var showAdd by remember { mutableStateOf(false) }
    var showInfo by remember { mutableStateOf(false) }
    var showSleepTimer by remember { mutableStateOf(false) }
    var confirmClearQueue by remember { mutableStateOf(false) }
    var dragValue by remember { mutableStateOf<Float?>(null) }
    val queueListState = rememberLazyListState()

    LaunchedEffect(showQueue, state.index, state.queue.size) {
        if (showQueue && state.queue.isNotEmpty()) {
            val target = (state.index - 2).coerceAtLeast(0).coerceAtMost(state.queue.lastIndex)
            queueListState.scrollToItem(target)
        }
    }

    val track = state.current
    if (track == null) {
        Column(Modifier.fillMaxSize()) {
            Row(Modifier.padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
                Text("正在播放", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
            EmptyBox("当前没有正在播放的歌曲")
        }
        return
    }

    val duration = state.durationMs.takeIf { it > 0 } ?: track.durationMs
    val position = dragValue?.toLong() ?: state.positionMs
    val coverUrl = remember(track.id, track.hasCover) {
        if (track.hasCover) container.api.absolute(trackCoverPath(track.id, 800)) else ""
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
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
            IconButton(onClick = { showQueue = true }) { Icon(Icons.Default.QueueMusic, contentDescription = "播放队列") }
        }

        Spacer(Modifier.height(10.dp))
        CoverImage(
            url = coverUrl,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).aspectRatio(1f),
            corner = 16.dp,
        )
        Spacer(Modifier.height(18.dp))

        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    track.title.ifBlank { "未知歌曲" },
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    listOf(track.artistDisplay.ifBlank { "未知歌手" }, track.albumTitle)
                        .filter { it.isNotBlank() }
                        .joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            IconButton(onClick = {
                val target = !track.isFavorite
                scope.launch {
                    try {
                        if (target) container.api.favorite(track.id) else container.api.unfavorite(track.id)
                        container.playback.updateFavorite(track.id, target)
                    } catch (e: Exception) {
                        Toast.makeText(context, e.message ?: "操作失败", Toast.LENGTH_SHORT).show()
                    }
                }
            }) {
                Icon(
                    if (track.isFavorite) Icons.Default.Favorite else Icons.Default.FavoriteBorder,
                    contentDescription = if (track.isFavorite) "取消收藏" else "收藏",
                    tint = if (track.isFavorite) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        Spacer(Modifier.height(10.dp))
        val sliderMax = (if (duration > 0) duration else 1L).toFloat()
        Slider(
            value = position.toFloat().coerceIn(0f, sliderMax),
            onValueChange = { dragValue = it },
            onValueChangeFinished = {
                dragValue?.let { container.playback.seekTo(it.toLong()) }
                dragValue = null
            },
            valueRange = 0f..sliderMax,
            enabled = duration > 0,
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(formatDuration(position), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(formatDuration(duration), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        val errorText = state.error
        if (errorText != null) {
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(errorText, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                TextButton(onClick = { container.playback.togglePlayPause() }) { Text("重试") }
            }
        } else if (state.isLoading || state.mode == SourceMode.Transcode) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = when {
                    state.isLoading && state.mode == SourceMode.Transcode -> "转码加载中…"
                    state.isLoading -> "缓冲中…"
                    else -> "转码播放 · MP3"
                },
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.fillMaxWidth(),
                textAlign = TextAlign.Center,
            )
        }

        Spacer(Modifier.height(8.dp))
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
            IconButton(onClick = { container.playback.previous() }, modifier = Modifier.size(52.dp)) {
                Icon(Icons.Default.SkipPrevious, contentDescription = "上一首", modifier = Modifier.size(36.dp))
            }
            FilledIconButton(
                onClick = { container.playback.togglePlayPause() },
                modifier = Modifier.size(68.dp),
                colors = IconButtonDefaults.filledIconButtonColors(containerColor = MaterialTheme.colorScheme.primary),
            ) {
                if (state.isLoading) {
                    CircularProgressIndicator(color = MaterialTheme.colorScheme.onPrimary, strokeWidth = 3.dp, modifier = Modifier.size(28.dp))
                } else {
                    Icon(
                        if (state.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                        contentDescription = if (state.isPlaying) "暂停" else "播放",
                        modifier = Modifier.size(38.dp),
                    )
                }
            }
            IconButton(onClick = { container.playback.next() }, modifier = Modifier.size(52.dp)) {
                Icon(Icons.Default.SkipNext, contentDescription = "下一首", modifier = Modifier.size(36.dp))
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
            modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
        ) {
            IconButton(onClick = { showAdd = true }) { Icon(Icons.Default.PlaylistAdd, contentDescription = "添加到歌单") }
            IconButton(onClick = { showLyrics = true }) { Icon(Icons.Default.Lyrics, contentDescription = "歌词") }
            IconButton(onClick = { showSleepTimer = true }) {
                Icon(
                    Icons.Default.Bedtime,
                    contentDescription = "定时关闭",
                    tint = if (state.sleepTimerRemainingMs > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            IconButton(onClick = { showInfo = true }) { Icon(Icons.Default.Info, contentDescription = "歌曲信息") }
        }
        Spacer(Modifier.height(16.dp))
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
                            val current = index == state.index
                            val cover = remember(qTrack.id) {
                                if (qTrack.hasCover) container.api.absolute(trackCoverPath(qTrack.id, 120)) else ""
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        container.playback.playAt(index)
                                    }
                                    .padding(vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CoverImage(cover, Modifier.size(44.dp), corner = 6.dp)
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        qTrack.title.ifBlank { "未知歌曲" },
                                        fontWeight = if (current) FontWeight.Bold else FontWeight.Normal,
                                        color = if (current) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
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

    if (showLyrics) {
        LyricsSheet(trackId = track.id, title = track.title, onDismiss = { showLyrics = false })
    }
    if (showAdd) {
        AddToPlaylistSheet(track = track, onDismiss = { showAdd = false })
    }
    if (showInfo) {
        TrackInfoDialog(track = track, onDismiss = { showInfo = false })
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LyricsSheet(trackId: String, title: String, onDismiss: () -> Unit) {
    val container = LocalAppContainer.current
    var lyrics by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(trackId) {
        try {
            lyrics = container.api.lyrics(trackId).lyrics
        } catch (e: Exception) {
            error = e.message ?: "歌词加载失败"
        }
    }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 32.dp)
                .heightIn(max = 560.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(12.dp))
            when {
                error != null -> Text(error!!, color = MaterialTheme.colorScheme.error)
                lyrics == null -> LoadingBox()
                lyrics!!.isBlank() -> EmptyBox("暂无歌词")
                else -> Text(
                    lyrics!!,
                    style = MaterialTheme.typography.bodyLarge,
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                )
            }
        }
    }
}
