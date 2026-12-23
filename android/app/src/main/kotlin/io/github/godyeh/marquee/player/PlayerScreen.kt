package io.github.godyeh.marquee.player

import android.content.Context
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityManager
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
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
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.zIndex
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.SegmentAction
import io.github.godyeh.marquee.ui.rememberHeld
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqMotion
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
fun PlayerScreen(model: PlayerModel, levels: Levels, inPip: Boolean, settled: Boolean, closing: Boolean, hidePicture: Boolean, onPip: (() -> Unit)?) {
    // Back closes the sheet, and then the video: its sound stops at once, whatever the screen does on its way out.
    BackHandler { if (model.sheet != null) model.openSheet(null) else model.stop() }

    val focus = remember { PlayerFocus(model) }
    BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black)) {
        val edges = safeEdges()
        val text = textScale()
        val frame = remember(maxWidth, maxHeight, edges, text) { Frame(maxWidth, maxHeight, edges, text) }
        val scrub = remember { mutableStateOf<Long?>(null) }
        val zoom = remember(model) { Zoom(model.fit) }
        LaunchedEffect(model.fit, zoom.held) {
            if (!zoom.held) animate(zoom.at, if (model.fit) 0f else 1f, animationSpec = MqMotion.moving()) { v, _ -> zoom.at = v }
        }

        // On its way to or from picture in picture the window is a stamp for a moment, whatever it's called by then.
        val bare = inPip || maxWidth < 200.dp || maxHeight < 160.dp
        val here = settled && !closing && !bare
        val busy = model.loading || model.buffering
        val scrubbing by remember { derivedStateOf { scrub.value != null } }
        val stay = model.paused || model.loading || scrubbing || model.sheet != null || touchExploring()
        val controls = here && (model.controlsVisible || stay)
        val dock = controls && model.error == null
        HidesControls(model, stay)

        val asking = model.prompt.takeIf { here && model.sheet == null && (it is SegmentAction.Button || it == SegmentAction.Next && model.next != null) }
        val promptSize = remember { mutableStateOf(IntSize.Zero) }
        val lift = subtitleLift(frame, dock, promptSize.value.takeIf { asking != null })

        // The timeline's preview is right where the lines are, and shows another moment: they step aside while it's dragged.
        val lines = animateFloatAsState(if (rememberHeld(scrubbing, 150)) 0f else 1f, MqMotion.fading(), label = "lines")

        Picture(model, zoom, lift, lines, hidden = hidePicture)
        // A phone held sideways: the sheet's share of the picture. The lines stay beside it, so a style
        // can be judged while it's chosen, and so do the notes.
        val beside = if (here && frame.short && model.sheet != null) frame.sheetWidth + 24.dp + edges.right else 0.dp
        // Far more black under the picture than a film's own bars (a window held upright): the lines stay
        // with the picture there, as the styled ones do, and don't go to the bottom of the window.
        val under = if (model.shape > 0) (maxHeight - maxWidth / model.shape) / 2 else 0.dp
        val low = with(LocalDensity.current) { if (under > maxHeight * TALL) under.toPx() else 0f }
        SubtitleLayer(model.cues, model.subtitleStyle, { low * (1 - zoom.at) }, { lift.value }, small = bare, Modifier.graphicsLayer { alpha = lines.value }, beside)
        OpeningArt(model.backdrop, model.card, visible = !model.pictured && !closing)
        if (bare) return@BoxWithConstraints

        // Over the controls while they fade away, so a tap then is one on the picture.
        Touch(model, frame, levels, scrub, zoom, controls, Modifier.zIndex(if (controls) 0f else 1f).focusRequester(focus.picture).focusable())
        Controls(model, frame, controls, dock, scrub, focus, onPip)
        focus.Follow(controls, asking != null, model.sheet != null, model.error != null)

        Box(Modifier.fillMaxSize().zIndex(2f).onFocusChanged { focus.onOthers = it.hasFocus }) {
            Waiting(busy && here && model.error == null, if (model.reconnecting) "Reconnecting…" else null)
            Prompt(model, asking, frame) { promptSize.value = it }
            model.stats?.let { if (here) Statistics(it, Modifier.offset(22.dp + edges.left, 124.dp + edges.top)) }
            if (here) PlayerSheet(model, frame)
            Notes(model, frame, beside)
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
 * picture once those have gone.
 */
@Stable
internal class PlayerFocus(private val model: PlayerModel) {
    val picture = FocusRequester()
    val play = FocusRequester()
    var onControls by mutableStateOf(false)
    var onOthers by mutableStateOf(false)

    @Composable
    fun Follow(vararg shown: Boolean) {
        SideEffect { model.controlsFocused = onControls || onOthers }
        LaunchedEffect(*shown.toTypedArray(), onControls, onOthers) {
            // What had it may only have moved it on.
            withFrameNanos { }
            if (!onControls && !onOthers) runCatching { picture.requestFocus() }
        }
        LaunchedEffect(model.focusTick) {
            if (model.focusTick == 0) return@LaunchedEffect
            // The controls may only just be coming.
            withFrameNanos { }
            runCatching { play.requestFocus() }
        }
    }
}

/** The controls leave 2.8 s after the last touch while the video plays; longer for someone who has asked the phone for more time. */
@Composable
private fun HidesControls(model: PlayerModel, stay: Boolean) {
    val wait = LocalAccessibilityManager.current?.calculateRecommendedTimeoutMillis(MqMotion.controlsHideMs, containsIcons = true, containsText = true, containsControls = true) ?: MqMotion.controlsHideMs
    LaunchedEffect(model.inputTick, stay, model.controlsVisible, wait) {
        if (!model.controlsVisible || stay) return@LaunchedEffect
        delay(wait)
        model.hideControls()
    }
}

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

/** Any touch on the controls keeps them there a while longer. */
internal fun Modifier.pokes(model: PlayerModel): Modifier = pointerInput(model) {
    awaitPointerEventScope {
        while (true) {
            awaitPointerEvent(PointerEventPass.Initial)
            model.poke()
        }
    }
}

// ---- The controls

@Composable
private fun Controls(model: PlayerModel, frame: Frame, shown: Boolean, dock: Boolean, scrub: MutableState<Long?>, focus: PlayerFocus, onPip: (() -> Unit)?) {
    val top = rememberEntrance(shown)
    val low = rememberEntrance(dock)
    if (top.gone && low.gone) return
    Box(Modifier.fillMaxSize().zIndex(0.5f).onFocusChanged { focus.onControls = it.hasFocus }) {
        if (!top.gone) {
            // A soft shade, so what's on it reads over bright scenes.
            Box(Modifier.fillMaxWidth().height(150.dp).graphicsLayer { alpha = top.alpha.value }.background(TopShade))
            Box(Modifier.comes(top, (-8).dp).pokes(model).padding(start = 18.dp + frame.edges.left, top = 14.dp + frame.edges.top)) {
                GlassButton("Close", { model.stop() }, icon = R.drawable.ic_dismiss)
            }
            Column(Modifier.comes(top, (-8).dp).padding(start = 22.dp + frame.edges.left, top = 72.dp + frame.edges.top).widthIn(max = frame.width * 0.55f)) {
                Text(model.title, color = Over.text, fontSize = TITLE, fontWeight = FontWeight.SemiBold, style = OnVideo, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                if (model.line.isNotEmpty()) Text(model.line, color = Over.text2, fontSize = MqType.Overlay.sm, style = OnVideo, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
            }
        }
        if (!low.gone) {
            Dock(
                model, frame, dock, scrub, focus.play, onPip,
                Modifier.align(Alignment.BottomCenter).padding(bottom = frame.dockBottom).comes(low, 12.dp).pokes(model),
            )
        }
    }
}

private val TITLE = MqType.xl

private val TopShade = Brush.verticalGradient(
    0f to Color.Black.copy(alpha = 0.5f),
    0.55f to Color.Black.copy(alpha = 0.22f),
    1f to Color.Transparent,
)

/** Coming up is quick and settles; going is quieter (src/overlay/overlay.css). */
private class Entrance(val alpha: State<Float>, val away: State<Float>, private val shown: Boolean) {
    val gone: Boolean get() = !shown && alpha.value == 0f
}

@Composable
private fun rememberEntrance(shown: Boolean): Entrance {
    val alpha = animateFloatAsState(if (shown) 1f else 0f, if (shown) MqMotion.arriving(MqMotion.base) else MqMotion.fading(MqMotion.slow), label = "controls")
    val away = animateFloatAsState(if (shown) 0f else 1f, if (shown) MqMotion.arriving() else MqMotion.leaving(MqMotion.slow), label = "place")
    return Entrance(alpha, away, shown)
}

@Composable
private fun Modifier.comes(e: Entrance, from: Dp): Modifier {
    val still = LocalReducedMotion.current
    return graphicsLayer {
        alpha = e.alpha.value
        translationY = if (still) 0f else e.away.value * from.toPx()
    }
}

// ---- The picture

/**
 * How far up from the bottom the subtitles have to be, in px: over the controls while they show, and
 * then over what's offered (Skip, Up Next, this large) too, where that reaches in to where the lines
 * are. With the controls gone there's room for them under it.
 */
@Composable
private fun subtitleLift(frame: Frame, dock: Boolean, prompt: IntSize?): State<Float> {
    val density = LocalDensity.current
    val to = with(density) {
        val offered = if (dock && prompt != null && frame.width - frame.promptEnd - prompt.width.toDp() < frame.width * 0.78f) frame.promptBottom + prompt.height.toDp() else 0.dp
        val reach = maxOf(if (dock) frame.dockTop else 0.dp, offered)
        if (reach > 0.dp) (reach + 12.dp).toPx() else 0f
    }
    // Down again only once what was there has almost faded, or they'd fall through it.
    val after = if (to == 0f) MqMotion.base else 0
    return animateFloatAsState(to, if (LocalReducedMotion.current) snap(after) else MqMotion.arriving(delay = after), label = "lift")
}

/**
 * ExoPlayer's picture, with the subtitles that aren't plain text over it: libass draws the styled
 * ones, and Media3 the ones that are pictures. The picture always fits the window; to fill it, its
 * surface grows, and the subtitles stay where they can be read.
 */
@OptIn(UnstableApi::class)
@Composable
private fun Picture(model: PlayerModel, zoom: Zoom, lift: State<Float>, lines: State<Float>, hidden: Boolean) {
    AndroidView(
        factory = { context ->
            VideoView(context).apply {
                useController = false
                resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                // The last picture stays until the next video has one, under its artwork.
                setKeepContentOnPlayerReset(true)
                setShutterBackgroundColor(android.graphics.Color.TRANSPARENT)
                // The surface grows past its frame.
                clipChildren = false
                (subtitleView?.parent as? ViewGroup)?.clipChildren = false
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                (subtitleView?.parent as? View)?.addOnLayoutChangeListener { frame, l, t, r, b, _, _, _, _ ->
                    if (r > l && b > t) zoom.fill = max(width / (r - l).toFloat(), height / (b - t).toFloat()).coerceAtLeast(1f)
                    place(zoom, lift.value, frame)
                }
            }
        },
        update = { v ->
            val engine = model.engine
            if (v.player !== engine.player) v.player = engine.player
            v.shape = model.shape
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
            }
            v.place(zoom, lift.value, subtitles?.parent as? View)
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

    // Called while the view is still being made, too.
    override fun onContentAspectRatioChanged(contentFrame: AspectRatioFrameLayout?, aspectRatio: Float) =
        super.onContentAspectRatioChanged(contentFrame, if (shape > 0) shape else aspectRatio)
}

/** Grows the picture as far as [zoom] says, and lifts the subtitles that are drawn on it clear of the controls. */
@OptIn(UnstableApi::class)
private fun PlayerView.place(zoom: Zoom, lift: Float, frame: View?) {
    (videoSurfaceView as? SurfaceView)?.let {
        it.scaleX = zoom.scale
        it.scaleY = zoom.scale
    }
    // Black under the picture already keeps them clear of some of it.
    val below = if (frame != null) height - frame.bottom else 0
    subtitleView?.translationY = -max(0f, lift - below)
}
