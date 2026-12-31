package io.github.godyeh.marquee.player

import kotlin.math.pow
import kotlin.math.sign

/**
 * Moving through the video with arrows (§8). One press goes there at once. Those that come right after it are gathered:
 * the timeline shows where they lead, with its picture, and the video follows once they rest. Held down, an arrow runs
 * along the timeline, faster the longer it's held.
 */
internal class Steer(private val clock: () -> Long) {
    private var last = Long.MIN_VALUE / 2
    private var since = 0L

    /** Where a press of [by] leads: on from [led], where those before it did, or from [now]. Null for one by itself, which the video follows at once. */
    fun press(by: Long, led: Long?, now: Long, length: Long): Long? {
        val t = clock()
        val alone = led == null && t - last > GATHER_MS
        last = t
        since = t
        return if (alone) null else ((led ?: now) + by).coerceIn(0, length)
    }

    /** Where it has got to, held down the way [by] goes. Not to the very end, where the next episode begins. */
    fun hold(by: Long, led: Long?, now: Long, length: Long): Long {
        val t = clock()
        val step = pace(t - since, length) * (t - last).coerceIn(0, 100)
        last = t
        val from = led ?: now
        return (from + by.sign * step).toLong().coerceIn(0, maxOf(from, length - END_MS))
    }

    private companion object {
        /** A press so soon after another belongs to it. */
        const val GATHER_MS = 700L
        const val END_MS = 10_000L
    }
}

/** How many times faster than it plays an arrow goes through a video this [long], after it was [held] so long: a minute a second at first, then twice that every second. All of the video never takes less than 12 s. */
internal fun pace(held: Long, long: Long): Double = (60 * 2.0.pow(held / 1000.0)).coerceAtMost(maxOf(long / 12_000.0, 10.0))
