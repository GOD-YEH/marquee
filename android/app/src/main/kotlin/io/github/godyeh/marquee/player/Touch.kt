package io.github.godyeh.marquee.player

import android.os.SystemClock
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.PointerIcon
import androidx.compose.ui.input.pointer.PointerId
import androidx.compose.ui.input.pointer.isSecondaryPressed
import androidx.compose.ui.input.pointer.pointerHoverIcon
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How far the picture is between fitting the window (0) and filling it (1). */
@Stable
class Zoom(fit: Boolean) {
    var at by mutableFloatStateOf(if (fit) 0f else 1f)

    /** Two fingers are on it. */
    var held by mutableStateOf(false)

    /** How much larger the picture is when it fills the window than when it fits; 1 when it has the window's shape. */
    var fill by mutableFloatStateOf(1f)

    val scale: Float get() = 1f + at * (fill - 1f)
}

/**
 * What fingers do on the picture (§8). A tap shows the controls or hides them. A double tap on the
 * left or right third goes 10 s back or ahead, and every tap after it 10 s more; in the middle it plays
 * or pauses. Sideways drags move through the video; up and down is the volume on the right half and
 * the brightness on the left. Two fingers make the picture fill the screen, or fit it back in.
 *
 * A [mouse] is the desktop's: a click plays or pauses, a double one fills the screen, the wheel is the volume, and its
 * pointer goes when the controls do.
 */
@Composable
internal fun Touch(model: PlayerModel, frame: Frame, levels: Levels, mouse: () -> Boolean, scrub: MutableState<Long?>, zoom: Zoom, controls: Boolean, modifier: Modifier = Modifier) {
    val shown by rememberUpdatedState(controls)
    val edges by rememberUpdatedState(frame.edges)
    val scope = rememberCoroutineScope()
    val taps = remember(model) { Taps(model, scope) }
    Box(
        modifier
            .fillMaxSize()
            .semantics {
                contentDescription = "Video"
                onClick(if (controls) "Hide controls" else "Show controls") {
                    model.toggleControls()
                    true
                }
            }
            .pointerHoverIcon(if (controls) PointerIcon.Default else NoPointer)
            // A mouse shows the controls by moving.
            .pointerInput(model) {
                awaitPointerEventScope {
                    while (true) {
                        val e = awaitPointerEvent()
                        if (e.type == PointerEventType.Move && e.changes.none { it.pressed }) model.poke()
                        if (e.type != PointerEventType.Scroll) continue
                        val level = levels.volume ?: continue
                        levels.volume = (level - e.changes.fold(0f) { d, c -> d + c.scrollDelta.y } * WHEEL).coerceIn(0f, 1f)
                        model.say("Volume ${((levels.volume ?: 0f) * 100).roundToInt()}%")
                        model.linger()
                    }
                }
            }
            .pointerInput(model) {
                awaitEachGesture {
                    val down = awaitFirstDown()
                    if (currentEvent.buttons.isSecondaryPressed) return@awaitEachGesture
                    val from = down.position
                    val wasShown = shown
                    val margin = EDGE.toPx()
                    // The system's own gestures start at the edges: back from the sides, the bars from above and below.
                    val atEdge = from.x < edges.left.toPx() + margin || from.x > size.width - edges.right.toPx() - margin ||
                        from.y < edges.top.toPx() + margin || from.y > size.height - edges.bottom.toPx() - margin
                    val drag = Drag(model, levels, scrub, zoom, size.width.toFloat().coerceAtLeast(1f), size.height.toFloat().coerceAtLeast(1f))
                    var id: PointerId = down.id
                    var finished = false
                    while (true) {
                        val e = awaitPointerEvent()
                        if (e.changes.any { it.isConsumed }) break
                        val on = e.changes.filter { it.pressed }
                        if (on.size > 1 && (drag.kind == null || drag.kind == Drag.Kind.Pinch)) {
                            drag.pinch(e.calculateZoom())
                            e.changes.forEach { it.consume() }
                            continue
                        }
                        val c = e.changes.firstOrNull { it.id == id } ?: e.changes.first().also { id = it.id }
                        if (on.isEmpty()) {
                            c.consume()
                            finished = true
                            if (drag.kind == null && mouse()) taps.click(from.x, NEAR.toPx())
                            else if (drag.kind == null && c.uptimeMillis - down.uptimeMillis < LONG_MS) taps.tap(from.x, size.width.toFloat(), NEAR.toPx(), wasShown)
                            break
                        }
                        if (drag.kind == Drag.Kind.Pinch) continue
                        val gone = c.position - from
                        if (drag.kind == null && gone.getDistance() > viewConfiguration.touchSlop) drag.begin(from, gone, allowed = !atEdge && model.sheet == null)
                        if (drag.kind != null) {
                            drag.move(gone)
                            c.consume()
                        }
                    }
                    drag.end(finished)
                }
            },
    )
}

private val EDGE = 16.dp

