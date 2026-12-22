package io.github.godyeh.marquee.player

import android.view.View
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import io.github.peerless2012.ass.media.kt.withAssSupport
import io.github.peerless2012.ass.media.widget.AssSubtitleView
import coil3.compose.AsyncImage
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.PictureMode
import io.github.godyeh.marquee.core.SegmentAction
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatClock
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import kotlinx.coroutines.delay
import kotlin.math.abs
import kotlin.math.roundToInt

private enum class Sheet { Audio, Subtitles }

@OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    model: PlayerModel,
    inPip: Boolean,
    onClose: () -> Unit,
    onFinished: () -> Unit,
    onPip: () -> Unit,
    volume: () -> Float,
    setVolume: (Float) -> Unit,
    brightness: () -> Float,
    setBrightness: (Float) -> Unit,
    /** Closing, and already covered in black: the video's surface goes too, so it can't show through the fade. */
    hideVideo: Boolean = false,
) {
    val reduced = LocalReducedMotion.current
    var sheet by remember { mutableStateOf<Sheet?>(null) }
    var scrubMs by remember { mutableStateOf<Long?>(null) }
    // Where the dock is, so subtitles and Skip Intro clear it.
    var dock by remember { mutableStateOf(DockSpot()) }
    val controlsShown = (model.controlsVisible || !model.playing) && sheet == null
    // Subtitles lift above the dock while it shows and drop back when it hides, like the desktop players.
    val subLift by animateFloatAsState(
        if (controlsShown && !inPip) dock.reach else 0f,
        tween(if (reduced) 0 else MqMotion.fast, easing = MqMotion.easeOut),
        label = "subLift",
    )

    LaunchedEffect(model.finished) { if (model.finished) onFinished() }

    // Hide the controls 2.8 s after the last input while playing; keep them while paused (§8).
    LaunchedEffect(model.inputTick, model.playing, model.controlsVisible, sheet, scrubMs) {
        if (model.controlsVisible && model.playing && sheet == null && scrubMs == null) {
            delay(MqMotion.controlsHideMs)
            model.hideControls()
        }
    }
    LaunchedEffect(model.feedback?.id) {
        val f = model.feedback ?: return@LaunchedEffect
        delay(1_200)
        model.clearFeedback(f.id)
    }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    useController = false
                    player = model.player
                    setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                    subtitleView?.setUserDefaultStyle()
                    subtitleView?.setUserDefaultTextSize()
                }
            },
            update = { v ->
                if (v.player !== model.player) v.player = model.player
                // libass draws ASS subtitles in its own view inside the subtitle layer; a new player
                // (picture modes can bring one) brings a new libass, so its view is swapped too.
                val ass = model.ass
                val subs = v.subtitleView
                if (subs != null && subs.tag !== ass) {
                    for (i in subs.childCount - 1 downTo 0) if (subs.getChildAt(i) is AssSubtitleView) subs.removeViewAt(i)
                    ass?.let { subs.withAssSupport(it) }
                    subs.tag = ass
                }
                // Lifting the whole layer also lifts a sign at the very top while the controls show, where
                // the title covers it anyway; libass here has no way to lift only the bottom lines.
                subs?.translationY = -subLift
                v.resizeMode = if (model.fit) AspectRatioFrameLayout.RESIZE_MODE_FIT else AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                v.keepScreenOn = model.playing
                v.videoSurfaceView?.visibility = if (hideVideo) View.INVISIBLE else View.VISIBLE
            },
            modifier = Modifier.fillMaxSize(),
        )

        if (!inPip) {
            Gestures(model, volume, setVolume, brightness, setBrightness, onScrub = { scrubMs = it })
        }

        if (model.loading || model.buffering) {
            CircularProgressIndicator(
                Modifier.align(Alignment.Center).size(48.dp).semantics { contentDescription = "Loading" },
                color = MqColor.text,
                strokeWidth = 3.dp,
            )
        }

        if (inPip) return@Box

        model.error?.let { e -> PlayerError(e, onRetry = { model.retry() }, onClose = onClose) }

        // Feedback pill, top centre.
        model.feedback?.let { f ->
            Text(
                f.text,
                color = MqColor.text,
                fontSize = MqType.Overlay.lg,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .windowInsetsPadding(WindowInsets.safeDrawing)
                    .padding(top = MqSpace.sp8)
                    .clip(MqShape.full)
                    .background(MqColor.scrim)
                    .padding(horizontal = MqSpace.sp5, vertical = MqSpace.sp2)
                    .semantics { liveRegion = LiveRegionMode.Polite },
            )
        }

        scrubMs?.let { ms -> ScrubPreview(model, ms, Modifier.align(Alignment.Center)) }

        // The sheet covers the control bar, and through its glass the two would overlap: the controls
        // step aside while it's open and come back when it closes.
        AnimatedVisibility(
            visible = controlsShown,
            enter = fadeIn(tween(if (reduced) 0 else MqMotion.fast, easing = MqMotion.easeOut)),
            exit = fadeOut(tween(if (reduced) 0 else MqMotion.fast, easing = MqMotion.easeOut)),
            modifier = Modifier.fillMaxSize(),
        ) {
            Controls(model, onClose, onPip, onSheet = { sheet = it; model.poke() }, onScrub = { scrubMs = it }, onDock = { dock = it })
        }

        PromptButton(model, dock.takeIf { controlsShown }, modifier = Modifier.align(Alignment.BottomEnd))

        sheet?.let { s -> TrackSheet(model, s) { sheet = null } }
    }
}

