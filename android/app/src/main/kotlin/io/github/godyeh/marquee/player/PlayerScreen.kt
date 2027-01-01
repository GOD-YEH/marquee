package io.github.godyeh.marquee.player

import android.content.Context
import android.os.Build
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityManager
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.zIndex
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.SegmentAction
import io.github.godyeh.marquee.ui.fades
import io.github.godyeh.marquee.ui.rememberHeld
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.solidGlass
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
import io.github.peerless2012.ass.media.kt.withAssSupport
import io.github.peerless2012.ass.media.widget.AssSubtitleView
import kotlin.math.max
import kotlinx.coroutines.delay

/**
 * The player (§8): the picture, its subtitles, and over them the same controls as on the desktop and
 * the web. [settled] is false while the phone is still turning sideways, and [closing] is true once
 * the player is on its way out: then there's only the picture, or its artwork.
 */
@Composable
fun PlayerScreen(model: PlayerModel, levels: Levels, mouse: () -> Boolean, inPip: Boolean, settled: Boolean, closing: Boolean, hidePicture: Boolean, onPip: (() -> Unit)?) {
    val focus = remember { PlayerFocus(model) }
    // Back closes the sheet, and then the video: its sound stops at once, whatever the screen does on its way out. With
    // the arrows it first takes back what they're about to do, and leaves the controls they're on.
    BackHandler {
        val page = model.sheet
        when {
            page != null -> model.openSheet(page.under)
            model.letGo() -> model.poke()
            focus.onOffer -> focus.leave()
            focus.onControls && !model.paused && model.error == null -> {
                focus.leave()
                model.hideControls()
            }
            else -> model.stop()
        }
    }

    val tv = LocalMqLayout.current.tv
    BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black)) {
        val edges = if (tv) Edges(maxWidth * MqSize.tvEdge, maxHeight * MqSize.tvEdge, maxWidth * MqSize.tvEdge, maxHeight * MqSize.tvEdge) else safeEdges()
        val text = textScale()
        val frame = remember(maxWidth, maxHeight, edges, text) { Frame(maxWidth, maxHeight, edges, text, tv) }
        val scrub = model.scrub
        val peek = remember { mutableStateOf<Long?>(null) }
        val zoom = remember(model) { Zoom(model.fit) }
        LaunchedEffect(model.fit, zoom.held) {
            if (!zoom.held) animate(zoom.at, if (model.fit) 0f else 1f, animationSpec = MqMotion.moving()) { v, _ -> zoom.at = v }
        }

        // On its way to or from picture in picture the window is a stamp for a moment, whatever it's called by then.
        val bare = inPip || maxWidth < 200.dp || maxHeight < 160.dp
        val here = settled && !closing && !bare
        val busy = model.loading || model.buffering
        val scrubbing by remember { derivedStateOf { scrub.value != null } }
        val rests = remember { MutableInteractionSource() }
        val resting by rests.collectIsHoveredAsState()
        val stay = model.paused || model.loading || scrubbing || resting || model.sheet != null || touchExploring()
        val controls = here && (model.controlsVisible || stay)
        val dock = controls && model.error == null
        HidesControls(model, stay, steered = focus.onControls)

        val open = here && model.sheet != null
        val asking = model.prompt.takeIf { here && !open && (it is SegmentAction.Button || it == SegmentAction.Next && model.next != null) }
        val promptSize = remember { mutableStateOf(IntSize.Zero) }

        // The timeline's preview is right where the lines are, and shows another moment: they step aside while it's
        // dragged or pointed at, and so does what's offered.
        val peeking by remember { derivedStateOf { peek.value != null } }
        val lines = animateFloatAsState(if (rememberHeld(scrubbing || peeking && dock, 150)) 0f else 1f, MqMotion.fading(), label = "lines")

        // Nothing covers the picture's words while something about them is chosen: they stand on the sheet's upper edge
        // and go with it. Held upright the whole picture goes up to the top line, with its lines, and the sheet has the
        // rest; one that fills the window can't.
        val picture = if (model.fit && model.shape > 0) minOf(maxHeight, maxWidth / model.shape) else maxHeight
        val still = LocalReducedMotion.current
        val moving = if (still) snap<Dp>() else MqMotion.moving()
        // As the sheet's edge does, which pushes it; and back once that has let go.
        val pushed = if (still) snap<Dp>() else MqMotion.arriving(delay = if (open) 0 else MqMotion.press)
        var tall by remember { mutableStateOf(0.dp) }
        val up = animateDpAsState(if (open) frame.up(picture) else 0.dp, pushed, label = "up")
        val bar = dock && !(open && frame.sheetHidesBar)
        val beside = open && frame.short
        val none = model.wordless
        // A button that has the focus says its name right over the bar.
        val named = tv && bar && focus.onControls && !focus.onTimeline
        val lift = subtitleLift(frame, bar, promptSize.value.takeIf { asking != null }, if (open && !beside) tall else 0.dp, unseen = beside, none, more = if (named) 28.dp else 0.dp)
        // The ones at the top of the picture go under the title.
        val under = clearBy(if (controls) frame.below + 8.dp else 0.dp, none = none)

        Picture(model, zoom, lift, up, lines, hidden = hidePicture)
        // A phone held sideways: the sheet's share of the picture. The lines stay beside it, and so do the notes.
        val taken = if (beside) frame.sheetWidth + 24.dp + edges.right else 0.dp
        val aside = animateDpAsState(taken / 2, moving, label = "aside")
        // Lines that wrap differently there don't slide: they go, and come back where they belong.
        val there = remember { Animatable(1f) }
        var left by remember { mutableStateOf(taken) }
        LaunchedEffect(taken) {
            if (left != taken) there.animateTo(0f, MqMotion.fading(MqMotion.press))
            left = taken
            there.animateTo(1f, MqMotion.fading())
        }
        // Far more black under the picture than a film's own bars (a window held upright): the lines stay
        // with the picture there, as the styled ones do, and don't go to the bottom of the window.
        val black = if (model.shape > 0) (maxHeight - maxWidth / model.shape) / 2 else 0.dp
        val low = with(LocalDensity.current) { if (black > maxHeight * TALL) black.toPx() else 0f }
        SubtitleLayer(model.cues, model.subtitleStyle, { low * (1 - zoom.at) }, { lift.value }, { under.value }, { up.value }, left, small = bare, Modifier.graphicsLayer { alpha = lines.value * there.value })
        // The video may be there before the phone has turned: it isn't seen before that.
        Curtain(closed = !(model.pictured && settled) && !closing)
        if (bare) return@BoxWithConstraints

        // Over the controls while they fade away, so a tap then is one on the picture.
        Touch(model, frame, levels, mouse, scrub, zoom, controls, Modifier.zIndex(if (controls) 0f else 1f).focusRequester(focus.picture).focusProperties { canFocus = focus.toPicture }.focusable())
        Controls(model, frame, controls, bar, scrub, peek, focus, rests, onPip)
        focus.Follow(controls, asking != null, model.sheet != null, model.error != null)

        Box(Modifier.fillMaxSize().zIndex(2f).onFocusChanged { focus.onOthers = it.hasFocus }) {
            // The middle of the picture, wherever it is now, or of what the sheet leaves of it.
            val over = animateDpAsState(if (!open || frame.short) 0.dp else if (frame.up(picture) > 0.dp) frame.up(picture) else (frame.sheetBottom + tall) / 2, pushed, label = "middle")
            val middle = Modifier.offset { IntOffset(-aside.value.roundToPx(), -over.value.roundToPx()) }
            Waiting(busy && here && model.error == null, if (model.reconnecting) "Reconnecting…" else null, middle)
            // OK takes it from the picture too, so that shows.
            val ready = !focus.onControls && !focus.onOthers && LocalInputModeManager.current.inputMode == InputMode.Keyboard
            Prompt(model, asking, frame, ready, focus, Modifier.fades { lines.value }) { promptSize.value = it }
            Statistics(model.stats.takeIf { here && (!open || frame.roomBeside > 0.dp) }, frame, if (open) frame.roomBeside else Dp.Infinity)
            if (here) PlayerSheet(model, frame, picture) { tall = it }
            Notes(model, frame, taken, aside, middle)
            PlayerError(model.error.takeIf { here }, onRetry = { model.retry() }, onClose = { model.stop() })
        }
    }
}

