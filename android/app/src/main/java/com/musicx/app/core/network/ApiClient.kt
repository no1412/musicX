package com.musicx.app.core.network

import android.content.Context
import com.musicx.app.core.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNamingStrategy
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class ApiException(
    val status: Int,
    val code: String,
    override val message: String,
) : Exception(message)

@OptIn(ExperimentalSerializationApi::class)
val AppJson = Json {
    ignoreUnknownKeys = true
    namingStrategy = JsonNamingStrategy.SnakeCase
    encodeDefaults = true
    explicitNulls = false
    isLenient = true
}

@Serializable
private data class CookieRecord(
    val name: String,
    val value: String,
    val domain: String,
    val path: String,
    val expiresAt: Long,
    val secure: Boolean,
    val httpOnly: Boolean,
    val hostOnly: Boolean,
    val persistent: Boolean,
)

class PersistentCookieJar(context: Context) : CookieJar {
    private val prefs = context.applicationContext.getSharedPreferences("musicx_cookies", Context.MODE_PRIVATE)
    private val cookies = mutableListOf<Cookie>()

    init {
        runCatching {
            val raw = prefs.getString(KEY, null)
            if (!raw.isNullOrBlank()) {
                val now = System.currentTimeMillis()
                val records = AppJson.decodeFromString<List<CookieRecord>>(raw)
                for (r in records) {
                    if (r.persistent && r.expiresAt < now) continue
                    val builder = Cookie.Builder()
                        .name(r.name)
                        .value(r.value)
                        .path(r.path.ifBlank { "/" })
                        .expiresAt(r.expiresAt)
                    if (r.hostOnly) builder.hostOnlyDomain(r.domain) else builder.domain(r.domain)
                    if (r.secure) builder.secure()
                    if (r.httpOnly) builder.httpOnly()
                    cookies.add(builder.build())
                }
            }
        }
    }

    private fun persist() {
        val records = cookies.map {
            CookieRecord(
                name = it.name,
                value = it.value,
                domain = it.domain,
                path = it.path,
                expiresAt = it.expiresAt,
                secure = it.secure,
                httpOnly = it.httpOnly,
                hostOnly = it.hostOnly,
                persistent = it.persistent,
            )
        }
        prefs.edit().putString(KEY, AppJson.encodeToString(records)).apply()
    }

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        synchronized(this) {
            for (c in cookies) {
                this.cookies.removeAll { it.name == c.name && it.domain == c.domain && it.path == c.path }
                if (c.expiresAt < System.currentTimeMillis()) {
                    continue
                }
                this.cookies.add(c)
            }
            persist()
        }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        synchronized(this) {
            val now = System.currentTimeMillis()
            cookies.removeAll { it.persistent && it.expiresAt < now }
            return cookies.filter { it.matches(url) }
        }
    }

    fun clear() {
        synchronized(this) {
            cookies.clear()
            prefs.edit().remove(KEY).apply()
        }
    }

    companion object {
        private const val KEY = "cookies"
    }
}

class ApiClient(context: Context) {
    val cookieJar = PersistentCookieJar(context)

    @Volatile
    var baseUrl: String = ""
        private set

    @Volatile
    var onUnauthorized: (() -> Unit)? = null

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .addInterceptor { chain ->
            val original = chain.request()
            val builder = original.newBuilder()
                .header("Accept", "application/json")
            if (original.method != "GET" && original.method != "HEAD") {
                builder.header("X-Requested-With", "MusicX")
            }
            chain.proceed(builder.build())
        }
        .build()

    fun setBaseUrl(url: String) {
        baseUrl = url.trim().trimEnd('/')
    }

    fun absolute(path: String): String = if (baseUrl.isBlank()) "" else baseUrl + path

    private fun buildUrl(path: String, query: Map<String, Any?> = emptyMap()): HttpUrl {
        val base = baseUrl.ifBlank { throw ApiException(0, "no_server", "尚未配置服务器地址") }
        val url = (base + path).toHttpUrlOrNull() ?: throw ApiException(0, "bad_server", "服务器地址无效")
        val b = url.newBuilder()
        for ((k, v) in query) {
            if (v == null) continue
            val s = v.toString()
            if (s.isEmpty()) continue
            b.addQueryParameter(k, s)
        }
        return b.build()
    }

