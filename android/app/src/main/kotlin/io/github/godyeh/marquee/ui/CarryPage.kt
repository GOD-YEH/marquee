package io.github.godyeh.marquee.ui

import androidx.compose.animation.EnterExitState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.snap
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.util.lerp
import io.github.godyeh.marquee.ui.components.rememberSeen
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqRadius
import kotlin.math.roundToInt

/**
 * Where a page is that goes back whole into the card it was opened from, [q] of the way there: the [frame] in the
 * window, how much smaller the page in it is ([scale]), and which [part] of the page the frame shows. The page always
 * fills the frame, whatever shape that has (src/transition.ts, `standing`).
 */
internal class Sheet(window: Size, card: Rect, q: Float, most: Float) {
    val frame: Rect
    val scale: Float
    val part: Rect

    init {
        val aside = bend(card.center.x - window.width / 2, card.center.y - window.height / 2, q, most)
        val size = Size(lerp(window.width, card.width, q), lerp(window.height, card.height, q))
        frame = Rect(Offset(card.left * q, card.top * q) + aside, size)
        val small = maxOf(card.width / window.width, card.height / window.height)
        scale = lerp(1f, small, q)
        part = Rect(Offset(window.width * small - card.width, window.height * small - card.height) * (q / 2 / scale), size / scale)
    }
}

/**
 * The page goes back whole once its own picture has been scrolled away (docs/STANDARDS.md §2.6): it turns into a
 * sheet, gets as small as the card it was opened from, and that one's picture is there as it lands. When the card
 * isn't there any more it only moves away.
 */
@Composable
fun Modifier.goesWhole(screen: Screen): Modifier {
    val carries = LocalNav.current.carries
    val carried = remember(screen) { carries.of(screen.entry.id) } ?: return this
    val t = screen.transition
    val goes = screen.leaving && carries.whole == screen.entry.id
    val left by t.animateFloat({ if (goes) carries.travels() else snap() }, label = "page") { if (it == EnterExitState.PostExit) 0f else 1f }
    val card by t.animateFloat({ if (goes) MqMotion.fading(MqMotion.base, delay = MqMotion.screen * 2 / 5) else snap() }, label = "card’s picture") { if (it == EnterExitState.PostExit) 1f else 0f }
    val there by t.animateFloat({ if (goes) MqMotion.fading() else snap() }, label = "gone") { if (it == EnterExitState.PostExit) 0f else 1f }
    if (!goes) return this
    val picture = rememberSeen(carried.art)
    val tone = headerOf(screen.entry).tone
    val most = with(LocalDensity.current) { BEND_MOST.toPx() }
    val round = with(LocalDensity.current) { MqRadius.sheet.toPx() }
    fun sheet(window: Size): Sheet? = carries.spot(carried)?.rect()?.let { Sheet(window, it, 1f - left, most) }
    return graphicsLayer {
        val s = sheet(size)
        if (s == null) {
            scaleX = lerp(0.94f, 1f, left)
            scaleY = scaleX
            alpha = there
            return@graphicsLayer
        }
        transformOrigin = TransformOrigin(0f, 0f)
        scaleX = s.scale
        scaleY = s.scale
        translationX = s.frame.left - s.part.left * s.scale
        translationY = s.frame.top - s.part.top * s.scale
        clip = true
        shape = Part(s.part, lerp(carried.corner, round, left) / s.scale)
    }.drawWithContent {
        val s = sheet(size)
        if (s != null) drawRect(tone)
        drawContent()
        if (s != null && picture != null && card > 0f) inTheMiddle(picture, s.part, carried.start.width / carried.start.height, card)
    }
}

/** A card's [picture] in the middle of [frame], as high as that and with the card's own [ratio]. */
private fun DrawScope.inTheMiddle(picture: ImageBitmap, frame: Rect, ratio: Float, alpha: Float) {
    val shown = Size(frame.height * ratio, frame.height)
    // As ContentScale.Crop has it.
    val k = minOf(picture.width / shown.width, picture.height / shown.height)
    val of = IntSize((shown.width * k).roundToInt(), (shown.height * k).roundToInt())
    drawImage(
        picture, srcOffset = IntOffset((picture.width - of.width) / 2, (picture.height - of.height) / 2), srcSize = of,
        dstOffset = IntOffset((frame.center.x - shown.width / 2).roundToInt(), frame.top.roundToInt()),
        dstSize = IntSize(shown.width.roundToInt(), shown.height.roundToInt()), alpha = alpha,
    )
}

private class Part(private val of: Rect, private val corner: Float) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density) = Outline.Rounded(RoundRect(of, CornerRadius(corner)))
}
