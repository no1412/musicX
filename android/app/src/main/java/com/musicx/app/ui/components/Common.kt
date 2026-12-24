package com.musicx.app.ui.components

import android.graphics.BitmapFactory
import android.util.Base64
import android.widget.Toast
import androidx.compose.foundation.background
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PlaylistAdd
import androidx.compose.material.icons.filled.QueueMusic
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.musicx.app.core.AppContainer
import com.musicx.app.core.model.PlaylistSummary
import com.musicx.app.core.model.Track
import com.musicx.app.core.model.User
import com.musicx.app.core.network.ApiClient
import com.musicx.app.playback.RepeatMode
import com.musicx.app.ui.formatBitrate
import com.musicx.app.ui.formatDuration
import kotlinx.coroutines.launch

val LocalAppContainer = staticCompositionLocalOf<AppContainer> {
    error("AppContainer not provided")
}

fun trackCoverPath(trackId: String, size: Int = 300): String =
    "/api/v1/tracks/${ApiClient.enc(trackId)}/cover?size=$size"

fun albumCoverPath(albumId: String, size: Int = 300): String =
    "/api/v1/albums/${ApiClient.enc(albumId)}/cover?size=$size"

fun artistCoverPath(artistId: String, size: Int = 300): String =
    "/api/v1/artists/${ApiClient.enc(artistId)}/cover?size=$size"

fun playlistCoverPath(playlistId: String, size: Int = 300): String =
    "/api/v1/playlists/${ApiClient.enc(playlistId)}/cover?size=$size"

@Composable
fun CoverImage(
    url: String,
    modifier: Modifier = Modifier,
    contentDescription: String? = null,
    corner: Dp = 8.dp,
) {
    val shape = RoundedCornerShape(corner)
    Box(
        modifier = modifier
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceVariant),
        contentAlignment = Alignment.Center,
    ) {
        if (url.isNotBlank()) {
            AsyncImage(
                model = ImageRequest.Builder(LocalContext.current)
                    .data(url)
                    .crossfade(true)
                    .build(),
                contentDescription = contentDescription,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            Icon(
                Icons.Default.MusicNote,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(32.dp),
            )
        }
    }
}

