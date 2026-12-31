package io.github.godyeh.marquee.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** When a TV goes dark to show a film at the film's own rate. */
class ScreenRateTest {
    private val tv = listOf(60f, 59.94f, 50f, 30f, 29.97f, 25f, 24f, 23.976f)

    @Test
    fun `a film makes a TV at 60 change, and one at 50 too`() {
        assertTrue(goesDark(listOf(60f), tv, 23.976f))
        assertTrue(goesDark(listOf(60f), tv, 24f))
        assertTrue(goesDark(listOf(60f), tv, 25f))
        assertTrue(goesDark(listOf(50f), tv, 23.976f))
        assertTrue(goesDark(listOf(60f), tv, 59.94f))
    }

    @Test
    fun `it stays where every picture is as long as the next`() {
        assertFalse(goesDark(listOf(60f), tv, 60f))
        assertFalse(goesDark(listOf(60f), tv, 30f))
        assertFalse(goesDark(listOf(50f), tv, 25f))
        assertFalse(goesDark(listOf(23.976f), tv, 23.976f))
        assertFalse(goesDark(listOf(120f), listOf(120f, 60f), 24f))
        assertFalse(goesDark(listOf(119.88f), listOf(119.88f, 60f), 23.976f))
    }

    @Test
    fun `it stays when there's nothing better, or a change that nobody sees`() {
        assertFalse(goesDark(listOf(60f), listOf(60f), 24f))
        assertFalse(goesDark(listOf(60f), listOf(60f, 50f), 24f))
        assertFalse(goesDark(listOf(60f, 24f, 48f), tv, 24f))
        assertFalse(goesDark(listOf(60f), emptyList(), 24f))
    }

    @Test
    fun `24 will do for a film's 23,976`() {
        assertTrue(goesDark(listOf(60f), listOf(60f, 50f, 24f), 23.976f))
        assertFalse(goesDark(listOf(24f), listOf(60f, 50f, 24f), 23.976f))
    }

    @Test
    fun `how uneven it is`() {
        assertEquals(0f, uneven(60f, 30f), 0.0001f)
        assertEquals(0f, uneven(120f, 24f), 0.0001f)
        assertTrue(uneven(60f, 24f) > 0.1f)
        assertTrue(uneven(24f, 60f) > 0.5f)
    }
}
