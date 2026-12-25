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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Sort
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.musicx.app.core.model.AlbumSummary
import com.musicx.app.core.model.ArtistSummary
import com.musicx.app.core.model.Track
import com.musicx.app.playback.QueueSource
import com.musicx.app.playback.QueueSourceKind
import com.musicx.app.ui.components.AlbumCard
import com.musicx.app.ui.components.CoverImage
import com.musicx.app.ui.components.EmptyBox
import com.musicx.app.ui.components.ErrorBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.TrackRow
import com.musicx.app.ui.components.artistCoverPath
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val trackSortOptions = listOf(
    "recent" to "最近添加",
    "title" to "按标题",
    "artist" to "按歌手",
    "album" to "按专辑",
)

private fun sortLabel(value: String): String =
    trackSortOptions.firstOrNull { it.first == value }?.second ?: "排序"

@Composable
fun LibraryScreen(
    onOpenAlbum: (String) -> Unit,
    onOpenArtist: (String) -> Unit,
    onOpenNowPlaying: () -> Unit,
) {
    var tab by remember { mutableStateOf(0) }
    var query by remember { mutableStateOf("") }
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
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = {
                Text(
                    when (tab) {
                        0 -> "筛选歌曲、歌手或专辑"
                        1 -> "筛选专辑或专辑艺人"
                        else -> "筛选歌手"
                    },
                )
            },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
            trailingIcon = {
                if (query.isNotEmpty()) {
                    IconButton(onClick = { query = "" }) {
                        Icon(Icons.Default.Clear, contentDescription = "清空筛选")
                    }
                }
            },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
        )
        when (tab) {
            0 -> TracksTab(query, onOpenNowPlaying)
            1 -> AlbumsTab(query, onOpenAlbum)
            else -> ArtistsTab(query, onOpenArtist)
        }
    }
}

@Composable
private fun TracksTab(query: String, onOpenNowPlaying: () -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val items = remember { mutableStateListOf<Track>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var searching by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var sort by remember { mutableStateOf("recent") }
    var generation by remember { mutableStateOf(0) }
    var sortMenuOpen by remember { mutableStateOf(false) }

    suspend fun loadNext(gen: Int) {
        if (loading || gen != generation) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.tracks(
                page = next,
                pageSize = 60,
                q = query.trim().ifEmpty { null },
                sort = sort,
            )
            if (gen != generation) return
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            if (gen == generation) error = e.message ?: "加载失败"
        } finally {
            if (gen == generation) loading = false
        }
    }

    LaunchedEffect(query, sort) {
        generation += 1
        val gen = generation
        loading = false
        searching = true
        error = null
        items.clear()
        total = 0
        page = 0
        if (query.isNotBlank()) delay(300)
        loadNext(gen)
        if (gen == generation) searching = false
    }

    when {
        items.isEmpty() && (loading || searching) -> LoadingBox()
        items.isEmpty() && error != null -> ErrorBox(error, onRetry = {
            generation += 1
            val gen = generation
            loading = false
            searching = true
            error = null
            scope.launch {
                loadNext(gen)
                if (gen == generation) searching = false
            }
        })
        items.isEmpty() -> EmptyBox(if (query.isBlank()) "音乐库中还没有歌曲" else "没有匹配的歌曲")
        else -> LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "共 $total 首歌曲",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f),
                    )
                    Box {
                        TextButton(onClick = { sortMenuOpen = true }) {
                            Icon(Icons.AutoMirrored.Filled.Sort, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(sortLabel(sort))
                            Icon(Icons.Default.ArrowDropDown, contentDescription = null, modifier = Modifier.size(18.dp))
                        }
                        DropdownMenu(expanded = sortMenuOpen, onDismissRequest = { sortMenuOpen = false }) {
                            trackSortOptions.forEach { (value, label) ->
                                DropdownMenuItem(
                                    text = { Text(if (value == sort) "✓ $label" else label) },
                                    onClick = {
                                        sortMenuOpen = false
                                        if (sort != value) sort = value
                                    },
                                )
                            }
                        }
                    }
                }
            }
            itemsIndexed(items, key = { _, t -> t.id }) { index, track ->
                TrackRow(
                    track = track,
                    showCover = true,
                    onClick = {
                        container.playback.playTracks(
                            tracks = items.toList(),
                            startIndex = index,
                            source = QueueSource(
                                kind = QueueSourceKind.Tracks,
                                nextPage = page + 1,
                                pageSize = 60,
                                total = total,
                                query = query.trim().ifEmpty { null },
                                sort = sort,
                            ),
                        )
                        onOpenNowPlaying()
                    },
                )
            }
            if (items.size < total) {
                item {
                    LaunchedEffect(items.size) { loadNext(generation) }
                    if (error != null) {
                        ErrorBox(error, onRetry = { scope.launch { loadNext(generation) } })
                    } else {
                        LoadingBox()
                    }
                }
            }
        }
    }
}

