package io.github.godyeh.marquee.ui.components

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.english
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatDate
import io.github.godyeh.marquee.core.formatRuntime
import io.github.godyeh.marquee.core.seasonsLabel
import io.github.godyeh.marquee.core.yearLabel
import io.github.godyeh.marquee.ui.Says
import io.github.godyeh.marquee.ui.Telling
import io.github.godyeh.marquee.ui.screens.windowHeight
import io.github.godyeh.marquee.ui.tellsFact
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
import kotlin.math.roundToInt

/** One thing known about something: [what] it is and how it reads. [star] puts a star before it, and [said] is how a screen reader says it. */
class Fact(val what: String, val text: String, val star: Boolean = false, val said: String? = null)

/** Before every fact there's a dot in a place this wide; the first one's, on every line, is cut off with the edge. */
private val DOT = 18.dp

/**
 * A line of facts with dots between (components/Facts.tsx), such as what's known about a title: "8.2 · 2024 ·
 * 1h 52m · Drama, Mystery". Empty ones are left out, and a line that wraps never starts or ends with a dot.
 * With [telling] they go along between one of Home's picks and its page, where [before] is what the pick said.
 */
@Composable
fun Facts(
    of: List<Fact?>,
    modifier: Modifier = Modifier,
    color: Color = MqColor.text2,
    size: TextUnit = MqType.sm,
    weight: FontWeight = FontWeight.Medium,
    telling: Telling? = null,
    before: List<Fact?> = emptyList(),
) {
    val facts = of.filterNotNull().filter { it.text.isNotEmpty() }
    if (facts.isEmpty()) return
    FlowRow(
        modifier.clipToBounds().layout { line, space ->
            val dot = DOT.roundToPx()
            val all = line.measure(space.copy(minWidth = 0, maxWidth = if (space.hasBoundedWidth) space.maxWidth + dot else space.maxWidth))
            layout((all.width - dot).coerceAtLeast(0), all.height) { all.place(-dot, 0) }
        },
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        facts.forEach { f ->
            Row(
                (if (telling != null) Modifier.tellsFact(telling, f.what) else Modifier).then(if (f.said != null) Modifier.clearAndSetSemantics { contentDescription = f.said } else Modifier),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Spacer(Modifier.size(DOT).drawBehind { drawCircle(MqColor.dim, 1.5.dp.toPx()) })
                if (f.star) {
                    Icon(painterResource(R.drawable.ic_star), contentDescription = null, tint = MqColor.accent, modifier = Modifier.size(14.dp * textScale()))
                    Spacer(Modifier.width(5.dp))
                }
                Turning(telling, Says.FACT + f.what, before.firstOrNull { b -> b?.what == f.what }?.text?.takeIf { it != f.text }, f.text) { text, m ->
                    Text(text, color = if (f.star) MqColor.text else color, fontSize = size, fontWeight = if (f.star) FontWeight.SemiBold else weight, lineHeight = 1.57.em, modifier = m)
                }
            }
        }
    }
}

private fun stars(it: Item): Fact? = it.communityRating?.takeIf { r -> r > 0 }?.let { r -> english("%.1f", r) }?.let { r -> Fact("stars", r, star = true, said = "Rated $r out of 10") }

/** What fits a banner: rating, year, length or seasons, two genres, age rating. */
fun bannerFacts(it: Item): List<Fact?> = listOf(
    stars(it),
    it.productionYear?.let { y -> Fact("year", y.toString()) },
    if (it.type == "Movie") Fact("length", formatRuntime(it.runTimeTicks)) else seasons(it),
    Fact("genres", it.genres.take(2).joinToString(", ")),
    it.officialRating?.let { r -> Fact("rated", r) },
)

/** Everything there is on a title's own page. [marked] has its age rating among the marks under it. */
fun titleFacts(it: Item, marked: Boolean): List<Fact?> = listOf(
    if (it.type == "Episode") Fact("episode", episodeLabel(it)) else null,
    stars(it),
    it.criticRating?.takeIf { r -> r > 0 }?.let { r -> Fact("critics", "${r.roundToInt()}% critics") },
    Fact("year", if (it.type == "Episode") formatDate(it.premiereDate) else yearLabel(it)),
    if (it.type != "Series") Fact("length", formatRuntime(it.runTimeTicks)) else null,
    seasons(it),
    Fact("genres", it.genres.take(3).joinToString(", ")),
    if (marked) null else it.officialRating?.let { r -> Fact("rated", r) },
)

/** What a card on a TV is about, over the rows: an episode's number and name under its show's, else what a banner says. */
fun stageFacts(it: Item): List<Fact?> = when (it.type) {
    "Episode" -> listOf(Fact("episode", listOf(episodeLabel(it), it.name).filter { s -> s.isNotEmpty() }.joinToString(" · ")), Fact("length", formatRuntime(it.runTimeTicks)), Fact("year", formatDate(it.premiereDate)))
    "Season" -> listOf(Fact("season", it.name)) + bannerFacts(it)
    else -> bannerFacts(it)
}

