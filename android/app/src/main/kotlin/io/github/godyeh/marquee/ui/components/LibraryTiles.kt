package io.github.godyeh.marquee.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

/** Rows of equal tiles: two to a row on a phone, else as many as fit at 240 dp. */
@Composable
private fun <T> TileGrid(tiles: List<T>, tile: @Composable RowScope.(T) -> Unit) {
    val layout = LocalMqLayout.current
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = layout.pad)) {
        val gap = cardGap()
        val cols = if (layout.compact) 2 else ((maxWidth + gap) / (240.dp + gap)).toInt().coerceAtLeast(1)
        Column(verticalArrangement = Arrangement.spacedBy(gap)) {
            tiles.chunked(cols).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    row.forEach { tile(it) }
                    repeat(cols - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

/** Libraries as wide tiles: the library's art, darkened at the bottom under its name. Used on Home and Libraries. */
@Composable
fun LibraryTiles(libs: List<Item>) {
    val jf = LocalJf.current
    val nav = LocalNav.current
    val compact = LocalMqLayout.current.compact
    TileGrid(libs) { v ->
        Pressable(
            onClick = { nav.go(Routes.library(v.id, v.name, v.collectionType)) },
            label = v.name,
            shape = MqShape.art,
            scale = 0.98f,
            grows = 1.03f,
            modifier = Modifier.weight(1f).aspectRatio(16f / 9f),
        ) {
            Box(Modifier.fillMaxSize().artEdge(MqShape.art)) {
                Artwork(remember(jf, v) { jf.primary(v, 640) }, Modifier.fillMaxSize(), shape = null, wide = true)
                Box(Modifier.fillMaxSize().background(TileShade))
                Text(
                    v.name, color = Color.White, fontSize = if (compact) MqType.md else MqType.lg, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.align(Alignment.BottomStart).padding(horizontal = if (compact) MqSpace.sp3 else MqSpace.sp4, vertical = if (compact) 10.dp else 14.dp),
                )
            }
        }
    }
}

private val TileShade = Brush.verticalGradient(0.3f to Color.Transparent, 0.55f to Color.Black.copy(alpha = 0.18f), 1f to Color.Black.copy(alpha = 0.72f))

/** The tiles while the libraries are on their way. */
@Composable
fun SkeletonTiles(count: Int = 4) = TileGrid(List(count) { it }) { SkeletonBox(Modifier.weight(1f).aspectRatio(16f / 9f), MqShape.art) }
