package io.github.godyeh.marquee.ui.components

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/** What a pointer or the focus stays on for this long is likely to be pressed (the same as src/play.ts). */
private const val REST_MS = 100L

/** A finger that's down this long and hasn't moved by [STILL] isn't there to scroll. Its tap ends a moment later. */
private const val TOUCH_MS = 40L
private val STILL = 2.dp

/** For something that plays a video: [ready] is called once it's about to be pressed (§8 "Ready before it's asked for"). */
@Composable
fun Modifier.onWay(ready: () -> Unit): Modifier {
    val now by rememberUpdatedState(ready)
    val pointer = remember { MutableInteractionSource() }
    val hovered by pointer.collectIsHoveredAsState()
    var focused by remember { mutableStateOf(false) }
    val rests = hovered || focused
    LaunchedEffect(rests) {
        if (!rests) return@LaunchedEffect
        delay(REST_MS)
        now()
    }
    return hoverable(pointer)
        .onFocusChanged { focused = it.hasFocus }
        .pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                val gone = withTimeoutOrNull(TOUCH_MS) {
                    do {
                        val finger = awaitPointerEvent().changes.firstOrNull { it.id == down.id }
                    } while (finger != null && finger.pressed && !finger.isConsumed && (finger.position - down.position).getDistance() < STILL.toPx())
                    true
                }
                if (gone == null) now()
            }
        }
}
