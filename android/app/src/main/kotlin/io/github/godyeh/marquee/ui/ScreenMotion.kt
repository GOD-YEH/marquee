package io.github.godyeh.marquee.ui

import android.graphics.Bitmap
import androidx.activity.BackEventCompat
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.Transition
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.unit.IntSize
import androidx.navigation.NavBackStackEntry
import io.github.godyeh.marquee.ui.theme.MqMotion
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * Moving between screens (§2.6, §7), as on the web and the desktop. Deeper is closer:
 *  - opening something goes towards it: the old screen comes nearer and is gone, the new one comes up from
 *    behind it. Going back moves away again, the same way round;
 *  - with something to take along ([Carries]) the title page's picture does the moving, or on the way back the
 *    whole page ([goesWhole]), and the screen behind it moves about the card;
 *  - another tab only fades, since tabs sit side by side;
 *  - under a back gesture the screen goes with the finger ([enterHeld], [exitHeld]).
 *
 * A TV has to build the next page and paint both at once for that, which is too much for most. There the old page goes
 * into the colour behind it, and the new one comes out of it ([givesWay]): only one of them is ever painted, with no layer.
 * A picture that both have in the same place stays.
 *
 * With "Remove animations" on, one screen fades into the other. The header and the tab bar aren't part
 * of the screens, so they stay put. [slide] is how far a screen goes with the finger, in pixels.
 */
class ScreenMotion(private val slide: Int, private val reduced: Boolean, private val carries: Carries, private val tv: Boolean) {

    private fun AnimatedContentTransitionScope<NavBackStackEntry>.switchingTabs() = Tab.of(initialState) != Tab.of(targetState)
    private fun AnimatedContentTransitionScope<NavBackStackEntry>.takesAlong(back: Boolean) = carries.takesAlong(initialState, targetState, back)

    fun enter(scope: AnimatedContentTransitionScope<NavBackStackEntry>, back: Boolean): EnterTransition = with(scope) {
        carries.held = false
        if (tv) {
            carries.stays = takesAlong(back) && carries.overBanner
            carries.takeNothing()
            return EnterTransition.None
        }
        if (reduced) return fadeIn(MqMotion.fading(MqMotion.base, MqMotion.gap)).also { carries.takeNothing() }
        when {
            takesAlong(back) -> if (back) behind() else EnterTransition.None // rememberFlight brings the page in
            switchingTabs() -> fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap))
            else -> fadeIn(MqMotion.fading(MqMotion.base, MqMotion.press)) + scaleIn(MqMotion.settling(), if (back) NEAR else BEHIND)
        }
    }

    fun exit(scope: AnimatedContentTransitionScope<NavBackStackEntry>, back: Boolean): ExitTransition = with(scope) {
        if (tv) return ExitTransition.KeepUntilTransitionsFinished
        if (reduced) return fadeOut(MqMotion.fading(MqMotion.press))
        when {
            takesAlong(back) -> when {
                back -> ExitTransition.None
                // Its words go along, so it stays where it is, and goes only once the picture has come over its own.
                carries.overBanner -> fadeOut(MqMotion.fading(MqMotion.press, delay = OVER_BANNER_MS))
                else -> fadeOut(MqMotion.fading(MqMotion.base)) + scaleOut(MqMotion.settling(), NEAR, carries.about())
            }
            switchingTabs() -> fadeOut(MqMotion.fading(MqMotion.press))
            else -> fadeOut(MqMotion.fading()) + scaleOut(MqMotion.settling(), if (back) AWAY else NEAR)
        }
    }

    // A back gesture runs through the same time as far as the finger has come, so everything is spread
    // over all of it: the screen moves with the finger and is gone halfway, where the one before it
    // starts to show. NavHost has its own idea of this, which the artwork on its way back to its card
    // would shrink with.

    fun enterHeld(scope: AnimatedContentTransitionScope<NavBackStackEntry>, edge: Int): EnterTransition = with(scope) {
        if (tv) return enter(this, back = true)
        carries.held = true
        val shows = fadeIn(MqMotion.fading(MqMotion.screen - HALFWAY, HALFWAY))
        when {
            reduced -> shows.also { carries.takeNothing() }
            takesAlong(back = true) -> behind()
            switchingTabs() -> shows
            else -> shows + slideInHorizontally(held()) { -way(edge) } + scaleIn(held(), NEAR)
        }
    }

    fun exitHeld(scope: AnimatedContentTransitionScope<NavBackStackEntry>, edge: Int): ExitTransition = with(scope) {
        if (tv) return exit(this, back = true)
        val goes = fadeOut(MqMotion.fading(HALFWAY))
        when {
            reduced -> goes
            takesAlong(back = true) -> ExitTransition.None
            switchingTabs() -> goes
            else -> goes + slideOutHorizontally(held()) { way(edge) } + scaleOut(held(), AWAY)
        }
    }

    /** The screen that something goes back to. Home's pick, whose words go back too, stays where it is. */
    private fun behind() =
        if (carries.overBanner) fadeIn(MqMotion.fading(MqMotion.fast, delay = MqMotion.gap)) else fadeIn(MqMotion.fading(MqMotion.base)) + scaleIn(carries.travels(), NEAR, carries.about())

    /** With the finger, which comes from the right when that's where the gesture started. */
    private fun way(edge: Int) = if (edge == BackEventCompat.EDGE_RIGHT) -2 * slide else 2 * slide

    private fun <T> held() = tween<T>(MqMotion.screen, easing = LinearEasing)

    private companion object {
        /** How large a screen is that has come nearer, that is still behind, and that moves away. */
        const val NEAR = 1.06f
        const val BEHIND = 0.96f
        const val AWAY = 0.94f
        const val HALFWAY = MqMotion.screen * 9 / 20
    }
}

