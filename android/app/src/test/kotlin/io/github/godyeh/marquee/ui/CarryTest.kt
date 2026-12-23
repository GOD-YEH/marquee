package io.github.godyeh.marquee.ui

import androidx.compose.ui.geometry.Offset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The arc a carried picture goes on, which is the web's (src/transition.ts). */
class CarryTest {
    private fun near(a: Offset, b: Offset) = assertTrue("$a isn't $b", (a - b).getDistance() < 0.01f)

    @Test
    fun `it starts and ends on the straight way, and strays the most halfway`() {
        near(Offset.Zero, bend(300f, -200f, 0f, 44f))
        near(Offset.Zero, bend(300f, -200f, 1f, 44f))
        val most = bend(300f, 0f, 0.5f, 44f)
        near(Offset(0f, -27f), most)
        assertTrue(bend(300f, 0f, 0.2f, 44f).getDistance() < most.getDistance())
    }

    @Test
    fun `it goes over the straight way, whichever way that is`() {
        for ((x, y) in listOf(300f to -200f, -300f to -200f, 300f to 200f, -300f to 200f)) assertTrue("$x $y", bend(x, y, 0.5f, 44f).y < 0)
    }

    @Test
    fun `there's a most to it, and next to nothing of it straight up`() {
        assertEquals(44f, bend(2000f, 0f, 0.5f, 44f).getDistance(), 0.01f)
        near(Offset.Zero, bend(0f, -500f, 0.5f, 44f))
        near(Offset.Zero, bend(0f, 0f, 0.5f, 44f))
    }
}
