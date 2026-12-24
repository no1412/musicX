package com.musicx.app.ui.screens

import android.widget.Toast
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.QueueMusic
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.musicx.app.core.model.HistoryEntry
import com.musicx.app.core.model.HistoryRanking
import com.musicx.app.core.model.Track
import com.musicx.app.core.model.User
import com.musicx.app.playback.QueueSource
import com.musicx.app.playback.QueueSourceKind
import com.musicx.app.ui.components.AvatarImage
import com.musicx.app.ui.components.EmptyBox
import com.musicx.app.ui.components.ErrorBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.TrackRow
import com.musicx.app.ui.formatDateTime
import com.musicx.app.ui.formatDuration
import kotlinx.coroutines.launch

@Composable
fun MineScreen(
    user: User,
    libraryCount: Int,
    onOpenFavorites: () -> Unit,
    onOpenHistory: () -> Unit,
    onOpenRankings: () -> Unit,
    onOpenPlaylists: () -> Unit,
    onOpenSettings: () -> Unit,
    onLogout: () -> Unit,
) {
    var confirmLogout by remember { mutableStateOf(false) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            Card(
                modifier = Modifier.fillMaxWidth().padding(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            ) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    AvatarImage(user = user, size = 64.dp)
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            user.displayName.ifBlank { user.username },
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            "@${user.username}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            if (user.role == "admin") "管理员 · 可访问 $libraryCount 个媒体库" else "普通用户 · 可访问 $libraryCount 个媒体库",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
        item { MineMenuItem(Icons.Default.Favorite, "我的收藏", "收藏的歌曲", onOpenFavorites) }
        item { MineMenuItem(Icons.Default.History, "最近播放", "最近听过的歌曲与排行", onOpenHistory) }
        item { MineMenuItem(Icons.Default.BarChart, "听歌排行", "按播放次数排序", onOpenRankings) }
        item { MineMenuItem(Icons.Default.QueueMusic, "我的歌单", "创建和管理歌单", onOpenPlaylists) }
        item { MineMenuItem(Icons.Default.Settings, "设置", "账号、播放与外观", onOpenSettings) }
        item {
            OutlinedButton(
                onClick = { confirmLogout = true },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            ) {
                Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = null)
                Spacer(Modifier.width(6.dp))
                Text("退出登录")
            }
        }
    }
    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("退出登录") },
            text = { Text("退出后将停止播放并清除本机登录状态，播放队列会按账号保留。") },
            confirmButton = {
                TextButton(onClick = { confirmLogout = false; onLogout() }) { Text("退出", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text("取消") } },
        )
    }
}

@Composable
private fun MineMenuItem(icon: ImageVector, title: String, subtitle: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 20.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.Medium)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
fun FavoritesScreen(onBack: () -> Unit, onOpenNowPlaying: () -> Unit) {
    val container = LocalAppContainer.current
    val items = remember { mutableStateListOf<Track>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableStateOf(0) }

    suspend fun loadNext() {
        if (loading) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.favorites(page = next, pageSize = 60)
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(reloadKey) {
        if (items.isEmpty()) loadNext()
    }

    Column(Modifier.fillMaxSize()) {
        ListHeader("我的收藏", onBack) {
            if (items.isNotEmpty()) {
                val source = QueueSource(
                    kind = QueueSourceKind.Favorites,
                    nextPage = page + 1,
                    pageSize = 60,
                    total = total,
                )
                TextButton(onClick = {
                    container.playback.playTracks(items.toList(), 0, source = source)
                    onOpenNowPlaying()
                }) { Text("播放全部") }
                IconButton(onClick = {
                    container.playback.playTracks(items.toList(), 0, shuffled = true, source = source)
                    onOpenNowPlaying()
                }) { Icon(Icons.Default.Shuffle, contentDescription = "随机播放") }
            }
        }
        when {
            items.isEmpty() && loading -> LoadingBox()
            items.isEmpty() && error != null -> ErrorBox(error, onRetry = { reloadKey++ })
            items.isEmpty() -> EmptyBox("还没有收藏的歌曲")
            else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 20.dp)) {
                item {
                    Text(
                        "共 $total 首",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                    )
                }
                itemsIndexed(items, key = { _, t -> t.id }) { index, track ->
                    TrackRow(
                        track = track,
                        onClick = {
                            container.playback.playTracks(
                                items.toList(),
                                index,
                                source = QueueSource(
                                    kind = QueueSourceKind.Favorites,
                                    nextPage = page + 1,
                                    pageSize = 60,
                                    total = total,
                                ),
                            )
                            onOpenNowPlaying()
                        },
                        onFavoriteChanged = { fav ->
                            if (!fav) {
                                items.removeAll { it.id == track.id }
                                total = (total - 1).coerceAtLeast(0)
                            }
                        },
                    )
                }
                if (items.size < total) {
                    item {
                        LaunchedEffect(items.size) { loadNext() }
                        if (error != null) ErrorBox(error, onRetry = { reloadKey++ }) else LoadingBox()
                    }
                }
            }
        }
    }
}

