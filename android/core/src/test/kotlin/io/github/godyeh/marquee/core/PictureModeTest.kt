package io.github.godyeh.marquee.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.pow

class PictureModeTest {
    private fun px(mode: PictureMode, r: Double, g: Double, b: Double) = applyPictureMode(mode, doubleArrayOf(r, g, b))

    @Test
    fun standardLeavesColoursAlone() {
        assertArrayEquals(doubleArrayOf(0.8, 0.3, 0.1), px(PictureMode.Standard, 0.8, 0.3, 0.1), 1e-9)
        assertNull(pictureModeLut(PictureMode.Standard))
    }

    @Test
    fun greysBlackAndWhiteNeverMove() {
        for (mode in PictureMode.entries) {
            for (v in listOf(0.0, 0.5, 1.0)) {
                val o = px(mode, v, v, v)
                if (mode == PictureMode.Cinema) assertArrayEquals(DoubleArray(3) { v.pow(2.4 / 2.2) }, o, 1e-9)
                else assertArrayEquals(doubleArrayOf(v, v, v), o, 1e-9)
            }
        }
    }

    @Test
    fun cinemaDeepensMidtones() {
        // Mid grey (128) comes down to about 120.
        assertEquals(120.2, px(PictureMode.Cinema, 128 / 255.0, 128 / 255.0, 128 / 255.0)[0] * 255, 0.1)
    }

    @Test
    fun vividStretchesColourAndKeepsBrightness() {
        val skin = doubleArrayOf(0.8, 0.55, 0.45)
        val o = applyPictureMode(PictureMode.Vivid, skin)
        val lin = { c: DoubleArray -> c.map { it.pow(2.2) } }
        val y = { c: DoubleArray -> lin(c).let { 0.2126 * it[0] + 0.7152 * it[1] + 0.0722 * it[2] } }
        assertEquals(y(skin), y(o), 1e-9)
        // Further from grey by the Vivid strength, in linear light.
        val ratio = (lin(o)[0] - y(o)) / (lin(skin)[0] - y(skin))
        assertEquals(VIVID_STRENGTH, ratio, 1e-6)
    }

    @Test
    fun vividStopsAtTheEdgeInsteadOfClipping() {
        // Pure red can't go further: it stays put rather than changing hue.
        assertArrayEquals(doubleArrayOf(1.0, 0.0, 0.0), px(PictureMode.Vivid, 1.0, 0.0, 0.0), 1e-9)
        val o = px(PictureMode.Vivid, 0.9, 0.2, 0.1)
        assertTrue(o.all { it in 0.0..1.0 })
    }

    @Test
    fun lutIsIndexedRedGreenBlue() {
        val lut = pictureModeLut(PictureMode.Cinema, 3)!!
        assertEquals(3, lut.size)
        assertEquals(0xFFFF0000.toInt(), lut[2][0][0])
        assertEquals(0xFF0000FF.toInt(), lut[0][0][2])
        assertEquals(0xFFFFFFFF.toInt(), lut[2][2][2])
    }

    @Test
    fun hdrIsRecognised() {
        fun src(range: String?, type: String?) = MediaSource(mediaStreams = listOf(MediaStream(type = "Video", videoRange = range, videoRangeType = type)))
        assertTrue(src("HDR", "HDR10").isHdr())
        assertTrue(src("HDR", "DOVI").isHdr())
        assertTrue(!src("SDR", "SDR").isHdr())
        assertTrue(!src(null, null).isHdr())
    }
}
