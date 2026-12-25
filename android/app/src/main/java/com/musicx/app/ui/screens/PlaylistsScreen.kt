package com.musicx.app.ui.screens

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlaylistAdd
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.musicx.app.core.model.Playlist
import com.musicx.app.core.model.PlaylistSummary
import com.musicx.app.core.model.Track
import com.musicx.app.ui.components.CoverImage
import com.musicx.app.ui.components.EmptyBox
import com.musicx.app.ui.components.ErrorBox
import com.musicx.app.ui.components.LoadingBox
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.PlaylistCard
import com.musicx.app.ui.components.TrackRow
import com.musicx.app.ui.components.playlistCoverPath
import com.musicx.app.ui.components.trackCoverPath
import com.musicx.app.ui.imageUriToDataUrl
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun PlaylistsScreen(
    onBack: () -> Unit,
    onOpenPlaylist: (String) -> Unit,
) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val items = remember { mutableStateListOf<PlaylistSummary>() }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableStateOf(0) }
    var showCreate by remember { mutableStateOf(false) }

    LaunchedEffect(reloadKey) {
        loading = true
        error = null
        try {
            val res = container.api.playlists(page = 1, pageSize = 100)
            items.clear()
            items.addAll(res.items)
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            loading = false
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(modifier = Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
            Text("我的歌单", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            IconButton(onClick = { showCreate = true }) { Icon(Icons.Default.Add, contentDescription = "新建歌单") }
        }
        when {
            loading && items.isEmpty() -> LoadingBox()
            error != null && items.isEmpty() -> ErrorBox(error, onRetry = { reloadKey++ })
            items.isEmpty() -> Column(Modifier.fillMaxSize()) {
                EmptyBox("还没有歌单")
                OutlinedButton(onClick = { showCreate = true }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                    Icon(Icons.Default.Add, contentDescription = null)
                    Spacer(Modifier.width(4.dp))
                    Text("新建歌单")
                }
            }
            else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                item {
                    OutlinedButton(
                        onClick = { showCreate = true },
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                    ) {
                        Icon(Icons.Default.Add, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("新建歌单")
                    }
                }
                items(items.chunked(2)) { rowItems ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        rowItems.forEach { p ->
                            PlaylistCard(p, onClick = { onOpenPlaylist(p.id) }, modifier = Modifier.weight(1f))
                        }
                        if (rowItems.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
    }

    if (showCreate) {
        PlaylistEditDialog(
            title = "新建歌单",
            initialName = "",
            initialDesc = "",
            onDismiss = { showCreate = false },
            onSave = { name, desc ->
                scope.launch {
                    try {
                        val p = container.api.createPlaylist(name, desc)
                        showCreate = false
                        Toast.makeText(context, "已创建歌单「${p.name}」", Toast.LENGTH_SHORT).show()
                        onOpenPlaylist(p.id)
                    } catch (e: Exception) {
                        Toast.makeText(context, e.message ?: "创建失败", Toast.LENGTH_SHORT).show()
                    }
                }
            },
        )
    }
}

@Composable
fun PlaylistEditDialog(
    title: String,
    initialName: String,
    initialDesc: String,
    onDismiss: () -> Unit,
    onSave: (String, String) -> Unit,
) {
    var name by remember { mutableStateOf(initialName) }
    var desc by remember { mutableStateOf(initialDesc) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("歌单名称") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = desc,
                    onValueChange = { desc = it },
                    label = { Text("简介（可选）") },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    if (name.isBlank()) return@TextButton
                    onSave(name.trim(), desc.trim())
                },
                enabled = name.isNotBlank(),
            ) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
fun PlaylistDetailScreen(
    playlistId: String,
    onBack: () -> Unit,
    onOpenNowPlaying: () -> Unit,
) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var playlist by remember { mutableStateOf<Playlist?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableStateOf(0) }
    var menuOpen by remember { mutableStateOf(false) }
    var showEdit by remember { mutableStateOf(false) }
    var showDelete by remember { mutableStateOf(false) }
    var showAddTracks by remember { mutableStateOf(false) }
    var showCoverSheet by remember { mutableStateOf(false) }
    var trackFilter by remember { mutableStateOf("") }

    LaunchedEffect(playlistId, reloadKey) {
        error = null
        try {
            playlist = container.api.playlist(playlistId)
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        }
    }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val data = imageUriToDataUrl(context, uri, 512)
                if (data == null) {
                    Toast.makeText(context, "图片读取失败或超过大小限制", Toast.LENGTH_SHORT).show()
                } else {
                    try {
                        container.api.setPlaylistCover(playlistId, image = data)
                        showCoverSheet = false
                        Toast.makeText(context, "歌单封面已更新", Toast.LENGTH_SHORT).show()
                        reloadKey++
                    } catch (e: Exception) {
                        Toast.makeText(context, e.message ?: "更新失败", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(modifier = Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") }
            Text("歌单", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Box {
                IconButton(onClick = { menuOpen = true }) { Icon(Icons.Default.MoreVert, contentDescription = "更多") }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    DropdownMenuItem(
                        text = { Text("编辑名称和简介") },
                        leadingIcon = { Icon(Icons.Default.Edit, contentDescription = null) },
                        onClick = { menuOpen = false; showEdit = true },
                    )
                    DropdownMenuItem(
                        text = { Text("更换封面") },
                        leadingIcon = { Icon(Icons.Default.Image, contentDescription = null) },
                        onClick = { menuOpen = false; showCoverSheet = true },
                    )
                    DropdownMenuItem(
                        text = { Text("删除歌单") },
                        leadingIcon = { Icon(Icons.Default.Delete, contentDescription = null) },
                        onClick = { menuOpen = false; showDelete = true },
                    )
                }
            }
        }
        when {
            error != null && playlist == null -> ErrorBox(error, onRetry = { reloadKey++ })
            playlist == null -> LoadingBox()
            else -> {
                val p = playlist!!
                val tracks = p.tracks
                val filterActive = trackFilter.isNotBlank()
                val visibleTracks = if (!filterActive) tracks else tracks.filter { t ->
                    val q = trackFilter.trim()
                    t.title.contains(q, ignoreCase = true) ||
                        t.artistDisplay.contains(q, ignoreCase = true) ||
                        t.albumTitle.contains(q, ignoreCase = true)
                }
                fun updateTracks(newTracks: List<Track>) {
                    playlist = p.copy(tracks = newTracks, trackCount = newTracks.size)
                }
                fun reorder(newTracks: List<Track>) {
                    updateTracks(newTracks)
                    scope.launch {
                        try {
                            container.api.reorderPlaylist(playlistId, newTracks.map { it.id })
                        } catch (e: Exception) {
                            Toast.makeText(context, e.message ?: "排序失败", Toast.LENGTH_SHORT).show()
                            reloadKey++
                        }
                    }
                }
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                    item {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                CoverImage(
                                    url = container.api.absolute(playlistCoverPath(p.id, 600) + "&v=${p.updatedAt}"),
                                    modifier = Modifier.size(132.dp),
                                    corner = 12.dp,
                                )
                                Spacer(Modifier.width(16.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(p.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    if (p.description.isNotBlank()) {
                                        Spacer(Modifier.height(4.dp))
                                        Text(p.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Text("${p.trackCount} 首歌曲", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                            Spacer(Modifier.height(14.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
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
                                    Text("随机")
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            OutlinedButton(
                                onClick = { showAddTracks = true },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Icon(Icons.Default.PlaylistAdd, contentDescription = null)
                                Spacer(Modifier.width(6.dp))
                                Text("添加歌曲")
                            }
                            if (tracks.size > 5) {
                                Spacer(Modifier.height(8.dp))
                                OutlinedTextField(
                                    value = trackFilter,
                                    onValueChange = { trackFilter = it },
                                    placeholder = { Text("在歌单内筛选歌曲、歌手或专辑") },
                                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                                    trailingIcon = {
                                        if (trackFilter.isNotEmpty()) {
                                            IconButton(onClick = { trackFilter = "" }) {
                                                Icon(Icons.Default.Clear, contentDescription = "清空筛选")
                                            }
                                        }
                                    },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }
                    }
                    if (tracks.isEmpty()) {
                        item { EmptyBox("歌单里还没有歌曲") }
                    } else if (visibleTracks.isEmpty()) {
                        item { EmptyBox("没有匹配的歌曲") }
                    }
                    itemsIndexed(visibleTracks, key = { _, t -> t.id }) { _, track ->
                        val actualIndex = tracks.indexOfFirst { it.id == track.id }.coerceAtLeast(0)
                        TrackRow(
                            track = track,
                            onClick = {
                                container.playback.playTracks(tracks, actualIndex)
                                onOpenNowPlaying()
                            },
                            onMoveUp = if (!filterActive && actualIndex > 0) {
                                {
                                    val mutable = tracks.toMutableList()
                                    val moved = mutable.removeAt(actualIndex)
                                    mutable.add(actualIndex - 1, moved)
                                    reorder(mutable)
                                }
                            } else null,
                            onMoveDown = if (!filterActive && actualIndex < tracks.lastIndex) {
                                {
                                    val mutable = tracks.toMutableList()
                                    val moved = mutable.removeAt(actualIndex)
                                    mutable.add(actualIndex + 1, moved)
                                    reorder(mutable)
                                }
                            } else null,
                            onRemove = {
                                scope.launch {
                                    try {
                                        container.api.removePlaylistTrack(playlistId, track.id)
                                        updateTracks(tracks.filterNot { it.id == track.id })
                                        Toast.makeText(context, "已从歌单移除", Toast.LENGTH_SHORT).show()
                                    } catch (e: Exception) {
                                        Toast.makeText(context, e.message ?: "移除失败", Toast.LENGTH_SHORT).show()
                                    }
                                }
                            },
                        )
                    }
                }
            }
        }
    }

    val p = playlist
    if (showEdit && p != null) {
        PlaylistEditDialog(
            title = "编辑歌单",
            initialName = p.name,
            initialDesc = p.description,
            onDismiss = { showEdit = false },
            onSave = { name, desc ->
                scope.launch {
                    try {
                        playlist = container.api.updatePlaylist(playlistId, name, desc)
                        showEdit = false
                        Toast.makeText(context, "已保存", Toast.LENGTH_SHORT).show()
                    } catch (e: Exception) {
                        Toast.makeText(context, e.message ?: "保存失败", Toast.LENGTH_SHORT).show()
                    }
                }
            },
        )
    }
    if (showDelete && p != null) {
        AlertDialog(
            onDismissRequest = { showDelete = false },
            title = { Text("删除歌单") },
            text = { Text("确定删除歌单「${p.name}」吗？歌曲文件不会被删除。") },
            confirmButton = {
                TextButton(onClick = {
                    showDelete = false
                    scope.launch {
                        try {
                            container.api.deletePlaylist(playlistId)
                            Toast.makeText(context, "歌单已删除", Toast.LENGTH_SHORT).show()
                            onBack()
                        } catch (e: Exception) {
                            Toast.makeText(context, e.message ?: "删除失败", Toast.LENGTH_SHORT).show()
                        }
                    }
                }) { Text("删除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { showDelete = false }) { Text("取消") } },
        )
    }
    if (showAddTracks && p != null) {
        AddTracksSheet(
            playlistId = playlistId,
            existingIds = p.tracks.map { it.id }.toSet(),
            onDismiss = { showAddTracks = false },
            onChanged = { reloadKey++ },
        )
    }
    if (showCoverSheet && p != null) {
        PlaylistCoverSheet(
            playlist = p,
            onDismiss = { showCoverSheet = false },
            onPickTrack = { track ->
                scope.launch {
                    try {
                        container.api.setPlaylistCover(playlistId, trackId = track.id)
                        showCoverSheet = false
                        Toast.makeText(context, "歌单封面已更新", Toast.LENGTH_SHORT).show()
                        reloadKey++
                    } catch (e: Exception) {
                        Toast.makeText(context, e.message ?: "更新失败", Toast.LENGTH_SHORT).show()
                    }
                }
            },
            onReset = {
                scope.launch {
                    try {
                        container.api.setPlaylistCover(playlistId)
                        showCoverSheet = false
                        Toast.makeText(context, "已恢复自动封面", Toast.LENGTH_SHORT).show()
                        reloadKey++
                    } catch (e: Exception) {
                        Toast.makeText(context, e.message ?: "更新失败", Toast.LENGTH_SHORT).show()
                    }
                }
            },
            onUpload = { imagePicker.launch("image/*") },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddTracksSheet(
    playlistId: String,
    existingIds: Set<String>,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Track>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    val addedIds = remember { mutableStateListOf<String>().apply { addAll(existingIds) } }

    LaunchedEffect(query) {
        loading = true
        delay(300)
        try {
            results = container.api.tracks(page = 1, pageSize = 30, q = query.trim().ifEmpty { null }).items
        } catch (e: Exception) {
            Toast.makeText(context, e.message ?: "搜索失败", Toast.LENGTH_SHORT).show()
        } finally {
            loading = false
        }
    }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 24.dp)) {
            Text("添加歌曲", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("搜索歌曲、歌手、专辑") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(8.dp))
            when {
                loading && results.isEmpty() -> LoadingBox()
                results.isEmpty() -> EmptyBox("没有找到歌曲")
                else -> LazyColumn(Modifier.heightIn(max = 460.dp)) {
                    items(results, key = { it.id }) { track ->
                        val added = track.id in addedIds
                        val cover = remember(track.id) {
                            if (track.hasCover) container.api.absolute(trackCoverPath(track.id, 120)) else ""
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable(enabled = !added) {
                                    addedIds.add(track.id)
                                    scope.launch {
                                        try {
                                            container.api.addPlaylistTracks(playlistId, listOf(track.id))
                                            Toast.makeText(context, "已添加「${track.title}」", Toast.LENGTH_SHORT).show()
                                            onChanged()
                                        } catch (e: Exception) {
                                            addedIds.remove(track.id)
                                            Toast.makeText(context, e.message ?: "添加失败", Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                }
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            CoverImage(cover, Modifier.size(44.dp), corner = 6.dp)
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(track.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Medium)
                                Text(
                                    track.artistDisplay.ifBlank { "未知歌手" },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            if (added) {
                                Text("已添加", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
                            } else {
                                Icon(Icons.Default.Add, contentDescription = "添加", tint = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlaylistCoverSheet(
    playlist: Playlist,
    onDismiss: () -> Unit,
    onPickTrack: (Track) -> Unit,
    onReset: () -> Unit,
    onUpload: () -> Unit,
) {
    val container = LocalAppContainer.current
    var pickTrack by remember { mutableStateOf(false) }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            Text("更换歌单封面", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(12.dp))
            if (!pickTrack) {
                Button(onClick = { pickTrack = true }, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Default.Image, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("选择歌单内歌曲的封面")
                }
                Spacer(Modifier.height(8.dp))
                OutlinedButton(onClick = onUpload, modifier = Modifier.fillMaxWidth()) { Text("上传图片（≤512KB）") }
                Spacer(Modifier.height(8.dp))
                OutlinedButton(onClick = onReset, modifier = Modifier.fillMaxWidth()) { Text("恢复自动封面") }
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { pickTrack = false }) { Text("返回") }
                    Text("选择歌曲", fontWeight = FontWeight.SemiBold)
                }
                if (playlist.tracks.isEmpty()) {
                    EmptyBox("歌单里没有歌曲")
                } else {
                    LazyColumn(Modifier.heightIn(max = 420.dp)) {
                        items(playlist.tracks, key = { it.id }) { track ->
                            val cover = remember(track.id) {
                                if (track.hasCover) container.api.absolute(trackCoverPath(track.id, 120)) else ""
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onPickTrack(track) }
                                    .padding(vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CoverImage(cover, Modifier.size(44.dp), corner = 6.dp)
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(track.title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        track.artistDisplay.ifBlank { "未知歌手" },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