/** One notch of a wheel. */
private const val WHEEL = 0.05f

private val NoPointer = PointerIcon(android.view.PointerIcon.TYPE_NULL)
private val NEAR = 60.dp
private const val LONG_MS = 500L

/** Tells single taps from double ones, and lets the taps after a double one add up. */
private class Taps(private val model: PlayerModel, private val scope: CoroutineScope) {
    private var lastAt = 0L
    private var lastX = 0f
    private var side = 0
    private var until = 0L

    /** What a tap by itself does, once it's clear that it is one. */
    private var alone: Job? = null

    fun tap(x: Float, width: Float, near: Float, wasShown: Boolean) {
        val now = SystemClock.uptimeMillis()
        val third = if (x < width / 3) -1 else if (x > width * 2 / 3) 1 else 0
        alone?.cancel()
        if (third != 0 && third == side && now < until) return seek(third, now)
        side = 0
        if (now - lastAt < DOUBLE_MS && abs(x - lastX) < near) {
            lastAt = 0
            if (third != 0) seek(third, now)
            else {
                model.togglePlay()
                model.poke()
            }
            return
        }
        lastAt = now
        lastX = x
        when {
            model.sheet != null -> alone = after { model.openSheet(null) }
            wasShown -> alone = after { model.hideControls() }
            // At the sides a second one may make it a jump, which doesn't bring them. In the middle showing them can't be wrong.
            third != 0 -> alone = after { model.poke() }
            else -> model.poke()
        }
    }

    fun click(x: Float, near: Float) {
        val now = SystemClock.uptimeMillis()
        alone?.cancel()
        if (model.sheet != null) return model.openSheet(null)
        if (now - lastAt < DOUBLE_MS && abs(x - lastX) < near) {
            lastAt = 0
            model.toggleFit()
        } else {
            lastAt = now
            lastX = x
            alone = after { model.togglePlay() }
        }
        model.poke()
    }

    private fun after(block: () -> Unit) = scope.launch {
        delay(DOUBLE_MS)
        block()
    }

    private fun seek(to: Int, now: Long) {
        side = to
        until = now + MORE_MS
        model.seekBy(10 * to, side = to)
        model.linger()
    }

    private companion object {
        const val DOUBLE_MS = 300L
        const val MORE_MS = 900L
    }
}

/** One finger's drag over the picture, or two fingers'. What it does is decided once, as it starts. */
private class Drag(
    private val model: PlayerModel,
    private val levels: Levels,
    private val scrub: MutableState<Long?>,
    private val zoom: Zoom,
    private val width: Float,
    private val height: Float,
) {
    enum class Kind { Seek, Volume, Brightness, Pinch, Nothing }

    var kind: Kind? = null
        private set
    private var start = Offset.Zero
    private var time = 0L
    private var level = 0f

    /** [allowed] is false for a drag that isn't ours, which then does nothing (and isn't a tap either). */
    fun begin(from: Offset, gone: Offset, allowed: Boolean) {
        // It starts where it was decided, so nothing jumps.
        start = gone
        kind = when {
            !allowed -> Kind.Nothing
            abs(gone.x) > abs(gone.y) -> if (model.durationMs > 0 && model.error == null) Kind.Seek else Kind.Nothing
            from.x > width / 2 -> levels.volume?.let { level = it; Kind.Volume } ?: Kind.Nothing
            else -> {
                level = levels.brightness
                Kind.Brightness
            }
        }
        if (kind == Kind.Seek) time = model.now()
    }

    fun move(gone: Offset) {
        val d = gone - start
        when (kind) {
            // Across the whole screen is ten minutes, or all of something shorter.
            Kind.Seek -> scrub.value = (time + (d.x / width * model.durationMs.coerceIn(60_000L, 600_000L)).toLong()).coerceIn(0L, model.durationMs)
            Kind.Volume -> {
                val v = (level - d.y / height).coerceIn(0f, 1f)
                levels.volume = v
                model.say("Volume ${(v * 100).roundToInt()}%")
            }
            Kind.Brightness -> {
                val v = (level - d.y / height).coerceIn(0.01f, 1f)
                levels.brightness = v
                model.say("Brightness ${(v * 100).roundToInt()}%")
            }
            else -> Unit
        }
    }

    fun pinch(by: Float) {
        kind = Kind.Pinch
        zoom.held = true
        if (zoom.fill > 1.01f) zoom.at = ((zoom.scale * by - 1f) / (zoom.fill - 1f)).coerceIn(0f, 1f)
    }

    /** [finished] is false when the system took the finger over: then the video stays where it was. */
    fun end(finished: Boolean) {
        when (kind) {
            Kind.Seek -> {
                if (finished) scrub.value?.let { model.seekTo(it, picked = true) }
                scrub.value = null
                model.poke()
            }
            Kind.Pinch -> {
                if (finished && zoom.fill > 1.01f) model.changeFit(zoom.at < 0.5f)
                zoom.held = false
            }
            else -> Unit
        }
    }
}
