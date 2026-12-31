package io.github.godyeh.marquee.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.VectorConverter
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.grid.LazyGridItemScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.boundsInParent
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/*
 * How things come, go and move (docs/STANDARDS.md §2.6), the counterpart of src/motion.tsx. The lengths
 * and curves are MqMotion's. With "Remove animations" on, things only fade.
 */

/**
 * How something in a list makes room when others come, go or change places: what goes is gone first, then what
 * stays slides to where it is now, and what's new shows once there's room, for words over words are a blur.
 * [fades]: it shows itself that way too, rather than in a way of its own.
 */
fun Modifier.makesRoom(list: LazyItemScope, fades: Boolean = true): Modifier = with(list) {
    this@makesRoom.animateItem(
        fadeInSpec = if (fades) MqMotion.fading(MqMotion.base, MqMotion.base) else null,
        placementSpec = MqMotion.moving(delay = MqMotion.gap),
        fadeOutSpec = MqMotion.fading(MqMotion.press),
    )
}

/**
 * One of a list that another takes the place of (another season's episodes, another filter's titles): it fades where
 * it was, as the next one comes in ([rememberSwap]). Each list's items need keys of their own for that.
 */
fun Modifier.swaps(list: LazyItemScope): Modifier = with(list) { this@swaps.animateItem(fadeInSpec = null, placementSpec = null, fadeOutSpec = MqMotion.fading(MqMotion.press)) }
fun Modifier.swaps(grid: LazyGridItemScope): Modifier = with(grid) { this@swaps.animateItem(fadeInSpec = null, placementSpec = null, fadeOutSpec = MqMotion.fading(MqMotion.press)) }

private class Holder<T>(var value: T)

/** What [value] last was: something on its way out still has to show what it said. */
@Composable
fun <T : Any> rememberLast(value: T?): T? {
    val last = remember { Holder<T?>(null) }
    if (value != null) last.value = value
    return last.value
}

/**
 * How far something that turned up after its screen has come in, 0 to 1. What was there from the
 * start makes no entrance: [ready] is true the first time then.
 */
@Composable
fun rememberArrival(ready: Boolean): State<Float> {
    val a = remember { Animatable(if (ready) 1f else 0f) }
    LaunchedEffect(ready) { if (ready) a.animateTo(1f, MqMotion.arriving()) else a.snapTo(0f) }
    return a.asState()
}

/**
 * [alpha] for something with a shadow. Android draws what's half transparent into a box of its own size first, which
 * would cut the shadow off, until it's all there and the shadow with it.
 */
fun Modifier.fades(alpha: () -> Float): Modifier = graphicsLayer {
    compositingStrategy = CompositingStrategy.ModulateAlpha
    this.alpha = alpha()
}

/** Comes in with [progress]: fades in and rises [rise]. */
@Composable
fun Modifier.arriving(progress: State<Float>, rise: Dp = 12.dp): Modifier {
    val up = if (LocalReducedMotion.current) 0.dp else rise
    return graphicsLayer {
        alpha = progress.value
        translationY = (1f - progress.value) * up.toPx()
    }
}

/** Shows [waiting] until it's [ready]; then [content] comes in, or is simply there if it was ready from the start. */
@Composable
fun Arrives(ready: Boolean, modifier: Modifier = Modifier, waiting: @Composable () -> Unit, content: @Composable () -> Unit) {
    val come = rememberArrival(ready)
    Box(if (ready) modifier.arriving(come) else modifier) { if (ready) content() else waiting() }
}

/** 0 to 1 each time [key] changes: one thing taking another's place comes in as that goes ([swaps]). What's there first is simply there. */
@Composable
fun rememberSwap(key: Any?): State<Float> {
    val first = remember { Holder(true) }
    val a = remember(key) { Animatable(if (first.value) 1f else 0f) }
    LaunchedEffect(a) {
        first.value = false
        a.animateTo(1f, MqMotion.arriving(delay = MqMotion.gap))
    }
    return a.asState()
}

/** The size of a mark that has just been made while one looks at it: it springs up when [on] comes true for the same [key]. */
@Composable
fun rememberPop(key: Any, on: Boolean): State<Float> {
    val still = LocalReducedMotion.current
    val was = remember(key) { Holder(on) }
    val size = remember(key, on) { Animatable(if (on && !was.value && !still) 0.4f else 1f).also { was.value = on } }
    LaunchedEffect(size) { size.animateTo(1f, MqMotion.lively()) }
    return size.asState()
}

