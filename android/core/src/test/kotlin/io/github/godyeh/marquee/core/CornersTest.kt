package io.github.godyeh.marquee.core

import org.junit.Assert.assertEquals
import org.junit.Test

class CornersTest {
    private fun r(outer: Float, gap: Float, b: Float, short: Float = Float.POSITIVE_INFINITY) = nestedRadius(outer, gap, b, short)

    @Test
    fun closeShapesShareACentre() {
        assertEquals(16f, r(20f, 4f, 10f), 0.001f)
        assertEquals(10f, r(20f, 10f, 10f), 0.001f) // d = 0.5R, both rules agree
    }

    @Test
    fun middleGapsHoldHalfTheOuterRadius() {
        assertEquals(5f, r(10f, 8f, 10f), 0.001f) // the player's scrub preview
        assertEquals(10f, r(20f, 25f, 6f), 0.001f) // d = 1.25R
    }

    @Test
    fun wideGapsEaseToTheChildsOwnRadius() {
        assertEquals(8f, r(20f, 32.5f, 6f), 0.001f) // halfway between 1.25R and 2R
        assertEquals(6f, r(20f, 40f, 6f), 0.001f)
        assertEquals(6f, r(20f, 100f, 6f), 0.001f)
    }

    @Test
    fun neverMoreThanHalfTheShortSide() {
        assertEquals(4f, r(20f, 2f, 10f, short = 8f), 0.001f)
        assertEquals(0f, r(10f, 12f, 10f, short = 0f), 0.001f)
    }
}
