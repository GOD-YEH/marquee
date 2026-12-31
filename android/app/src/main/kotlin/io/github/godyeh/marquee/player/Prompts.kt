package io.github.godyeh.marquee.player

import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.compose.LocalPlatformContext
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.SegmentAction
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatClock
import io.github.godyeh.marquee.ui.Floats
import io.github.godyeh.marquee.ui.OnPage
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.comesFrom
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqSpinner
import io.github.godyeh.marquee.ui.components.SeenPicture
import io.github.godyeh.marquee.ui.components.focusRing
import io.github.godyeh.marquee.ui.components.pictureRequest
import io.github.godyeh.marquee.ui.components.pressScale
import io.github.godyeh.marquee.ui.components.rememberSeen
import io.github.godyeh.marquee.ui.drift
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
import io.github.godyeh.marquee.ui.theme.even
import kotlin.math.ceil
import kotlinx.coroutines.delay

// ---- Artwork while a video opens

/**
 * The title's artwork, from Play until the video's first picture, or until the phone has turned if that's
 * later, which it fades into. [card] is the
 * picture a card showed a moment ago: it's in memory, so it stands in until the wide one has come. Out of
 * focus, because it has its title in it, and letters this large would flash by; where Android can't do that
 * (before 12) it's black until then.
 * As the player opens the artwork grows into it from 96 %, over black: a window that grew would show the
 * page behind as a bright frame around it. A picture that was [onPage] already stays where it is while the page
 * around it goes, and then goes to its place, unless the phone turns ([settled]): the turn fades the one into the other.
 */