/** What's on screen while its replacement loads (another filter, another season) steps back. */
@Composable
fun Modifier.waits(stale: Boolean): Modifier {
    val a by animateFloatAsState(if (stale) 0.4f else 1f, MqMotion.fading(MqMotion.base), label = "waits")
    return graphicsLayer { alpha = a }
}

/** True once [on] has lasted [ms]: a spinner for something that's over in a moment only flickers. */
@Composable
fun rememberHeld(on: Boolean, ms: Long = 300): Boolean {
    var held by remember { mutableStateOf(false) }
    LaunchedEffect(on) {
        if (on) delay(ms)
        held = on
    }
    return on && held
}

/** Pressed, for at least as long as a press takes to show: a quick tap gives way too. */
@Composable
fun InteractionSource.collectIsHeldAsState(): State<Boolean> {
    val held = remember { mutableStateOf(false) }
    LaunchedEffect(this) {
        val presses = ArrayList<PressInteraction.Press>()
        var letGo: Job? = null
        var since = 0L
        interactions.collect { i ->
            when (i) {
                is PressInteraction.Press -> {
                    presses += i
                    letGo?.cancel()
                    since = System.nanoTime()
                    held.value = true
                }
                is PressInteraction.Release -> presses -= i.press
                is PressInteraction.Cancel -> presses -= i.press
                else -> return@collect
            }
            if (presses.isEmpty() && held.value) {
                letGo = launch {
                    delay(MqMotion.press - (System.nanoTime() - since) / 1_000_000)
                    held.value = false
                }
            }
        }
    }
    return held
}

/**
 * An icon that acts out what it does, once, when it's used ([go]): it goes the way it sends you and springs back.
 * How far is said where it's drawn ([acts]). Nothing with reduced motion. The counterpart of `act` in src/motion.tsx.
 */
@Stable
class Acting internal constructor(private val scope: CoroutineScope, private val still: Boolean) {
    internal val way = Animatable(0f)

    fun go() {
        if (still) return
        scope.launch {
            way.animateTo(1f, MqMotion.arriving(ACT_MS))
            way.animateTo(0f, MqMotion.lively())
        }
    }

    private companion object {
        const val ACT_MS = (MqMotion.slow + MqMotion.base) / 5
    }
}

@Composable
fun rememberActing(): Acting {
    val scope = rememberCoroutineScope()
    val still = LocalReducedMotion.current
    return remember(scope, still) { Acting(scope, still) }
}

/** Goes with [of]: round by [turn] degrees [about] a point of it, or over by [shift]. */
fun Modifier.acts(of: Acting, turn: Float = 0f, about: TransformOrigin = TransformOrigin.Center, shift: DpOffset = DpOffset.Zero): Modifier = graphicsLayer {
    transformOrigin = about
    rotationZ = turn * of.way.value
    translationX = shift.x.toPx() * of.way.value
    translationY = shift.y.toPx() * of.way.value
}

/** Where the choices in a row are, for the highlight that glides from one to the next ([glides]). */
@Stable
class Choices {
    internal val spots = mutableStateMapOf<Any, Rect>()
}

/** One choice of a row whose highlight [glides]. */
fun Modifier.choice(choices: Choices, key: Any): Modifier = onPlaced { choices.spots[key] = it.boundsInParent() }

/**
 * Draws the highlight behind the [chosen] one of a row of [choices]: a capsule (or with corners of
 * [radius]) that glides from the old choice to the new one. The edge in front leaves at once and the one behind
 * follows, so it's longer on its way and closes up where it lands. Goes on the row itself, inside
 * anything that scrolls it. [inset] is how much lower than the choices it is, above and below.
 */