/** On a TV, how a screen comes and goes: under the [page]'s colour, which is what a fade over it looks like. */
@Composable
internal fun Modifier.givesWay(transition: Transition<EnterExitState>, page: State<Color>, carries: Carries): Modifier {
    // Both screens count through the same time, so that the second is painted from the very frame the first isn't.
    val there = transition.animateFloat({ MqMotion.fading(GOES_MS + MqMotion.base) }, label = "gives way") { if (it == EnterExitState.Visible) 1f else 0f }
    val leaving = transition.targetState == EnterExitState.PostExit
    return drawWithContent {
        val at = if (leaving) 1f - there.value else there.value
        if (leaving == at >= TURNS) return@drawWithContent
        drawContent()
        val cover = if (leaving) at / TURNS else (1f - at) / (1f - TURNS)
        if (cover > 0f) if (carries.stays) coverWords(page.value, cover) else drawRect(page.value, alpha = cover)
    }
}

/** Covers what's beside and under a picture that stays: the words on its left, and the rows. */
private fun DrawScope.coverWords(c: Color, alpha: Float) =
    drawImage(BesidePicture, dstSize = IntSize(ceil(size.width).toInt(), ceil(size.height).toInt()), alpha = alpha, colorFilter = ColorFilter.tint(c), filterQuality = FilterQuality.Low)

/** How much of it is covered where: one small picture, drawn as large as the window, for two shades over each other would show where they meet. */
private val BesidePicture: ImageBitmap by lazy {
    val w = 160
    val h = 90
    fun soft(from: Float, to: Float, at: Float) = ((at - from) / (to - from)).coerceIn(0f, 1f).let { it * it * (3 - 2 * it) }
    val px = IntArray(w * h) {
        val seen = soft(0.58f, 0.86f, (it % w + 0.5f) / w) * soft(0.54f, 0.2f, (it / w + 0.5f) / h)
        ((1f - seen) * 255).roundToInt() shl 24
    }
    Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888).asImageBitmap()
}

/** How long the old screen takes to go, and what part of the whole that is. */
private const val GOES_MS = MqMotion.press + 10
private const val TURNS = GOES_MS / (GOES_MS + MqMotion.base).toFloat()