@Composable
private fun Gestures(
    model: PlayerModel,
    volume: () -> Float,
    setVolume: (Float) -> Unit,
    brightness: () -> Float,
    setBrightness: (Float) -> Unit,
    onScrub: (Long?) -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val widthPx = constraints.maxWidth.toFloat().coerceAtLeast(1f)
        val heightPx = constraints.maxHeight.toFloat().coerceAtLeast(1f)
        Box(
            Modifier
                .fillMaxSize()
                .pointerInput(Unit) {
                    detectTapGestures(
                        onTap = { model.toggleControls() },
                        onDoubleTap = { o -> model.seekBy(if (o.x < widthPx / 2) -10 else 10) },
                    )
                }
                .pointerInput(Unit) {
                    var mode = 0 // 1 scrub, 2 volume, 3 brightness
                    var startMs = 0L
                    var target = 0L
                    var level = 0f
                    var dx = 0f
                    var dy = 0f
                    var startX = 0f
                    detectDragGestures(
                        onDragStart = { o ->
                            mode = 0; dx = 0f; dy = 0f; startX = o.x
                            startMs = model.positionMs
                        },
                        onDragEnd = {
                            if (mode == 1) {
                                model.seekTo(target)
                                onScrub(null)
                            }
                            mode = 0
                        },
                        onDragCancel = {
                            if (mode == 1) onScrub(null)
                            mode = 0
                        },
                        onDrag = { change, amount ->
                            change.consume()
                            dx += amount.x
                            dy += amount.y
                            if (mode == 0) {
                                mode = when {
                                    abs(dx) > abs(dy) -> 1
                                    startX > widthPx / 2 -> 2
                                    else -> 3
                                }
                                level = when (mode) {
                                    2 -> volume()
                                    3 -> brightness()
                                    else -> 0f
                                }
                            }
                            when (mode) {
                                1 -> {
                                    // A full swipe across the screen covers up to 10 minutes.
                                    val span = model.durationMs.coerceAtMost(600_000L).coerceAtLeast(60_000L)
                                    target = (startMs + (dx / widthPx * span).toLong()).coerceIn(0, model.durationMs.coerceAtLeast(0))
                                    onScrub(target)
                                }
                                2 -> {
                                    level = (level - amount.y / heightPx).coerceIn(0f, 1f)
                                    setVolume(level)
                                    model.say("Volume ${(level * 100).roundToInt()}%")
                                }
                                3 -> {
                                    level = (level - amount.y / heightPx).coerceIn(0.01f, 1f)
                                    setBrightness(level)
                                    model.say("Brightness ${(level * 100).roundToInt()}%")
                                }
                            }
                        },
                    )
                },
        )
    }
}

