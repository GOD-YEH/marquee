package io.github.godyeh.marquee.player

import android.graphics.Bitmap
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import coil3.SingletonImageLoader
import coil3.compose.LocalPlatformContext
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import coil3.request.bitmapConfig
import coil3.size.Size as CoilSize
import coil3.toBitmap
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Thumbs
import io.github.godyeh.marquee.core.chapterAt
import io.github.godyeh.marquee.core.formatClock
import io.github.godyeh.marquee.ui.Acting
import io.github.godyeh.marquee.ui.Floats
import io.github.godyeh.marquee.ui.acts
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.components.NameTip
import io.github.godyeh.marquee.ui.components.focusRing
import io.github.godyeh.marquee.ui.components.pressScale
import io.github.godyeh.marquee.ui.components.rememberTipPlace
import io.github.godyeh.marquee.ui.rememberActing
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.solidGlass
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqRadius
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqType
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The player's own whites (src/overlay/overlay.css): over a picture nobody can know they're see-through, not the pages' greys. */
internal object Over {
    val text = Color.White
    val text2 = Color.White.copy(alpha = 0.82f)
    val muted = Color.White.copy(alpha = 0.66f)
    val track = Color.White.copy(alpha = 0.26f)

    /** Notes and statistics: small words, so nearly solid. */
    val note = Color(0xE61E1F25)
    val knobShadow = Color.Black.copy(alpha = 0.3f)
}

/** Digits of one width, so a running time doesn't jiggle. */
internal val Digits: TextStyle
    @Composable @ReadOnlyComposable get() = LocalTextStyle.current.merge(fontFeatureSettings = "tnum")

/**
 * The control bar (§8), the same one as on a touch screen in a browser: the sheet's two buttons at its ends,
 * the play keys between them, and the timeline right under.
 */
@Composable
internal fun Dock(model: PlayerModel, frame: Frame, visible: Boolean, scrub: MutableState<Long?>, peek: MutableState<Long?>, focus: PlayerFocus, modifier: Modifier = Modifier) {
    val subtitles = model.sheet?.tab == SheetTab.Subtitles
    val gear = model.sheet != null && !subtitles
    // Each button takes a finger halfway to the next one; the outer ones, and all of them upwards, as far as the bar's edge.
    val side = frame.barSide - frame.gap / 2
    // A tap on the glass between the buttons isn't one on the picture.
    Box(modifier.size(frame.barWidth, Frame.BAR).pointerInput(Unit) { detectTapGestures { } }) {
        // The glass is a pane behind them: around them it would cut off the timeline's preview over the bar.
        Spacer(Modifier.matchParentSize().solidGlass(MqShape.sheet, MqColor.glassOver))
        Row(Modifier.fillMaxWidth().height(Frame.BAR_PAD + Frame.BAR_ROW)) {
            // It turns with its sheet.
            val turned by animateFloatAsState(if (gear && !LocalReducedMotion.current) 90f else 0f, MqMotion.spring(), label = "gear")
            Key(frame, R.drawable.ic_gear, "Audio & Video", on = gear, start = side, moves = Modifier.graphicsLayer { rotationZ = turned }, modifier = Modifier.focusRequester(focus.gear)) { model.openSheet(if (gear) null else model.gearTab) }
            Spacer(Modifier.weight(1f))
            PlayKeys(model, frame, focus.play)
            Spacer(Modifier.weight(1f))
            Key(frame, R.drawable.ic_subtitles, "Subtitles", on = subtitles, end = side, modifier = Modifier.focusRequester(focus.words)) { model.openSheet(if (subtitles) null else SheetTab.Subtitles) }
        }
        Timeline(model, visible, scrub, peek, focus, Modifier.align(Alignment.BottomCenter).padding(horizontal = Frame.LINE_SIDE).height(Frame.LINE))
    }
}

