package io.github.godyeh.marquee.player

import android.graphics.Bitmap
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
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
import androidx.compose.material3.PlainTooltip
import androidx.compose.material3.Text
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.TooltipDefaults
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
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
import io.github.godyeh.marquee.ui.FloatShadow
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.components.focusRing
import io.github.godyeh.marquee.ui.components.pressScale
import io.github.godyeh.marquee.ui.glassSheen
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqType
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

/** The player's own whites (src/overlay/overlay.css): over video they're see-through, not grey. */
internal object Over {
    val text = Color.White
    val text2 = Color.White.copy(alpha = 0.72f)
    val text3 = Color.White.copy(alpha = 0.48f)
    val press = Color.White.copy(alpha = 0.2f)
    val track = Color.White.copy(alpha = 0.26f)

    /** Small things that come and go are nearly solid; the seek preview lies over buttons, so it's quite solid. */
    val solid = Color(0xE01C1C20)

    /** The sheet is for reading, over the picture and part of the control bar. */
    val sheet = Color(0xFC1C1C20)
    val preview = Color(0xFF222227)
    val knobShadow = Color.Black.copy(alpha = 0.3f)
}

/** A pane of glass over the video: nothing can blur behind it there, so its tint is nearly solid. */
internal fun Modifier.glass(shape: Shape, tint: Color = MqColor.glassTint): Modifier = clip(shape).background(tint).glassSheen(shape)

/** Digits of one width, so a running time doesn't jiggle. */
internal val Digits = TextStyle(fontFeatureSettings = "tnum")

/**
 * The control bar (§8), the same as the desktop's and the web's: a glass panel with the play keys in
 * the middle, sound on the left and the sheet's buttons on the right, over a thin white timeline.
 */
@Composable
internal fun Dock(model: PlayerModel, frame: Frame, visible: Boolean, scrub: MutableState<Long?>, playFocus: FocusRequester, onPip: (() -> Unit)?, modifier: Modifier = Modifier) {
    Box(modifier.size(frame.dockWidth, frame.dockHeight)) {
        FloatShadow(MqShape.panel, y = 12, radius = 36, alpha = 0.26f)
        // A tap on the glass between the buttons isn't one on the picture.
        Box(Modifier.matchParentSize().glass(MqShape.panel).pointerInput(Unit) { detectTapGestures { } })
        // The outer icons line up with the times under them.
        val out = frame.side - (frame.cell - 20.dp) / 2
        if (frame.twoRows) {
            Row(Modifier.fillMaxWidth().height(8.dp + frame.playRow), Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally)) { PlayKeys(model, frame, playFocus) }
            Row(Modifier.fillMaxWidth().padding(start = out, end = out, top = 8.dp + frame.playRow).height(frame.toolRow)) {
                Sound(model, frame, 0.dp)
                Spacer(Modifier.weight(1f))
                Tools(model, frame, 0.dp, onPip)
            }
        } else {
            Row(Modifier.fillMaxWidth().padding(horizontal = out).height(8.dp + frame.playRow)) {
                Row(Modifier.weight(1f)) { Sound(model, frame, 8.dp) }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { PlayKeys(model, frame, playFocus) }
                Row(Modifier.weight(1f), Arrangement.End) { Tools(model, frame, 8.dp, onPip) }
            }
        }
        Timeline(
            model, visible, scrub,
            Modifier.align(Alignment.BottomCenter).padding(start = frame.side, end = frame.side, bottom = frame.timelineBottom).height(frame.timelineTouch),
        )
    }
}

/** [top] is the panel's edge above the button, which counts as the button to a finger. */
@Composable
private fun RowScope.Key(frame: Frame, @DrawableRes icon: Int, label: String, top: Dp, large: Boolean = false, iconSize: Dp = 20.dp, on: Boolean? = null, enabled: Boolean = true, focus: FocusRequester? = null, onClick: () -> Unit) {
    PlayerButton(
        icon, label, onClick,
        Modifier.fillMaxHeight().width(if (large) frame.cell + 14.dp else frame.cell).then(if (focus != null) Modifier.focusRequester(focus) else Modifier),
        size = if (large) frame.button + 12.dp else frame.button,
        iconSize = iconSize, on = on, enabled = enabled, top = top,
    )
}

@Composable
private fun RowScope.Sound(model: PlayerModel, frame: Frame, top: Dp) {
    Key(frame, if (model.muted) R.drawable.ic_speaker_mute else R.drawable.ic_speaker_2, "Mute", top, on = model.muted) { model.toggleMute() }
}