@Composable
private fun Controls(
    model: PlayerModel,
    onClose: () -> Unit,
    onPip: () -> Unit,
    onSheet: (Sheet) -> Unit,
    onScrub: (Long?) -> Unit,
    onDock: (DockSpot) -> Unit,
) {
    val (title, sub) = model.titles
    val gap = with(LocalDensity.current) { MqSpace.sp2.toPx() }
    Box(Modifier.fillMaxSize()) {
        // Top: Close and the title, on a soft shade so they read over bright scenes (as on desktop).
        Box(
            Modifier.fillMaxWidth().align(Alignment.TopCenter)
                .background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.55f), Color.Transparent))),
        ) {
            Row(
                Modifier.windowInsetsPadding(WindowInsets.safeDrawing).padding(MqSpace.sp4).fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
            ) {
                MqButton("Close", onClose, small = true, icon = R.drawable.ic_dismiss)
                if (!model.loading && title.isNotEmpty()) {
                    Column(Modifier.weight(1f)) {
                        Text(title, color = MqColor.text, fontSize = MqType.Overlay.lg, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (sub.isNotEmpty()) Text(sub, color = MqColor.text3, fontSize = MqType.Overlay.sm, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }

        Dock(
            model, onPip, onSheet, onScrub,
            Modifier
                .align(Alignment.BottomCenter)
                .windowInsetsPadding(WindowInsets.safeDrawing)
                .padding(MqSpace.sp4)
                .onGloballyPositioned { c ->
                    val root = c.findRootCoordinates().size
                    val at = c.positionInRoot()
                    onDock(DockSpot(reach = root.height - at.y + gap, endInset = root.width - at.x - c.size.width))
                },
        )
    }
}

/** The dock's place on screen, in px: how far up it reaches (plus a gap) and how far its end is from the screen's edge. */
private data class DockSpot(val reach: Float = 0f, val endInset: Float = 0f)

/**
 * The control bar (§8), the same as the desktop players' dock: a glass panel with the buttons
 * (mute · chapter, −10, play, +10, next · audio and picture, subtitles, fit/fill, PiP) over a thin
 * white timeline. Where the screen is too narrow for three groups, the buttons share one row.
 */
@Composable
private fun Dock(model: PlayerModel, onPip: () -> Unit, onSheet: (Sheet) -> Unit, onScrub: (Long?) -> Unit, modifier: Modifier) {
    val hasChapters = model.item?.chapters.orEmpty().isNotEmpty()
    val white = MqColor.text
    BoxWithConstraints(modifier.widthIn(max = 720.dp).fillMaxWidth()) {
        val roomy = maxWidth >= 600.dp
        Column(
            Modifier
                .fillMaxWidth()
                .clip(MqShape.panel)
                .background(MqColor.glassTint)
                .background(MqColor.glassSheen)
                .border(0.5.dp, MqColor.hair, MqShape.panel)
                // A tap on the glass between buttons keeps the controls up instead of hiding them.
                .pointerInput(Unit) { detectTapGestures { model.poke() } }
                .padding(start = MqSpace.sp3, end = MqSpace.sp3, top = MqSpace.sp1, bottom = MqSpace.sp3),
        ) {
            val mute: @Composable () -> Unit = {
                MqIconButton(if (model.muted) R.drawable.ic_speaker_mute else R.drawable.ic_speaker_2, "Mute", { model.toggleMute(); model.poke() }, on = model.muted, onColor = white, restTint = white)
            }
            val transport: @Composable () -> Unit = {
                MqIconButton(R.drawable.ic_previous, if (hasChapters) "Previous chapter" else "Restart", { model.chapter(false); model.poke() }, restTint = white)
                MqIconButton(R.drawable.ic_back_10, "Back 10 s", { model.seekBy(-10); model.poke() }, restTint = white, iconSize = 22.dp)
                MqIconButton(
                    if (model.playing) R.drawable.ic_pause else R.drawable.ic_play,
                    if (model.playing) "Pause" else "Play",
                    { model.togglePlay(); model.poke() },
                    round = true, size = 52.dp, iconSize = 26.dp,
                )
                MqIconButton(R.drawable.ic_forward_10, "Forward 10 s", { model.seekBy(10); model.poke() }, restTint = white, iconSize = 22.dp)
                MqIconButton(R.drawable.ic_next, if (model.next != null) "Next episode" else "Next chapter", {
                    if (model.next != null) model.playNext() else model.chapter(true)
                    model.poke()
                }, restTint = white)
            }
            val tools: @Composable () -> Unit = {
                MqIconButton(R.drawable.ic_player_settings, "Audio and picture", { onSheet(Sheet.Audio) }, restTint = white)
                MqIconButton(R.drawable.ic_subtitles, "Subtitles", { onSheet(Sheet.Subtitles) }, on = model.subtitleIndex >= 0, onColor = white, restTint = white)
                MqIconButton(if (model.fit) R.drawable.ic_scale_fill else R.drawable.ic_scale_fit, if (model.fit) "Fill screen" else "Fit to screen", { model.toggleFit(); model.poke() }, restTint = white)
                MqIconButton(R.drawable.ic_pip, "Picture in picture", onPip, restTint = white)
            }
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                if (roomy) {
                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) { mute() }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1)) { transport() }
                    Row(Modifier.weight(1f), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) { tools() }
                } else {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        mute(); transport(); tools()
                    }
                }
            }
            Timeline(model, onScrub, Modifier.padding(horizontal = MqSpace.sp2))
        }
    }
}