/** Each acts out what it does (§2.6): the arrows turn, the outer two lean the way they go, and one sign gives way to the other. */
@Composable
private fun PlayKeys(model: PlayerModel, frame: Frame, playFocus: FocusRequester) {
    val chapters = model.chapters.size > 1
    val before = rememberActing()
    val after = rememberActing()
    fun leans(of: Acting, way: Dp) = Modifier.acts(of, shift = DpOffset(way, 0.dp))
    Key(frame, R.drawable.ic_previous, if (chapters) "Previous Chapter" else "Restart", moves = leans(before, (-4).dp)) { before.go(); model.chapter(false) }
    // A remote's arrows do that on the timeline.
    if (!frame.tv) Key(frame, R.drawable.ic_back_10, "Back 10 s", sign = { JumpSign(-1, model.jumpsBack, it) }) { model.seekBy(-10) }
    Key(frame, if (model.paused) R.drawable.ic_play else R.drawable.ic_pause, if (model.paused) "Play" else "Pause", play = true, modifier = Modifier.focusRequester(playFocus)) { model.togglePlay() }
    if (!frame.tv) Key(frame, R.drawable.ic_forward_10, "Forward 10 s", sign = { JumpSign(1, model.jumpsOn, it) }) { model.seekBy(10) }
    Key(frame, R.drawable.ic_next, if (model.next != null) "Next Episode" else "Next Chapter", enabled = model.next != null || chapters, moves = leans(after, 4.dp)) { after.go(); model.forwardOne() }
}

/** The arrow round a 10: it turns round its number each time [count] goes up, to the left or the right ([way]). */
@Composable
internal fun JumpSign(way: Int, count: Int, size: Dp, modifier: Modifier = Modifier, already: Boolean = true) {
    val turns = rememberActing()
    val seen = remember { intArrayOf(if (already) count else count - 1) }
    LaunchedEffect(count) {
        if (count != seen[0]) turns.go()
        seen[0] = count
    }
    Box(modifier.size(size)) {
        Icon(
            painterResource(if (way < 0) R.drawable.ic_back_10_arrow else R.drawable.ic_forward_10_arrow), contentDescription = null, tint = Over.text,
            // Its circle's own middle.
            modifier = Modifier.fillMaxSize().acts(turns, turn = 50f * way, about = TransformOrigin(0.5f, 0.55f)),
        )
        Icon(painterResource(R.drawable.ic_ten), contentDescription = null, tint = Over.text, modifier = Modifier.fillMaxSize())
    }
}

/** A button of the bar. [start] and [end] are what the bar's edge adds to where it takes a finger. */
@Composable
private fun Key(
    frame: Frame,
    @DrawableRes icon: Int,
    label: String,
    modifier: Modifier = Modifier,
    on: Boolean? = null,
    enabled: Boolean = true,
    play: Boolean = false,
    start: Dp = 0.dp,
    end: Dp = 0.dp,
    /** How its icon moves by itself. */
    moves: Modifier = Modifier,
    /** An arrow around a 10, drawn in this size instead of the [icon]: larger, or the number couldn't be read. */
    sign: (@Composable (Dp) -> Unit)? = null,
    onClick: () -> Unit,
) {
    val size = if (play) frame.play else frame.button
    PlayerButton(
        icon, label, onClick,
        modifier.fillMaxHeight().width(size + frame.gap + start + end),
        size = size, iconSize = (if (play) 30.dp else if (sign != null) 24.dp else 22.dp) * frame.icons, on = on, enabled = enabled,
        around = PaddingValues(start = start, top = Frame.BAR_PAD, end = end), moves = moves, sign = sign,
    )
}

