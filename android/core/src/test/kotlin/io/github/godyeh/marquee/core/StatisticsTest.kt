package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Test

/** The statistics' line about the picture. The same examples as the desktop's (tests/statistics.test.ts). */
class StatisticsTest {
    @Serializable
    private class Picture(
        val why: String, val size: String?, val codec: String, val file: List<Int>, val fps: Float?, val range: String, val type: String?, val made: Boolean, val says: String,
    )

    @Test
    fun `the picture's line says how many frames a second and which HDR, and what it was made from`() {
        for (x in examples<List<Picture>>("picture")) {
            val v = MediaStream(index = 0, type = "Video", codec = x.codec, width = x.file[0], height = x.file[1], realFrameRate = x.fps, videoRange = x.range, videoRangeType = x.type)
            assertEquals(x.why, x.says, pictureLine(x.size, v, x.made))
        }
        assertEquals("None", pictureLine(null, null, false))
        assertEquals("HDR", rangeName(MediaStream(index = 0, type = "Video", videoRange = "HDR", videoRangeType = "DOVIInvalid")))
    }
}