/**
 * Timeline (§8), drawn like the desktop's: a thin track that thickens while you drag, the loaded
 * part, chapter marks, a white played part and a round knob. Tap or drag anywhere on it to seek;
 * the scrub preview shows while dragging.
 */
@Composable
private fun Timeline(model: PlayerModel, onScrub: (Long?) -> Unit, modifier: Modifier = Modifier) {
    var dragAt by remember { mutableStateOf<Float?>(null) }
    val dur = model.durationMs.coerceAtLeast(1)
    val shown = dragAt ?: (model.positionMs.toFloat() / dur).coerceIn(0f, 1f)
    val loaded = (model.bufferedMs.toFloat() / dur).coerceIn(0f, 1f)
    val posMs = (shown * dur).toLong()
    val marks = model.item?.chapters.orEmpty().map { it.startPositionTicks / 10_000f / dur }.filter { it in 0.005f..0.995f }
    val trackH by animateDpAsState(if (dragAt != null) 6.dp else 4.dp, tween(150, easing = MqMotion.easeOut), label = "track")
    val knob by animateFloatAsState(if (dragAt != null) 1.2f else 1f, tween(120, easing = MqMotion.easeOut), label = "knob")
    val timeStyle = Modifier.widthIn(min = 44.dp)
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
        Text(formatClock(posMs / 1000), color = MqColor.text.copy(alpha = 0.72f), fontSize = MqType.Overlay.xs, fontWeight = FontWeight.SemiBold, modifier = timeStyle)
        Box(
            Modifier
                .weight(1f)
                .height(32.dp)
                .pointerInput(dur) {
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        fun at(x: Float) = (x / size.width).coerceIn(0f, 1f)
                        var v = at(down.position.x)
                        down.consume()
                        dragAt = v
                        onScrub((v * dur).toLong())
                        model.poke()
                        drag(down.id) { ch ->
                            v = at(ch.position.x)
                            ch.consume()
                            dragAt = v
                            onScrub((v * dur).toLong())
                            model.poke()
                        }
                        model.seekTo((v * dur).toLong())
                        dragAt = null
                        onScrub(null)
                    }
                }
                .semantics {
                    contentDescription = "Timeline"
                    stateDescription = "${formatClock(posMs / 1000)} of ${formatClock(dur / 1000)}"
                    progressBarRangeInfo = ProgressBarRangeInfo(shown, 0f..1f)
                    setProgress { t -> model.seekTo((t.coerceIn(0f, 1f) * dur).toLong()); true }
                }
                .drawBehind {
                    val h = trackH.toPx()
                    val top = size.height / 2 - h / 2
                    val r = CornerRadius(h / 2)
                    drawRoundRect(Color.White.copy(alpha = 0.26f), Offset(0f, top), Size(size.width, h), r)
                    if (loaded > shown) drawRoundRect(Color.White.copy(alpha = 0.18f), Offset(0f, top), Size(size.width * loaded, h), r)
                    drawRoundRect(Color.White, Offset(0f, top), Size(size.width * shown, h), r)
                    val tick = 2.dp.toPx()
                    marks.forEach { m -> drawRect(Color.Black.copy(alpha = 0.45f), Offset(size.width * m - tick / 2, top), Size(tick, h)) }
                    val c = Offset(size.width * shown, size.height / 2)
                    val rad = 6.dp.toPx() * knob
                    drawCircle(Color.Black.copy(alpha = 0.3f), rad + 1.dp.toPx(), c + Offset(0f, 1.dp.toPx()))
                    drawCircle(Color.White, rad, c)
                },
        )
        Text(
            "−" + formatClock((dur - posMs).coerceAtLeast(0) / 1000),
            color = MqColor.text.copy(alpha = 0.72f),
            fontSize = MqType.Overlay.xs,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.End,
            modifier = timeStyle,
        )
    }
}

