package io.github.godyeh.marquee.ui

import androidx.compose.runtime.MonotonicFrameClock
import org.junit.Assert.assertEquals
import org.junit.Test

class EvenClockTest {
    private val clock = EvenClock(object : MonotonicFrameClock {
        override suspend fun <R> withFrameNanos(onFrame: (Long) -> R): R = onFrame(0L)
    })
    private val frame = 16_666_667L

    @Test
    fun `frames in time pass as they are`() {
        assertEquals(1_000L, clock.at(1_000L))
        assertEquals(1_000L + frame, clock.at(1_000L + frame))
        assertEquals(1_000L + 3 * frame, clock.at(1_000L + 3 * frame))
    }

    @Test
    fun `a late frame moves things on by two at most, and nothing is made up for later`() {
        clock.at(1_000L)
        val late = 1_000L + 20 * frame
        assertEquals(1_000L + EvenClock.LONGEST_NS, clock.at(late))
        assertEquals(1_000L + EvenClock.LONGEST_NS + frame, clock.at(late + frame))
    }

    @Test
    fun `everything in one frame has the same time, and it never goes back`() {
        clock.at(5_000L)
        assertEquals(clock.at(9_000L), clock.at(9_000L))
        assertEquals(clock.at(9_000L), clock.at(8_000L))
    }
}