/**
 * The player's round button: a white icon, on a circle that lights up while it's pressed or on. [modifier] is
 * where it takes a finger, [size] how large it looks there, and [around] what of that place isn't its own.
 * Always named; a long press shows the name.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PlayerButton(
    @DrawableRes icon: Int,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = MqSize.ctlH,
    iconSize: Dp = 22.dp,
    on: Boolean? = null,
    enabled: Boolean = true,
    /** Its circle while nothing is going on: one with a place of its own shows it. */
    rest: Color = Color.White.copy(alpha = 0f),
    /** On a pane of its own, over the picture. */
    glass: Boolean = false,
    around: PaddingValues = PaddingValues(),
    /** How its icon moves by itself, and what's drawn in its place in the same size. */
    moves: Modifier = Modifier,
    sign: (@Composable (Dp) -> Unit)? = null,
    /** Whether its name shows; not where that's beside it already. */
    named: Boolean = true,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed, if (glass) 0.95f else 0.9f)
    val hovered by source.collectIsHoveredAsState()
    // Under a pointer about half as bright, or where it has a circle already a step more.
    val lit by animateFloatAsState(if (pressed || on == true || hovered && rest.alpha > 0f) 1f else if (hovered) 0.65f else 0f, MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "lit")
    val there by animateFloatAsState(if (enabled) 1f else 0.32f, MqMotion.fading(), label = "enabled")
    Box(modifier, propagateMinConstraints = true) {
        TooltipBox(rememberTipPlace(), { NameTip(label) }, rememberTooltipState(), enableUserInput = named) {
            Box(
                Modifier
                    .fillMaxSize()
                    // One that ends under the focus keeps it, or a remote would have lost its place.
                    .clickable(source, indication = null, enabled = enabled || focused, role = Role.Button) { if (enabled) onClick() }
                    .semantics {
                        if (!enabled) disabled()
                        contentDescription = label
                        if (on != null) stateDescription = if (on) "On" else "Off"
                    }
                    .padding(around),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier
                        .graphicsLayer {
                            compositingStrategy = CompositingStrategy.ModulateAlpha
                            scaleX = scale
                            scaleY = scale
                            alpha = there
                        }
                        .focusRing(focused, MqShape.full)
                        .size(size)
                        .then(if (glass) Modifier.solidGlass(MqShape.full, MqColor.glassOver) else Modifier)
                        .drawBehind { drawCircle(lerp(rest, MqColor.fill3, lit)) },
                    contentAlignment = Alignment.Center,
                ) { Box(moves) { if (sign != null) sign(iconSize) else SwapIcon(icon, iconSize) } }
            }
        }
    }
}

/** One icon turning into another (play and pause, fit and fill): the one goes, the other springs up in its place. */
@Composable
private fun SwapIcon(@DrawableRes icon: Int, size: Dp) {
    AnimatedContent(
        icon,
        transitionSpec = {
            (fadeIn(MqMotion.fading(MqMotion.press)) + scaleIn(MqMotion.lively(), 0.6f)) togetherWith
                (fadeOut(MqMotion.fading(MqMotion.press)) + scaleOut(MqMotion.leaving(MqMotion.press), 0.6f)) using SizeTransform(clip = false) { _, _ -> snap() }
        },
        contentAlignment = Alignment.Center,
        label = "icon",
    ) { Icon(painterResource(it), contentDescription = null, tint = Over.text, modifier = Modifier.size(size)) }
}

// ---- The timeline

/**
 * Where the video is, drawn like the desktop's: a thin track that thickens while it's dragged, how much
 * has loaded, chapter marks, and a round knob. A tap, a drag or an arrow anywhere on it moves the video; what's
 * there shows above it meanwhile. [scrub] is where a finger is taking the video, here or on the picture, and [peek]
 * where a mouse rests on it: then nothing moves.
 */
