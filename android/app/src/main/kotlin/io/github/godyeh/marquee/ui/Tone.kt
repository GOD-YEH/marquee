package io.github.godyeh.marquee.ui

import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.blurColour
import io.github.godyeh.marquee.core.pageTone
import io.github.godyeh.marquee.ui.theme.MqColor

/*
 * The page's colour (docs/STANDARDS.md §2.1), the counterpart of --bg-rgb on the web: near-black, and on a
 * title's page turned a little towards its artwork's colour, which the server's BlurHash tells before the
 * picture is here. What fades into the page goes by it, so the whole screen follows.
 */

/** The page's colour now. Read while drawing, so nothing is composed again as it changes. */
val LocalPage = staticCompositionLocalOf<State<Color>> { mutableStateOf(MqColor.bg) }

/** The page's colour for this artwork: the usual one when the server doesn't say what colour it is. */
fun pageColor(art: Art?): Color = blurColour(art?.hash)?.let { Color(0xFF000000 or pageTone(it).toLong()) } ?: MqColor.bg

/** The page's colour fading out towards the top or the bottom, as the web's gradients do: [stops] are how much of it is left where. */
internal fun fade(page: Color, vararg stops: Pair<Float, Float>, startY: Float = 0f, endY: Float = Float.POSITIVE_INFINITY): Brush =
    Brush.verticalGradient(*Array(stops.size) { i -> stops[i].first to page.copy(alpha = stops[i].second) }, startY = startY, endY = endY)
