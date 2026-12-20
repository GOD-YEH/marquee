package io.github.godyeh.marquee.ui

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.navigation.NavBackStackEntry
import io.github.godyeh.marquee.ui.theme.MqMotion

/**
 * Moving between screens (§2.6, §7), as on desktop: the new screen fades in over 380 ms while
 * sliding 28 dp, from the right going forward and from the left going back, and the old one fades
 * out quickly so the two never blur together. Switching tabs is a plain fade: tabs sit side by
 * side, not forward or back. With reduced motion there's no slide, only the fades.
 */
class ScreenMotion(private val density: Density, private val reduced: Boolean) {
    private val slide get() = with(density) { 28.dp.roundToPx() }

    private fun AnimatedContentTransitionScope<NavBackStackEntry>.switchingTabs() = Tab.of(initialState) != Tab.of(targetState)

    fun enter(scope: AnimatedContentTransitionScope<NavBackStackEntry>, back: Boolean): EnterTransition = with(scope) {
        val fade = fadeIn(tween(if (switchingTabs()) MqMotion.fade else SCREEN, easing = MqMotion.ease))
        if (reduced || switchingTabs()) fade
        else fade + slideInHorizontally(tween(SCREEN, easing = MqMotion.ease)) { if (back) -slide else slide }
    }

    fun exit(scope: AnimatedContentTransitionScope<NavBackStackEntry>, back: Boolean): ExitTransition = with(scope) {
        val fade = fadeOut(tween(if (back) BACK_OUT else OUT, easing = MqMotion.ease))
        // Going back, the screen you leave also slides away to the right, so the system's
        // predictive back gesture has something to follow.
        if (reduced || switchingTabs() || !back) fade
        else fade + slideOutHorizontally(tween(BACK_OUT, easing = MqMotion.ease)) { slide }
    }

    private companion object {
        /** Between screens (§2.6). */
        const val SCREEN = 380

        /** The screen you leave fades out this fast, so the two hardly overlap. */
        const val OUT = 140
        const val BACK_OUT = 220
    }
}
