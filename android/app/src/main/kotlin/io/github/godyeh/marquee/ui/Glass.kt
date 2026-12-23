package io.github.godyeh.marquee.ui

import android.os.Build
import android.view.ViewTreeObserver
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.theme.MqColor
import kotlin.math.ceil

/*
 * Glass (docs/STANDARDS.md §2.1): the header and the tab bar show the page under them, blurred. Android
 * can blur from version 12; before that the same panels are nearly solid.
 */

private val CAN_BLUR = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

/** The blurred copy is drawn at a quarter of its size: nobody can tell, and it takes a sixteenth of the work. */
private const val SMALL = 0.25f

/** The page as it was last drawn, for the glass over it. */
class Backdrop internal constructor(internal val layer: GraphicsLayer) {
    internal var coords: LayoutCoordinates? = null
}

val LocalBackdrop = staticCompositionLocalOf<Backdrop?> { null }

/** Null where Android can't blur. */
@Composable
fun rememberBackdrop(): Backdrop? {
    if (!CAN_BLUR) return null
    val layer = rememberGraphicsLayer()
    return remember(layer) { Backdrop(layer) }
}

/** What's in here shows through the glass over it. */
fun Modifier.behindGlass(backdrop: Backdrop?): Modifier = if (backdrop == null) this else
    onPlaced { backdrop.coords = it }.drawWithContent {
        backdrop.layer.record { this@drawWithContent.drawContent() }
        drawLayer(backdrop.layer)
    }

/** Android's blur radius for a CSS blur of the same size (which is the standard deviation). */
private fun blurRadius(cssPx: Float) = (cssPx - 0.5f).coerceAtLeast(0f) / 0.57735f

/**
 * Glass in [shape]: the page behind it, blurred, under [tint]; where that isn't possible, [solid].
 * [shown] fades it, and while that's 0 it costs nothing.
 */
@Composable
fun Modifier.glass(shape: Shape, tint: Color, solid: Color, shown: () -> Float = { 1f }): Modifier {
    val backdrop = LocalBackdrop.current
        ?: return clip(shape).drawBehind { drawRect(solid, alpha = shown()) }
    val layer = rememberGraphicsLayer()
    val density = LocalDensity.current
    val view = LocalView.current
    val here = remember { arrayOfNulls<LayoutCoordinates>(1) }
    DisposableEffect(backdrop, layer, density, view) {
        val blur = blurRadius(with(density) { 24.dp.toPx() } * SMALL)
        layer.renderEffect = BlurEffect(blur, blur, TileMode.Clamp)
        layer.colorFilter = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(1.4f) })
        // Scrolling moves what's behind without drawing anything again, so the copy is taken anew right
        // before each frame that is drawn. That doesn't cause frames of its own.
        val beforeDraw = ViewTreeObserver.OnPreDrawListener {
            copy(backdrop, here[0], layer, density, shown())
            true
        }
        view.viewTreeObserver.addOnPreDrawListener(beforeDraw)
        onDispose { view.viewTreeObserver.removeOnPreDrawListener(beforeDraw) }
    }
    return onPlaced { here[0] = it }.clip(shape).drawBehind {
        val a = shown()
        if (a <= 0f) return@drawBehind
        layer.alpha = a
        scale(1f / SMALL, pivot = Offset.Zero) { drawLayer(layer) }
        drawRect(tint, alpha = a)
    }
}

private fun copy(from: Backdrop, here: LayoutCoordinates?, to: GraphicsLayer, density: Density, shown: Float) {
    val page = from.coords
    if (shown <= 0f || here == null || page == null || !here.isAttached || !page.isAttached) return
    val at = page.localPositionOf(here, Offset.Zero)
    val size = IntSize(ceil(here.size.width * SMALL).toInt(), ceil(here.size.height * SMALL).toInt())
    if (size.width == 0 || size.height == 0) return
    to.record(density, LayoutDirection.Ltr, size) {
        drawRect(MqColor.bg)
        scale(SMALL, pivot = Offset.Zero) { translate(-at.x, -at.y) { drawLayer(from.layer) } }
    }
}

/** The light from above on a pane of glass, and its thin edge. */
fun Modifier.glassSheen(shape: Shape): Modifier = drawBehind { drawRect(MqColor.glassSheen) }.drawWithContent {
    drawContent()
    val edge = Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@drawWithContent)) }
    drawPath(edge, MqColor.hair, style = androidx.compose.ui.graphics.drawscope.Stroke(1f.coerceAtLeast(0.5.dp.toPx())))
}

/** What floats over the page casts a soft shadow around itself, not through itself. */
@Composable
fun BoxScope.FloatShadow(shape: Shape, y: Int = 12, radius: Int = 40, alpha: Float = 0.5f) {
    Box(
        Modifier
            .matchParentSize()
            .drawWithContent {
                val me = Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@drawWithContent)) }
                clipPath(me, ClipOp.Difference) { this@drawWithContent.drawContent() }
            }
            .dropShadow(shape, Shadow(radius = radius.dp, color = Color.Black, offset = DpOffset(0.dp, y.dp), alpha = alpha)),
    )
}

/** Over artwork the header has no glass, only a shade that makes its buttons readable. */
internal val HeaderShade = Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.55f), Color.Transparent))

internal val Clear = SolidColor(Color.Transparent)
