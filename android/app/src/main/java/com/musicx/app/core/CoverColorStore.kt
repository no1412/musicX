package com.musicx.app.core

import android.graphics.BitmapFactory
import androidx.palette.graphics.Palette
import com.musicx.app.core.model.Track
import com.musicx.app.core.network.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.ConcurrentHashMap

/**
 * Extracts and caches each track's cover theme color ahead of time so the
 * now-playing page can render it immediately without a white flash.
 */
class CoverColorStore(
    private val api: ApiClient,
    private val scope: CoroutineScope,
) {
    private val colors = MutableStateFlow<Map<String, Int>>(emptyMap())
    val colorsByTrack: StateFlow<Map<String, Int>> = colors.asStateFlow()
    private val jobs = ConcurrentHashMap<String, Job>()

    fun request(track: Track?) {
        if (track == null || !track.hasCover) return
        val id = track.id
        if (colors.value.containsKey(id) || jobs.containsKey(id)) return
        val job = scope.launch {
            try {
                val rgb = extract(id)
                if (rgb != null) {
                    colors.update { it + (id to rgb) }
                }
            } finally {
                jobs.remove(id)
            }
        }
        jobs[id] = job
    }

    fun clear() {
        jobs.values.forEach { it.cancel() }
        jobs.clear()
        colors.value = emptyMap()
    }

    private suspend fun extract(trackId: String): Int? = withContext(Dispatchers.IO) {
        val bytes = api.coverBytes("/api/v1/tracks/${ApiClient.enc(trackId)}/cover?size=160")
            ?: return@withContext null
        withContext(Dispatchers.Default) {
            runCatching {
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return@runCatching null
                try {
                    val palette = Palette.from(bitmap).clearFilters().maximumColorCount(16).generate()
                    palette.dominantSwatch?.rgb
                        ?: palette.vibrantSwatch?.rgb
                        ?: palette.mutedSwatch?.rgb
                } finally {
                    bitmap.recycle()
                }
            }.getOrNull()
        }
    }
}
