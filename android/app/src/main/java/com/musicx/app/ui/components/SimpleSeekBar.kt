package com.musicx.app.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp

/**
 * Minimal seek bar: thin rounded track, buffered segment, small thumb and tap/drag seeking.
 * Replaces the bulky Material Slider on the now-playing screen.
 */
@Composable
fun SimpleSeekBar(
    positionMs: Long,
    bufferedMs: Long,
    durationMs: Long,
    onSeek: (Long) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    var dragFraction by remember { mutableStateOf<Float?>(null) }
    val canSeek = enabled && durationMs > 0
    val playFraction = if (durationMs > 0) (positionMs.toFloat() / durationMs).coerceIn(0f, 1f) else 0f
    val bufferFraction = if (durationMs > 0) (bufferedMs.toFloat() / durationMs).coerceIn(0f, 1f) else 0f
    val fraction = dragFraction ?: playFraction
    val primary = MaterialTheme.colorScheme.primary
    val trackColor = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.22f)
    val bufferColor = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.38f)

    val gestureModifier = if (canSeek) {
        Modifier.pointerInput(durationMs) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                val width = size.width.toFloat().coerceAtLeast(1f)
                dragFraction = (down.position.x / width).coerceIn(0f, 1f)
                down.consume()
                val completed = drag(down.id) { change ->
                    dragFraction = (change.position.x / width).coerceIn(0f, 1f)
                    change.consume()
                }
                val target = if (completed) dragFraction else null
                dragFraction = null
                if (target != null) {
                    onSeek((target * durationMs).toLong().coerceAtLeast(0L))
                }
            }
        }
    } else Modifier

    Box(modifier = modifier.fillMaxWidth().height(28.dp).then(gestureModifier)) {
        Canvas(Modifier.fillMaxSize()) {
            val centerY = size.height / 2f
            val trackHeight = 3.dp.toPx()
            val corner = CornerRadius(trackHeight / 2f)
            val top = centerY - trackHeight / 2f
            drawRoundRect(
                color = trackColor,
                topLeft = Offset(0f, top),
                size = Size(size.width, trackHeight),
                cornerRadius = corner,
            )
            if (bufferFraction > playFraction) {
                drawRoundRect(
                    color = bufferColor,
                    topLeft = Offset(0f, top),
                    size = Size(size.width * bufferFraction, trackHeight),
                    cornerRadius = corner,
                )
            }
            val x = size.width * fraction
            if (x > 0f) {
                drawRoundRect(
                    color = primary,
                    topLeft = Offset(0f, top),
                    size = Size(x, trackHeight),
                    cornerRadius = corner,
                )
            }
            val radius = if (dragFraction != null) 7.dp.toPx() else 4.dp.toPx()
            val thumbX = x.coerceIn(radius, (size.width - radius).coerceAtLeast(radius))
            if (dragFraction != null) {
                drawCircle(color = primary.copy(alpha = 0.16f), radius = radius * 2.4f, center = Offset(thumbX, centerY))
            }
            drawCircle(color = primary, radius = radius, center = Offset(thumbX, centerY))
        }
    }
}