@Composable
private fun Timeline(model: PlayerModel, visible: Boolean, scrub: MutableState<Long?>, peek: MutableState<Long?>, focus: PlayerFocus, modifier: Modifier) {
    val length = model.durationMs
    val at = remember { mutableLongStateOf(model.positionMs) }
    var width by remember { mutableIntStateOf(0) }
    val runs = visible && !model.paused && !model.loading && !model.buffering
    LaunchedEffect(runs, length, width, model.speed) {
        if (!runs || length <= 0 || width == 0) return@LaunchedEffect
        // Every half pixel, which for anything but a short clip is less often than the model looks.
        val step = (length / (width * 2f) / model.speed).toLong().coerceIn(16, 250)
        while (true) {
            at.longValue = model.now()
            delay(step)
        }
    }
    // Where the line ends is drawn; a jump (10 s, a chapter) glides there from where that was, so one sees which way it
    // went and how far. Under a finger it's there already. The numbers change at once.
    val drawn = remember { longArrayOf(model.positionMs) }
    val rest = remember { mutableLongStateOf(0) }
    val glide = remember { Animatable(0f) }
    val reduced = LocalReducedMotion.current
    LaunchedEffect(model, reduced) {
        snapshotFlow { model.positionMs }.collect {
            at.longValue = it
            val left = drawn[0] - it
            if (abs(left) < JUMP_MS || reduced) return@collect
            rest.longValue = left
            glide.snapTo(1f)
            launch { glide.animateTo(0f, tween(MqMotion.base, easing = { t -> 1 - (1 - t) * (1 - t) * (1 - t) })) }
        }
    }

    val seconds by remember(model) { derivedStateOf { (scrub.value ?: at.longValue) / 1000 } }
    val held = scrub.value != null || peek.value != null
    DisposableEffect(Unit) { onDispose { peek.value = null; focus.onTimeline = false } }
    val focused = focus.onTimeline
    val thick by animateDpAsState(if (held) 6.dp else 4.dp, MqMotion.arriving(MqMotion.base), label = "track")
    val knob by animateFloatAsState(if ((held || focused) && !reduced) 1.25f else 1f, MqMotion.spring(), label = "knob")
    val ring = if (LocalMqLayout.current.tv) 3.dp else 2.dp
    val marks = remember(model.chapters, length) {
        if (length <= 0) emptyList() else model.chapters.map { it.startPositionTicks / 10_000f / length }.filter { it > 0f && it < 1f }
    }
    ChapterTicks(model, scrub)

    Row(modifier, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Clock(formatClock(seconds), TextAlign.Start)
        Box(
            Modifier
                .weight(1f)
                .fillMaxHeight()
                .onSizeChanged { width = it.width }
                .onFocusChanged { focus.onTimeline = it.isFocused }
                .focusable()
                .pointerInput(length) {
                    if (length <= 0) return@pointerInput
                    awaitPointerEventScope {
                        while (true) {
                            val e = awaitPointerEvent()
                            val c = e.changes.first()
                            when (e.type) {
                                PointerEventType.Enter, PointerEventType.Move -> peek.value = if (c.pressed) null else ((c.position.x / size.width).coerceIn(0f, 1f) * length).toLong()
                                PointerEventType.Exit, PointerEventType.Press -> peek.value = null
                            }
                        }
                    }
                }
                .pointerInput(length) {
                    if (length <= 0) return@pointerInput
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        down.consume()
                        fun time(x: Float) = ((x / size.width).coerceIn(0f, 1f) * length).toLong()
                        scrub.value = time(down.position.x)
                        var letGo = false
                        while (true) {
                            val c = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                            // The system took the finger over (a gesture, a notification): the video stays where it was.
                            if (c.isConsumed) break
                            c.consume()
                            scrub.value = time(c.position.x)
                            if (!c.pressed) {
                                letGo = true
                                break
                            }
                        }
                        if (letGo) scrub.value?.let { model.seekTo(it, picked = true) }
                        scrub.value = null
                        model.poke()
                    }
                }
                .semantics {
                    contentDescription = "Seek"
                    stateDescription = "${formatClock(seconds)} of ${formatClock(length / 1000)}"
                    progressBarRangeInfo = ProgressBarRangeInfo(if (length > 0) (seconds * 1000f / length).coerceIn(0f, 1f) else 0f, 0f..1f)
                    setProgress { t ->
                        model.seekTo((t.coerceIn(0f, 1f) * length).toLong())
                        true
                    }
                }
                .drawBehind {
                    val mid = (size.height - Frame.LINE_LOW.toPx()) / 2
                    val total = length.coerceAtLeast(1).toFloat()
                    drawn[0] = scrub.value ?: (at.longValue + (rest.longValue * glide.value).toLong())
                    val played = (drawn[0] / total).coerceIn(0f, 1f) * size.width
                    val loaded = (model.bufferedMs / total).coerceIn(0f, 1f) * size.width
                    val h = thick.toPx()
                    val top = mid - h / 2
                    val round = CornerRadius(h / 2)
                    val track = Path().apply { addRoundRect(RoundRect(Rect(0f, top, size.width, top + h), round)) }
                    clipPath(track) {
                        drawRect(Over.track)
                        if (loaded > played) drawRect(Color.White.copy(alpha = 0.18f), Offset(0f, top), Size(loaded, h))
                        drawRect(Color.White, Offset(0f, top), Size(played, h))
                        val mark = 2.dp.toPx()
                        for (m in marks) drawRect(Color.Black.copy(alpha = 0.45f), Offset(size.width * m - mark / 2, top), Size(mark, h))
                    }
                    drawKnob(Offset(played, mid), knob)
                    if (focused) drawCircle(MqColor.focus, 6.dp.toPx() * knob + 2.dp.toPx() + ring.toPx() / 2, Offset(played, mid), style = Stroke(ring.toPx()))
                },
        ) { Preview(model, scrub.value ?: peek.value, length) }
        Clock("-${formatClock((length / 1000 - seconds).coerceAtLeast(0))}", TextAlign.End)
    }
}

