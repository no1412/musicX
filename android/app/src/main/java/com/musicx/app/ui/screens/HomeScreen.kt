package com.musicx.app.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.musicx.app.core.model.HomeData
import com.musicx.app.core.model.Track
import com.musicx.app.playback.QueueSource
import com.musicx.app.playback.QueueSourceKind
import com.musicx.app.ui.components.AlbumCard
import com.musicx.app.ui.components.CoverImage
import com.musicx.app.ui.components.EmptyBox
import com.musicx.app.ui.components.ErrorBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.PlaylistCard
import com.musicx.app.ui.components.SectionHeader
import com.musicx.app.ui.components.TrackRow
import com.musicx.app.ui.components.trackCoverPath
import kotlinx.coroutines.launch

@Composable
fun HomeScreen(
    displayName: String,
    onOpenAlbum: (String) -> Unit,
    onOpenArtist: (String) -> Unit,
    onOpenPlaylist: (String) -> Unit,
    onOpenNowPlaying: () -> Unit,
) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<HomeData?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var reloadKey by remember { mutableStateOf(0) }

    LaunchedEffect(reloadKey) {
        loading = data == null
        error = null
        try {
            data = container.api.home()
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            loading = false
        }
    }

    when {
        loading && data == null -> LoadingBox(Modifier.fillMaxSize())
        error != null && data == null -> ErrorBox(error, onRetry = { reloadKey++ }, modifier = Modifier.fillMaxSize())
        data == null -> EmptyBox("暂无数据", Modifier.fillMaxSize())
        else -> {
            val home = data!!
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                item {
                    Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                        Text("MusicX", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text(
                            if (displayName.isNotBlank()) "你好，$displayName" else "开始享受音乐",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.height(12.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            StatCard("歌曲", home.stats.tracks, Modifier.weight(1f))
                            StatCard("专辑", home.stats.albums, Modifier.weight(1f))
                            StatCard("歌手", home.stats.artists, Modifier.weight(1f))
                            StatCard("歌单", home.stats.playlists, Modifier.weight(1f))
                        }
                        Spacer(Modifier.height(12.dp))
                        Button(
                            onClick = {
                                container.playback.playRandomAll()
                                onOpenNowPlaying()
                            },
                            modifier = Modifier.fillMaxWidth().height(44.dp),
                        ) {
                            Icon(Icons.Default.Shuffle, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text("随机播放全部")
                        }
                    }
                }

                if (home.continueListening.isNotEmpty()) {
                    item { SectionHeader("继续收听") }
                    item {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(home.continueListening, key = { it.id }) { track ->
                                ContinueCard(track) {
                                    val idx = home.continueListening.indexOfFirst { it.id == track.id }
                                    val startAt = container.playback.resumePositionMs(track.progressMs, track.durationMs)
                                    container.playback.playTracks(home.continueListening, idx, startAtMs = startAt)
                                    onOpenNowPlaying()
                                }
                            }
                        }
                    }
                }

                if (home.recentTracks.isNotEmpty()) {
                    item {
                        SectionHeader("最近添加") {
                            TextButton(onClick = {
                                container.playback.playTracks(
                                    home.recentTracks,
                                    0,
                                    source = QueueSource(
                                        kind = QueueSourceKind.Tracks,
                                        nextPage = 2,
                                        pageSize = 12,
                                        total = home.stats.tracks,
                                        sort = "recent",
                                    ),
                                )
                                onOpenNowPlaying()
                            }) { Text("播放全部") }
                        }
                    }
                    itemsIndexed(home.recentTracks.take(6), key = { _, t -> "recent_${t.id}" }) { index, track ->
                        TrackRow(track = track, onClick = {
                            container.playback.playTracks(
                                home.recentTracks,
                                index,
                                source = QueueSource(
                                    kind = QueueSourceKind.Tracks,
                                    nextPage = 2,
                                    pageSize = 12,
                                    total = home.stats.tracks,
                                    sort = "recent",
                                ),
                            )
                            onOpenNowPlaying()
                        })
                    }
                }

                if (home.albums.isNotEmpty()) {
                    item { SectionHeader("专辑") }
                    item {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            items(home.albums, key = { it.id }) { album ->
                                AlbumCard(
                                    album = album,
                                    onClick = { onOpenAlbum(album.id) },
                                    modifier = Modifier.width(150.dp),
                                )
                            }
                        }
                    }
                }

                if (home.playlists.isNotEmpty()) {
                    item { SectionHeader("歌单") }
                    item {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            items(home.playlists, key = { it.id }) { p ->
                                PlaylistCard(
                                    playlist = p,
                                    onClick = { onOpenPlaylist(p.id) },
                                    modifier = Modifier.width(150.dp),
                                )
                            }
                        }
                    }
                }

                if (home.recentTracks.isEmpty() && home.continueListening.isEmpty() && home.albums.isEmpty()) {
                    item { EmptyBox("音乐库还是空的，请让管理员在网页端扫描音乐库") }
                }

                if (error != null && data != null) {
                    item { ErrorBox(error, onRetry = { reloadKey++ }) }
                }
            }
        }
    }
}

@Composable
private fun StatCard(label: String, value: Int, modifier: Modifier = Modifier) {
    Card(
        modifier = modifier,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(10.dp),
    ) {
        Column(
            modifier = Modifier.padding(vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(value.toString(), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun ContinueCard(track: Track, onClick: () -> Unit) {
    val container = LocalAppContainer.current
    val cover = remember(track.id) {
        if (track.hasCover) container.api.absolute(trackCoverPath(track.id, 160)) else ""
    }
    Card(
        modifier = Modifier.width(240.dp).clickable(onClick = onClick),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(12.dp),
    ) {
        Column(Modifier.padding(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                CoverImage(url = cover, modifier = Modifier.size(52.dp), corner = 8.dp)
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(track.title, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        track.artistDisplay.ifBlank { "未知歌手" },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.height(8.dp))
            val progress = if (track.durationMs > 0) (track.progressMs.toFloat() / track.durationMs).coerceIn(0f, 1f) else 0f
            LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
        }
    }
}
