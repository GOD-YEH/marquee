package io.github.godyeh.marquee.player

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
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
import io.github.godyeh.marquee.ui.FloatShadow
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.SeenPicture
import io.github.godyeh.marquee.ui.components.focusRing
import io.github.godyeh.marquee.ui.components.pictureRequest
import io.github.godyeh.marquee.ui.components.pressScale
import io.github.godyeh.marquee.ui.drift
import io.github.godyeh.marquee.ui.rememberHeld
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqType
import kotlin.math.ceil
import kotlinx.coroutines.delay

/** A glass capsule with a word on it: Close, Skip Intro. */
@Composable
internal fun GlassButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: Int? = null) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed, 0.96f)
    // It looks 40 high; a finger has 48.
    Box(
        modifier.height(48.dp).clickable(source, indication = null, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.graphicsLayer { scaleX = scale; scaleY = scale }.focusRing(focused, MqShape.full, Over.text)) {
            FloatShadow(MqShape.full, y = 12, radius = 36, alpha = 0.26f)
            Row(
                Modifier.glass(MqShape.full).height(40.dp).padding(start = if (icon != null) 14.dp else 20.dp, end = if (icon != null) 18.dp else 20.dp),
                Arrangement.spacedBy(6.dp), Alignment.CenterVertically,
            ) {
                if (icon != null) Icon(painterResource(icon), contentDescription = null, tint = Over.text, modifier = Modifier.size(14.dp))
                Text(text, color = Over.text, fontSize = if (icon != null) MqType.Overlay.xs else MqType.Overlay.sm, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
        }
    }
}

// ---- Artwork while a video opens

/**
 * The title's artwork, from Play until the video's first picture, which it fades into. [card] is the
 * picture a card showed a moment ago: it's in memory, so it stands in until the wide one has come.
 */
@Composable
internal fun OpeningArt(backdrop: String?, card: String?, visible: Boolean, modifier: Modifier = Modifier) {
    val there by animateFloatAsState(if (visible) 1f else 0f, MqMotion.fading(MqMotion.slow), label = "artwork")
    val art = rememberLast(if (visible && (backdrop != null || card != null)) (backdrop to card) else null)
    if (there == 0f || art == null) return
    var grown by remember(art.second) { mutableFloatStateOf(1f) }
    val reduced = LocalReducedMotion.current
    if (!reduced) LaunchedEffect(art.second) { drift(1f, 1.05f, 14_000, MqMotion.easeOut) { grown = it } }
    Box(modifier.fillMaxSize().graphicsLayer { alpha = there }.background(Color.Black).clearAndSetSemantics {}) {
        Box(Modifier.fillMaxSize().graphicsLayer { scaleX = grown; scaleY = grown }) {
            SeenPicture(art.second?.let { Art(it) }, Modifier.fillMaxSize())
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

/** A spinner in the middle, once waiting has lasted a moment, with [status] under it when it's about more than loading. */
@Composable
internal fun BoxScope.Waiting(waiting: Boolean, status: String?) {
    val shown = rememberHeld(waiting)
    AnimatedVisibility(shown, Modifier.align(Alignment.Center), enter = fadeIn(MqMotion.fading(MqMotion.base)), exit = fadeOut(MqMotion.fading()), label = "waiting") {
        Box(
            Modifier.semantics {
                contentDescription = status ?: "Loading"
                liveRegion = LiveRegionMode.Polite
            },
            contentAlignment = Alignment.Center,
        ) {
            val turn by rememberInfiniteTransition(label = "spinner").animateFloat(0f, 360f, infiniteRepeatable(tween(800, easing = LinearEasing)), label = "turn")
            Canvas(Modifier.size(38.dp)) {
                val w = 3.dp.toPx()
                val ring = Size(size.width - w, size.height - w)
                drawArc(Color.White.copy(alpha = 0.24f), 0f, 360f, false, Offset(w / 2, w / 2), ring, style = Stroke(w))
                drawArc(Color.White, turn - 135f, 90f, false, Offset(w / 2, w / 2), ring, style = Stroke(w, cap = StrokeCap.Round))
            }
            // Under it, without moving it from the middle.
            val words = rememberLast(status)
            val told by animateFloatAsState(if (status != null) 1f else 0f, MqMotion.fading(MqMotion.base), label = "status")
            if (words != null) {
                Text(
                    words, color = Over.text, fontSize = MqType.Overlay.sm, fontWeight = FontWeight.SemiBold, style = OnVideo, maxLines = 1, softWrap = false,
                    modifier = Modifier.offset(y = 42.dp).graphicsLayer { alpha = told }.clearAndSetSemantics {},
                )
            }
        }
    }
}

/** Words straight on the picture have a soft shadow round them. */
internal val OnVideo: TextStyle = TextStyle(shadow = Shadow(Color.Black.copy(alpha = 0.7f), Offset(0f, 2f), 16f))

// ---- Skip and Up Next

/** What's offered right above the control bar, in the same place whether or not the controls show (§8). */
@Composable
internal fun BoxScope.Prompt(model: PlayerModel, asking: SegmentAction?, frame: Frame, onSize: (IntSize) -> Unit) {
    val slide = with(LocalDensity.current) { if (LocalReducedMotion.current) 0 else 16.dp.roundToPx() }
    // On its way out the card says what it did: by then the next episode has begun, with a next one of its own.
    val offered = asking == SegmentAction.Next
    val next = rememberLast(if (offered) model.next else null)
    val left = rememberLast(if (offered) model.durationMs - model.positionMs else null) ?: 0L
    AnimatedContent(
        asking,
        Modifier.align(Alignment.BottomEnd).padding(end = frame.promptEnd, bottom = frame.promptBottom),
        transitionSpec = {
            (fadeIn(MqMotion.arriving()) + slideInHorizontally(MqMotion.arriving()) { slide }) togetherWith
                fadeOut(MqMotion.fading()) using SizeTransform(clip = false) { _, _ -> snap() }
        },
        contentAlignment = Alignment.BottomEnd,
        contentKey = { if (it is SegmentAction.Button) it.seg.key else it?.toString() },
        label = "prompt",
    ) { ask ->
        when (ask) {
            is SegmentAction.Button -> GlassButton(ask.seg.type.skip, { model.skip() }, Modifier.onSizeChanged(onSize))
            SegmentAction.Next -> if (next != null) {
                UpNext(
                    title = next.name, code = episodeLabel(next), art = model.artOf(next), auto = model.playsOn, left = left,
                    onPlay = { model.playNext() }, onCancel = { model.stay() },
                    modifier = Modifier.widthIn(max = (frame.width - frame.promptEnd - 16.dp).coerceIn(160.dp, 372.dp)).onSizeChanged(onSize),
                )
            }
            else -> Unit
        }
    }
}

/** The next episode: play it now, or stay with this one. Counts down when it's going to play by itself. */
@Composable
private fun UpNext(title: String, code: String, art: Art?, auto: Boolean, left: Long, onPlay: () -> Unit, onCancel: () -> Unit, modifier: Modifier) {
    // How long was left when the card appeared: the line under it runs from there to the end.
    var from by remember { mutableLongStateOf(left) }
    if (left > from) from = left
    val gone by animateFloatAsState(if (from > 0) (1f - left.toFloat() / from).coerceIn(0f, 1f) else 1f, tween(300, easing = LinearEasing), label = "gone")
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    Box(modifier.fillMaxWidth().graphicsLayer { scaleX = scale; scaleY = scale }.focusRing(focused, MqShape.panel, Over.text)) {
        FloatShadow(MqShape.panel, y = 12, radius = 36, alpha = 0.26f)
        Row(
            Modifier
                .fillMaxWidth()
                .glass(MqShape.panel)
                .drawBehind {
                    if (!auto) return@drawBehind
                    val inset = 24.dp.toPx()
                    val h = 2.dp.toPx()
                    val room = size.width - inset * 2
                    drawRoundRect(Color.White.copy(alpha = 0.16f), Offset(inset, size.height - h), Size(room, h), CornerRadius(h / 2))
                    drawRoundRect(Color.White, Offset(inset, size.height - h), Size(room * gone, h), CornerRadius(h / 2))
                }
                .clickable(source, indication = null, onClickLabel = "Play the next episode", role = Role.Button, onClick = onPlay)
                .padding(start = 8.dp, top = 8.dp, end = 4.dp, bottom = 8.dp),
            Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
        ) {
            // Its left corners sit 8 inside the card's (§3); the right ones aren't nested.
            Artwork(art, Modifier.size(120.dp, 67.5.dp), RoundedCornerShape(16.dp, 8.dp, 8.dp, 16.dp), wide = true, fallback = code)
            Column(Modifier.weight(1f)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("UP NEXT", color = Over.text3, style = Heading, modifier = Modifier.semantics { contentDescription = "Up Next" })
                    if (auto && left > 0) Text(formatClock(ceil(left / 1000.0).toLong()), color = Over.text, style = Heading.merge(Digits))
                }
                Text(title, color = Over.text, fontSize = MqType.Overlay.md, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp, bottom = 1.dp))
                Text(code, color = Over.text2, fontSize = MqType.Overlay.xs, maxLines = 1)
            }
            PlayerButton(R.drawable.ic_dismiss, "Cancel Up Next", onCancel, Modifier.size(48.dp), size = 36.dp, iconSize = 14.dp)
        }
    }
}

/** The small capitals over a section or a card. */
internal val Heading = TextStyle(fontSize = MqType.Overlay.cap, fontWeight = FontWeight.SemiBold, letterSpacing = 0.06.em)

// ---- Notes, statistics, errors

/** A word about what just changed: at the top in the middle, or where the finger is for a double tap. */
@Composable
internal fun BoxScope.Notes(model: PlayerModel, frame: Frame, beside: Dp) {
    val note = model.note
    // As long as it takes to read (PlayerOverlay.tsx).
    val reading = NOTE_MS + ((note?.text?.length ?: 0) - 20).coerceAtLeast(0) * 60L
    val stays = LocalAccessibilityManager.current?.calculateRecommendedTimeoutMillis(reading, containsIcons = false, containsText = true, containsControls = false) ?: reading
    LaunchedEffect(note?.id) {
        if (note == null) return@LaunchedEffect
        delay(stays)
        model.clearNote(note.id)
    }
    val drop = with(LocalDensity.current) { if (LocalReducedMotion.current) 0 else 8.dp.roundToPx() }
    val top = rememberLast(note?.takeIf { it.side == 0 })
    val aside = animateDpAsState(beside / 2, if (LocalReducedMotion.current) snap() else MqMotion.moving(MqMotion.base), label = "aside")
    AnimatedVisibility(
        note?.side == 0,
        Modifier.align(Alignment.TopCenter).offset { IntOffset(-aside.value.roundToPx(), 0) }.padding(top = 22.dp + frame.edges.top),
        enter = fadeIn(MqMotion.arriving(MqMotion.base)) + slideInVertically(MqMotion.arriving(MqMotion.base)) { -drop },
        exit = fadeOut(MqMotion.fading()),
        label = "note",
    ) {
        Text(
            top?.text.orEmpty(), color = Over.text, fontSize = MqType.Overlay.xs, fontWeight = FontWeight.SemiBold, style = Digits, maxLines = 2, textAlign = TextAlign.Center,
            modifier = Modifier
                .widthIn(max = (frame.width - beside) * 0.7f)
                .clip(RoundedCornerShape(16.dp))
                .background(Over.solid)
                .padding(horizontal = 16.dp, vertical = 7.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
        )
    }
    for (side in SIDES) {
        val last = rememberLast(note?.takeIf { it.side == side })
        AnimatedVisibility(
            note?.side == side,
            // In the middle of the third that takes the taps.
            Modifier.align(if (side < 0) Alignment.CenterStart else Alignment.CenterEnd).padding(horizontal = (frame.width * 0.17f - 60.dp).coerceAtLeast(0.dp)).size(120.dp),
            enter = fadeIn(MqMotion.arriving(MqMotion.base)) + scaleIn(MqMotion.arriving(MqMotion.base), 0.8f),
            exit = fadeOut(MqMotion.fading()),
            label = "side",
        ) {
            Box(contentAlignment = Alignment.Center) {
                Column(
                    Modifier.clip(MqShape.panel).background(Over.solid).padding(horizontal = 18.dp, vertical = 14.dp).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
                    Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally,
                ) {
                    Icon(painterResource(if (side < 0) R.drawable.ic_back_10 else R.drawable.ic_forward_10), contentDescription = null, tint = Over.text, modifier = Modifier.size(26.dp))
                    Text(last?.text.orEmpty(), color = Over.text, fontSize = MqType.Overlay.xs, fontWeight = FontWeight.SemiBold, style = Digits, maxLines = 1, softWrap = false)
                }
            }
        }
    }
}

private val SIDES = listOf(-1, 1)
private const val NOTE_MS = 1_100L

/** Facts about the playback, under the title. */
@Composable
internal fun Statistics(lines: List<String>, modifier: Modifier = Modifier) {
    Text(
        lines.joinToString("\n"), color = Over.text, fontSize = MqType.Overlay.cap, lineHeight = 18.sp, fontFamily = FontFamily.Monospace,
        modifier = modifier.widthIn(max = 520.dp).clip(MqShape.sm).background(Over.solid).padding(horizontal = 16.dp, vertical = 12.dp),
    )
}

/** It can't play: why, and what can be done about it. */
@Composable
internal fun BoxScope.PlayerError(message: String?, onRetry: () -> Unit, onClose: () -> Unit) {
    val last = rememberLast(message)
    val rise = with(LocalDensity.current) { if (LocalReducedMotion.current) 0 else 12.dp.roundToPx() }
    AnimatedVisibility(
        message != null, Modifier.align(Alignment.Center),
        enter = fadeIn(MqMotion.arriving(MqMotion.base)) + slideInVertically(MqMotion.arriving()) { rise }, exit = fadeOut(MqMotion.fading()), label = "error",
    ) {
        Box(Modifier.padding(16.dp).widthIn(max = 420.dp)) {
            FloatShadow(MqShape.panel, y = 12, radius = 36, alpha = 0.4f)
            Column(
                Modifier.glass(MqShape.panel).padding(24.dp).semantics { liveRegion = LiveRegionMode.Assertive },
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Can’t play this", color = Over.text, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                Spacer(Modifier.height(6.dp))
                Text(last.orEmpty(), color = Over.text2, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
                Spacer(Modifier.height(20.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    MqButton("Close", onClose, small = true)
                    MqButton("Try Again", onRetry, kind = ButtonKind.Primary, small = true)
                }
            }
        }
    }
}