/** The controls share the screen with the picture, so their words stop growing at 150 % of the usual size. */
@Composable
internal fun LimitedText(content: @Composable () -> Unit) {
    val density = LocalDensity.current
    val limited = remember(density) { if (density.fontScale <= 1.5f) density else Density(density.density, 1.5f) }
    CompositionLocalProvider(LocalDensity provides limited, content = content)
}

/** This much of the window's height black under the picture makes it a tall one. */
private const val TALL = 0.2f

/**
 * Where a keyboard's or a remote's focus is. The picture has it, so the arrows move through the video
 * (PlayerActivity, "Keys"), until Tab or a remote's arrow takes it to the controls. It's back on the
 * picture once those have gone. On the timeline the arrows do the same as on the picture.
 */
@Stable
internal class PlayerFocus(private val model: PlayerModel) {
    val picture = FocusRequester()
    val play = FocusRequester()
    val gear = FocusRequester()
    val words = FocusRequester()
    val offer = FocusRequester()
    var onControls by mutableStateOf(false)
    var onTimeline by mutableStateOf(false)
    var onOthers by mutableStateOf(false)
    var onOffer by mutableStateOf(false)

    /** It's as large as the screen, so an arrow at the end of the controls would go there: only this does. */
    var toPicture = false
        private set

