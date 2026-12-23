package io.github.godyeh.marquee.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same pages for the same artwork as the web version (tests/tone.test.ts). */
class ToneTest {
    private fun rgb(r: Int, g: Int, b: Int) = (r shl 16) or (g shl 8) or b

    @Test fun aPageTakesALittleOfItsArtworksColour() {
        val pages = mapOf(
            rgb(150, 40, 30) to rgb(23, 11, 9),
            rgb(30, 60, 160) to rgb(10, 14, 24),
            rgb(40, 120, 60) to rgb(8, 17, 9),
            rgb(220, 180, 120) to rgb(20, 13, 4),
            rgb(90, 84, 96) to rgb(16, 13, 19),
        )
        for ((art, page) in pages) assertEquals(page, pageTone(art))
    }

    @Test fun ofAGreyPictureItTakesNoneHoweverLight() {
        for (v in listOf(0, 128, 255)) assertEquals(rgb(14, 14, 14), pageTone(rgb(v, v, v)))
    }

    @Test fun theAverageColourIsInTheBlurHash() {
        assertEquals(rgb(151, 150, 149), blurColour("LEHV6nWB2yk8pyo0adR*.7kCMdnj"))
        assertEquals(rgb(255, 0, 0), blurColour("00TI:j"))
        for (none in listOf(null, "", "xx", "not a hash")) assertNull(blurColour(none))
    }
}
