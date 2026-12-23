package io.github.godyeh.marquee.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BlurHashTest {
    private fun rgb(p: Int) = listOf(p shr 16 and 255, p shr 8 and 255, p and 255)

    @Test fun drawsTheSameAsTheWebVersion() {
        val px = blurPixels("LEHV6nWB2yk8pyo0adR*.7kCMdnj", 32, 18)
        assertNotNull(px)
        assertEquals(32 * 18, px!!.size)
        assertTrue(px.all { it ushr 24 == 255 })
        // What src/blurhash.ts makes of it, at the corners and in the middle.
        val web = mapOf(0 to 0 to listOf(135, 164, 177), 31 to 0 to listOf(137, 166, 181), 16 to 9 to listOf(158, 125, 108), 31 to 17 to listOf(132, 142, 147))
        for ((at, colour) in web) assertEquals(colour, rgb(px[at.second * 32 + at.first]))
    }

    @Test fun oneColour() {
        // One part only: the whole picture is its average colour.
        val px = blurPixels("00TI:j", 4, 4)!!
        assertEquals(1, px.distinct().size)
    }

    @Test fun refusesWhatIsNotOne() {
        assertNull(blurPixels("", 4, 4))
        assertNull(blurPixels("LEHV6nWB2yk8pyo0adR*.7kCMdn", 4, 4)) // a letter short
        assertNull(blurPixels("LEHV6nWB2yk8pyo0adR*.7kCMd\"j", 4, 4)) // not in the alphabet
    }
}
