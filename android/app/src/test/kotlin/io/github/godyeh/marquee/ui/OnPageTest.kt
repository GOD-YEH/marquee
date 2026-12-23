package io.github.godyeh.marquee.ui

import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.geometry.Rect
import org.junit.Assert.assertEquals
import org.junit.Test

/** Where all of a picture is that fills a frame, which only shows some of it: the player takes it over from there. */
class OnPageTest {
    private val wide = 16f / 9f
    private val high = BiasAlignment(0f, -0.6f)

    private fun near(l: Float, t: Float, r: Float, b: Float, at: Rect) {
        assertEquals("left", l, at.left, 0.1f)
        assertEquals("top", t, at.top, 0.1f)
        assertEquals("right", r, at.right, 0.1f)
        assertEquals("bottom", b, at.bottom, 0.1f)
    }

    @Test
    fun `an upright phone's banner cuts off the sides`() = near(-440f, 0f, 1520f, 1102.5f, covering(Rect(0f, 0f, 1080f, 1102.5f), wide, high))

    @Test
    fun `a wide banner cuts off more below than above`() = near(0f, -88f, 2560f, 1352f, covering(Rect(0f, 0f, 2560f, 1000f), wide, high))

    @Test
    fun `scrolled up and enlarged it's there too`() = near(-128f, -388f, 2432f, 1052f, covering(Rect(-128f, -300f, 2432f, 700f), wide, high))

    @Test
    fun `a picture in the window's own shape is as large as the window`() = near(0f, 0f, 1920f, 1080f, covering(Rect(0f, 0f, 1920f, 1080f), wide, BiasAlignment(0f, 0f)))
}