@Composable
internal fun OpeningArt(backdrop: String?, card: String?, onPage: OnPage?, settled: Boolean, visible: Boolean, modifier: Modifier = Modifier) {
    val there by animateFloatAsState(if (visible) 1f else 0f, MqMotion.fading(MqMotion.slow), label = "artwork")
    val art = rememberLast(if (visible && (backdrop != null || card != null)) (backdrop to card) else null)
    val reduced = LocalReducedMotion.current
    val seen = rememberSeen(art?.first?.takeIf { onPage != null && !reduced }?.let { Art(it) })
    val way = remember { Animatable(if (seen != null) 0f else 1f) }
    LaunchedEffect(settled) { if (settled) way.animateTo(1f, MqMotion.settling()) }
    val entered = remember { Animatable(if (reduced || seen != null) 1f else 0.96f) }
    LaunchedEffect(entered) {
        // The window begins to fade in once it has drawn something.
        repeat(2) { withFrameNanos { } }
        entered.animateTo(1f, MqMotion.arriving())
    }
    if (there == 0f || art == null) return
    var grown by remember(art.second) { mutableFloatStateOf(1f) }
    // A TV has its hands full with the video that's about to start.
    val tv = LocalMqLayout.current.tv
    if (!reduced && !tv) LaunchedEffect(art.second) { drift(1f, 1.05f, 14_000, MqMotion.easeOut) { grown = it } }
    Box(modifier.fillMaxSize().graphicsLayer { alpha = there }.background(Color.Black).clearAndSetSemantics {}) {
        Box(Modifier.fillMaxSize().graphicsLayer { scaleX = grown * entered.value; scaleY = scaleX }) {
            if (seen != null && onPage != null) {
                Image(seen, null, Modifier.fillMaxSize().comesFrom(onPage, seen.width.toFloat() / seen.height) { way.value }, contentScale = ContentScale.FillBounds)
                return@Box
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !tv) SeenPicture(art.second?.let { Art(it) }, Modifier.fillMaxSize().blur(48.dp))
            art.first?.let { url ->
                val context = LocalPlatformContext.current
                AsyncImage(remember(url, context) { pictureRequest(context, url, whole = true) }, null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            }
        }
        // The title, the controls and the spinner read on any picture.
        Box(Modifier.fillMaxSize().background(ArtShade))
    }
}

private val ArtShade = Brush.verticalGradient(
    0f to Color.Black.copy(alpha = 0.45f),
    0.4f to Color.Black.copy(alpha = 0.3f),
    1f to Color.Black.copy(alpha = 0.65f),
)

// ---- Waiting

/** A spinner in the middle of the picture, once waiting has lasted a moment, with [status] under it when it's about more than loading. */
@Composable
internal fun BoxScope.Waiting(waiting: Boolean, status: String?, modifier: Modifier) {
    val shown = rememberHeld(waiting)
    AnimatedVisibility(shown, modifier.align(Alignment.Center), enter = fadeIn(MqMotion.fading(MqMotion.base)), exit = fadeOut(MqMotion.fading()), label = "waiting") {
        Box(
            Modifier.semantics {
                contentDescription = status ?: "Loading"
                liveRegion = LiveRegionMode.Polite
            },
            contentAlignment = Alignment.Center,
        ) {
            MqSpinner(size = 40.dp, ring = Color.White.copy(alpha = 0.24f))
            // Under it, without moving it from the middle.
            val words = rememberLast(status)
            val told by animateFloatAsState(if (status != null) 1f else 0f, MqMotion.fading(MqMotion.base), label = "status")
            if (words != null) {
                Text(
                    words, color = Over.text, fontSize = MqType.sm, fontWeight = FontWeight.SemiBold, style = OnVideo, maxLines = 1, softWrap = false,
                    modifier = Modifier.offset(y = 45.dp).fades { told }.clearAndSetSemantics {},
                )
            }
        }
    }
}

/** Words straight on the picture have a soft shadow round them. */
internal val OnVideo: TextStyle
    @Composable @ReadOnlyComposable get() = LocalTextStyle.current.merge(shadow = Shadow(Color.Black.copy(alpha = 0.5f), Offset(0f, 2f), 24f))

// ---- Skip and Up Next

/**
 * What's offered right above the control bar, in the same place whether or not the controls show (§8). It has the ring
 * of the focus when it's [ready]: OK on the picture takes it. An arrow up takes the focus there.
 */
@Composable
internal fun BoxScope.Prompt(model: PlayerModel, asking: SegmentAction?, frame: Frame, ready: Boolean, focus: PlayerFocus, modifier: Modifier, onSize: (IntSize) -> Unit) {
    focus.Follow(asking)
    val shown = rememberLast(asking) ?: return
    // On its way out the card says what it did: by then the next episode has begun, with a next one of its own.
    val offered = asking == SegmentAction.Next
    val next = rememberLast(if (offered) model.next else null)
    val left = rememberLast(if (offered) model.durationMs - model.positionMs else null) ?: 0L
    // One question after another comes in as a new one.
    key(if (shown is SegmentAction.Button) shown.seg.key else shown.toString()) {
        Floats(asking == shown, modifier.onFocusChanged { focus.onOffer = it.hasFocus }.align(Alignment.BottomEnd).padding(end = frame.promptEnd, bottom = frame.promptBottom), from = DpOffset(16.dp, 0.dp), comes = MqMotion.slow) {
            when (shown) {
                is SegmentAction.Button -> SkipButton(shown.seg.type.skip, ready, { model.skip() }, Modifier.focusRequester(focus.offer).onSizeChanged(onSize))
                SegmentAction.Next -> if (next != null) {
                    UpNext(
                        title = next.name, code = episodeLabel(next), art = model.artOf(next), auto = model.playsOn, left = left,
                        ready = ready, offer = focus.offer, onPlay = { model.playNext() }, onCancel = { model.stay() },
                        modifier = Modifier.width((frame.width - frame.promptEnd * 2).coerceIn(160.dp, 380.dp)).onSizeChanged(onSize),
                    )
                }
                else -> Unit
            }
        }
    }
}

/** Skip Intro, Skip Credits: a glass capsule with its name on it. */
@Composable
private fun SkipButton(text: String, ready: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed, 0.95f)
    val hovered by source.collectIsHoveredAsState()
    val lit by animateFloatAsState(if (pressed || hovered) 1f else 0f, MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "lit")
    // It looks 44 high; a finger has 48.
    val out = (MqSize.touch - MqSize.ctlH) / 2
    Box(
        modifier.offset(x = out, y = out).clickable(source, indication = null, role = Role.Button, onClick = onClick).padding(out)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .focusRing(focused || ready, MqShape.full)
            .solidGlass(MqShape.full, MqColor.glassOver)
            .drawBehind { drawRect(MqColor.fill2, alpha = lit) }
            .height(MqSize.ctlH)
            .padding(horizontal = 22.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, color = Over.text, fontSize = MqType.md, fontWeight = FontWeight.SemiBold, maxLines = 1) }
}

