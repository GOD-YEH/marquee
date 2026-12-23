package io.github.godyeh.marquee.player

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.times
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Where the player's controls go, in windows from a sliver of a split screen to a large tablet. */
class FrameTest {
    private val widths = listOf(220, 280, 320, 360, 411, 480, 599, 600, 673, 720, 800, 914, 1100, 1280, 1440, 1920)
    private val heights = listOf(220, 320, 360, 411, 480, 481, 640, 800, 914, 1024, 1280, 1366)
    private val notches = listOf(Edges(), Edges(left = 40.dp), Edges(top = 40.dp, bottom = 24.dp))

    private fun frames(check: (Frame) -> Unit) {
        for (w in widths) for (h in heights) for (e in notches) for (text in listOf(1f, 1.5f)) check(Frame(w.dp, h.dp, e, text))
    }

    private fun atLeast(a: Dp, b: Dp, frame: Frame) = assertTrue("$a is less than $b in $frame", a.value >= b.value - 0.01f)

    @Test
    fun `seven buttons fit on the bar, and the bar in the window`() = frames { f ->
        val row = 7 * f.button + Frame.MORE + 6 * f.gap + 2 * Frame.BAR_SIDE
        atLeast(f.barWidth, row, f)
        atLeast(f.width, f.barWidth, f)
        if (f.barWidth >= 344.dp) assertEquals("$f", 44.dp, f.button)
    }

    @Test
    fun `the sheet stays in the window and under the top line`() = frames { f ->
        for (shape in listOf(0f, 1.33f, 1.78f, 2.39f, 0.56f)) {
            val picture = if (shape > 0) minOf(f.height, f.width / shape) else f.height
            val top = f.height - f.sheetBottom - f.sheetHeight(picture)
            atLeast(f.width - f.promptEnd, f.sheetWidth, f)
            // Beside the picture it has the whole height; Close is at the other end of the top line.
            if (f.short) atLeast(top, f.headTop, f) else if (f.height >= 640.dp) atLeast(top, f.below, f)
        }
    }

    @Test
    fun `a phone held upright shows the whole picture over the sheet`() {
        for ((w, h) in listOf(360 to 800, 393 to 852, 411 to 914, 430 to 932)) {
            val f = Frame(w.dp, h.dp, Edges(top = 32.dp))
            val picture = f.width / 1.78f
            assertTrue(f.upright && f.phone && f.sheetHidesBar)
            // It has gone up to right under the top line, and the sheet starts under it.
            val bottom = (f.height + picture) / 2 - f.up(picture)
            assertEquals((f.below + 8.dp + picture).value, bottom.value, 0.01f)
            atLeast(f.height - f.sheetBottom - f.sheetHeight(picture), bottom, f)
        }
    }

    @Test
    fun `a phone on its side has the sheet beside the picture, a tablet over the end of the bar`() {
        val phone = Frame(914.dp, 411.dp)
        assertTrue(phone.short && !phone.upright && phone.sheetHidesBar)
        assertEquals(411.dp - 24.dp, phone.sheetHeight(411.dp))
        val tablet = Frame(1280.dp, 800.dp)
        assertTrue(!tablet.sheetHidesBar)
        assertEquals(tablet.barTop + 12.dp, tablet.sheetBottom)
        assertEquals(0.dp, tablet.up(500.dp))
    }
}