@Composable
private fun RowScope.PlayKeys(model: PlayerModel, frame: Frame, playFocus: FocusRequester) {
    val chapters = model.chapters.size > 1
    Key(frame, R.drawable.ic_previous, if (chapters) "Previous chapter" else "Restart", 8.dp) { model.chapter(false) }
    Key(frame, R.drawable.ic_back_10, "Back 10 s", 8.dp, iconSize = 22.dp) { model.seekBy(-10) }
    Key(frame, if (model.paused) R.drawable.ic_play else R.drawable.ic_pause, if (model.paused) "Play" else "Pause", 8.dp, large = true, iconSize = 28.dp, focus = playFocus) { model.togglePlay() }
    Key(frame, R.drawable.ic_forward_10, "Forward 10 s", 8.dp, iconSize = 22.dp) { model.seekBy(10) }
    Key(frame, R.drawable.ic_next, if (model.next != null) "Next episode" else "Next chapter", 8.dp, enabled = model.next != null || chapters) { model.forwardOne() }
}

@Composable
private fun RowScope.Tools(model: PlayerModel, frame: Frame, top: Dp, onPip: (() -> Unit)?) {
    val sheet = model.sheet
    val gear = sheet != null && sheet != SheetTab.Subtitles
    val subtitles = sheet == SheetTab.Subtitles
    Key(frame, R.drawable.ic_player_settings, "Audio & video", top, on = gear) { model.openSheet(if (gear) null else model.gearTab) }
    Key(frame, R.drawable.ic_subtitles, "Subtitles", top, on = subtitles) { model.openSheet(if (subtitles) null else SheetTab.Subtitles) }
    Key(frame, if (model.fit) R.drawable.ic_scale_fit else R.drawable.ic_scale_fill, "Fill screen", top, on = !model.fit) { model.toggleFit() }
    if (onPip != null) Key(frame, R.drawable.ic_pip, "Picture in picture", top, onClick = onPip)
}

/**
 * The player's round button: a white icon, lit while it's pressed or on. [modifier] is where it takes
 * a finger, [size] how large it looks there. Always named; a long press shows the name.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PlayerButton(
    @DrawableRes icon: Int,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
    iconSize: Dp = 20.dp,
    on: Boolean? = null,
    enabled: Boolean = true,
    top: Dp = 0.dp,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed, 0.9f)
    val lit by animateFloatAsState(if (pressed || on == true) 1f else 0f, MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "lit")
    val there by animateFloatAsState(if (enabled) 1f else 0.32f, MqMotion.fading(), label = "enabled")
    Box(modifier, propagateMinConstraints = true) {
        TooltipBox(
            positionProvider = TooltipDefaults.rememberPlainTooltipPositionProvider(),
            tooltip = { PlainTooltip(containerColor = Over.preview, contentColor = Over.text) { Text(label) } },
            state = rememberTooltipState(),
        ) {
            Box(
                Modifier
                    .fillMaxSize()
                    .clickable(source, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
                    .semantics {
                        contentDescription = label
                        if (on != null) stateDescription = if (on) "On" else "Off"
                    }
                    .padding(top = top),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier
                        .graphicsLayer { scaleX = scale; scaleY = scale; alpha = there }
                        .focusRing(focused, MqShape.full, Over.text)
                        .size(size)
                        .drawBehind { if (lit > 0f) drawCircle(Over.press, alpha = lit) },
                    contentAlignment = Alignment.Center,
                ) { SwapIcon(icon, iconSize) }
            }
        }
    }
}

/** One icon turning into another: play and pause, fit and fill. */
@Composable
private fun SwapIcon(@DrawableRes icon: Int, size: Dp) {
    AnimatedContent(
        icon,
        transitionSpec = {
            (fadeIn(MqMotion.fading()) + scaleIn(MqMotion.arriving(MqMotion.base), 0.6f)) togetherWith
                (fadeOut(MqMotion.fading()) + scaleOut(MqMotion.arriving(MqMotion.base), 0.6f)) using SizeTransform(clip = false) { _, _ -> snap() }
        },
        contentAlignment = Alignment.Center,
        label = "icon",
    ) { Icon(painterResource(it), contentDescription = null, tint = Over.text, modifier = Modifier.size(size)) }
}

// ---- The timeline

/**
 * Where the video is, drawn like the desktop's: a thin track that thickens while it's dragged, how much
 * has loaded, chapter marks, and a round knob. A tap or a drag anywhere on it moves the video; what's
 * there shows above it meanwhile. [scrub] is where a finger is taking the video, here or on the picture.
 */