/** Scrub thumbnail from Jellyfin's trickplay sheets, with the time under it. */
@Composable
private fun ScrubPreview(model: PlayerModel, ms: Long, modifier: Modifier) {
    val it = model.item
    val t = model.thumbs
    val density = LocalDensity.current
    Column(modifier.clip(MqShape.sm).background(MqColor.scrim).padding(MqSpace.sp2), horizontalAlignment = Alignment.CenterHorizontally) {
        if (it != null && t != null && t.info.width > 0 && t.info.height > 0) {
            val (sheet, col, row) = t.tileAt(ms / 1000.0)
            val w = 200.dp
            val h = w * t.info.height / t.info.width
            val scale = with(density) { w.toPx() } / t.info.width
            Box(Modifier.size(w, h).clip(MqShape.scrubThumb).clipToBounds()) {
                AsyncImage(
                    model.trickplayUrl(sheet),
                    null,
                    contentScale = ContentScale.FillBounds,
                    modifier = Modifier
                        .wrapContentSize(Alignment.TopStart, unbounded = true)
                        .requiredSize(w * t.info.tileWidth, h * t.info.tileHeight)
                        .offset { IntOffset((-col * t.info.width * scale).roundToInt(), (-row * t.info.height * scale).roundToInt()) },
                )
            }
            Spacer(Modifier.height(MqSpace.sp1))
        }
        Text(formatClock(ms / 1000), color = MqColor.text, fontSize = MqType.Overlay.md, fontWeight = FontWeight.SemiBold)
    }
}