@Composable
private fun AlbumsTab(query: String, onOpenAlbum: (String) -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val items = remember { mutableStateListOf<AlbumSummary>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var searching by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var generation by remember { mutableStateOf(0) }

    suspend fun loadNext(gen: Int) {
        if (loading || gen != generation) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.albums(page = next, pageSize = 40, q = query.trim().ifEmpty { null })
            if (gen != generation) return
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            if (gen == generation) error = e.message ?: "加载失败"
        } finally {
            if (gen == generation) loading = false
        }
    }

    LaunchedEffect(query) {
        generation += 1
        val gen = generation
        loading = false
        searching = true
        error = null
        items.clear()
        total = 0
        page = 0
        if (query.isNotBlank()) delay(300)
        loadNext(gen)
        if (gen == generation) searching = false
    }

    when {
        items.isEmpty() && (loading || searching) -> LoadingBox()
        items.isEmpty() && error != null -> ErrorBox(error, onRetry = {
            generation += 1
            val gen = generation
            loading = false
            searching = true
            error = null
            scope.launch {
                loadNext(gen)
                if (gen == generation) searching = false
            }
        })
        items.isEmpty() -> EmptyBox(if (query.isBlank()) "还没有专辑" else "没有匹配的专辑")
        else -> LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            item {
                Text(
                    "共 $total 张专辑",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                )
            }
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
                    LaunchedEffect(items.size) { loadNext(generation) }
                    if (error != null) ErrorBox(error, onRetry = { scope.launch { loadNext(generation) } }) else LoadingBox()
                }
            }
        }
    }
}

@Composable
private fun ArtistsTab(query: String, onOpenArtist: (String) -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val items = remember { mutableStateListOf<ArtistSummary>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var searching by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var generation by remember { mutableStateOf(0) }

    suspend fun loadNext(gen: Int) {
        if (loading || gen != generation) return
        loading = true
        error = null
        try {
            val next = page + 1
            val res = container.api.artists(page = next, pageSize = 50, q = query.trim().ifEmpty { null })
            if (gen != generation) return
            items.addAll(res.items)
            total = res.total
            page = next
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            if (gen == generation) error = e.message ?: "加载失败"
        } finally {
            if (gen == generation) loading = false
        }
    }

    LaunchedEffect(query) {
        generation += 1
        val gen = generation
        loading = false
        searching = true
        error = null
        items.clear()
        total = 0
        page = 0
        if (query.isNotBlank()) delay(300)
        loadNext(gen)
        if (gen == generation) searching = false
    }

    when {
        items.isEmpty() && (loading || searching) -> LoadingBox()
        items.isEmpty() && error != null -> ErrorBox(error, onRetry = {
            generation += 1
            val gen = generation
            loading = false
            searching = true
            error = null
            scope.launch {
                loadNext(gen)
                if (gen == generation) searching = false
            }
        })
        items.isEmpty() -> EmptyBox(if (query.isBlank()) "还没有歌手" else "没有匹配的歌手")
        else -> LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            item {
                Text(
                    "共 $total 位歌手",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                )
            }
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
                    LaunchedEffect(items.size) { loadNext(generation) }
                    if (error != null) ErrorBox(error, onRetry = { scope.launch { loadNext(generation) } }) else LoadingBox()
                }
            }
        }
    }
}
