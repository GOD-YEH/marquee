package io.github.godyeh.marquee.player

import android.text.Spanned
import android.text.style.StyleSpan
import android.text.style.UnderlineSpan
import androidx.annotation.OptIn
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.min
import androidx.media3.common.text.Cue
import androidx.media3.common.util.UnstableApi
import io.github.godyeh.marquee.core.SubtitleBackground
import io.github.godyeh.marquee.core.SubtitleSpot
import io.github.godyeh.marquee.core.SubtitleStyle
import io.github.godyeh.marquee.core.subtitleSpot
import kotlin.math.roundToInt

// The sizes of resources/mpv/mpv.conf and the web player (src/web/PlayerHost.tsx), in lines of a 720-line picture.
private const val FONT = 40f
private const val MARGIN = 22f

/** The smallest text at 100 %, so a phone held upright stays readable. */
private val MIN_FONT = 16.dp

/**
 * Draws text subtitles in the person's own style (§8): lines at the bottom, and at the top or in the
 * middle where the file puts them. Lines that show at once stack. ASS and SSA only come through here
 * when they're to look like the others (libass draws them as their makers styled them otherwise), and
 * subtitles that are pictures don't.
 *
 * [low] is where the picture ends in a window much taller than it, in px from the bottom: the lines stay
 * with it, also when it has moved [up]. [clear] is how far up from the bottom the controls or a prompt
 * reach, in px, and [under] how far down from the top the title does. The sheet beside the picture has
 * [taken] this much of the right side, so they're in the middle of the rest.
 * What moves is read only while placing the lines, so they aren't laid out again for every step of it.
 */
@OptIn(UnstableApi::class)
@Composable
fun SubtitleLayer(cues: List<Cue>, style: SubtitleStyle, low: () -> Float, clear: () -> Float, under: () -> Float, up: () -> Dp, taken: Dp, small: Boolean, modifier: Modifier = Modifier) {
    val lines = remember(cues) { linesOf(cues) }
    if (lines.isEmpty()) return
    BoxWithConstraints(modifier.fillMaxSize().clearAndSetSemantics {}) {
        val height = maxHeight
        // Sizes follow the window's height, but no taller than a 16:9 picture: a phone held upright
        // shows the picture as a short band, and text sized for its whole height would fill the screen.
        val unit = min(maxHeight, maxWidth * 9 / 16) / 720
        val margin = unit * MARGIN
        val density = LocalDensity.current
        fun fromTop() = with(density) { maxOf(margin.toPx() + low() - up().toPx(), under()) }
        // Up from the bottom by the Position setting, and further only as much as it takes to clear what's there.
        fun fromBottom() = with(density) { maxOf(margin.toPx() + low() + (height.toPx() - 2 * low()) * (100 - style.position.coerceIn(0, 100)) / 100 + up().toPx(), clear()) }
        val tall = remember { mutableStateMapOf<SubtitleSpot, Int>() }
        for ((spot, text) in lines) key(spot) {
            val place = when (spot) {
                SubtitleSpot.Top -> Modifier.align(Alignment.TopCenter).offset { IntOffset(-taken.roundToPx() / 2, fromTop().roundToInt()) }
                SubtitleSpot.Middle -> Modifier.align(Alignment.Center).offset { IntOffset(-taken.roundToPx() / 2, -up().roundToPx()) }
                SubtitleSpot.Bottom -> Modifier.align(Alignment.BottomCenter).offset { IntOffset(-taken.roundToPx() / 2, -fromBottom().roundToInt()) }
            }
            // The sheet can push the lines at the bottom up into the others. Those give way: it's at the bottom that people talk.
            val room = Modifier.onSizeChanged { tall[spot] = it.height }.graphicsLayer {
                val its = tall[spot] ?: 0
                val end = when (spot) {
                    SubtitleSpot.Top -> fromTop() + its
                    SubtitleSpot.Middle -> (height.toPx() + its) / 2 - up().toPx()
                    SubtitleSpot.Bottom -> 0f
                }
                val talk = if (SubtitleSpot.Bottom in lines) height.toPx() - fromBottom() - (tall[SubtitleSpot.Bottom] ?: 0) else Float.MAX_VALUE
                alpha = ((talk - end) / (unit * MARGIN / 2).toPx()).coerceIn(0f, 1f)
            }
            Lines(text, style, unit, (maxWidth - taken) * 0.9f, small, place.then(room))
        }
    }
}

