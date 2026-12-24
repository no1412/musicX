package com.musicx.app.ui.screens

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.musicx.app.core.model.SearchResult
import com.musicx.app.ui.components.AlbumCard
import com.musicx.app.ui.components.ArtistRowCard
import com.musicx.app.ui.components.ErrorBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.SectionHeader
import com.musicx.app.ui.components.TrackRow
import kotlinx.coroutines.delay

@Composable
fun SearchScreen(
    onOpenAlbum: (String) -> Unit,
    onOpenArtist: (String) -> Unit,
    onOpenNowPlaying: () -> Unit,
) {
    val container = LocalAppContainer.current
    val keyboard = LocalSoftwareKeyboardController.current
    val holder = container.searchState
    var query by remember { mutableStateOf(holder.query) }
    var result by remember { mutableStateOf(holder.result) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var recents by remember { mutableStateOf(container.prefs.recentSearches) }
    var searchNonce by remember { mutableStateOf(0) }
    var filter by remember { mutableStateOf(holder.filter) }

    LaunchedEffect(query, searchNonce) {
        holder.query = query
        val q = query.trim()
        if (q.isEmpty()) {
            result = null
            holder.result = null
            holder.lastQuery = ""
            loading = false
            error = null
            return@LaunchedEffect
        }
        // Returning from another screen restores the cached result immediately.
        if (searchNonce == 0 && holder.lastQuery == q && holder.result != null) {
            result = holder.result
            loading = false
            error = null
            recents = container.prefs.recentSearches
            return@LaunchedEffect
        }
        result = null
        loading = true
        error = null
        delay(350)
        try {
            val res = container.api.search(q)
            result = res
            holder.result = res
            holder.lastQuery = q
            error = null
            container.prefs.addRecentSearch(q)
            recents = container.prefs.recentSearches
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            error = e.message ?: "搜索失败"
        } finally {
            loading = false
        }
    }

    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("搜索歌曲、专辑、歌手") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
            trailingIcon = {
                if (query.isNotEmpty()) {
                    IconButton(onClick = { query = "" }) {
                        Icon(Icons.Default.Clear, contentDescription = "清空")
                    }
                }
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = {
                keyboard?.hide()
                searchNonce++
            }),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        )

        val r = result
        when {
            query.isBlank() -> {
                if (recents.isNotEmpty()) {
                    LazyColumn(Modifier.fillMaxSize()) {
                        item {
                            SectionHeader("最近搜索") {
                                TextButton(onClick = {
                                    container.prefs.recentSearches = emptyList()
                                    recents = emptyList()
                                }) { Text("清空") }
                            }
                        }
                        items(recents) { item ->
                            Text(
                                item,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { query = item }
                                    .padding(horizontal = 16.dp, vertical = 10.dp),
                                style = MaterialTheme.typography.bodyLarge,
                            )
                        }
                    }
                } else {
                    Text(
                        "输入关键词开始搜索",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(24.dp),
                    )
                }
            }
            loading && r == null -> LoadingBox()
            error != null -> ErrorBox(error, onRetry = { searchNonce++ })
            r != null -> {
                val allEmpty = r.tracks.isEmpty() && r.albums.isEmpty() && r.artists.isEmpty()
                val showTracks = filter == 0 || filter == 1
                val showAlbums = filter == 0 || filter == 2
                val showArtists = filter == 0 || filter == 3
                val hasVisible = (showTracks && r.tracks.isNotEmpty()) ||
                    (showAlbums && r.albums.isNotEmpty()) ||
                    (showArtists && r.artists.isNotEmpty())
                LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 2.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            listOf("全部", "歌曲", "专辑", "歌手").forEachIndexed { index, label ->
                                FilterChip(
                                    selected = filter == index,
                                    onClick = {
                                        filter = index
                                        holder.filter = index
                                    },
                                    label = { Text(label) },
                                )
                            }
                        }
                    }
                    if (!hasVisible) {
                        item {
                            Text(
                                if (allEmpty) "没有找到与「${r.query}」相关的内容" else "该分类下没有结果",
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(24.dp),
                            )
                        }
                    }
                    if (showAlbums && r.albums.isNotEmpty()) {
                        item { SectionHeader("专辑") }
                        item {
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 10.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                items(r.albums, key = { "album_${it.id}" }) { album ->
                                    AlbumCard(album, onClick = { onOpenAlbum(album.id) }, modifier = Modifier.width(140.dp))
                                }
                            }
                        }
                    }
                    if (showArtists && r.artists.isNotEmpty()) {
                        item { SectionHeader("歌手") }
                        item {
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 10.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                items(r.artists, key = { "artist_${it.id}" }) { artist ->
                                    ArtistRowCard(artist, onClick = { onOpenArtist(artist.id) }, modifier = Modifier.width(120.dp))
                                }
                            }
                        }
                    }
                    if (showTracks && r.tracks.isNotEmpty()) {
                        item { SectionHeader("歌曲") }
                        itemsIndexed(r.tracks, key = { _, t -> "track_${t.id}" }) { index, track ->
                            TrackRow(track = track, onClick = {
                                container.playback.playTracks(r.tracks, index)
                                onOpenNowPlaying()
                            })
                        }
                    }
                }
            }
            loading -> LoadingBox()
        }
    }
}