private fun seasons(it: Item): Fact? = it.childCount?.takeIf { n -> n > 0 && it.type == "Series" }?.let { n -> Fact("seasons", seasonsLabel(n)) }

/**
 * [now], drawn by [content]. While it's on its way between one of Home's picks, which says less ([before]), and its
 * page, that's under it, and the rest of it comes in over it.
 */
@Composable
fun Turning(telling: Telling?, what: String, before: String?, now: String, content: @Composable (String, Modifier) -> Unit) {
    val f = telling?.flight
    if (f == null || before == null) return content(now, Modifier)
    Box {
        content(before, Modifier.clearAndSetSemantics {}.graphicsLayer { alpha = if (f.comesAlong(what)) 1f else 0f })
        content(now, Modifier.graphicsLayer { alpha = if (f.comesAlong(what)) f.turned else 1f })
    }
}

/** Quiet marks after the facts: what it's rated, and the picture and sound it comes in. [waits] while that isn't known. */
@Composable
fun Marks(of: List<String>, modifier: Modifier = Modifier, waits: Boolean = false) {
    if (of.isEmpty() && !waits) return
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val height = 20.dp * textScale()
        of.forEach { m ->
            Box(Modifier.height(height).border(1.dp, Color.White.copy(alpha = 0.28f), MqShape.xs).padding(horizontal = 6.dp), contentAlignment = Alignment.Center) {
                Text(m, color = MqColor.text2, fontSize = MqType.xs2, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
        }
        if (waits) listOf(32.dp, 40.dp, 48.dp).forEach { SkeletonBox(Modifier.size(it, height)) }
    }
}

/** Between a title's name and what's under it. */
@Composable
fun nameGap(): Dp = LocalMqLayout.current.run { if (compact) MqSpace.sp4 else if (tv) MqSpace.sp3 else MqSpace.sp5 }

/**
 * A title's name on its picture: its logo when there is one, else (or if the logo can't be loaded) in
 * letters, smaller for a long name or an episode's. A logo has the same room whatever its shape, and stands
 * at the bottom of it, so nothing under it moves when it comes in.
 */
@Composable
fun TitleLogo(name: String, logo: Art?, modifier: Modifier = Modifier, episode: Boolean = false) {
    val layout = LocalMqLayout.current
    var failed by rememberFailed(logo?.url)
    val under = nameGap()
    if (logo != null && !failed) {
        val width = if (layout.compact) layout.width * 0.72f else minOf(460.dp, layout.width * 0.4f)
        val window = windowHeight()
        // On a low screen the lines under it take most of what's left below the header, and on a TV the rows do.
        val height = if (layout.compact) 116.dp else minOf(160.dp, window * if (window <= 480.dp) 0.15f else if (layout.tv) 0.13f else 0.2f)
        Box(modifier.padding(bottom = under).widthIn(max = width).fillMaxWidth().height(height).semantics { heading() }, contentAlignment = Alignment.BottomStart) {
            AsyncImage(
                logo.url, contentDescription = name, modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Fit, alignment = Alignment.BottomStart, onError = { failed = true },
            )
        }
    } else {
        val vw = layout.width.value / 100
        val small = episode || name.length > LONG_NAME
        val size = if (layout.compact) if (small) 30f else 32f else if (small) (3.2f * vw).coerceIn(30f, 44f) else (4.4f * vw).coerceIn(36f, 60f)
        Text(name, style = MaterialTheme.typography.displayLarge.copy(fontSize = size.sp), color = MqColor.text, modifier = modifier.padding(bottom = under).semantics { heading() })
    }
}

private const val LONG_NAME = 28

/** A long text cut to a few [lines], with More to read the rest (components/Clamp.tsx). */
@Composable
fun Clamp(text: String, lines: Int, style: TextStyle, color: Color, modifier: Modifier = Modifier) {
    var open by rememberSaveable(text) { mutableStateOf(false) }
    // Whether there's more than what's shown; known once it has been laid out.
    var long by remember(text, lines) { mutableStateOf(false) }
    Column(modifier) {
        Text(
            text, style = style, color = color,
            maxLines = if (open) Int.MAX_VALUE else lines,
            overflow = TextOverflow.Ellipsis,
            onTextLayout = { if (!open) long = it.hasVisualOverflow },
            modifier = Modifier.animateContentSize(MqMotion.moving(MqMotion.base)),
        )
        if (long || open) MqButton(if (open) "Less" else "More", { open = !open }, kind = ButtonKind.Link)
    }
}
