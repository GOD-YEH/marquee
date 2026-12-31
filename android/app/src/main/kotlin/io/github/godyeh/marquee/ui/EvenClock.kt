package io.github.godyeh.marquee.ui

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionContext
import androidx.compose.runtime.MonotonicFrameClock
import androidx.compose.ui.platform.AndroidUiDispatcher
import androidx.compose.ui.platform.createLifecycleAwareWindowRecomposer
import io.github.godyeh.marquee.ui.theme.isTv

/**
 * The time that everything moves by, on a TV. An animation is where the clock says it is, so while a slow processor builds
 * a page it would run on unseen and then jump, mostly over its first third, where most of the way is. This clock waits for
 * a frame that's late: what moves goes on from where it was last seen, and is there that much later.
 */
internal class EvenClock(private val real: MonotonicFrameClock) : MonotonicFrameClock {
    private var last = 0L
    private var now = 0L

    override suspend fun <R> withFrameNanos(onFrame: (Long) -> R): R = real.withFrameNanos { onFrame(at(it)) }

    /** Everything that asks in one frame gets the same time. */
    internal fun at(time: Long): Long {
        now += if (last == 0L) time else (time - last).coerceIn(0L, LONGEST_NS)
        last = time
        return now
    }

    internal companion object {
        /** Two frames of a TV's sixty a second: at thirty everything still takes as long as it should. */
        const val LONGEST_NS = 34_000_000L
    }
}

/** What this window's content runs in: on a TV by a clock of its own, elsewhere as Compose does it by itself (null). */
internal fun ComponentActivity.evenly(): CompositionContext? {
    if (!isTv) return null
    val clock = AndroidUiDispatcher.CurrentThread[MonotonicFrameClock] ?: return null
    return window.decorView.createLifecycleAwareWindowRecomposer(EvenClock(clock), lifecycle)
}