/** Further than a video goes between two looks at it: it has jumped. */
private const val JUMP_MS = 1500L

/** The round knob of the timeline and of the sheet's sliders: 12 across, times [scale]. */
internal fun DrawScope.drawKnob(at: Offset, scale: Float) {
    val r = 6.dp.toPx() * scale
    drawCircle(Over.knobShadow, r + 1.dp.toPx(), at + Offset(0f, 0.5.dp.toPx()))
    drawCircle(Color.White, r, at)
}

@Composable
private fun Clock(text: String, align: TextAlign) {
    // In line with the track.
    Box(Modifier.fillMaxHeight().padding(bottom = Frame.LINE_LOW), contentAlignment = Alignment.Center) {
        Text(
            text, color = Over.text2, fontSize = if (LocalMqLayout.current.tv) MqType.xs else MqType.xs2, fontWeight = FontWeight.SemiBold, style = Digits, textAlign = align, maxLines = 1,
            // The timeline says the time to screen readers.
            modifier = Modifier.widthIn(min = 42.dp).clearAndSetSemantics {},
        )
    }
}

/** A tick in the hand as a dragging finger goes from one chapter to the next. */
@Composable
private fun ChapterTicks(model: PlayerModel, scrub: MutableState<Long?>) {
    if (model.chapters.size < 2) return
    val haptics = LocalHapticFeedback.current
    LaunchedEffect(model.chapters) {
        var last: Int? = null
        snapshotFlow { scrub.value?.let { ms -> model.chapters.count { it.startPositionTicks / 10_000 <= ms } } }.collect { chapter ->
            if (chapter != null && last != null && chapter != last) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
            last = chapter
        }
    }
}

/** What's at the place under the finger: a picture when the server has made them, the chapter's name, and the time. */
@Composable
private fun Preview(model: PlayerModel, ms: Long?, length: Long) {
    val shown = rememberLast(ms) ?: return
    val still = rememberStill(model, ms)
    val chapter = chapterAt(model.chapters, shown / 1000.0)
    Floats(
        ms != null,
        Modifier.layout { m, c ->
            // Right over the bar, so that it covers no button, and inside it at both ends.
            val p = m.measure(Constraints())
            layout(c.maxWidth, c.maxHeight) {
                val x = c.maxWidth * (shown.toFloat() / length.coerceAtLeast(1)).coerceIn(0f, 1f) - p.width / 2f
                p.place(x.coerceIn(0f, (c.maxWidth - p.width).coerceAtLeast(0).toFloat()).roundToInt(), -(Frame.BAR - Frame.LINE + 8.dp).roundToPx() - p.height)
            }
        },
        from = DpOffset(0.dp, 4.dp), comes = MqMotion.fast, goes = MqMotion.press,
    ) {
        val more = still != null || chapter.isNotEmpty()
        Column(
            Modifier
                .clearAndSetSemantics {}
                // 12, the picture's corner, and the 4 around it.
                .solidGlass(if (more) RoundedCornerShape(MqRadius.art + 4.dp) else MqShape.full)
                .then(if (more) Modifier.padding(start = 4.dp, end = 4.dp, top = 4.dp, bottom = 6.dp) else Modifier.padding(horizontal = 12.dp, vertical = 5.dp)),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            if (still != null) {
                val come by animateFloatAsState(if (still.tile != null) 1f else 0f, tween(MqMotion.fast, easing = LinearEasing), label = "picture")
                Box(
                    Modifier.size(still.room.width.dp, still.room.height.dp).clip(MqShape.art).background(Color.Black).drawBehind {
                        val (picture, from, size) = still.tile ?: return@drawBehind
                        val all = IntSize(this.size.width.roundToInt(), this.size.height.roundToInt())
                        drawImage(picture, from, size, dstSize = all, alpha = come, filterQuality = FilterQuality.Medium)
                    },
                )
            }
            if (chapter.isNotEmpty()) {
                Text(
                    chapter, color = Over.text2, fontSize = MqType.xs2, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = if (still != null) 200.dp else 260.dp).padding(start = 10.dp, end = 10.dp, top = 2.dp),
                )
            }
            Text(formatClock(shown / 1000), color = Over.text, fontSize = if (LocalMqLayout.current.tv) MqType.sm else MqType.xs2, fontWeight = FontWeight.SemiBold, style = Digits)
        }
    }
}