@Composable
fun AvatarImage(user: User?, modifier: Modifier = Modifier, size: Dp = 56.dp) {
    val bitmap = remember(user?.avatar) {
        decodeDataUrl(user?.avatar.orEmpty())
    }
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.primaryContainer),
        contentAlignment = Alignment.Center,
    ) {
        if (bitmap != null) {
            androidx.compose.foundation.Image(
                bitmap = bitmap.asImageBitmap(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else if (!user?.displayName.isNullOrBlank() || !user?.username.isNullOrBlank()) {
            Text(
                text = (user?.displayName?.ifBlank { user.username } ?: user?.username.orEmpty()).take(1).uppercase(),
                color = MaterialTheme.colorScheme.onPrimaryContainer,
                fontWeight = FontWeight.Bold,
            )
        } else {
            Icon(Icons.Default.Person, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimaryContainer)
        }
    }
}

private fun decodeDataUrl(dataUrl: String) = runCatching {
    if (dataUrl.isBlank()) return null
    val comma = dataUrl.indexOf(',')
    if (comma < 0) return null
    val raw = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
    BitmapFactory.decodeByteArray(raw, 0, raw.size)
}.getOrNull()

@Composable
fun LoadingBox(modifier: Modifier = Modifier) {
    Box(modifier = modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator()
    }
}

@Composable
fun ErrorBox(message: String?, onRetry: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxWidth().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(message ?: "加载失败", color = MaterialTheme.colorScheme.error)
        if (onRetry != null) {
            Spacer(Modifier.height(12.dp))
            OutlinedButton(onClick = onRetry) { Text("重试") }
        }
    }
}

@Composable
fun EmptyBox(text: String, modifier: Modifier = Modifier) {
    Box(modifier = modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) {
        Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
fun SectionHeader(title: String, action: (@Composable () -> Unit)? = null) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
        action?.invoke()
    }
}

@Composable
fun TrackRow(
    track: Track,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    showCover: Boolean = true,
    subtitle: String? = null,
    trailing: (@Composable () -> Unit)? = null,
    onFavoriteChanged: ((Boolean) -> Unit)? = null,
    onRemove: (() -> Unit)? = null,
    onMoveUp: (() -> Unit)? = null,
    onMoveDown: (() -> Unit)? = null,
    onPlayNext: (() -> Unit)? = null,
    onAddToQueue: (() -> Unit)? = null,
) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var favorite by remember(track.id, track.isFavorite) { mutableStateOf(track.isFavorite) }
    var menuOpen by remember { mutableStateOf(false) }
    var showAddToPlaylist by remember { mutableStateOf(false) }
    var showInfo by remember { mutableStateOf(false) }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (showCover) {
            val url = remember(track.id) {
                if (track.hasCover) container.api.absolute(trackCoverPath(track.id, 160)) else ""
            }
            CoverImage(url = url, modifier = Modifier.size(48.dp), corner = 6.dp)
            Spacer(Modifier.width(12.dp))
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = track.title.ifBlank { "未知歌曲" },
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitle ?: listOf(track.artistDisplay.ifBlank { "未知歌手" }, track.albumTitle)
                    .filter { it.isNotBlank() }
                    .joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        trailing?.invoke()
        Box {
            IconButton(onClick = { menuOpen = true }) {
                Icon(Icons.Default.MoreVert, contentDescription = "更多")
            }
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                DropdownMenuItem(
                    text = { Text(if (favorite) "取消收藏" else "收藏") },
                    leadingIcon = {
                        Icon(if (favorite) Icons.Default.Favorite else Icons.Default.FavoriteBorder, contentDescription = null)
                    },
                    onClick = {
                        menuOpen = false
                        val target = !favorite
                        favorite = target
                        scope.launch {
                            try {
                                if (target) container.api.favorite(track.id) else container.api.unfavorite(track.id)
                                container.playback.updateFavorite(track.id, target)
                                onFavoriteChanged?.invoke(target)
                            } catch (e: Exception) {
                                favorite = !target
                                Toast.makeText(context, e.message ?: "操作失败", Toast.LENGTH_SHORT).show()
                            }
                        }
                    },
                )
                DropdownMenuItem(
                    text = { Text("下一首播放") },
                    leadingIcon = { Icon(Icons.Default.QueueMusic, contentDescription = null) },
                    onClick = {
                        menuOpen = false
                        onPlayNext?.invoke() ?: container.playback.playNext(track)
                        Toast.makeText(context, "已设为下一首播放", Toast.LENGTH_SHORT).show()
                    },
                )
                DropdownMenuItem(
                    text = { Text("加入队列") },
                    leadingIcon = { Icon(Icons.Default.PlaylistAdd, contentDescription = null) },
                    onClick = {
                        menuOpen = false
                        onAddToQueue?.invoke() ?: container.playback.addToQueue(listOf(track))
                        Toast.makeText(context, "已加入播放队列", Toast.LENGTH_SHORT).show()
                    },
                )
                DropdownMenuItem(
                    text = { Text("添加到歌单") },
                    leadingIcon = { Icon(Icons.Default.PlaylistAdd, contentDescription = null) },
                    onClick = {
                        menuOpen = false
                        showAddToPlaylist = true
                    },
                )
                DropdownMenuItem(
                    text = { Text("歌曲信息") },
                    leadingIcon = { Icon(Icons.Default.Info, contentDescription = null) },
                    onClick = {
                        menuOpen = false
                        showInfo = true
                    },
                )
                if (onMoveUp != null) {
                    DropdownMenuItem(text = { Text("上移") }, onClick = { menuOpen = false; onMoveUp() })
                }
                if (onMoveDown != null) {
                    DropdownMenuItem(text = { Text("下移") }, onClick = { menuOpen = false; onMoveDown() })
                }
                if (onRemove != null) {
                    DropdownMenuItem(text = { Text("从歌单移除") }, onClick = { menuOpen = false; onRemove() })
                }
            }
        }
    }

    if (showAddToPlaylist) {
        AddToPlaylistSheet(track = track, onDismiss = { showAddToPlaylist = false })
    }
    if (showInfo) {
        TrackInfoDialog(track = track, onDismiss = { showInfo = false })
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddToPlaylistSheet(track: Track, onDismiss: () -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var playlists by remember { mutableStateOf<List<PlaylistSummary>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var creating by remember { mutableStateOf(false) }
    var newName by remember { mutableStateOf("") }
    var newDesc by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    var playlistFilter by remember { mutableStateOf("") }

    fun load() {
        scope.launch {
            try {
                playlists = container.api.playlists(page = 1, pageSize = 100, trackId = track.id).items
                error = null
            } catch (e: Exception) {
                error = e.message ?: "加载歌单失败"
            }
        }
    }

    LaunchedEffect(track.id) { load() }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            Text("添加到歌单", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(12.dp))
            if (creating) {
                OutlinedTextField(
                    value = newName,
                    onValueChange = { newName = it },
                    label = { Text("歌单名称") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = newDesc,
                    onValueChange = { newDesc = it },
                    label = { Text("简介（可选）") },
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { creating = false }, enabled = !working) { Text("取消") }
                    Button(
                        onClick = {
                            if (newName.isBlank()) {
                                Toast.makeText(context, "请输入歌单名称", Toast.LENGTH_SHORT).show()
                                return@Button
                            }
                            working = true
                            scope.launch {
                                try {
                                    val p = container.api.createPlaylist(newName.trim(), newDesc.trim())
                                    container.api.addPlaylistTracks(p.id, listOf(track.id))
                                    Toast.makeText(context, "已添加到「${p.name}」", Toast.LENGTH_SHORT).show()
                                    onDismiss()
                                } catch (e: Exception) {
                                    Toast.makeText(context, e.message ?: "操作失败", Toast.LENGTH_SHORT).show()
                                } finally {
                                    working = false
                                }
                            }
                        },
                        enabled = !working,
                    ) { Text("创建并添加") }
                }
            } else {
                Button(onClick = { creating = true }, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Default.Add, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("新建歌单")
                }
                Spacer(Modifier.height(8.dp))
                if ((playlists?.size ?: 0) > 8) {
                    OutlinedTextField(
                        value = playlistFilter,
                        onValueChange = { playlistFilter = it },
                        placeholder = { Text("筛选歌单") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(6.dp))
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                val filteredPlaylists = playlists.orEmpty().filter { p ->
                    playlistFilter.isBlank() ||
                        p.name.contains(playlistFilter.trim(), ignoreCase = true) ||
                        p.description.contains(playlistFilter.trim(), ignoreCase = true)
                }
                when {
                    playlists == null && error == null -> LoadingBox()
                    playlists?.isEmpty() == true -> EmptyBox("还没有歌单，点击上方新建")
                    filteredPlaylists.isEmpty() -> EmptyBox("没有匹配的歌单")
                    else -> LazyColumn(modifier = Modifier.heightIn(max = 380.dp)) {
                        items(filteredPlaylists, key = { it.id }) { p ->
                            val added = p.hasTrack
                            val coverUrl = remember(p.id, p.updatedAt) {
                                container.api.absolute(playlistCoverPath(p.id, 120) + "&v=${p.updatedAt}")
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable(enabled = !added && !working) {
                                        working = true
                                        scope.launch {
                                            try {
                                                container.api.addPlaylistTracks(p.id, listOf(track.id))
                                                Toast.makeText(context, "已添加到「${p.name}」", Toast.LENGTH_SHORT).show()
                                                load()
                                            } catch (e: Exception) {
                                                Toast.makeText(context, e.message ?: "操作失败", Toast.LENGTH_SHORT).show()
                                            } finally {
                                                working = false
                                            }
                                        }
                                    }
                                    .padding(vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CoverImage(
                                    url = coverUrl,
                                    modifier = Modifier.size(44.dp),
                                    corner = 6.dp,
                                )
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(p.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${p.trackCount} 首", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                if (added) {
                                    Icon(Icons.Default.Check, contentDescription = "已添加", tint = MaterialTheme.colorScheme.primary)
                                    Spacer(Modifier.width(4.dp))
                                    Text("已添加", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun TrackInfoDialog(track: Track, onDismiss: () -> Unit) {
    val container = LocalAppContainer.current
    var detail by remember(track.id) { mutableStateOf(track) }
    LaunchedEffect(track.id) {
        runCatching { container.api.track(track.id) }.onSuccess { detail = it }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("歌曲信息") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier.verticalScroll(rememberScrollState()),
            ) {
                InfoLine("标题", detail.title)
                InfoLine("歌手", detail.artistDisplay)
                InfoLine("专辑", detail.albumTitle)
                InfoLine("专辑艺人", detail.albumArtist)
                InfoLine("时长", formatDuration(detail.durationMs))
                InfoLine("格式", listOf(detail.format, detail.codec).filter { it.isNotBlank() }.joinToString(" / "))
                InfoLine("码率", formatBitrate(detail.bitrate))
                InfoLine("采样率", if (detail.sampleRate > 0) "${detail.sampleRate} Hz" else "")
                InfoLine("位深", if (detail.bitDepth > 0) "${detail.bitDepth} bit" else "")
                InfoLine("声道", if (detail.channels > 0) detail.channels.toString() else "")
                InfoLine("流派", detail.genre)
                InfoLine("年份", if (detail.year > 0) detail.year.toString() else "")
                InfoLine("音轨", if (detail.trackNo > 0) detail.trackNo.toString() else "")
                detail.libraryName?.takeIf { it.isNotBlank() }?.let { InfoLine("媒体库", it) }
                detail.relPath?.takeIf { it.isNotBlank() }?.let { InfoLine("路径", it) }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("关闭") } },
    )
}

@Composable
private fun InfoLine(label: String, value: String) {
    if (value.isBlank()) return
    Row {
        Text("$label：", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        Text(value, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
    }
}

@Composable
fun PlayButtonLarge(onClick: () -> Unit, modifier: Modifier = Modifier) {
    Button(onClick = onClick, modifier = modifier) {
        Icon(Icons.Default.MusicNote, contentDescription = null)
        Spacer(Modifier.width(6.dp))
        Text("播放全部")
    }
}

@Composable
fun SubtitleRow(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
    )
}

fun RepeatLabel(repeat: RepeatMode): String = when (repeat) {
    RepeatMode.Off -> "顺序播放"
    RepeatMode.All -> "列表循环"
    RepeatMode.One -> "单曲循环"
}