@Composable
private fun Timeline(model: PlayerModel, visible: Boolean, scrub: MutableState<Long?>, modifier: Modifier) {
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
    LaunchedEffect(model) { snapshotFlow { model.positionMs }.collect { at.longValue = it } }

    val seconds by remember(model) { derivedStateOf { (scrub.value ?: at.longValue) / 1000 } }
    val held = scrub.value != null
    val reduced = LocalReducedMotion.current
    val thick by animateDpAsState(if (held) 6.dp else 4.dp, MqMotion.arriving(MqMotion.base), label = "track")
    val knob by animateFloatAsState(if (held && !reduced) 1.2f else 1f, MqMotion.spring(), label = "knob")
    val marks = remember(model.chapters, length) {
        if (length <= 0) emptyList() else model.chapters.map { it.startPositionTicks / 10_000f / length }.filter { it > 0f && it < 1f }
    }
    ChapterTicks(model, scrub)

    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Clock(formatClock(seconds), TextAlign.Start)
        Box(
            Modifier
                .weight(1f)
                .fillMaxHeight()
                .onSizeChanged { width = it.width }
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
                        if (letGo) scrub.value?.let(model::seekTo)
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
                    val total = length.coerceAtLeast(1).toFloat()
                    val played = ((scrub.value ?: at.longValue) / total).coerceIn(0f, 1f) * size.width
                    val loaded = (model.bufferedMs / total).coerceIn(0f, 1f) * size.width
                    val h = thick.toPx()
                    val top = (size.height - h) / 2
                    val round = CornerRadius(h / 2)
                    val track = Path().apply { addRoundRect(RoundRect(Rect(0f, top, size.width, top + h), round)) }
                    clipPath(track) {
                        drawRect(Over.track)
                        if (loaded > played) drawRect(Color.White.copy(alpha = 0.18f), Offset(0f, top), Size(loaded, h))
                        drawRect(Color.White, Offset(0f, top), Size(played, h))
                        val mark = 2.dp.toPx()
                        for (m in marks) drawRect(Color.Black.copy(alpha = 0.45f), Offset(size.width * m - mark / 2, top), Size(mark, h))
                    }
                    val centre = Offset(played, size.height / 2)
                    val r = 6.dp.toPx() * knob
                    drawCircle(Over.knobShadow, r + 1.dp.toPx(), centre + Offset(0f, 0.5.dp.toPx()))
                    drawCircle(Color.White, r, centre)
                },
        ) { Preview(model, scrub.value, length) }
        Clock("-${formatClock((length / 1000 - seconds).coerceAtLeast(0))}", TextAlign.End)
    }
}

@Composable
private fun Clock(text: String, align: TextAlign) {
    Text(
        text, color = Over.text2, fontSize = MqType.Overlay.cap, fontWeight = FontWeight.SemiBold, style = Digits, textAlign = align, maxLines = 1,
        // The timeline says the time to screen readers.
        modifier = Modifier.widthIn(min = 42.dp).clearAndSetSemantics {},
    )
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
    val tile = rememberTile(model, ms)
    val chapter = chapterAt(model.chapters, shown / 1000.0)
    val rise = with(LocalDensity.current) { 4.dp.roundToPx() }
    AnimatedVisibility(
        ms != null,
        Modifier.layout { m, c ->
            // Over the bar, and inside it at both ends.
            val p = m.measure(Constraints())
            layout(c.maxWidth, c.maxHeight) {
                val x = c.maxWidth * (shown.toFloat() / length.coerceAtLeast(1)).coerceIn(0f, 1f) - p.width / 2f
                p.place(x.coerceIn(0f, (c.maxWidth - p.width).coerceAtLeast(0).toFloat()).roundToInt(), 8.dp.roundToPx() - p.height)
            }
        },
        enter = fadeIn(MqMotion.arriving(MqMotion.fast)) + slideInVertically(MqMotion.arriving(MqMotion.fast)) { rise },
        exit = fadeOut(MqMotion.fading(MqMotion.press)),
        label = "preview",
    ) {
        val more = tile != null || chapter.isNotEmpty()
        Column(
            Modifier
                .clearAndSetSemantics {}
                .clip(RoundedCornerShape(if (more) 12.dp else 10.dp))
                .background(Over.preview)
                .then(if (more) Modifier.padding(start = 4.dp, end = 4.dp, top = 4.dp, bottom = 5.dp) else Modifier.padding(horizontal = 10.dp, vertical = 4.dp)),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (tile != null) {
                val (picture, from, size) = tile
                Box(
                    Modifier
                        .size(200.dp, 200.dp * size.height / size.width.coerceAtLeast(1))
                        .clip(RoundedCornerShape(8.dp))
                        .drawBehind { drawImage(picture, from, size, dstSize = IntSize(this.size.width.roundToInt(), this.size.height.roundToInt()), filterQuality = FilterQuality.Medium) },
                )
            }
            if (chapter.isNotEmpty()) {
                Text(
                    chapter, color = Over.text2, fontSize = MqType.Overlay.cap, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = if (tile != null) 200.dp else 260.dp).padding(start = 8.dp, end = 8.dp, top = if (tile == null) 2.dp else 0.dp),
                )
            }
            Text(formatClock(shown / 1000), color = Over.text, fontSize = MqType.Overlay.cap, fontWeight = FontWeight.SemiBold, style = Digits)
        }
    }
}

/** One of the server's preview pictures: which part of which sheet. */
private data class Tile(val sheet: ImageBitmap, val from: IntOffset, val size: IntSize)

/**
 * The preview picture for a place in the video, once the sheet it's on is here. Until then the one
 * before stays: a drag across a long film goes from sheet to sheet.
 */
@Composable
private fun rememberTile(model: PlayerModel, ms: Long?): Tile? {
    val thumbs = model.thumbs ?: return null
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
        SingletonImageLoader.get(context).execute(request).image?.toBitmap()?.let { sheet = n to it.asImageBitmap() }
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