    private suspend fun execute(
        method: String,
        path: String,
        query: Map<String, Any?> = emptyMap(),
        body: String? = null,
    ): String? = withContext(Dispatchers.IO) {
        val builder = Request.Builder().url(buildUrl(path, query))
        when (method) {
            "GET" -> builder.get()
            "HEAD" -> builder.head()
            else -> {
                val rb = (body ?: "").toRequestBody(if (body != null) jsonMediaType else null)
                builder.method(method, rb)
            }
        }
        val request = builder.build()
        val response = try {
            okHttpClient.newCall(request).execute()
        } catch (e: Exception) {
            throw ApiException(0, "network", "无法连接服务器，请检查网络或服务器地址")
        }
        response.use { res ->
            val text = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                var code = "error"
                var message = "请求失败（${res.code}）"
                if (text.isNotBlank()) {
                    runCatching {
                        val env = AppJson.decodeFromString<ErrorEnvelope>(text)
                        code = env.error.code.ifBlank { code }
                        message = env.error.message.ifBlank { message }
                    }
                }
                if (res.code == 401 && !path.startsWith("/auth/") && path != "/me") {
                    onUnauthorized?.invoke()
                }
                throw ApiException(res.code, code, message)
            }
            if (res.code == 204) null else text
        }
    }

    private suspend fun getText(path: String, query: Map<String, Any?> = emptyMap()): String? =
        execute("GET", path, query)

    private suspend fun sendText(method: String, path: String, body: String? = null, query: Map<String, Any?> = emptyMap()): String? =
        execute(method, path, query, body)

    // --- auth ---
    suspend fun health(): HealthInfo =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/health")))

    suspend fun authStatus(): AuthStatus =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/auth/status")))

    suspend fun login(username: String, password: String): UserResponse =
        AppJson.decodeFromString(requireNotNull(sendText("POST", "/api/v1/auth/login", AppJson.encodeToString(LoginRequest(username, password)))))

    suspend fun register(username: String, displayName: String, password: String): UserResponse =
        AppJson.decodeFromString(requireNotNull(sendText("POST", "/api/v1/auth/register", AppJson.encodeToString(RegisterRequest(username, displayName, password)))))

    suspend fun logout() {
        sendText("POST", "/api/v1/auth/logout")
    }

    suspend fun me(): MeResponse =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/me")))

    suspend fun updateMe(request: UpdateMeRequest): UserResponse =
        AppJson.decodeFromString(requireNotNull(sendText("PATCH", "/api/v1/me", AppJson.encodeToString(request))))

    suspend fun changePassword(current: String, new: String) {
        sendText("POST", "/api/v1/me/password", AppJson.encodeToString(ChangePasswordRequest(current, new)))
    }

    // --- home / library ---
    suspend fun home(): HomeData =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/home")))

    suspend fun tracks(
        page: Int = 1,
        pageSize: Int = 50,
        q: String? = null,
        albumId: String? = null,
        artistId: String? = null,
        favorite: Boolean? = null,
        sort: String? = null,
    ): Paged<Track> = AppJson.decodeFromString(
        requireNotNull(
            getText(
                "/api/v1/tracks",
                mapOf(
                    "page" to page,
                    "page_size" to pageSize,
                    "q" to q,
                    "album_id" to albumId,
                    "artist_id" to artistId,
                    "favorite" to favorite,
                    "sort" to sort,
                ),
            ),
        ),
    )

    suspend fun randomTracks(page: Int = 1, pageSize: Int = 50, seed: Long? = null): RandomTracksResponse =
        AppJson.decodeFromString(
            requireNotNull(getText("/api/v1/tracks/random", mapOf("page" to page, "page_size" to pageSize, "seed" to seed))),
        )

    suspend fun favorites(page: Int = 1, pageSize: Int = 50): Paged<Track> =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/favorites", mapOf("page" to page, "page_size" to pageSize))))

    suspend fun history(page: Int = 1, pageSize: Int = 50): Paged<HistoryEntry> =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/history", mapOf("page" to page, "page_size" to pageSize))))

    suspend fun rankings(page: Int = 1, pageSize: Int = 50): Paged<HistoryRanking> =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/history/rankings", mapOf("page" to page, "page_size" to pageSize))))

    suspend fun clearHistory() {
        sendText("DELETE", "/api/v1/history")
    }

    suspend fun favorite(trackId: String) {
        sendText("PUT", "/api/v1/tracks/${enc(trackId)}/favorite")
    }

    suspend fun unfavorite(trackId: String) {
        sendText("DELETE", "/api/v1/tracks/${enc(trackId)}/favorite")
    }

    suspend fun lyrics(trackId: String): LyricsResponse =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/tracks/${enc(trackId)}/lyrics")))

    suspend fun track(trackId: String): Track =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/tracks/${enc(trackId)}")))

    suspend fun albums(page: Int = 1, pageSize: Int = 50, q: String? = null): Paged<AlbumSummary> =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/albums", mapOf("page" to page, "page_size" to pageSize, "q" to q))))

    suspend fun album(id: String): AlbumDetail =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/albums/${enc(id)}")))

    suspend fun artists(page: Int = 1, pageSize: Int = 50, q: String? = null): Paged<ArtistSummary> =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/artists", mapOf("page" to page, "page_size" to pageSize, "q" to q))))

    suspend fun artist(id: String): ArtistDetail =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/artists/${enc(id)}")))

    suspend fun search(q: String, limit: Int = 30): SearchResult =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/search", mapOf("q" to q, "limit" to limit))))

    // --- playlists ---
    suspend fun playlists(page: Int = 1, pageSize: Int = 50, q: String? = null, trackId: String? = null): Paged<PlaylistSummary> =
        AppJson.decodeFromString(
            requireNotNull(
                getText(
                    "/api/v1/playlists",
                    mapOf("page" to page, "page_size" to pageSize, "q" to q, "track_id" to trackId),
                ),
            ),
        )

    suspend fun playlist(id: String): Playlist =
        AppJson.decodeFromString(requireNotNull(getText("/api/v1/playlists/${enc(id)}")))

    suspend fun createPlaylist(name: String, description: String): Playlist =
        AppJson.decodeFromString(
            requireNotNull(sendText("POST", "/api/v1/playlists", AppJson.encodeToString(PlaylistRequest(name, description)))),
        )

    suspend fun updatePlaylist(id: String, name: String, description: String): Playlist =
        AppJson.decodeFromString(
            requireNotNull(sendText("PATCH", "/api/v1/playlists/${enc(id)}", AppJson.encodeToString(PlaylistRequest(name, description)))),
        )

    suspend fun deletePlaylist(id: String) {
        sendText("DELETE", "/api/v1/playlists/${enc(id)}")
    }

    suspend fun addPlaylistTracks(id: String, trackIds: List<String>) {
        sendText(
            "POST",
            "/api/v1/playlists/${enc(id)}/tracks",
            AppJson.encodeToString(AddPlaylistTracksRequest(trackIds)),
        )
    }

    suspend fun removePlaylistTrack(id: String, trackId: String) {
        sendText("DELETE", "/api/v1/playlists/${enc(id)}/tracks/${enc(trackId)}")
    }

    suspend fun reorderPlaylist(id: String, trackIds: List<String>) {
        sendText("PUT", "/api/v1/playlists/${enc(id)}/order", AppJson.encodeToString(ReorderPlaylistRequest(trackIds)))
    }

    suspend fun setPlaylistCover(id: String, trackId: String = "", image: String = ""): Playlist =
        AppJson.decodeFromString(
            requireNotNull(
                sendText(
                    "PUT",
                    "/api/v1/playlists/${enc(id)}/cover",
                    AppJson.encodeToString(PlaylistCoverRequest(trackId, image)),
                ),
            ),
        )

    // --- playback reporting ---
    suspend fun progress(trackId: String, positionMs: Long) {
        sendText("POST", "/api/v1/tracks/${enc(trackId)}/progress", AppJson.encodeToString(ProgressRequest(positionMs.coerceAtLeast(0))))
    }

    suspend fun played(trackId: String, msPlayed: Long, completed: Boolean) {
        sendText(
            "POST",
            "/api/v1/tracks/${enc(trackId)}/played",
            AppJson.encodeToString(PlayedRequest(msPlayed.coerceAtLeast(0), completed)),
        )
    }

    // --- binary helpers ---
    suspend fun coverBytes(path: String): ByteArray? = withContext(Dispatchers.IO) {
        runCatching {
            val request = Request.Builder().url(buildUrl(path)).get().build()
            okHttpClient.newCall(request).execute().use { res ->
                if (!res.isSuccessful) return@use null
                val type = res.header("Content-Type").orEmpty()
                if (type.contains("svg")) return@use null
                val bytes = res.body?.bytes()
                if (bytes == null || bytes.isEmpty()) null else bytes
            }
        }.getOrNull()
    }

    suspend fun buildCoverUrl(path: String): String = buildUrl(path).toString()

    companion object {
        fun enc(value: String): String = java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")
    }
}
