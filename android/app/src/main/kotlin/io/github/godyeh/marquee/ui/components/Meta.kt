package io.github.godyeh.marquee.ui.components

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatDate
import io.github.godyeh.marquee.core.formatRuntime
import io.github.godyeh.marquee.core.seasonsLabel
import io.github.godyeh.marquee.core.yearLabel
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
import java.util.Locale
import kotlin.math.roundToInt

/** Items of a line, wrapping, with the gaps the meta lines have. */
@Composable
private fun MetaFlow(modifier: Modifier, content: @Composable () -> Unit) {
    val compact = LocalMqLayout.current.compact
    FlowRow(
        modifier,
        horizontalArrangement = Arrangement.spacedBy(if (compact) MqSpace.sp3 else MqSpace.sp4),
        verticalArrangement = Arrangement.spacedBy(if (compact) MqSpace.sp1 else MqSpace.sp2),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) { content() }
}

/**
 * The line under a title: which episode, rating, critics, date or year, age rating, length or seasons,
 * genres. With [whole] everything there is (a title page), else what fits a banner.
 */
@Composable
fun MetaLine(it: Item, modifier: Modifier = Modifier, whole: Boolean = false, genres: Int = 3) {
    MetaFlow(modifier) {
        if (whole) episodeLabel(it).takeIf { l -> l.isNotEmpty() }?.let { l -> MetaText(l) }
        it.communityRating?.takeIf { r -> r > 0 }?.let { r ->
            val v = String.format(Locale.US, "%.1f", r)
            Row(Modifier.clearAndSetSemantics { contentDescription = "Rated $v" }, verticalAlignment = Alignment.CenterVertically) {
                Icon(painterResource(R.drawable.ic_star), contentDescription = null, tint = MqColor.accent, modifier = Modifier.size(14.dp * textScale()))
                Spacer(Modifier.width(MqSpace.sp1))
                Text(v, color = MqColor.accent, fontSize = MqType.sm, fontWeight = FontWeight.Bold)
            }
        }
        if (whole) it.criticRating?.takeIf { r -> r > 0 }?.let { r -> MetaText("${r.roundToInt()}% critics", MqColor.muted) }
        (if (it.type == "Episode") formatDate(it.premiereDate) else yearLabel(it)).takeIf { d -> d.isNotEmpty() }?.let { d -> MetaText(d) }
        it.officialRating?.takeIf { r -> r.isNotEmpty() }?.let { r -> Pill(r) }
        if (it.type in Item.DIRECT_PLAY_TYPES) formatRuntime(it.runTimeTicks).takeIf { r -> r.isNotEmpty() }?.let { r -> MetaText(r) }
        if (it.type == "Series" && (it.childCount ?: 0) > 0) MetaText(seasonsLabel(it.childCount!!))
        it.genres.take(genres).forEach { g -> MetaText(g) }
    }
}

@Composable
private fun MetaText(text: String, color: Color = MqColor.text2) {
    Text(text, color = color, fontSize = MqType.sm, fontWeight = FontWeight.Medium)
}

/** Small outlined label: the age rating (`pill`). */
@Composable
fun Pill(text: String) {
    Text(
        text,
        color = MqColor.text2,
        style = MaterialTheme.typography.labelSmall,
        modifier = Modifier.border(1.dp, Color.White.copy(alpha = 0.35f), MqShape.xs).padding(horizontal = MqSpace.sp2, vertical = 1.dp),
    )
}

/** What a file is: 4K, HDR, 5.1 (`qbadge`). */
@Composable
fun Badges(badges: List<String>, modifier: Modifier = Modifier) {
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
        badges.forEach { b ->
            Text(
                b,
                color = MqColor.text2,
                fontSize = MqType.xs2,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(MqShape.xs).background(MqColor.fill2).padding(horizontal = MqSpace.sp2, vertical = 3.dp),
            )
        }
    }
}

/**
 * The title as its logo when there is one, else (or if the logo can't be loaded) as text in
 * [style]. A logo has the same room whatever its shape, and stands at the bottom of it, so nothing
 * under it moves when it comes in.
 */
@Composable
fun TitleLogo(name: String, logo: Art?, style: TextStyle, maxWidth: Dp, maxHeight: Dp, modifier: Modifier = Modifier) {
    var failed by remember(logo?.url) { mutableStateOf(false) }
    if (logo != null && !failed) {
        Box(modifier.widthIn(max = maxWidth).fillMaxWidth().height(maxHeight).semantics { heading() }, contentAlignment = Alignment.BottomStart) {
            AsyncImage(
                logo.url, contentDescription = name, modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Fit, alignment = Alignment.BottomStart, onError = { failed = true },
            )
        }
    } else {
        Text(name, style = style, color = MqColor.text, modifier = modifier.semantics { heading() })
    }
}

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
        if (long || open) MqButton(if (open) "Less" else "More", { open = !open }, kind = ButtonKind.Link, small = true)
    }
}
