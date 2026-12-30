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
        // Half a minute, and less of a film that takes a lot of memory.
        assertEquals(30_000_000, Reserve.behindUs(1e6))
        val heavy = Reserve.behindUs(200e6)
        assertTrue("$heavy", heavy in 1..29_000_000)
        assertEquals("nobody says how large it is", Reserve.behindUs(40e6), Reserve.behindUs(null))
    }
}
