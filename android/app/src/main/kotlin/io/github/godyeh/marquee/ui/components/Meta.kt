package io.github.godyeh.marquee.ui.components

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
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
fun MetaLine(it: Item, extra: List<String> = emptyList(), genres: Int = 3, modifier: Modifier = Modifier) {
    FlowRow(
        modifier,
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        verticalArrangement = Arrangement.spacedBy(MqSpace.sp1),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        it.communityRating?.takeIf { r -> r > 0 }?.let { r ->
            val v = String.format(Locale.US, "%.1f", r)
            Text("★ $v", color = MqColor.accent, style = MaterialTheme.typography.labelMedium, modifier = Modifier.semantics { contentDescription = "Rated $v" })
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