    /** Back to the picture, before the controls have faded away. */
    fun leave() {
        toPicture = true
        runCatching { picture.requestFocus() }
        toPicture = false
    }

    /** What's offered goes away by itself too: the focus goes to what comes in its place, or back to the picture. */
    @Composable
    fun Follow(asking: SegmentAction?) {
        val on = remember(asking) { onOffer }
        LaunchedEffect(asking) {
            if (!on) return@LaunchedEffect
            withFrameNanos { }
            if (asking == null || !runCatching { offer.requestFocus() }.getOrDefault(false)) leave()
        }
    }

    @Composable
    fun Follow(vararg shown: Boolean) {
        SideEffect {
            model.timelineFocused = onTimeline
            model.controlsFocused = onControls && !onTimeline || onOthers
        }
        LaunchedEffect(*shown.toTypedArray(), onControls, onOthers) {
            // What had it may only have moved it on.
            withFrameNanos { }
            if (!onControls && !onOthers) leave()
        }
        LaunchedEffect(model.focusTick) {
            if (model.focusTick == 0) return@LaunchedEffect
            // The controls may only just be coming.
            withFrameNanos { }
            if (model.focusOffered && runCatching { offer.requestFocus() }.getOrDefault(false)) return@LaunchedEffect
            runCatching { play.requestFocus() }
        }
        // It has gone into the sheet (PlayerSheet.kt), and goes back to the button that opened it, or to the picture.
        val tab = rememberLast(model.sheet)
        val open = model.sheet != null
        val button = remember { booleanArrayOf(false) }
        LaunchedEffect(open) {
            if (open) button[0] = onControls
            if (open || tab == null || !onOthers) return@LaunchedEffect
            withFrameNanos { }
            if (!button[0]) return@LaunchedEffect leave()
            runCatching { (if (tab.tab == SheetTab.Subtitles) words else gear).requestFocus() }
        }
    }
}

/**
 * The controls leave 2.8 s after the last touch while the video plays; longer for someone who has asked the phone for
 * more time, or who's going from one to the next with a remote ([steered]).
 */
@Composable
private fun HidesControls(model: PlayerModel, stay: Boolean, steered: Boolean) {
    val least = if (steered) STEERED_MS else MqMotion.controlsHideMs
    val wait = LocalAccessibilityManager.current?.calculateRecommendedTimeoutMillis(least, containsIcons = true, containsText = true, containsControls = true) ?: least
    LaunchedEffect(model.inputTick, stay, model.controlsVisible, wait) {
        if (!model.controlsVisible || stay) return@LaunchedEffect
        delay(wait)
        model.hideControls()
    }
}

private const val STEERED_MS = 5_000L

/** With a screen reader on, controls that vanish by themselves can't be found again. */
@Composable
private fun touchExploring(): Boolean {
    val context = LocalContext.current
    val service = remember(context) { context.getSystemService(AccessibilityManager::class.java) }
    return service?.isTouchExplorationEnabled == true
}

@Composable
private fun safeEdges(): Edges {
    val insets = WindowInsets.safeDrawing
    val density = LocalDensity.current
    return with(density) {
        Edges(
            insets.getLeft(this, LayoutDirection.Ltr).toDp(), insets.getTop(this).toDp(),
            insets.getRight(this, LayoutDirection.Ltr).toDp(), insets.getBottom(this).toDp(),
        )
    }
}

