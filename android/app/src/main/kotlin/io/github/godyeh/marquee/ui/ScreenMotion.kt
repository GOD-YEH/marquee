package io.github.godyeh.marquee.ui

import androidx.activity.BackEventCompat
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.navigation.NavBackStackEntry
import io.github.godyeh.marquee.ui.theme.MqMotion

/**
 * Moving between screens (§2.6, §7), as on the web and the desktop:
 *  - opening something, both screens slide 28 dp to the left, the new one coming in just as the old one
 *    has gone; going back is the other way round;
 *  - with artwork to take along ([Carries]) the title page's picture does the moving, and the screens
 *    only fade behind it;
 *  - another tab only fades, since tabs sit side by side;
 *  - under a back gesture the screen goes with the finger ([enterHeld], [exitHeld]).
 *
 * With "Remove animations" on, one screen fades into the other. The header and the tab bar aren't part
 * of the screens, so they stay put.
 */
class ScreenMotion(private val slide: Int, private val reduced: Boolean, private val carries: Carries) {

    private fun AnimatedContentTransitionScope<NavBackStackEntry>.switchingTabs() = Tab.of(initialState) != Tab.of(targetState)

    fun enter(scope: AnimatedContentTransitionScope<NavBackStackEntry>, back: Boolean): EnterTransition = with(scope) {
        when {
            reduced -> fadeIn(MqMotion.fading(MqMotion.base, MqMotion.gap))
            carries.goesAlong(initialState, targetState, back) ->
                // The title page brings itself in (rememberFlight); the screen behind it only fades.
                if (back) behind() else EnterTransition.None
            switchingTabs() -> fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap))
            else -> fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap)) + slideInHorizontally(MqMotion.arriving(delay = MqMotion.gap)) { if (back) -slide else slide }
        }
    }

    fun exit(scope: AnimatedContentTransitionScope<NavBackStackEntry>, back: Boolean): ExitTransition = with(scope) {
        when {
            reduced -> fadeOut(MqMotion.fading(MqMotion.press))
            carries.goesAlong(initialState, targetState, back) -> when {
                back -> ExitTransition.None
                // Not before the picture has come over the banner's own.
                carries.overBanner -> fadeOut(MqMotion.fading(MqMotion.press, delay = 60))
                else -> fadeOut(MqMotion.fading())
            }
            switchingTabs() -> fadeOut(MqMotion.fading(MqMotion.press))
            else -> fadeOut(MqMotion.fading(MqMotion.press)) + slideOutHorizontally(MqMotion.arriving()) { if (back) slide else -slide }
        }
    }

    // A back gesture runs through the same time as far as the finger has come, so everything is spread
    // over all of it: the screen moves with the finger and is gone halfway, where the one before it
    // starts to show. NavHost has its own idea of this (it shrinks the screen), which the artwork on its
    // way back to its card would shrink with.

    fun enterHeld(scope: AnimatedContentTransitionScope<NavBackStackEntry>, edge: Int): EnterTransition = with(scope) {
        val shows = fadeIn(MqMotion.fading(MqMotion.slow - HALFWAY, HALFWAY))
        when {
            reduced -> shows
            carries.goesAlong(initialState, targetState, back = true) -> behind()
            switchingTabs() -> shows
            else -> shows + slideInHorizontally(tween(MqMotion.slow, easing = LinearEasing)) { -way(edge) }
        }
    }

    fun exitHeld(scope: AnimatedContentTransitionScope<NavBackStackEntry>, edge: Int): ExitTransition = with(scope) {
        val goes = fadeOut(MqMotion.fading(HALFWAY))
        when {
            reduced -> goes
            carries.goesAlong(initialState, targetState, back = true) -> ExitTransition.None
            switchingTabs() -> goes
            else -> goes + slideOutHorizontally(tween(MqMotion.slow, easing = LinearEasing)) { way(edge) }
        }
    }

    /** The screen a picture goes back to. Under the banner's it has to be all there in time ([BANNER_THERE_MS]). */
    private fun behind() = fadeIn(if (carries.overBanner) MqMotion.fading(BANNER_THERE_MS - 60, delay = 60) else MqMotion.fading(MqMotion.base, delay = 100))

    /** With the finger, which comes from the right when that's where the gesture started. */
    private fun way(edge: Int) = if (edge == BackEventCompat.EDGE_RIGHT) -2 * slide else 2 * slide

    private companion object {
        const val HALFWAY = 170
    }
}
