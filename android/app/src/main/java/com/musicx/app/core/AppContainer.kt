package com.musicx.app.core

import android.content.Context
import coil.Coil
import coil.annotation.ExperimentalCoilApi
import com.musicx.app.core.model.SearchResult
import com.musicx.app.core.network.ApiClient
import com.musicx.app.playback.PlaybackManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class SearchStateHolder {
    var query: String = ""
    var filter: Int = 0
    var lastQuery: String = ""
    var result: SearchResult? = null
}

@OptIn(ExperimentalCoilApi::class)
class AppContainer(context: Context) {
    private val appContext = context.applicationContext
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val prefs = AppPrefs(appContext)
    val api = ApiClient(appContext)
    val session = SessionManager(appContext, api, prefs, scope)
    val playback = PlaybackManager(appContext, api, prefs, scope)
    val coverColors = CoverColorStore(api, scope)
    val searchState = SearchStateHolder()

    init {
        scope.launch {
            playback.state
                .map { it.current }
                .distinctUntilChanged { old, new ->
                    old?.id == new?.id && old?.hasCover == new?.hasCover
                }
                .collect { coverColors.request(it) }
        }
        session.onSessionCleared = {
            playback.detach()
            coverColors.clear()
            searchState.query = ""
            searchState.filter = 0
            searchState.lastQuery = ""
            searchState.result = null
            runCatching {
                val loader = Coil.imageLoader(appContext)
                loader.memoryCache?.clear()
                loader.diskCache?.clear()
            }
        }
        api.onUnauthorized = {
            scope.launch { session.handleUnauthorized() }
        }
    }
}