/** Any touch on the controls keeps them there a while longer, and a pointer for as long as it [rests] on them. */
internal fun Modifier.pokes(model: PlayerModel, rests: MutableInteractionSource? = null): Modifier = (if (rests != null) hoverable(rests) else this).pointerInput(model) {
    awaitPointerEventScope {
        while (true) {
            awaitPointerEvent(PointerEventPass.Initial)
            model.poke()
        }
    }
}

// ---- The controls

@Composable
private fun Controls(model: PlayerModel, frame: Frame, shown: Boolean, dock: Boolean, scrub: MutableState<Long?>, peek: MutableState<Long?>, focus: PlayerFocus, rests: MutableInteractionSource, onPip: (() -> Unit)?) {
    // As it opens the title comes first, and the bar follows. It gives its place to the sheet quickly.
    val opened = remember { booleanArrayOf(false) }
    val top = rememberEntrance(shown)
    val low = rememberEntrance(dock, if (opened[0]) 0 else MqMotion.gap, if (shown) MqMotion.fast else MqMotion.slow)
    SideEffect { if (dock) opened[0] = true }
    if (top.gone && low.gone) return
    Box(Modifier.fillMaxSize().zIndex(0.5f).onFocusChanged { focus.onControls = it.hasFocus }) {
        if (!top.gone) {
            // A soft shade, so what's on it reads over bright scenes. It has no edge to see.
            Box(Modifier.fillMaxWidth().height(frame.below + 88.dp).graphicsLayer { alpha = top.alpha.value }.background(TopShade))
            TopLine(model, frame, rests, onPip, Modifier.comes(top, (-8).dp))
        }
        if (!low.gone) {
            Dock(
                model, frame, dock, scrub, peek, focus,
                Modifier.align(Alignment.BottomCenter).padding(bottom = frame.barBottom).comes(low, 12.dp).pokes(model, rests),
            )
        }
    }
}