@Composable
private fun Lines(lines: List<AnnotatedString>, style: SubtitleStyle, unit: Dp, width: Dp, small: Boolean, modifier: Modifier) {
    val density = LocalDensity.current
    val font = (if (small) unit * FONT else maxOf(unit * FONT, MIN_FONT)) * (style.size / 100f)
    val measurer = rememberTextMeasurer(cacheSize = 4)
    val look = with(density) {
        TextStyle(
            fontSize = font.toSp(),
            lineHeight = 1.25.em,
            fontWeight = if (style.bold) FontWeight.ExtraBold else FontWeight.SemiBold,
            fontStyle = if (style.italic) FontStyle.Italic else FontStyle.Normal,
            textAlign = TextAlign.Center,
        )
    }
    val boxed = style.background != SubtitleBackground.None
    val color = Color(0xFF000000 or style.color.rgb.toLong())
    // An outline goes around the letters: half of the stroke is under them.
    val outline = with(density) { (unit * style.outline).toPx() } * 2
    val drop = with(density) { (unit * style.shadow).toPx() }
    val shadow = if (boxed || drop <= 0f) Shadow.None else Shadow(Color.Black.copy(alpha = 0.5f), Offset(drop, drop), maxOf(1f, drop))
    Column(modifier, verticalArrangement = Arrangement.spacedBy(font * 0.1f), horizontalAlignment = Alignment.CenterHorizontally) {
        for (line in lines) {
            val laid = remember(line, look, width, density) { measurer.measure(line, look, constraints = Constraints(maxWidth = with(density) { width.roundToPx() })) }
            Box(
                if (!boxed) Modifier
                else Modifier.background(Color.Black.copy(alpha = style.background.alpha), BoxShape).padding(horizontal = font * 0.3f, vertical = font * 0.08f),
            ) {
                Canvas(with(density) { Modifier.size(laid.size.width.toDp(), laid.size.height.toDp()) }) {
                    val round = !boxed && outline > 0f
                    if (round) drawText(laid, Color.Black, shadow = shadow, drawStyle = Stroke(outline, join = StrokeJoin.Round))
                    // The text's paint keeps what it was told last, so the letters say everything themselves.
                    drawText(laid, color, shadow = if (round) Shadow.None else shadow, drawStyle = Fill)
                }
            }
        }
    }
}

private val BoxShape = RoundedCornerShape(4.dp)

/**
 * What styled lines (ASS) say. The shapes some draw aren't words, and a line that's there several times at once, for
 * the sake of an effect, is said once.
 */
@OptIn(UnstableApi::class)
internal fun asWords(cues: List<Cue>): List<Cue> = cues.filter { c -> c.text?.let { it.isNotBlank() && !SHAPE.containsMatchIn(it) } == true }.distinctBy { it.text.toString().trim() }

private val SHAPE = Regex("^\\s*m\\s+-?[\\d.]+\\s+-?[\\d.]+\\s+[mnlbspc]\\b")

/** The lines of text to draw at each spot, in the order they started. */
@OptIn(UnstableApi::class)
private fun linesOf(cues: List<Cue>): Map<SubtitleSpot, List<AnnotatedString>> {
    val out = LinkedHashMap<SubtitleSpot, MutableList<AnnotatedString>>()
    for (c in cues) {
        val text = c.text ?: continue
        val spot = subtitleSpot(c.line.takeIf { it != Cue.DIMEN_UNSET }, c.lineType == Cue.LINE_TYPE_NUMBER, c.lineAnchor == Cue.ANCHOR_TYPE_MIDDLE)
        var from = 0
        while (from <= text.length) {
            val end = text.indexOf('\n', from).let { if (it < 0) text.length else it }
            if (text.subSequence(from, end).isNotBlank()) out.getOrPut(spot) { ArrayList(2) } += styled(text, from, end)
            from = end + 1
        }
    }
    return out
}

/** A line with the bold, italic and underlined words the file marks. */
private fun styled(text: CharSequence, from: Int, to: Int): AnnotatedString = buildAnnotatedString {
    append(text.substring(from, to))
    if (text !is Spanned) return@buildAnnotatedString
    fun mark(span: Any, style: SpanStyle) {
        val a = maxOf(text.getSpanStart(span), from)
        val b = minOf(text.getSpanEnd(span), to)
        if (a < b) addStyle(style, a - from, b - from)
    }
    for (s in text.getSpans(from, to, StyleSpan::class.java)) {
        val bold = s.style and android.graphics.Typeface.BOLD != 0
        val italic = s.style and android.graphics.Typeface.ITALIC != 0
        mark(s, SpanStyle(fontWeight = if (bold) FontWeight.ExtraBold else null, fontStyle = if (italic) FontStyle.Italic else null))
    }
    for (s in text.getSpans(from, to, UnderlineSpan::class.java)) mark(s, SpanStyle(textDecoration = TextDecoration.Underline))
}
