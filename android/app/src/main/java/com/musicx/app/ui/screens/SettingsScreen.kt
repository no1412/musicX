package com.musicx.app.ui.screens

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import coil.Coil
import coil.annotation.ExperimentalCoilApi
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.musicx.app.BuildConfig
import com.musicx.app.core.model.UpdateMeRequest
import com.musicx.app.core.model.User
import com.musicx.app.ui.components.AvatarImage
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.imageUriToDataUrl
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(ExperimentalCoilApi::class)
@Composable
fun SettingsScreen(user: User, onBack: () -> Unit) {
    val container = LocalAppContainer.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var editName by remember { mutableStateOf(false) }
    var changePassword by remember { mutableStateOf(false) }
    var confirmForgetServer by remember { mutableStateOf(false) }
    var confirmClearQueue by remember { mutableStateOf(false) }
    var themeMode by remember { mutableStateOf(container.prefs.themeMode) }
    var bitrate by remember { mutableStateOf(container.prefs.bitrateKbps) }

    val avatarPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val data = imageUriToDataUrl(context, uri, 512)
                if (data == null) {
                    Toast.makeText(context, "图片读取失败或超过大小限制", Toast.LENGTH_SHORT).show()
                } else {
                    try {
                        val res = container.api.updateMe(UpdateMeRequest(avatar = data))
                        container.session.updateUser(res.user)
                        Toast.makeText(context, "头像已更新", Toast.LENGTH_SHORT).show()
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
            Text("设置", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        }
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 32.dp)) {
            item {
                SectionCard("账号") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        AvatarImage(user = user, size = 64.dp)
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(user.displayName.ifBlank { user.username }, fontWeight = FontWeight.SemiBold)
                            Text("@${user.username}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(
                                if (user.role == "admin") "管理员" else "普通用户",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { avatarPicker.launch("image/*") }, modifier = Modifier.weight(1f)) {
                            Text("更换头像")
                        }
                        OutlinedButton(
                            onClick = {
                                scope.launch {
                                    try {
                                        val res = container.api.updateMe(UpdateMeRequest(avatar = ""))
                                        container.session.updateUser(res.user)
                                        Toast.makeText(context, "已恢复默认头像", Toast.LENGTH_SHORT).show()
                                    } catch (e: Exception) {
                                        Toast.makeText(context, e.message ?: "操作失败", Toast.LENGTH_SHORT).show()
                                    }
                                }
                            },
                            enabled = user.avatar.isNotBlank(),
                            modifier = Modifier.weight(1f),
                        ) { Text("默认头像") }
                    }
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { editName = true }, modifier = Modifier.weight(1f)) { Text("修改昵称") }
                        OutlinedButton(onClick = { changePassword = true }, modifier = Modifier.weight(1f)) { Text("修改密码") }
                    }
                }
            }

            item {
                SectionCard("播放") {
                    Text("转码码率", fontWeight = FontWeight.Medium)
                    Text(
                        "仅对 APE、WMA、DSF 等需要服务器实时转码的格式生效",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(6.dp))
                    val options = listOf(0 to "跟随原文件（original）", 128 to "128 kbps", 192 to "192 kbps", 256 to "256 kbps", 320 to "320 kbps")
                    options.forEach { (value, label) ->
                        Row(
                            modifier = Modifier.fillMaxWidth().clickable {
                                bitrate = value
                                container.playback.setBitrate(value)
                            }.padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            RadioButton(selected = bitrate == value, onClick = {
                                bitrate = value
                                container.playback.setBitrate(value)
                            })
                            Text(label)
                        }
                    }
                    Text("当前转码格式：MP3", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            item {
                SectionCard("外观") {
                    Text("主题", fontWeight = FontWeight.Medium)
                    Spacer(Modifier.height(4.dp))
                    listOf("system" to "跟随系统", "dark" to "深色", "light" to "浅色").forEach { (value, label) ->
                        Row(
                            modifier = Modifier.fillMaxWidth().clickable {
                                themeMode = value
                                container.prefs.themeMode = value
                            }.padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            RadioButton(selected = themeMode == value, onClick = {
                                themeMode = value
                                container.prefs.themeMode = value
                            })
                            Text(label)
                        }
                    }
                }
            }

            item {
                SectionCard("服务器与本地数据") {
                    Text("服务器", fontWeight = FontWeight.Medium)
                    Text(container.api.baseUrl, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(onClick = { confirmClearQueue = true }, modifier = Modifier.fillMaxWidth()) {
                        Text("清除当前账号的本地播放队列快照")
                    }
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                try {
                                    withContext(Dispatchers.IO) {
                                        val loader = Coil.imageLoader(context)
                                        loader.memoryCache?.clear()
                                        loader.diskCache?.clear()
                                    }
                                    Toast.makeText(context, "封面缓存已清除", Toast.LENGTH_SHORT).show()
                                } catch (e: Exception) {
                                    Toast.makeText(context, e.message ?: "清除缓存失败", Toast.LENGTH_SHORT).show()
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("清除封面缓存")
                    }
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(onClick = { confirmForgetServer = true }, modifier = Modifier.fillMaxWidth()) {
                        Text("更换服务器并退出登录")
                    }
                    Spacer(Modifier.height(10.dp))
                    TextButton(
                        onClick = {
                            container.prefs.clearLocalData()
                            Toast.makeText(context, "已清空最近搜索", Toast.LENGTH_SHORT).show()
                        },
                    ) { Text("清空最近搜索记录") }
                }
            }

            item {
                SectionCard("关于") {
                    Text("MusicX Android ${BuildConfig.VERSION_NAME}", fontWeight = FontWeight.Medium)
                    Text(
                        "原生安卓客户端：在线播放、后台播放、收藏歌单、历史排行与断点续播。代码库与网页端共用同一套后端 API。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }

    if (editName) {
        var name by remember { mutableStateOf(user.displayName) }
        AlertDialog(
            onDismissRequest = { editName = false },
            title = { Text("修改昵称") },
            text = {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("昵称") }, singleLine = true)
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (name.isBlank()) return@TextButton
                        scope.launch {
                            try {
                                val res = container.api.updateMe(UpdateMeRequest(displayName = name.trim()))
                                container.session.updateUser(res.user)
                                editName = false
                                Toast.makeText(context, "已保存", Toast.LENGTH_SHORT).show()
                            } catch (e: Exception) {
                                Toast.makeText(context, e.message ?: "保存失败", Toast.LENGTH_SHORT).show()
                            }
                        }
                    },
                    enabled = name.isNotBlank(),
                ) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { editName = false }) { Text("取消") } },
        )
    }

    if (changePassword) {
        var current by remember { mutableStateOf("") }
        var newPass by remember { mutableStateOf("") }
        var confirm by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { changePassword = false },
            title = { Text("修改密码") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = current,
                        onValueChange = { current = it },
                        label = { Text("当前密码") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                    )
                    OutlinedTextField(
                        value = newPass,
                        onValueChange = { newPass = it },
                        label = { Text("新密码（至少 8 位）") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                    )
                    OutlinedTextField(
                        value = confirm,
                        onValueChange = { confirm = it },
                        label = { Text("确认新密码") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (newPass != confirm) {
                            Toast.makeText(context, "两次输入的新密码不一致", Toast.LENGTH_SHORT).show()
                            return@TextButton
                        }
                        scope.launch {
                            try {
                                container.api.changePassword(current, newPass)
                                changePassword = false
                                Toast.makeText(context, "密码已修改，其他设备已退出登录", Toast.LENGTH_SHORT).show()
                            } catch (e: Exception) {
                                Toast.makeText(context, e.message ?: "修改失败", Toast.LENGTH_SHORT).show()
                            }
                        }
                    },
                    enabled = current.isNotBlank() && newPass.length >= 8 && confirm.isNotBlank(),
                ) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { changePassword = false }) { Text("取消") } },
        )
    }

    if (confirmForgetServer) {
        AlertDialog(
            onDismissRequest = { confirmForgetServer = false },
            title = { Text("更换服务器") },
            text = { Text("将退出当前账号并清除已保存的服务器地址和登录状态。") },
            confirmButton = {
                TextButton(onClick = {
                    confirmForgetServer = false
                    container.session.forgetServer()
                }) { Text("继续", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmForgetServer = false }) { Text("取消") } },
        )
    }

    if (confirmClearQueue) {
        AlertDialog(
            onDismissRequest = { confirmClearQueue = false },
            title = { Text("清除播放队列") },
            text = { Text("将停止当前播放并清除本机保存的当前账号播放队列快照。") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClearQueue = false
                    container.playback.clearLocalQueue()
                    Toast.makeText(context, "本地播放队列已清除", Toast.LENGTH_SHORT).show()
                }) { Text("清除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmClearQueue = false }) { Text("取消") } },
        )
    }
}

@Composable
private fun SectionCard(title: String, content: @Composable () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
    ) {
        Column(Modifier.padding(16.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(10.dp))
            content()
        }
    }
}
