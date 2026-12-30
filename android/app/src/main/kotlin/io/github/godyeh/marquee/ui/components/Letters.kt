package io.github.godyeh.marquee.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.ui.glassy
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

private val LETTERS = listOf("#") + ('A'..'Z').map { it.toString() }

/** How long the finger rests on a letter, while sliding along them, before the list goes there; and how long an arrow does. */
private const val REST_MS = 90L
private const val KEY_REST_MS = 260L

/**
 * The alphabet down the side of a list sorted by title. Tap a letter, or slide along them, to go
 * there; the one you're at is lit. It keeps to the page's margin. With a remote it's beside the last cards of
 * a row: up and down choose a letter, and [onLeave] goes back to the list, to where that starts. Screen
 * readers go through the list itself.
 */
@Composable
fun Letters(current: String, onLeave: () -> Boolean, onPick: (String) -> Unit) {
    // A TV may cut off a little at its edge.
    BoxWithConstraints(Modifier.padding(vertical = MqSpace.sp4).padding(end = if (LocalMqLayout.current.tv) MqSpace.sp4 else 0.dp)) {
        // Too low for letters anyone could read or hit, as with a phone held sideways.
        if (maxHeight < 300.dp) return@BoxWithConstraints
        val pick by rememberUpdatedState(onPick)
        val haptics = LocalHapticFeedback.current
        var held by remember { mutableStateOf<String?>(null) }
        var slid by remember { mutableStateOf(false) }
        // Where this touch has gone already: letting go doesn't go there again.
        val went = remember { arrayOfNulls<String>(1) }
        val go = { l: String -> if (went[0] != l) { went[0] = l; pick(l) } }
        var focused by remember { mutableStateOf(false) }
        LaunchedEffect(held) {
            val l = held ?: return@LaunchedEffect
            if (slid) delay(if (focused) KEY_REST_MS else REST_MS)
            go(l)
        }
        val at by rememberUpdatedState(current)
        val leave by rememberUpdatedState(onLeave)
        val holding by animateFloatAsState(if (held != null) 1f else 0f, MqMotion.fading(), label = "held")
        val lit = held ?: current
        val height = minOf(480.dp, maxHeight)
        Box(
            Modifier
                .width(28.dp)
                .height(height)
                .clearAndSetSemantics { if (focused) contentDescription = "Go to ${held.orEmpty()}" }
                .onFocusChanged {
                    if (it.isFocused == focused) return@onFocusChanged
                    focused = it.isFocused
                    // The list is there already.
                    went[0] = at
                    slid = true
                    held = at.takeIf { l -> focused && l in LETTERS } ?: LETTERS.first().takeIf { focused }
                }
                .onKeyEvent {
                    val by = when (it.key) {
                        Key.DirectionUp -> -1
                        Key.DirectionDown -> 1
                        Key.DirectionLeft, Key.DirectionCenter, Key.Enter -> return@onKeyEvent it.type == KeyEventType.KeyDown && leave()
                        else -> return@onKeyEvent false
                    }
                    val next = LETTERS.getOrNull(LETTERS.indexOf(held) + by) ?: return@onKeyEvent false
                    if (it.type == KeyEventType.KeyDown) held = next
                    true
                }
                .focusable()
                .pointerInput(Unit) {
                    fun at(y: Float) = LETTERS[(y / size.height * LETTERS.size).toInt().coerceIn(LETTERS.indices)]
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        down.consume()
                        slid = false
                        went[0] = null
                        held = at(down.position.y)
                        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                        try {
                            while (true) {
                                val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                                if (!change.pressed) {
                                    // Let go before it had rested there.
                                    held?.let(go)
                                    break
                                }
                                change.consume()
                                val l = at(change.position.y)
                                if (l != held) {
                                    slid = true
                                    held = l
                                    haptics.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
                                }
                            }
                        } finally {
                            held = null
                        }
                    }
                },
        ) {
            Column(
                Modifier.align(Alignment.CenterEnd).width(20.dp).fillMaxHeight().focusRing(focused, MqShape.full).clip(MqShape.full).background(MqColor.fill.copy(alpha = MqColor.fill.alpha * holding)),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                LETTERS.forEach { l ->
                    Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Text(
                            l, color = if (l == lit) MqColor.accent else if (held != null) MqColor.text2 else MqColor.dim,
                            fontSize = MqType.xs2, fontWeight = FontWeight.SemiBold, lineHeight = 1.em, maxLines = 1,
                        )
                    }
                }
            }
            // The letter under the finger, beside it where it can be seen.
            val shown = rememberLast(held)
            if (shown != null && holding > 0f) {
                Box(
                    Modifier
                        .align(Alignment.TopStart)
                        .offset { IntOffset(-(64 + 16).dp.roundToPx(), ((LETTERS.indexOf(shown) + 0.5f) / LETTERS.size * height.toPx() - 32.dp.toPx()).roundToInt()) }
                        .requiredSize(64.dp)
                        .graphicsLayer {
                            compositingStrategy = CompositingStrategy.ModulateAlpha
                            alpha = holding
                            scaleX = 0.92f + 0.08f * holding
                            scaleY = scaleX
                        }
                        .glassy(MqShape.full, thick = true),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(shown, color = MqColor.text, fontSize = MqType.xl3, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}
