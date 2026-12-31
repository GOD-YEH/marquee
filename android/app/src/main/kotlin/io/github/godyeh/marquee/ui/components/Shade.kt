package io.github.godyeh.marquee.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.ImageBitmapConfig
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.unit.LayoutDirection
import kotlin.math.ceil

/** The shades are painted this much smaller. They're soft all over, so larger again they look the same. */
private const val SMALL = 0.25f

/** What the stretched ones are painted at: a TV's screen, that much smaller. */
private val SCREEN = IntSize(480, 270)

/**
 * The shades [paint] lays over what's there, all of one [color]. With [once] they're painted a single time, small and
 * together, and from then on that's one picture over the rest. Each shade over the whole screen is another screen to
 * fill in every frame, and the graphics chip in most TVs can't fill many. They're painted anew when one of [keys]
 * changes, or the size they're for; ones that [stretch] have everything at a part of that size, and only grow with it.
 */
@Composable
internal fun Modifier.shades(once: Boolean, vararg keys: Any?, stretch: Boolean = false, color: () -> Color, alpha: () -> Float = { 1f }, paint: DrawScope.(Color) -> Unit): Modifier =
    // What draws again after every change of the page mustn't paint them again as well.
    this then when {
        !once -> Modifier.drawBehind { paint(color()) }
        stretch -> remember(*keys) { painted(SCREEN, Density(1f), LayoutDirection.Ltr, paint).let { all -> Modifier.drawBehind { lay(all, color(), alpha()) } } }
        else -> remember(*keys) {
            Modifier.drawWithCache {
                val all = painted(IntSize(ceil(size.width * SMALL).toInt(), ceil(size.height * SMALL).toInt()), Density(density * SMALL, fontScale), layoutDirection, paint)
                onDrawBehind { lay(all, color(), alpha()) }
            }
        }
    }

/** Only how much of the colour there is where: the colour of a page changes. */
private fun painted(size: IntSize, density: Density, direction: LayoutDirection, paint: DrawScope.(Color) -> Unit): ImageBitmap {
    val all = ImageBitmap(size.width.coerceAtLeast(1), size.height.coerceAtLeast(1), ImageBitmapConfig.Alpha8)
    CanvasDrawScope().draw(density, direction, Canvas(all), Size(all.width.toFloat(), all.height.toFloat())) { paint(Color.Black) }
    all.prepareToDraw()
    return all
}

private fun DrawScope.lay(all: ImageBitmap, color: Color, alpha: Float) = drawImage(
    all, dstSize = IntSize(ceil(size.width).toInt(), ceil(size.height).toInt()), alpha = alpha,
    colorFilter = ColorFilter.tint(color), filterQuality = FilterQuality.Low,
)