@Composable
fun Modifier.glides(choices: Choices, chosen: Any?, color: Color = MqColor.fill2, radius: Dp? = null, inset: Dp = 0.dp): Modifier {
    val reduced = LocalReducedMotion.current
    val start = remember { Animatable(Offset.Zero, Offset.VectorConverter) }
    val end = remember { Animatable(Offset.Zero, Offset.VectorConverter) }
    val alpha = remember { Animatable(0f) }
    val sits = remember { Holder<Any?>(null) }
    val gliding = remember { Holder(false) }
    val spot = chosen?.let { choices.spots[it] }
    LaunchedEffect(chosen, spot) {
        if (spot == null) {
            alpha.animateTo(0f, MqMotion.fading())
            sits.value = null
            return@LaunchedEffect
        }
        // The first one is simply there, and a choice that changes size or place keeps its highlight.
        val glide = !reduced && (gliding.value || (sits.value != null && sits.value != chosen))
        sits.value = chosen
        if (glide) {
            gliding.value = true
            launch { alpha.animateTo(1f, MqMotion.fading()) }
            val on = spot.right > end.value.x || spot.bottom > end.value.y
            val front = launch { if (on) end.animateTo(spot.bottomRight, MqMotion.lead()) else start.animateTo(spot.topLeft, MqMotion.lead()) }
            if (on) start.animateTo(spot.topLeft, MqMotion.trail()) else end.animateTo(spot.bottomRight, MqMotion.trail())
            front.join()
            gliding.value = false
        } else {
            start.snapTo(spot.topLeft)
            end.snapTo(spot.bottomRight)
            alpha.snapTo(1f)
        }
    }
    return drawBehind {
        // The first time, it's drawn where the row has just been laid out, without waiting a frame.
        val first = sits.value == null && chosen != null
        val r = if (first) choices.spots[chosen] ?: return@drawBehind else Rect(start.value, end.value)
        val a = if (first) 1f else alpha.value
        if (r.width > 0f && a > 0f) {
            val off = inset.toPx()
            val h = r.height - off * 2
            drawRoundRect(color.copy(alpha = color.alpha * a), Offset(r.left, r.top + off), Size(r.width, h), CornerRadius(radius?.toPx() ?: (minOf(h, r.width) / 2)))
        }
    }
}

/**
 * Moves something over many seconds, about twenty times a second, or once [every] so many milliseconds. Each step is
 * hardly a pixel, so it looks the same as drawing every frame does, for a third of the power or less: a screen that's
 * only being looked at should cost little.
 * Only time on screen counts: under the player, or with the phone asleep, it waits where it is.
 */
suspend fun drift(from: Float, to: Float, millis: Int, easing: Easing = LinearEasing, every: Long = DRIFT_STEP_MS, set: (Float) -> Unit) {
    val slowed = currentCoroutineContext()[MotionDurationScale]?.scaleFactor ?: 1f
    val length = millis * slowed
    if (length <= 0f) return set(to)
    var last = withFrameMillis { it }
    var gone = 0f
    while (gone < length) {
        delay(every)
        withFrameMillis { now ->
            gone = (gone + minOf(now - last, every + DRIFT_GAP_MS)).coerceAtMost(length)
            last = now
            set(from + (to - from) * easing.transform(gone / length))
        }
    }
}

private const val DRIFT_STEP_MS = 40L

/** Frames stop while a screen is covered. One that comes later than this is that, not a slow phone. */
private const val DRIFT_GAP_MS = 80L

/**
 * Something that floats over the rest comes and goes: it fades in as it moves [from] a little off its place
 * (and from [scale] to its size), and fades out where it is. [rememberLast] has what it says on its way out.
 * With [already], what's visible from the start makes no entrance. It waits [after] for what's leaving its place.
 * AnimatedVisibility would cut its shadow off until it's all there; here everything in it fades by itself.
 */
@Composable
fun Floats(
    visible: Boolean,
    modifier: Modifier = Modifier,
    from: DpOffset = DpOffset(0.dp, 12.dp),
    scale: Float = 1f,
    origin: TransformOrigin = TransformOrigin.Center,
    comes: Int = MqMotion.base,
    goes: Int = MqMotion.fast,
    after: Int = 0,
    already: Boolean = false,
    content: @Composable () -> Unit,
) {
    val start = if (already && visible) 1f else 0f
    val there = remember { Animatable(start) }
    val placed = remember { Animatable(start) }
    LaunchedEffect(visible) {
        if (visible) {
            if (there.value == 0f) placed.snapTo(0f)
            launch { placed.animateTo(1f, MqMotion.arriving(comes, after)) }
            there.animateTo(1f, MqMotion.arriving(comes, after))
        } else {
            there.animateTo(0f, MqMotion.fading(goes))
        }
    }
    val gone by remember { derivedStateOf { there.value == 0f } }
    if (gone && !visible) return
    val still = LocalReducedMotion.current
    Box(
        modifier.graphicsLayer {
            compositingStrategy = CompositingStrategy.ModulateAlpha
            alpha = there.value
            if (still) return@graphicsLayer
            val off = 1f - placed.value
            translationX = from.x.toPx() * off
            translationY = from.y.toPx() * off
            scaleX = 1f - (1f - scale) * off
            scaleY = scaleX
            transformOrigin = origin
        },
    ) { content() }
}