/** A preview picture: which part of which sheet of the server's, or all of one made here. */
private data class Tile(val sheet: ImageBitmap, val from: IntOffset, val size: IntSize)

/** The place for a preview picture, and what's in it: nothing yet while the first one is on its way. */
private class Still(val room: Room, val tile: Tile?)

/**
 * What's shown of a place in the video. A file on the phone goes first, then what the server has ready, then the
 * server's file. Null when there's no picture to be had.
 */
@Composable
private fun rememberStill(model: PlayerModel, ms: Long?): Still? {
    val file = model.stills?.takeUnless { it.none }
    val thumbs = if (file?.onPhone == true) null else model.thumbs
    var failed by remember(thumbs) { mutableStateOf(false) }
    val tile = rememberTile(model, thumbs, ms) { failed = it }
    val own = if (thumbs == null || failed) file else null
    LaunchedEffect(own, ms) { if (ms != null) own?.want(ms) }
    if (own != null) return own.room?.let { room -> Still(room, own.shown?.let { Tile(it, IntOffset.Zero, IntSize(it.width, it.height)) }) }
    return tile?.let { Still(roomFor(it.size.width.toFloat(), it.size.height.toFloat()), it) }
}

/**
 * The server's preview picture for a place in the video, once the sheet it's on is here. Until then the one before
 * stays: a drag across a long film goes from sheet to sheet. [said] hears whether a sheet couldn't be had.
 */
@Composable
private fun rememberTile(model: PlayerModel, thumbs: Thumbs?, ms: Long?, said: (failed: Boolean) -> Unit): Tile? {
    if (thumbs == null) return null
    val context = LocalPlatformContext.current
    var sheet by remember(thumbs) { mutableStateOf<Pair<Int, ImageBitmap>?>(null) }
    val last = remember(thumbs) { arrayOfNulls<Tile>(1) }
    val want = ms?.let { thumbs.tileAt(it / 1000.0) }
    LaunchedEffect(thumbs, want?.first) {
        val n = want?.first ?: return@LaunchedEffect
        if (sheet?.first == n) return@LaunchedEffect
        val url = model.trickplayUrl(n) ?: return@LaunchedEffect
        // Small pictures behind a finger: half the memory does. The server gives them only to someone signed in.
        val request = ImageRequest.Builder(context).data(url).memoryCacheKey(url).size(CoilSize.ORIGINAL).bitmapConfig(Bitmap.Config.RGB_565)
            .httpHeaders(NetworkHeaders.Builder().set("Authorization", model.authorization).build())
            .build()
        val picture = SingletonImageLoader.get(context).execute(request).image?.toBitmap()
        picture?.let { sheet = n to it.asImageBitmap() }
        said(picture == null)
    }
    val here = sheet
    if (want != null && here != null && here.first == want.first) last[0] = tileOf(thumbs, here.second, want.second, want.third)
    return last[0]
}

private fun tileOf(t: Thumbs, sheet: ImageBitmap, col: Int, row: Int): Tile? {
    val from = IntOffset(col * t.info.width, row * t.info.height)
    // The last sheet can be smaller than the others.
    val size = IntSize(minOf(t.info.width, sheet.width - from.x), minOf(t.info.height, sheet.height - from.y))
    return if (size.width > 0 && size.height > 0) Tile(sheet, from, size) else null
}
