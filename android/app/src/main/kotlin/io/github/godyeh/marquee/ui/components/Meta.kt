package io.github.godyeh.marquee.ui.components

import io.github.godyeh.marquee.R
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.formatRuntime
import io.github.godyeh.marquee.core.seasonsLabel
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import java.util.Locale

/** The meta line under a title: rating, year, age rating pill, length or seasons, genres. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MetaLine(it: Item, modifier: Modifier = Modifier, extra: List<String> = emptyList(), genres: Int = 3) {
    FlowRow(
        modifier,
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        verticalArrangement = Arrangement.spacedBy(MqSpace.sp1),
    ) {
        it.communityRating?.takeIf { r -> r > 0 }?.let { r ->
            val v = String.format(Locale.US, "%.1f", r)
            Row(Modifier.clearAndSetSemantics { contentDescription = "Rated $v" }, verticalAlignment = Alignment.CenterVertically) {
                Icon(painterResource(R.drawable.ic_star), contentDescription = null, tint = MqColor.accent, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(4.dp))
                Text(v, color = MqColor.accent, style = MaterialTheme.typography.labelMedium)
            }
        }
        it.productionYear?.let { y -> MetaText(y.toString()) }
        it.officialRating?.let { r -> Pill(r) }
        if (it.type in setOf("Movie", "Episode", "Video", "MusicVideo") && (it.runTimeTicks ?: 0) > 0) MetaText(formatRuntime(it.runTimeTicks))
        if (it.type == "Series" && (it.childCount ?: 0) > 0) MetaText(seasonsLabel(it.childCount!!))
        extra.forEach { e -> MetaText(e) }
        it.genres.take(genres).forEach { g -> MetaText(g) }
    }
}

@Composable
private fun MetaText(text: String) {
    Text(text, color = MqColor.text3, style = MaterialTheme.typography.labelMedium)
}

/** Small outlined label: age rating, 4K, HDR, 5.1 (`pill`). */
@Composable
fun Pill(text: String) {
    Text(
        text,
        color = MqColor.text3,
        style = MaterialTheme.typography.labelSmall,
        modifier = Modifier.border(1.dp, MqColor.text3.copy(alpha = 0.5f), MqShape.xs).padding(horizontal = 6.dp, vertical = 1.dp),
    )
}

/**
 * The title as its logo when there is one, else (or if the logo can't be loaded) as text in
 * [style]. A logo that fails would otherwise leave a blank space where the title belongs.
 */
@Composable
fun TitleLogo(name: String, logo: String?, style: TextStyle, maxWidth: Dp, maxHeight: Dp) {
    var failed by remember(logo) { mutableStateOf(false) }
    if (logo != null && !failed) {
        AsyncImage(
            logo,
            name,
            Modifier.widthIn(max = maxWidth).heightIn(max = maxHeight).semantics { heading() },
            contentScale = ContentScale.Fit,
            alignment = Alignment.BottomStart,
            onError = { failed = true },
        )
    } else {
        Text(name, style = style, color = MqColor.text, modifier = Modifier.semantics { heading() })
    }
}
