package io.github.godyeh.marquee.ui

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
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
 *  - another tab only fades, since tabs sit side by side.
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
                if (back) fadeIn(MqMotion.fading(MqMotion.base, delay = 100)) else EnterTransition.None
            switchingTabs() -> fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap))
            else -> fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap)) + slideInHorizontally(MqMotion.arriving(delay = MqMotion.gap)) { if (back) -slide else slide }
        }
    }

    fun exit(scope: AnimatedContentTransitionScope<NavBackStackEntry>, back: Boolean): ExitTransition = with(scope) {
        when {
            reduced -> fadeOut(MqMotion.fading(MqMotion.press))
            carries.goesAlong(initialState, targetState, back) -> if (back) ExitTransition.None else fadeOut(MqMotion.fading())
            switchingTabs() -> fadeOut(MqMotion.fading(MqMotion.press))
            else -> fadeOut(MqMotion.fading(MqMotion.press)) + slideOutHorizontally(MqMotion.arriving()) { if (back) slide else -slide }
        }
    }
}
