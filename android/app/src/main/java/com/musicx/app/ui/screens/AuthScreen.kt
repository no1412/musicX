package com.musicx.app.ui.screens

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.musicx.app.core.SessionState
import kotlinx.coroutines.delay

@Composable
fun AuthScreen(
    state: SessionState,
    onConnect: (String) -> Unit,
    onLogin: (String, String) -> Unit,
    onRegister: (String, String, String) -> Unit,
    onForgetServer: () -> Unit,
) {
    val showServerForm = state.authStatus == null
    val scrollState = rememberScrollState()
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .systemBarsPadding()
            .imePadding()
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(scrollState),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .size(72.dp)
                    .background(MaterialTheme.colorScheme.primary, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.Default.MusicNote,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.size(40.dp),
                )
            }
            Spacer(Modifier.height(16.dp))
            Text("MusicX", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text(
                "自托管音乐库客户端",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(28.dp))

            if (showServerForm) {
                ServerForm(state, onConnect)
            } else {
                val status = state.authStatus!!
                if (status.setupRequired) {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("系统尚未初始化", fontWeight = FontWeight.SemiBold)
                            Text(
                                "请先用浏览器打开 ${state.serverUrl} 创建管理员账号，然后再回到这里登录。",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            OutlinedButton(onClick = { onConnect(state.serverUrl) }) { Text("已初始化，重新检查") }
                        }
                    }
                } else {
                    LoginForm(state, scrollState, onLogin, onRegister)
                }
                Spacer(Modifier.height(16.dp))
                TextButton(onClick = onForgetServer) { Text("更换服务器") }
            }
        }
    }
}

@Composable
private fun ServerForm(state: SessionState, onConnect: (String) -> Unit) {
    var url by remember { mutableStateOf(state.serverUrl.ifBlank { "http://" }) }
    Text(
        "连接你的 MusicX 服务器",
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.SemiBold,
    )
    Spacer(Modifier.height(12.dp))
    OutlinedTextField(
        value = url,
        onValueChange = { url = it },
        label = { Text("服务器地址") },
        placeholder = { Text("http://192.168.1.12:8008") },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
        modifier = Modifier.fillMaxWidth(),
        enabled = !state.connecting,
    )
    if (!state.error.isNullOrBlank()) {
        Spacer(Modifier.height(8.dp))
        Text(state.error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
    }
    Spacer(Modifier.height(16.dp))
    Button(
        onClick = { onConnect(url) },
        enabled = !state.connecting && url.isNotBlank(),
        modifier = Modifier.fillMaxWidth().height(48.dp),
    ) {
        if (state.connecting) {
            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
            Spacer(Modifier.height(0.dp))
        } else {
            Text("连接服务器")
        }
    }
    Spacer(Modifier.height(12.dp))
    Text(
        "支持局域网 HTTP 或 HTTPS 反向代理地址",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
    )
}

@Composable
private fun LoginForm(
    state: SessionState,
    scrollState: ScrollState,
    onLogin: (String, String) -> Unit,
    onRegister: (String, String, String) -> Unit,
) {
    var registerMode by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordFocused by remember { mutableStateOf(false) }

    // When the IME opens, keep the password field and login button above it.
    LaunchedEffect(passwordFocused) {
        if (passwordFocused) {
            delay(280)
            scrollState.animateScrollTo(scrollState.maxValue)
        }
    }

    Text(
        state.serverUrl,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(12.dp))
    Text(
        if (registerMode) "注册账号" else "登录",
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.SemiBold,
    )
    Spacer(Modifier.height(12.dp))
    OutlinedTextField(
        value = username,
        onValueChange = { username = it },
        label = { Text("用户名") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
        enabled = !state.submitting,
    )
    if (registerMode) {
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = displayName,
            onValueChange = { displayName = it },
            label = { Text("昵称（可选）") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            enabled = !state.submitting,
        )
    }
    Spacer(Modifier.height(8.dp))
    OutlinedTextField(
        value = password,
        onValueChange = { password = it },
        label = { Text("密码") },
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        modifier = Modifier
            .fillMaxWidth()
            .onFocusChanged { passwordFocused = it.isFocused },
        enabled = !state.submitting,
    )
    if (!state.error.isNullOrBlank()) {
        Spacer(Modifier.height(8.dp))
        Text(state.error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
    }
    Spacer(Modifier.height(16.dp))
    Button(
        onClick = {
            if (registerMode) onRegister(username, displayName, password) else onLogin(username, password)
        },
        enabled = !state.submitting,
        modifier = Modifier.fillMaxWidth().height(48.dp),
    ) {
        if (state.submitting) {
            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
        } else {
            Text(if (registerMode) "注册并登录" else "登录")
        }
    }
    if (state.authStatus?.registrationOpen == true) {
        Spacer(Modifier.height(8.dp))
        TextButton(onClick = {
            registerMode = !registerMode
        }) {
            Text(if (registerMode) "已有账号？返回登录" else "没有账号？注册")
        }
    }
}