/** Close where the pages have Back, what's playing, and at the other end what's about the screen. */
@Composable
private fun TopLine(model: PlayerModel, frame: Frame, rests: MutableInteractionSource, onPip: (() -> Unit)?, modifier: Modifier) {
    // The buttons look 44 high; a finger has 48, which reaches [out] over their edges.
    val out = (MqSize.touch - MqSize.ctlH) / 2
    Row(
        modifier.fillMaxWidth().padding(start = if (frame.tv) frame.headStart else frame.headStart - out, end = frame.headEnd - out, top = frame.headTop - out).height(MqSize.touch),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // A remote has Back, and what's about the screen is in the sheet.
        if (!frame.tv) {
            PlayerButton(R.drawable.ic_close, "Close", { model.stop() }, Modifier.pokes(model, rests).size(MqSize.touch), glass = true)
            Spacer(Modifier.width(12.dp - out))
        }
        Box(Modifier.weight(1f)) {
            // A note over the middle has room beside the names where there's any.
            Column(if (frame.roomy) Modifier.widthIn(max = frame.width / 2 - frame.headStart - 240.dp) else Modifier) {
                Text(
                    model.title, color = Over.text, fontSize = if (frame.tv) MqType.xl else if (frame.phone) MqType.md else MqType.lg, lineHeight = 1.3.em, fontWeight = FontWeight.SemiBold, style = OnVideo,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() },
                )
                if (model.line.isNotEmpty()) Text(model.line, color = Over.text2, fontSize = if (frame.tv) MqType.sm else MqType.xs, lineHeight = 1.35.em, style = OnVideo, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (frame.tv) return@Row
        Spacer(Modifier.width(12.dp - out))
        // Beside the picture the sheet has the whole height.
        val there by animateFloatAsState(if (frame.short && model.sheet != null) 0f else 1f, MqMotion.fading(), label = "screen")
        if (there > 0f) {
            Box(Modifier.pokes(model, rests).graphicsLayer { alpha = there; compositingStrategy = CompositingStrategy.ModulateAlpha }) {
                Box(Modifier.matchParentSize().padding(out).solidGlass(MqShape.full, MqColor.glassOver))
                Row {
                    // A 36 circle to look at, 4 inside the capsule, and to a finger all of its half.
                    @Composable
                    fun Side(icon: Int, name: String, on: Boolean?, start: Dp, end: Dp, onClick: () -> Unit) = PlayerButton(
                        icon, name, onClick, Modifier.size(MqSize.ctlH + start + end, MqSize.touch), size = MqSize.ctlHSm, on = on, around = PaddingValues(start = start, end = end),
                    )
                    val last = if (onPip == null) out else 0.dp
                    Side(if (model.fit) R.drawable.ic_scale_fill else R.drawable.ic_scale_fit, if (model.fit) "Fill Screen" else "Fit to Screen", !model.fit, out, last) { model.toggleFit() }
                    if (onPip != null) Side(R.drawable.ic_pip, "Picture in Picture", null, 0.dp, out, onPip)
                }
            }
        }
    }
}

private val TopShade = Brush.verticalGradient(
    0f to Color.Black.copy(alpha = 0.52f),
    0.24f to Color.Black.copy(alpha = 0.42f),
    0.56f to Color.Black.copy(alpha = 0.22f),
    0.82f to Color.Black.copy(alpha = 0.07f),
    1f to Color.Transparent,
)

/** Coming up is quick and settles; going is quieter (src/overlay/overlay.css). */
private class Entrance(val alpha: State<Float>, val away: State<Float>, private val shown: Boolean) {
    val gone: Boolean get() = !shown && alpha.value == 0f
}

@Composable
private fun rememberEntrance(shown: Boolean, after: Int = 0, goes: Int = MqMotion.slow): Entrance {
    val alpha = animateFloatAsState(if (shown) 1f else 0f, if (shown) MqMotion.arriving(MqMotion.base, after) else MqMotion.fading(goes), label = "controls")
    val away = animateFloatAsState(if (shown) 0f else 1f, if (shown) MqMotion.arriving(delay = after) else MqMotion.leaving(goes), label = "place")
    return Entrance(alpha, away, shown)
}

@Composable
private fun Modifier.comes(e: Entrance, from: Dp): Modifier {
    val still = LocalReducedMotion.current
    return graphicsLayer {
        // Each thing fades by itself: a fading picture of them all would end where they do, and cut off their shadows.
        compositingStrategy = CompositingStrategy.ModulateAlpha
        alpha = e.alpha.value
        translationY = if (still) 0f else e.away.value * from.toPx()
    }
}

// ---- The picture

/**
 * How far up from the bottom the subtitles have to be, in px: over the controls while they show, and
 * then over what's offered (Skip, Up Next, this large) too, where that reaches in to where the lines
 * are; or over the [sheet], this high. With the controls gone there's room for them under it.
 */
@Composable
private fun subtitleLift(frame: Frame, dock: Boolean, prompt: IntSize?, sheet: Dp, unseen: Boolean, none: Boolean, more: Dp): State<Float> {
    val offered = with(LocalDensity.current) {
        if (dock && prompt != null && frame.width - frame.promptEnd - prompt.width.toDp() < frame.width * 0.78f) frame.promptBottom + prompt.height.toDp() else 0.dp
    }
    val reach = maxOf(if (sheet > 0.dp) frame.sheetBottom + sheet else if (dock) frame.barTop + more else 0.dp, offered)
    return clearBy(if (reach > 0.dp) reach + 12.dp else 0.dp, rides = sheet > 0.dp, unseen, none)
}

/**
 * So far in from the window's edge the lines are clear of what's there, in px. Back only once that has almost faded,
 * or they'd pass through it; at once when it's still there and only gets smaller ([rides] on the sheet's edge), and
 * in one step while they're [unseen], on their way beside it. With [none] there, the next one finds its place ready
 * and doesn't come up through the controls.
 */
@Composable
private fun clearBy(reach: Dp, rides: Boolean = false, unseen: Boolean = false, none: Boolean = false): State<Float> {
    val to = with(LocalDensity.current) { reach.toPx() }
    val last = remember { floatArrayOf(to) }
    val (further, after) = remember(to) { ((to > last[0]) to (if (to == 0f) MqMotion.base else if (to < last[0] && !rides) BACK_AFTER_MS else 0)).also { last[0] = to } }
    val how = when {
        none && further -> snap()
        unseen -> snap(MqMotion.press)
        LocalReducedMotion.current -> snap(after)
        else -> MqMotion.arriving<Float>(delay = after)
    }
    return animateFloatAsState(to, how, label = "clear")
}

/** How far into the fade of the sheet, or of an offer, the lines come back down to the bar. */
private const val BACK_AFTER_MS = MqMotion.base / 2

/**
 * ExoPlayer's picture, with the subtitles that aren't plain text over it: libass draws the styled
 * ones, and Media3 the ones that are pictures. The picture always fits the window; to fill it, its
 * surface grows, and the subtitles stay where they can be read.
 */
@OptIn(UnstableApi::class)
@Composable
private fun Picture(model: PlayerModel, zoom: Zoom, lift: State<Float>, up: State<Dp>, lines: State<Float>, hidden: Boolean) {
    AndroidView(
        factory = { context ->
            VideoView(context).apply {
                useController = false
                resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                // The last picture stays until the next video has one, under the black.
                setKeepContentOnPlayerReset(true)
                setShutterBackgroundColor(android.graphics.Color.TRANSPARENT)
                // The surface grows past its frame.
                clipChildren = false
                (subtitleView?.parent as? ViewGroup)?.clipChildren = false
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                (subtitleView?.parent as? View)?.addOnLayoutChangeListener { frame, l, t, r, b, _, _, _, _ ->
                    if (r > l && b > t) zoom.fill = max(width / (r - l).toFloat(), height / (b - t).toFloat()).coerceAtLeast(1f)
                    place(zoom, lift.value, up.value, frame)
                }
            }
        },
        update = { v ->
            val engine = model.engine
            if (v.player !== engine.player) v.player = engine.player
            v.shape = model.shape
            v.rate = model.screen.rate
            val subtitles = v.subtitleView
            if (subtitles != null) {
                // Another engine (picture modes can bring one) has another libass, so its view is swapped too.
                if (subtitles.tag !== engine.ass) {
                    for (i in subtitles.childCount - 1 downTo 0) if (subtitles.getChildAt(i) is AssSubtitleView) subtitles.removeViewAt(i)
                    subtitles.withAssSupport(engine.ass)
                    subtitles.tag = engine.ass
                }
                subtitles.setCues(model.cues.filter { it.bitmap != null })
                subtitles.alpha = lines.value
                // Drawn as words, libass's last lines would stay.
                for (i in 0..<subtitles.childCount) subtitles.getChildAt(i).let { if (it is AssSubtitleView) it.alpha = if (model.subtitleStyle.styledToo) 0f else 1f }
            }
            v.place(zoom, lift.value, up.value, subtitles?.parent as? View)
            v.keepScreenOn = !model.paused && model.error == null
            // On its way out it's covered in black, which a surface under the window would show through.
            v.videoSurfaceView?.visibility = if (hidden) View.INVISIBLE else View.VISIBLE
        },
        modifier = Modifier.fillMaxSize(),
    )
}

/** Media3's view, told the picture's shape by the model: with a picture mode on, the player doesn't know it. */
@OptIn(UnstableApi::class)
private class VideoView(context: Context) : PlayerView(context) {
    var shape = 0f
        set(to) {
            if (to == field) return
            field = to
            (subtitleView?.parent as? AspectRatioFrameLayout)?.setAspectRatio(to)
        }

    /** What it asks the screen for (ScreenRate.kt). */
    var rate = 0f
        set(to) {
            if (to == field) return
            field = to
            ask()
        }

    init {
        (videoSurfaceView as? SurfaceView)?.holder?.addCallback(object : SurfaceHolder.Callback {
            override fun surfaceCreated(holder: SurfaceHolder) {
                if (rate > 0) ask()
            }

            override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = Unit
            override fun surfaceDestroyed(holder: SurfaceHolder) = Unit
        })
    }

    private fun ask() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val surface = (videoSurfaceView as? SurfaceView)?.holder?.surface?.takeIf { it.isValid } ?: return
        surface.setFrameRate(rate, Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE, Surface.CHANGE_FRAME_RATE_ALWAYS)
    }

    // Called while the view is still being made, too.
    override fun onContentAspectRatioChanged(contentFrame: AspectRatioFrameLayout?, aspectRatio: Float) =
        super.onContentAspectRatioChanged(contentFrame, if (shape > 0) shape else aspectRatio)
}

/** Grows the picture as far as [zoom] says, moves it [up], and lifts the subtitles that are drawn on it clear of the controls. */
@OptIn(UnstableApi::class)
private fun PlayerView.place(zoom: Zoom, lift: Float, up: Dp, frame: View?) {
    val moved = up.value * resources.displayMetrics.density
    translationY = -moved
    (videoSurfaceView as? SurfaceView)?.let {
        it.scaleX = zoom.scale
        it.scaleY = zoom.scale
    }
    // Black under the picture already keeps them clear of some of it.
    val below = if (frame != null) height - frame.bottom else 0
    subtitleView?.translationY = -max(0f, lift - below - moved)
}