/** Skip Intro and Up Next (§8). Sits above the dock while the controls show. */
@Composable
private fun PromptButton(model: PlayerModel, dock: DockSpot?, modifier: Modifier) {
    val prompt = model.prompt
    if (prompt == SegmentAction.None) return
    val density = LocalDensity.current
    // Over the dock's right end while the controls show, in the corner when they're hidden.
    val placed = if (dock != null && dock.reach > 0f) {
        with(density) { modifier.padding(end = dock.endInset.toDp(), bottom = dock.reach.toDp()) }
    } else {
        modifier.windowInsetsPadding(WindowInsets.safeDrawing).padding(end = MqSpace.sp6, bottom = MqSpace.sp6)
    }
    Box(placed) {
        when (prompt) {
            is SegmentAction.Button -> MqButton(prompt.seg.type.skip, { model.skipIntro() })
            SegmentAction.Next, is SegmentAction.AutoNext -> {
                val n = model.next ?: return@Box
                Pressable(onClick = { model.playNext() }, label = "Up Next: ${n.name}", shape = MqShape.md) {
                    Row(
                        Modifier.widthIn(max = 360.dp).clip(MqShape.md).background(MqColor.fill2).border(1.dp, MqColor.line, MqShape.md).padding(MqSpace.sp3),
                        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column {
                            Text("Up Next", color = MqColor.muted, fontSize = MqType.Overlay.cap, fontWeight = FontWeight.SemiBold)
                            Text(n.name, color = MqColor.text, fontSize = MqType.Overlay.md, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(episodeLabel(n), color = MqColor.text3, fontSize = MqType.Overlay.xs)
                        }
                    }
                }
            }
            else -> Unit
        }
    }
}

@kotlin.OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TrackSheet(model: PlayerModel, sheet: Sheet, onDismiss: () -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    // The same glass as the desktop players' panels where nothing can blur behind them: their tint,
    // a light sheen from the top and a hairline edge (src/overlay/overlay.css, .g).
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = state,
        containerColor = MqColor.glassTint,
        shape = MqShape.panelTop,
        dragHandle = null,
        // The glass runs down behind the navigation bar; only the rows keep clear of it.
        contentWindowInsets = { WindowInsets(0) },
    ) {
        Column(
            Modifier.fillMaxWidth()
                .background(MqColor.glassSheen)
                .border(0.5.dp, MqColor.hair, MqShape.panelTop)
                .windowInsetsPadding(BottomSheetDefaults.modalWindowInsets),
        ) {
            BottomSheetDefaults.DragHandle(Modifier.align(Alignment.CenterHorizontally))
            val rows: List<Pair<Int, String>> = when (sheet) {
                Sheet.Audio -> model.audioList.map { it.index to it.label }
                Sheet.Subtitles -> listOf(-1 to "Off") + model.subtitleList.map { s ->
                    s.index to (s.label + if (s.isExternal == true && !s.label.contains("external", ignoreCase = true)) " (external)" else "")
                }
            }
            val selected = if (sheet == Sheet.Audio) model.audioIndex else model.subtitleIndex
            Text(
                if (sheet == Sheet.Audio) "Audio" else "Subtitles",
                style = MaterialTheme.typography.titleMedium,
                color = MqColor.text,
                modifier = Modifier.padding(horizontal = MqSpace.sp6, vertical = MqSpace.sp2),
            )
            if (rows.isEmpty()) {
                Text("This video has no other tracks.", color = MqColor.muted, modifier = Modifier.padding(MqSpace.sp6))
            }
            LazyColumn(Modifier.padding(bottom = MqSpace.sp6)) {
                items(rows, key = { it.first }) { (index, label) ->
                    SheetRow(label, selected = index == selected) {
                        if (sheet == Sheet.Audio) model.setAudio(index) else model.setSubtitle(index)
                        onDismiss()
                    }
                }
                // The gear's sheet also holds the picture mode, the same three as the desktop players.
                if (sheet == Sheet.Audio) {
                    item(key = "picture") {
                        Text(
                            "Picture",
                            style = MaterialTheme.typography.titleMedium,
                            color = MqColor.text,
                            modifier = Modifier.padding(start = MqSpace.sp6, end = MqSpace.sp6, top = MqSpace.sp4, bottom = MqSpace.sp2),
                        )
                        if (model.pictureModeBlocked) {
                            Text("HDR video is shown as it is.", color = MqColor.muted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = MqSpace.sp6))
                        }
                    }
                    items(PictureMode.entries, key = { "picture-${it.name}" }) { mode ->
                        SheetRow(mode.label, selected = mode == model.pictureMode) {
                            model.choosePictureMode(mode)
                            onDismiss()
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SheetRow(label: String, selected: Boolean, onClick: () -> Unit) {
    Pressable(
        onClick = onClick,
        label = null,
        shape = MqShape.xs,
        modifier = Modifier.fillMaxWidth().semantics { stateDescription = if (selected) "Selected" else "" },
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = MqSpace.sp6, vertical = MqSpace.sp2),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
        ) {
            Box(Modifier.width(20.dp)) {
                if (selected) Icon(painterResource(R.drawable.ic_checkmark), null, tint = MqColor.accent, modifier = Modifier.size(20.dp))
            }
            Text(label, color = MqColor.text, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun PlayerError(message: String, onRetry: () -> Unit, onClose: () -> Unit) {
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.7f)), contentAlignment = Alignment.Center) {
        Column(
            Modifier.widthIn(max = 420.dp).padding(MqSpace.sp6).semantics { liveRegion = LiveRegionMode.Assertive },
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        ) {
            Text("Couldn't play this title.", color = MqColor.danger, style = MaterialTheme.typography.titleMedium)
            Text(message, color = MqColor.text3, style = MaterialTheme.typography.bodyMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                MqButton("Try Again", onRetry, kind = ButtonKind.Primary, small = true)
                MqButton("Close", onClose, small = true)
            }
        }
    }
}
