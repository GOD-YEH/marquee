package io.github.godyeh.marquee.ui

import android.os.Build
import android.view.ViewTreeObserver
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.graphics.shadow.DropShadowPainter
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import kotlin.math.ceil

/*
 * Glass (docs/STANDARDS.md §2.4): what stays on screen while the page moves under it. It shows the page,
 * blurred; Android can do that from version 12, and before that the same panes are solid.
 */

private val CAN_BLUR = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

/** The blurred copy is drawn at a quarter of its size: nobody can tell, and it takes a sixteenth of the work. */
private const val SMALL = 0.25f

/** The page as it was last drawn, for the glass over it. */
class Backdrop internal constructor(internal val layer: GraphicsLayer) {
    internal var coords: LayoutCoordinates? = null
}

/** What the glass here has behind it ([BehindGlass]); null where that's nothing it could show. */
val LocalBackdrop = staticCompositionLocalOf<Backdrop?> { null }

/** Null where Android can't blur, and on a TV: the chips in most of them are too weak to do it in every frame. */
@Composable
fun rememberBackdrop(): Backdrop? {
    if (!CAN_BLUR || LocalMqLayout.current.tv) return null
    val layer = rememberGraphicsLayer()
    return remember(layer) { Backdrop(layer) }
}

/**
 * What's in here shows through the glass over it: the whole page, with its own background. Glass that is part of
 * the page itself is a plain pane: it would have to show itself, and Android's drawing goes down with that.
 */
@Composable
fun BehindGlass(modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    val backdrop = LocalBackdrop.current
    val drawn = if (backdrop == null) Modifier else Modifier.onPlaced { backdrop.coords = it }.drawWithContent {
        backdrop.layer.record { this@drawWithContent.drawContent() }
        drawLayer(backdrop.layer)
    }
    CompositionLocalProvider(LocalBackdrop provides null) { Box(drawn.then(modifier), content = content) }
}

/** Android's blur radius for a CSS blur of the same size (which is the standard deviation). */
private fun blurRadius(cssPx: Float) = (cssPx - 0.5f).coerceAtLeast(0f) / 0.57735f

/**
 * A pane of glass in [shape]: the page behind it, blurred, under the glass's own colour, light falling on it
 * from above, a hair of an edge, and a soft shadow around it. [thick] is for words over a page of words.
 */
@Composable
fun Modifier.glassy(shape: Shape, thick: Boolean = false): Modifier =
    floating(shape, high = thick).clip(shape).blurredPage(if (thick) MqColor.glassThick else MqColor.glass).glassLit(shape, thick)

/** The same pane where there's nothing to blur: over video, and what lies over the dimmed page. */
fun Modifier.solidGlass(shape: Shape, color: Color = MqColor.glassSolid, high: Boolean = false): Modifier =
    floating(shape, high).clip(shape).drawBehind { drawRect(color) }.glassLit(shape, thick = high)

@Composable
private fun Modifier.blurredPage(tint: Color): Modifier {
    val backdrop = LocalBackdrop.current ?: return drawBehind { drawRect(MqColor.glassSolid) }
    val layer = rememberGraphicsLayer()
    val density = LocalDensity.current
    val view = LocalView.current
    val here = remember { arrayOfNulls<LayoutCoordinates>(1) }
    DisposableEffect(backdrop, layer, density, view) {
        val blur = blurRadius(with(density) { 24.dp.toPx() } * SMALL)
        layer.renderEffect = BlurEffect(blur, blur, TileMode.Clamp)
        layer.colorFilter = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(1.5f) })
        // Scrolling moves what's behind without drawing anything again, so the copy is taken anew right
        // before each frame that is drawn. That doesn't cause frames of its own.
        val beforeDraw = ViewTreeObserver.OnPreDrawListener {
            copy(backdrop, here[0], layer, density)
            true
        }
        view.viewTreeObserver.addOnPreDrawListener(beforeDraw)
        onDispose { view.viewTreeObserver.removeOnPreDrawListener(beforeDraw) }
    }
    return onPlaced { here[0] = it }.drawBehind {
        scale(1f / SMALL, pivot = Offset.Zero) { drawLayer(layer) }
        drawRect(tint)
    }
}

private fun copy(from: Backdrop, here: LayoutCoordinates?, to: GraphicsLayer, density: Density) {
    val under = from.coords
    if (here == null || under == null || !here.isAttached || !under.isAttached) return
    val at = under.localPositionOf(here, Offset.Zero)
    val size = IntSize(ceil(here.size.width * SMALL).toInt(), ceil(here.size.height * SMALL).toInt())
    if (size.width == 0 || size.height == 0) return
    to.record(density, LayoutDirection.Ltr, size) {
        scale(SMALL, pivot = Offset.Zero) { translate(-at.x, -at.y) { drawLayer(from.layer) } }
    }
}

/** The light from above on a pane of glass, and its edge. The pane is clipped to [shape] already. */
private fun Modifier.glassLit(shape: Shape, thick: Boolean): Modifier = drawWithCache {
    val outline = Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@drawWithCache)) }
    // Half of each stroke lies outside the pane, where it's cut off.
    val hair = Stroke(2 * 0.5.dp.toPx().coerceAtLeast(1f))
    val top = Stroke(2 * 1.dp.toPx())
    val along = Brush.verticalGradient(0f to MqColor.glassTop, 1f to Color.Transparent, endY = (size.height / 2).coerceAtMost(16.dp.toPx()))
    // On a tall pane the light is over sooner than halfway down.
    val light = if (thick) Brush.verticalGradient(0f to Color.White.copy(alpha = 0.05f), 1f to Color.Transparent, endY = 60.dp.toPx()) else MqColor.glassLight
    onDrawWithContent {
        drawRect(light)
        drawContent()
        drawPath(outline, along, style = top)
        drawPath(outline, MqColor.glassEdge, style = hair)
    }
}

/** What floats casts a soft shadow around itself, not through itself. [high] is further up: a sheet, a note. */
fun Modifier.floating(shape: Shape, high: Boolean = false): Modifier = drawWithCache {
    val shadow = DropShadowPainter(
        shape,
        if (high) Shadow(radius = 48.dp, color = Color.Black, offset = DpOffset(0.dp, 16.dp), alpha = 0.46f)
        else Shadow(radius = 28.dp, color = Color.Black, offset = DpOffset(0.dp, 8.dp), alpha = 0.28f),
    )
    val me = Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@drawWithCache)) }
    onDrawBehind {
        clipPath(me, ClipOp.Difference) { with(shadow) { draw(size) } }
    }
}
