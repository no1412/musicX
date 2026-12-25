package com.musicx.app.ui.screens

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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.musicx.app.core.model.AlbumDetail
import com.musicx.app.core.model.ArtistDetail
import com.musicx.app.ui.components.AlbumCard
import com.musicx.app.ui.components.CoverImage
import com.musicx.app.ui.components.EmptyBox
import com.musicx.app.ui.components.ErrorBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.SectionHeader
import com.musicx.app.ui.components.TrackRow
import com.musicx.app.ui.components.albumCoverPath
import com.musicx.app.ui.components.artistCoverPath
import com.musicx.app.ui.formatDuration

@Composable
fun AlbumDetailScreen(
    albumId: String,
    onBack: () -> Unit,
    onOpenNowPlaying: () -> Unit,
) {
    val container = LocalAppContainer.current
    var detail by remember { mutableStateOf<AlbumDetail?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableStateOf(0) }

    LaunchedEffect(albumId, reloadKey) {
        error = null
        try {
            detail = container.api.album(albumId)
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
            Text("专辑", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        }
        when {
            error != null && detail == null -> ErrorBox(error, onRetry = { reloadKey++ })
            detail == null -> LoadingBox()
            else -> {
                val d = detail!!
                val album = d.album
                val tracks = d.tracks
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                    item {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                CoverImage(
                                    url = container.api.absolute(albumCoverPath(album.id, 600)),
                                    modifier = Modifier.size(132.dp),
                                    corner = 12.dp,
                                )
                                Spacer(Modifier.width(16.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        album.title.ifBlank { "未知专辑" },
                                        style = MaterialTheme.typography.titleLarge,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Spacer(Modifier.height(4.dp))
                                    Text(album.albumArtist.ifBlank { "未知歌手" }, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        listOfNotNull(
                                            if (album.year > 0) "${album.year} 年" else null,
                                            "${album.trackCount} 首",
                                            formatDuration(album.durationMs).takeIf { album.durationMs > 0 },
                                        ).joinToString(" · "),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                            Spacer(Modifier.height(14.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(
                                    onClick = {
                                        if (tracks.isNotEmpty()) {
                                            container.playback.playTracks(tracks, 0)
                                            onOpenNowPlaying()
                                        }
                                    },
                                    enabled = tracks.isNotEmpty(),
                                    modifier = Modifier.weight(1f),
                                ) { Text("播放全部") }
                                OutlinedButton(
                                    onClick = {
                                        if (tracks.isNotEmpty()) {
                                            container.playback.playTracks(tracks, 0, shuffled = true)
                                            onOpenNowPlaying()
                                        }
                                    },
                                    enabled = tracks.isNotEmpty(),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Icon(Icons.Default.Shuffle, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("随机播放")
                                }
                            }
                        }
                    }
                    if (tracks.isEmpty()) {
                        item { EmptyBox("专辑里没有可播放的歌曲") }
                    }
                    itemsIndexed(tracks, key = { _, t -> t.id }) { index, track ->
                        TrackRow(
                            track = track,
                            subtitle = listOfNotNull(
                                track.trackNo.takeIf { it > 0 }?.let { "第 $it 首" },
                                track.artistDisplay.ifBlank { "未知歌手" },
                            ).joinToString(" · "),
                            onClick = {
                                container.playback.playTracks(tracks, index)
                                onOpenNowPlaying()
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun ArtistDetailScreen(
    artistId: String,
    onBack: () -> Unit,
    onOpenAlbum: (String) -> Unit,
    onOpenNowPlaying: () -> Unit,
) {
    val container = LocalAppContainer.current
    var detail by remember { mutableStateOf<ArtistDetail?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableStateOf(0) }

    LaunchedEffect(artistId, reloadKey) {
        error = null
        try {
            detail = container.api.artist(artistId)
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
            Text("歌手", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        }
        when {
            error != null && detail == null -> ErrorBox(error, onRetry = { reloadKey++ })
            detail == null -> LoadingBox()
            else -> {
                val d = detail!!
                val artist = d.artist
                val tracks = d.tracks
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                    item {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(16.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            CoverImage(
                                url = container.api.absolute(artistCoverPath(artist.id, 400)),
                                modifier = Modifier.size(112.dp),
                                corner = 56.dp,
                            )
                            Spacer(Modifier.height(10.dp))
                            Text(
                                artist.name.ifBlank { "未知歌手" },
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                "${artist.trackCount} 首歌曲 · ${artist.albumCount} 张专辑",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(Modifier.height(12.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(
                                    onClick = {
                                        if (tracks.isNotEmpty()) {
                                            container.playback.playTracks(tracks, 0)
                                            onOpenNowPlaying()
                                        }
                                    },
                                    enabled = tracks.isNotEmpty(),
                                ) { Text("播放全部") }
                                OutlinedButton(
                                    onClick = {
                                        if (tracks.isNotEmpty()) {
                                            container.playback.playTracks(tracks, 0, shuffled = true)
                                            onOpenNowPlaying()
                                        }
                                    },
                                    enabled = tracks.isNotEmpty(),
                                ) {
                                    Icon(Icons.Default.Shuffle, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("随机播放")
                                }
                            }
                        }
                    }
                    if (d.albums.isNotEmpty()) {
                        item { SectionHeader("专辑") }
                        item {
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 10.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                items(d.albums, key = { it.id }) { album ->
                                    AlbumCard(album, onClick = { onOpenAlbum(album.id) }, modifier = Modifier.width(140.dp))
                                }
                            }
                        }
                    }
                    if (tracks.isNotEmpty()) {
                        item { SectionHeader("歌曲") }
                        itemsIndexed(tracks, key = { _, t -> t.id }) { index, track ->
                            TrackRow(
                                track = track,
                                onClick = {
                                    container.playback.playTracks(tracks, index)
                                    onOpenNowPlaying()
                                },
                            )
                        }
                    } else {
                        item { EmptyBox("没有可播放的歌曲") }
                    }
                }
            }
        }
    }
}
