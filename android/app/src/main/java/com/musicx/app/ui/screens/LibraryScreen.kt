package com.musicx.app.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.musicx.app.core.model.AlbumSummary
import com.musicx.app.core.model.ArtistSummary
import com.musicx.app.core.model.Track
import com.musicx.app.ui.components.AlbumCard
import com.musicx.app.ui.components.CoverImage
import com.musicx.app.ui.components.EmptyBox
import com.musicx.app.ui.components.ErrorBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.TrackRow
import com.musicx.app.ui.components.artistCoverPath
import kotlinx.coroutines.launch

@Composable
fun LibraryScreen(
    onOpenAlbum: (String) -> Unit,
    onOpenArtist: (String) -> Unit,
    onOpenNowPlaying: () -> Unit,
) {
    var tab by remember { mutableStateOf(0) }
    Column(Modifier.fillMaxSize()) {
        TabRow(selectedTabIndex = tab) {
            listOf("歌曲", "专辑", "歌手").forEachIndexed { index, title ->
                Tab(
                    selected = tab == index,
                    onClick = { tab = index },
                    text = { Text(title) },
                )
            }
        }
        when (tab) {
            0 -> TracksTab(onOpenNowPlaying)
            1 -> AlbumsTab(onOpenAlbum)
            else -> ArtistsTab(onOpenArtist)
        }
    }
}

@Composable
private fun TracksTab(onOpenNowPlaying: () -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val items = remember { mutableStateListOf<Track>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun loadNext() {
        if (loading) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.tracks(page = next, pageSize = 60)
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) { if (items.isEmpty()) loadNext() }

    if (items.isEmpty() && loading) {
        LoadingBox()
        return
    }
    if (items.isEmpty() && error != null) {
        ErrorBox(error, onRetry = { scope.launch { loadNext() } })
        return
    }
    if (items.isEmpty()) {
        EmptyBox("音乐库中还没有歌曲")
        return
    }
    LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
        item {
            Text(
                "共 $total 首歌曲",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }
        itemsIndexed(items, key = { _, t -> t.id }) { index, track ->
            TrackRow(
                track = track,
                showCover = true,
                onClick = {
                    container.playback.playTracks(items.toList(), index)
                    onOpenNowPlaying()
                },
            )
        }
        if (items.size < total) {
            item {
                LaunchedEffect(items.size) { loadNext() }
                if (error != null) {
                    ErrorBox(error, onRetry = { scope.launch { loadNext() } })
                } else {
                    LoadingBox()
                }
            }
        }
    }
}

@Composable
private fun AlbumsTab(onOpenAlbum: (String) -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val items = remember { mutableStateListOf<AlbumSummary>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun loadNext() {
        if (loading) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.albums(page = next, pageSize = 40)
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) { if (items.isEmpty()) loadNext() }

    when {
        items.isEmpty() && loading -> LoadingBox()
        items.isEmpty() && error != null -> ErrorBox(error, onRetry = { scope.launch { loadNext() } })
        items.isEmpty() -> EmptyBox("还没有专辑")
        else -> LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            items(items.chunked(2)) { rowItems ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    rowItems.forEach { album ->
                        AlbumCard(
                            album = album,
                            onClick = { onOpenAlbum(album.id) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                    if (rowItems.size == 1) Spacer(Modifier.weight(1f))
                }
            }
            if (items.size < total) {
                item {
                    LaunchedEffect(items.size) { loadNext() }
                    if (error != null) ErrorBox(error, onRetry = { scope.launch { loadNext() } }) else LoadingBox()
                }
            }
        }
    }
}

@Composable
private fun ArtistsTab(onOpenArtist: (String) -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val items = remember { mutableStateListOf<ArtistSummary>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun loadNext() {
        if (loading) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.artists(page = next, pageSize = 50)
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) { if (items.isEmpty()) loadNext() }

    when {
        items.isEmpty() && loading -> LoadingBox()
        items.isEmpty() && error != null -> ErrorBox(error, onRetry = { scope.launch { loadNext() } })
        items.isEmpty() -> EmptyBox("还没有歌手")
        else -> LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            items(items, key = { it.id }) { artist ->
                val cover = remember(artist.id) { container.api.absolute(artistCoverPath(artist.id, 160)) }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenArtist(artist.id) }
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CoverImage(url = cover, modifier = Modifier.size(52.dp), corner = 26.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(artist.name.ifBlank { "未知歌手" }, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            "${artist.trackCount} 首歌曲 · ${artist.albumCount} 张专辑",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            if (items.size < total) {
                item {
                    LaunchedEffect(items.size) { loadNext() }
                    if (error != null) ErrorBox(error, onRetry = { scope.launch { loadNext() } }) else LoadingBox()
                }
            }
        }
    }
}
