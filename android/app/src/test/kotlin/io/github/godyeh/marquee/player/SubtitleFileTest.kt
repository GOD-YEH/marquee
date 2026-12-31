package io.github.godyeh.marquee.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SubtitleFileTest {
    private fun first(at: Long, vararg lines: Pair<Long, Long>) = firstLine(lines.size, { lines[it].first }, { lines[it].second }, at)

    @Test
    fun linesThatAreOverAreLeftOut() {
        val lines = arrayOf(10L to 20L, 30L to 40L, 50L to 60L)
        assertEquals(0, first(0, *lines))
        assertEquals("in the middle of one", 0, first(15, *lines))
        assertEquals("one that ends now is over", 1, first(20, *lines))
        assertEquals("between two", 1, first(25, *lines))
        assertEquals("after the last", 3, first(60, *lines))
        assertEquals("no lines at all", 0, first(5))
    }

    @Test
    fun aLongLineIsNotForgottenForAShortOneAfterIt() {
        // A sign that stays while people talk: it has to be there after a jump to the middle of it.
        assertEquals(0, first(50, 0L to 100L, 10L to 12L, 60L to 70L))
    }

    @Test
    fun aLineWithoutAnEndStaysUntilTheNext() {
        val lines = arrayOf(10L to -1L, 30L to -1L)
        assertEquals(0, first(29, *lines))
        assertEquals(1, first(30, *lines))
        assertEquals("the last one stays", 1, first(9_999, *lines))
    }

    @Test
    fun aLittleOfWhatHasPlayedIsKept() {
        val bytes = 256 shl 20
        // Half a minute, and less of a film that takes a lot of memory.
        assertEquals(30_000_000, behindUs(bytes, 1e6))
        val heavy = behindUs(bytes, 200e6)
        assertTrue("$heavy", heavy in 1..29_000_000)
        assertEquals("nobody says how large it is", behindUs(bytes, 40e6), behindUs(bytes, null))
    }

    @Test
    fun aSmallBoxKeepsLess() {
        val mb = 1L shl 20
        fun kept(device: Long, heap: Long) = reserveBytes(device * mb, heap * mb) / mb
        assertTrue(kept(980, 256) in 40..61)
        assertTrue(kept(1_950, 512) in 100..122)
        assertEquals("half of the app's own", 256, kept(8_000, 512))
        assertEquals("and no more than that", 400, kept(16_000, 1_024))
    }
}