@Composable
fun HistoryScreen(onBack: () -> Unit, onOpenNowPlaying: () -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val items = remember { mutableStateListOf<HistoryEntry>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableStateOf(0) }
    var confirmClear by remember { mutableStateOf(false) }

    suspend fun loadNext() {
        if (loading) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.history(page = next, pageSize = 60)
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(reloadKey) { loadNext() }

    Column(Modifier.fillMaxSize()) {
        ListHeader("最近播放", onBack) {
            if (items.isNotEmpty()) {
                TextButton(onClick = {
                    container.playback.playTracks(
                        items.map { it.track },
                        0,
                        source = QueueSource(
                            kind = QueueSourceKind.History,
                            nextPage = page + 1,
                            pageSize = 60,
                            total = total,
                        ),
                    )
                    onOpenNowPlaying()
                }) { Text("播放全部") }
                TextButton(onClick = { confirmClear = true }) { Text("清空", color = MaterialTheme.colorScheme.error) }
            }
        }
        when {
            items.isEmpty() && loading -> LoadingBox()
            items.isEmpty() && error != null -> ErrorBox(error, onRetry = { reloadKey++ })
            items.isEmpty() -> EmptyBox("还没有播放记录")
            else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 20.dp)) {
                itemsIndexed(items, key = { _, e -> e.id }) { index, entry ->
                    val tracks = items.map { it.track }
                    TrackRow(
                        track = entry.track,
                        subtitle = "播放于 ${formatDateTime(entry.playedAt)}" +
                            if (entry.msPlayed > 0) " · ${formatDuration(entry.msPlayed)}" else "",
                        onClick = {
                            container.playback.playTracks(
                                tracks,
                                index,
                                source = QueueSource(
                                    kind = QueueSourceKind.History,
                                    nextPage = page + 1,
                                    pageSize = 60,
                                    total = total,
                                ),
                            )
                            onOpenNowPlaying()
                        },
                    )
                }
                if (items.size < total) {
                    item {
                        LaunchedEffect(items.size) { loadNext() }
                        if (error != null) ErrorBox(error, onRetry = { reloadKey++ }) else LoadingBox()
                    }
                }
            }
        }
    }
    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("清空最近播放") },
            text = { Text("清空播放记录不会重置听歌排行。确定继续吗？") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClear = false
                    scope.launch {
                        try {
                            container.api.clearHistory()
                            items.clear()
                            total = 0
                            page = 0
                            Toast.makeText(context, "已清空播放记录", Toast.LENGTH_SHORT).show()
                        } catch (e: Exception) {
                            Toast.makeText(context, e.message ?: "清空失败", Toast.LENGTH_SHORT).show()
                        }
                    }
                }) { Text("清空", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("取消") } },
        )
    }
}

@Composable
fun RankingsScreen(onBack: () -> Unit, onOpenNowPlaying: () -> Unit) {
    val container = LocalAppContainer.current
    val items = remember { mutableStateListOf<HistoryRanking>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableStateOf(0) }

    suspend fun loadNext() {
        if (loading) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.rankings(page = next, pageSize = 60)
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(reloadKey) { if (items.isEmpty() || reloadKey > 0) loadNext() }

    Column(Modifier.fillMaxSize()) {
        ListHeader("听歌排行", onBack) {
            if (items.isNotEmpty()) {
                TextButton(onClick = {
                    container.playback.playTracks(
                        items.map { it.track },
                        0,
                        source = QueueSource(
                            kind = QueueSourceKind.Rankings,
                            nextPage = page + 1,
                            pageSize = 60,
                            total = total,
                        ),
                    )
                    onOpenNowPlaying()
                }) { Text("播放全部") }
            }
        }
        when {
            items.isEmpty() && loading -> LoadingBox()
            items.isEmpty() && error != null -> ErrorBox(error, onRetry = {
                items.clear()
                page = 0
                loading = false
                reloadKey++
            })
            items.isEmpty() -> EmptyBox("还没有排行数据")
            else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 20.dp)) {
                itemsIndexed(items, key = { _, r -> r.track.id }) { index, ranking ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "${index + 1}",
                            modifier = Modifier.width(36.dp).padding(start = 12.dp),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = if (index < 3) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        TrackRow(
                            track = ranking.track,
                            modifier = Modifier.weight(1f),
                            subtitle = "播放 ${ranking.playCount} 次" +
                                if (ranking.totalMsPlayed > 0) " · 累计 ${formatDuration(ranking.totalMsPlayed)}" else "",
                            onClick = {
                                container.playback.playTracks(
                                    items.map { it.track },
                                    index,
                                    source = QueueSource(
                                        kind = QueueSourceKind.Rankings,
                                        nextPage = page + 1,
                                        pageSize = 60,
                                        total = total,
                                    ),
                                )
                                onOpenNowPlaying()
                            },
                        )
                    }
                }
                if (items.size < total) {
                    item {
                        LaunchedEffect(items.size) { loadNext() }
                        if (error != null) ErrorBox(error, onRetry = { reloadKey++ }) else LoadingBox()
                    }
                }
            }
        }
    }
}

@Composable
private fun ListHeader(title: String, onBack: () -> Unit, actions: @Composable () -> Unit = {}) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
        actions()
    }
}
