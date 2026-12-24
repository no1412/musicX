package com.musicx.app.core

import android.content.Context
import coil.Coil
import coil.annotation.ExperimentalCoilApi
import com.musicx.app.core.network.ApiClient
import com.musicx.app.playback.PlaybackManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

@OptIn(ExperimentalCoilApi::class)
class AppContainer(context: Context) {
    private val appContext = context.applicationContext
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val prefs = AppPrefs(appContext)
    val api = ApiClient(appContext)
    val session = SessionManager(appContext, api, prefs, scope)
    val playback = PlaybackManager(appContext, api, prefs, scope)

    init {
        session.onSessionCleared = {
            playback.detach()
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
