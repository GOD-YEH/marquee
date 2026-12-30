package io.github.godyeh.marquee.player

import org.junit.Test
import org.junit.Assert.assertEquals

class ReserveTest {
    @Test
    fun aPlaceBeginsAtTheKeyFrameBeforeIt() {
        val s = 1_000_000L
        assertEquals(20 * s, quickly(30 * s, key = 20 * s, most = 12 * s))
        assertEquals("too far back", 40 * s, quickly(40 * s, key = 20 * s, most = 12 * s))
        assertEquals("none before it", 3 * s, quickly(3 * s, key = 5 * s, most = 12 * s))
        assertEquals("no index", 13 * s, quickly(13 * s, key = 0, most = 12 * s))
    }

    @Test
    fun goingOnNeverGoesBack() {
        assertEquals(12_000_000L, toKey(now = 60_000, to = 30_000).toleranceBeforeUs)
        assertEquals(12_000_000L, toKey(now = 10_000, to = 90_000).toleranceBeforeUs)
        assertEquals(4_000_000L, toKey(now = 10_000, to = 14_000).toleranceBeforeUs)
        assertEquals(0L, toKey(now = 10_000, to = 14_000).toleranceAfterUs)
    }
}
