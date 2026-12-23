package io.github.godyeh.marquee.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.remember
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.toRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.util.lerp
import io.github.godyeh.marquee.ui.components.BannerCrop
import kotlin.math.roundToInt

/*
 * The player opens with a title's artwork, and Home's pick and a title's own page have the same picture on the
 * screen, though hardly ever at the same place. So it would be there twice for a moment. Instead the player has
 * it where the page had it, and takes it from there to its own place (src/web/fromPage.ts).
 */

/** Where in a [window] of that size a page had a picture on the screen, enlarged as it was. */
data class OnPage(val at: Rect, val window: IntSize)

/** One of the pictures that fill the top of a page. */
@Stable
internal class PagePicture(val url: String) {
    var coords: LayoutCoordinates? = null

    /** Null when too little of it can be seen for the eye to follow it. */
    fun where(): OnPage? {
        val here = coords?.takeIf { it.isAttached } ?: return null
        val root = here.findRootCoordinates()
        val at = root.localBoundingBoxOf(here, clipBounds = false)
        val seen = here.boundsInRoot()
        return OnPage(at, root.size).takeIf { at.width > 0f && seen.width * seen.height >= 0.3f * minOf(at.width * at.height, root.size.width.toFloat() * root.size.height) }
    }
}

/** For a page's large picture itself, under what enlarges or moves it: the player can take it over from there. */
@Composable
internal fun Modifier.pagePicture(url: String?): Modifier {
    val pictures = LocalNav.current.pictures
    if (url == null) return this
    val it = remember(url) { PagePicture(url) }
    DisposableEffect(it) {
        pictures += it
        onDispose { pictures -= it }
    }
    return then(remember(it) { Modifier.onPlaced { c -> it.coords = c } })
}

/** All of a picture [ratio] times as wide as it's high that fills [frame], which cuts off some of it. */
internal fun covering(frame: Rect, ratio: Float, crop: BiasAlignment): Rect {
    val w = maxOf(frame.width, frame.height * ratio)
    val h = w / ratio
    val x = frame.left + (frame.width - w) * (1 + crop.horizontalBias) / 2
    val y = frame.top + (frame.height - h) * (1 + crop.verticalBias) / 2
    return Rect(x, y, x + w, y + h)
}

/**
 * A picture as large as it takes to fill the window, on its way there: at 0 it's where the page had it, at 1 at
 * its place. It's laid out whole, since more of it shows on the way. In a window that has turned meanwhile it's
 * at its place.
 */
internal fun Modifier.comesFrom(page: OnPage, ratio: Float, way: () -> Float): Modifier = layout { measurable, constraints ->
    val window = IntSize(constraints.maxWidth, constraints.maxHeight)
    val to = covering(window.toSize().toRect(), ratio, BiasAlignment(0f, 0f))
    val from = if (window == page.window) covering(page.at, ratio, BannerCrop) else to
    val it = measurable.measure(Constraints.fixed(to.width.roundToInt(), to.height.roundToInt()))
    layout(window.width, window.height) {
        it.placeWithLayer(to.left.roundToInt(), to.top.roundToInt()) {
            val p = way()
            scaleX = lerp(from.width / to.width, 1f, p)
            scaleY = scaleX
            translationX = lerp(from.center.x - to.center.x, 0f, p)
            translationY = lerp(from.center.y - to.center.y, 0f, p)
        }
    }
}
