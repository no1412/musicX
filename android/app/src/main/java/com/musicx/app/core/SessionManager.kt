package com.musicx.app.core

import android.content.Context
import com.musicx.app.core.model.AuthStatus
import com.musicx.app.core.model.Library
import com.musicx.app.core.model.User
import com.musicx.app.core.network.ApiClient
import com.musicx.app.core.network.ApiException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

data class SessionState(
    val loading: Boolean = true,
    val serverUrl: String = "",
    val authStatus: AuthStatus? = null,
    val user: User? = null,
    val libraries: List<Library> = emptyList(),
    val connecting: Boolean = false,
    val submitting: Boolean = false,
    val error: String? = null,
)

class SessionManager(
    private val context: Context,
    private val api: ApiClient,
    private val prefs: AppPrefs,
    private val scope: CoroutineScope,
) {
    private val _state = MutableStateFlow(SessionState(serverUrl = prefs.serverUrl, loading = true))
    val state: StateFlow<SessionState> = _state.asStateFlow()

    var onSessionCleared: (() -> Unit)? = null

    init {
        scope.launch {
            val saved = prefs.serverUrl
            if (saved.isNotBlank()) {
                api.setBaseUrl(saved)
                runCatching { api.me() }
                    .onSuccess { me ->
                        _state.value = SessionState(
                            loading = false,
                            serverUrl = saved,
                            user = me.user,
                            libraries = me.libraries,
                        )
                        return@launch
                    }
                val status = runCatching { api.authStatus() }.getOrNull()
                val error = if (status == null) "无法连接服务器，请检查网络或服务器地址" else null
                _state.value = SessionState(
                    loading = false,
                    serverUrl = saved,
                    authStatus = status,
                    error = error,
                )
            } else {
                _state.update { it.copy(loading = false) }
            }
        }
    }

    fun normalizeServerUrl(input: String): String? {
        var raw = input.trim()
        if (raw.isEmpty()) return null
        if (!raw.startsWith("http://") && !raw.startsWith("https://")) raw = "http://$raw"
        val parsed = raw.toHttpUrlOrNull() ?: return null
        if (parsed.scheme != "http" && parsed.scheme != "https") return null
        return parsed.newBuilder().encodedPath("/").query(null).fragment(null).build().toString().trimEnd('/')
    }

    fun connectServer(input: String) {
        val normalized = normalizeServerUrl(input)
        if (normalized == null) {
            _state.update { it.copy(error = "服务器地址无效，请输入如 http://192.168.1.12:8008") }
            return
        }
        scope.launch {
            _state.update { it.copy(connecting = true, error = null, serverUrl = normalized) }
            api.setBaseUrl(normalized)
            api.cookieJar.clear()
            try {
                api.health()
                val status = api.authStatus()
                prefs.serverUrl = normalized
                _state.update {
                    it.copy(
                        connecting = false,
                        serverUrl = normalized,
                        authStatus = status,
                        user = null,
                        libraries = emptyList(),
                        error = null,
                    )
                }
            } catch (e: Exception) {
                _state.update {
                    it.copy(
                        connecting = false,
                        authStatus = null,
                        error = (e as? ApiException)?.message ?: "无法连接服务器",
                    )
                }
            }
        }
    }

    fun login(username: String, password: String) {
        if (username.isBlank() || password.isBlank()) {
            _state.update { it.copy(error = "请输入用户名和密码") }
            return
        }
        scope.launch {
            _state.update { it.copy(submitting = true, error = null) }
            try {
                api.login(username.trim(), password)
                val me = api.me()
                _state.update {
                    it.copy(
                        submitting = false,
                        user = me.user,
                        libraries = me.libraries,
                        error = null,
                    )
                }
            } catch (e: Exception) {
                _state.update {
                    it.copy(submitting = false, error = friendly(e))
                }
            }
        }
    }

    fun register(username: String, displayName: String, password: String) {
        if (username.isBlank() || password.isBlank()) {
            _state.update { it.copy(error = "请填写用户名和密码") }
            return
        }
        scope.launch {
            _state.update { it.copy(submitting = true, error = null) }
            try {
                api.register(username.trim(), displayName.trim(), password)
                val me = api.me()
                _state.update {
                    it.copy(submitting = false, user = me.user, libraries = me.libraries, error = null)
                }
            } catch (e: Exception) {
                _state.update { it.copy(submitting = false, error = friendly(e)) }
            }
        }
    }

    fun updateUser(user: User) {
        _state.update { it.copy(user = user) }
    }

    fun refreshLibraries() {
        scope.launch {
            runCatching { api.me() }.onSuccess { me ->
                _state.update { it.copy(user = me.user, libraries = me.libraries) }
            }
        }
    }

    fun logout() {
        if (_state.value.user == null) return
        scope.launch {
            runCatching { api.logout() }
            clearSession()
        }
    }

    fun handleUnauthorized() {
        if (_state.value.user == null) return
        scope.launch {
            clearSession()
            runCatching { api.authStatus() }.onSuccess { status ->
                _state.update { it.copy(authStatus = status) }
            }
        }
    }

    private fun clearSession() {
        onSessionCleared?.invoke()
        api.cookieJar.clear()
        _state.update {
            it.copy(
                user = null,
                libraries = emptyList(),
                error = null,
                submitting = false,
                connecting = false,
            )
        }
    }

    fun clearError() {
        _state.update { it.copy(error = null) }
    }

    fun forgetServer() {
        onSessionCleared?.invoke()
        api.cookieJar.clear()
        prefs.serverUrl = ""
        api.setBaseUrl("")
        _state.value = SessionState(loading = false, serverUrl = "")
    }

    private fun friendly(e: Exception): String = when (e) {
        is ApiException -> e.message
        else -> "操作失败，请稍后重试"
    }
}