/**
 * The next episode: the card plays it, the cross beside it stays with this one. When it's going to play by
 * itself, a ring around Play fills up until it does.
 */
@Composable
private fun UpNext(title: String, code: String, art: Art?, auto: Boolean, left: Long, ready: Boolean, offer: FocusRequester, onPlay: () -> Unit, onCancel: () -> Unit, modifier: Modifier) {
    // How long was left when the card appeared: the ring runs from there to the end.
    var from by remember { mutableLongStateOf(left) }
    if (left > from) from = left
    val gone by animateFloatAsState(if (from > 0) (1f - left.toFloat() / from).coerceIn(0f, 1f) else 1f, tween(300, easing = LinearEasing), label = "gone")
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    Row(
        modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            // 22: the picture's 12 and the 10 around it.
            .solidGlass(MqShape.box, MqColor.glassOver)
            .pointerInput(Unit) { detectTapGestures { } }
            .padding(10.dp),
        Arrangement.spacedBy(4.dp), Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f)
                .focusRing(focused || ready, MqShape.art)
                .focusRequester(offer)
                .clickable(source, indication = null, onClickLabel = "Play the next episode", role = Role.Button, onClick = onPlay),
            Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
        ) {
            Box(contentAlignment = Alignment.Center) {
                Artwork(art, Modifier.size(128.dp, 72.dp), wide = true)
                Canvas(Modifier.size(40.dp)) {
                    drawCircle(Color(0x9E0B0C10))
                    if (!auto) return@Canvas
                    val ring = Stroke(2.5.dp.toPx(), cap = StrokeCap.Round)
                    val r = 18.5.dp.toPx()
                    drawCircle(Color.White.copy(alpha = 0.22f), r, style = ring)
                    drawArc(MqColor.accent, -90f, 360f * gone, false, center - Offset(r, r), Size(2 * r, 2 * r), style = ring)
                }
                Icon(painterResource(R.drawable.ic_play), contentDescription = null, tint = Over.text, modifier = Modifier.size(18.dp))
            }
            Column(Modifier.weight(1f), Arrangement.spacedBy(1.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Up Next", color = Over.muted, fontSize = MqType.xs, maxLines = 1)
                    if (auto && left > 0) Text(formatClock(ceil(left / 1000.0).toLong()), color = Over.muted, fontSize = MqType.xs, style = Digits, maxLines = 1)
                }
                Text(title, color = Over.text, fontSize = MqType.md, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(code, color = Over.muted, fontSize = MqType.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        PlayerButton(R.drawable.ic_close, "Cancel Up Next", onCancel, Modifier.size(MqSize.ctlH), iconSize = 18.dp)
    }
}

// ---- Notes, statistics, errors

/**
 * A word about what just changed: in the middle of the top line, or under it where the names need that; or
 * where the finger is for a double tap. The sheet beside the picture has [taken] some of the right side.
 */
@Composable
internal fun BoxScope.Notes(model: PlayerModel, frame: Frame, taken: Dp, aside: State<Dp>, modifier: Modifier) {
    val note = model.note
    // As long as it takes to read (PlayerOverlay.tsx).
    val reading = NOTE_MS + ((note?.text?.length ?: 0) - 20).coerceAtLeast(0) * 60L
    val stays = LocalAccessibilityManager.current?.calculateRecommendedTimeoutMillis(reading, containsIcons = false, containsText = true, containsControls = false) ?: reading
    LaunchedEffect(note?.id) {
        if (note == null) return@LaunchedEffect
        delay(stays)
        model.clearNote(note.id)
    }
    val top = rememberLast(note?.takeIf { it.side == 0 })
    Floats(
        note?.side == 0,
        Modifier.align(Alignment.TopCenter).offset { IntOffset(-aside.value.roundToPx(), 0) }.padding(top = if (frame.roomy) frame.headTop + 4.dp else frame.below + 8.dp),
        from = DpOffset(0.dp, (-8).dp),
    ) {
        Box(
            Modifier
                .widthIn(max = (frame.width - taken - frame.headStart * 2).coerceIn(160.dp, 360.dp))
                .solidGlass(RoundedCornerShape(MqSize.ctlHSm / 2), Over.note)
                .heightIn(min = MqSize.ctlHSm)
                .padding(horizontal = 18.dp, vertical = 8.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
            contentAlignment = Alignment.Center,
        ) { Text(top?.text.orEmpty(), color = Over.text, fontSize = MqType.xs, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, style = Digits.even(), maxLines = 3, textAlign = TextAlign.Center) }
    }
    for (side in SIDES) {
        val last = rememberLast(note?.takeIf { it.side == side })
        Floats(
            note?.side == side,
            // In the middle of the third that takes the taps.
            Modifier.align(if (side < 0) Alignment.CenterStart else Alignment.CenterEnd).then(modifier).padding(horizontal = (frame.width * 0.17f - 60.dp).coerceAtLeast(0.dp)),
            from = DpOffset.Zero, scale = 0.8f,
        ) {
            Box(Modifier.size(120.dp), contentAlignment = Alignment.Center) {
                Column(
                    Modifier.solidGlass(MqShape.box, Over.note).padding(horizontal = 18.dp, vertical = 14.dp).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
                    Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally,
                ) {
                    // It turns for every tap.
                    JumpSign(side, last?.id?.toInt() ?: 0, 28.dp, already = false)
                    Text(last?.text.orEmpty(), color = Over.text, fontSize = MqType.xs, fontWeight = FontWeight.SemiBold, style = Digits, maxLines = 1, softWrap = false)
                }
            }
        }
    }
}

private val SIDES = listOf(-1, 1)
private const val NOTE_MS = 1_100L

/** Facts about the playback under the top line, as a table: each is "Name: value". [room] is how wide it can be there. */
@Composable
internal fun BoxScope.Statistics(facts: List<String>?, frame: Frame, room: Dp) {
    val lines = rememberLast(facts) ?: return
    val down = if (frame.short) 2.dp else 5.dp
    // Notes come first under a phone's top line.
    val top = frame.below + if (frame.roomy) 12.dp else MqSize.ctlHSm + 16.dp
    val look = Digits.merge(fontSize = if (frame.short) MqType.xs2 else MqType.xs, lineHeight = 1.35.em)
    Floats(facts != null, Modifier.align(Alignment.TopStart).padding(start = frame.headStart, top = top, end = frame.headEnd), from = DpOffset.Zero) {
        Layout(
            {
                for (line in lines) {
                    val at = line.indexOf(": ")
                    Text(if (at < 0) "" else line.take(at), color = Over.muted, style = look, maxLines = 1)
                    Text(if (at < 0) line else line.substring(at + 2), color = Over.text, style = look)
                }
            },
            Modifier.widthIn(max = minOf(480.dp, room)).solidGlass(MqShape.box, Over.note).padding(horizontal = if (frame.short) 16.dp else 20.dp, vertical = if (frame.short) 10.dp else 14.dp),
        ) { cells, limits ->
            val names = cells.filterIndexed { i, _ -> i % 2 == 0 }.map { it.measure(Constraints()) }
            val left = names.maxOf { it.width } + 16.dp.roundToPx()
            val values = cells.filterIndexed { i, _ -> i % 2 == 1 }.map { it.measure(Constraints(maxWidth = (limits.maxWidth - left).coerceAtLeast(0))) }
            val heights = names.zip(values) { a, b -> maxOf(a.height, b.height) }
            val gap = down.roundToPx()
            layout(left + values.maxOf { it.width }, heights.sum() + gap * (heights.size - 1)) {
                var y = 0
                for (i in heights.indices) {
                    names[i].place(0, y)
                    values[i].place(left, y)
                    y += heights[i] + gap
                }
            }
        }
    }
}

/** It can't play: why, and what can be done about it. */
@Composable
internal fun BoxScope.PlayerError(message: String?, onRetry: () -> Unit, onClose: () -> Unit) {
    val last = rememberLast(message)
    Floats(message != null, Modifier.align(Alignment.Center).padding(16.dp), comes = MqMotion.slow) {
        Column(
            Modifier.widthIn(max = 420.dp).solidGlass(MqShape.sheet, MqColor.glassOver, high = true).padding(24.dp).semantics { liveRegion = LiveRegionMode.Assertive },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("Can’t Play This", color = Over.text, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
            Spacer(Modifier.height(6.dp))
            Text(last.orEmpty(), color = Over.text2, style = MaterialTheme.typography.bodyMedium.even(), textAlign = TextAlign.Center)
            Spacer(Modifier.height(20.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MqButton("Close", onClose)
                MqButton("Try Again", onRetry, kind = ButtonKind.Primary)
            }
        }
    }
}
