package io.github.godyeh.marquee.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Moving through a video with a remote's arrows. */
class SteerTest {
    private var clock = 100_000L
    private val steer = Steer { clock }
    private val film = 2 * 3_600_000L

    @Test
    fun `one press by itself goes there at once`() {
        assertNull(steer.press(10_000, null, 60_000, film))
        clock += 5_000
        assertNull(steer.press(10_000, null, 75_000, film))
    }

    @Test
    fun `presses that follow each other add up`() {
        assertNull(steer.press(10_000, null, 60_000, film))
        clock += 200
        // (The video has gone to 70 s by now.)
        val second = steer.press(10_000, null, 70_000, film)
        assertEquals(80_000L, second)
        clock += 200
        assertEquals(90_000L, steer.press(10_000, second, 70_100, film))
        clock += 200
        assertEquals(80_000L, steer.press(-10_000, 90_000, 70_200, film))
    }

    @Test
    fun `it stays inside the video`() {
        steer.press(-10_000, null, 5_000, film)
        clock += 100
        assertEquals(0L, steer.press(-60_000, null, 5_000, film))
        assertEquals(film, steer.press(60_000, film - 1_000, 5_000, film))
    }

    /** Holds an arrow for [ms], as Android tells it: again every 50 ms. */
    private fun held(by: Long, from: Long, ms: Long, length: Long): Long {
        steer.press(by, null, from, length)
        var at: Long? = null
        clock += 400
        for (i in 0 until (ms - 400) / 50) {
            at = steer.hold(by, at, from, length)
            clock += 50
        }
        return at ?: from
    }

    @Test
    fun `held down it runs, faster all the time`() {
        val one = held(10_000, 0, 1_000, film)
        clock += 5_000
        val two = held(10_000, 0, 2_000, film)
        clock += 5_000
        val four = held(10_000, 0, 4_000, film)
        assertTrue("$one", one in 30_000..120_000)
        assertTrue("$two", two > one * 2)
        assertTrue("$four", four > two * 2)
        assertTrue("$four", four < film / 4)
    }

    @Test
    fun `held down it goes back too, and stops at the start`() {
        val back = held(-10_000, 600_000, 1_500, film)
        assertTrue("$back", back in 400_000..590_000)
        clock += 5_000
        assertEquals(0L, held(-10_000, 60_000, 5_000, film))
    }

    @Test
    fun `held down it stops before the end, where the next episode begins`() {
        assertEquals(film - 10_000, held(10_000, film - 60_000, 8_000, film))
        clock += 5_000
        // Already closer than that: it doesn't go back.
        assertEquals(film - 4_000, held(10_000, film - 4_000, 2_000, film))
    }

    @Test
    fun `all of a video takes a while, however long it's held`() {
        assertEquals(film / 12_000.0, pace(60_000, film), 0.001)
        assertEquals(60.0, pace(0, film), 0.001)
        // A clip isn't over in a moment.
        assertEquals(10.0, pace(0, 60_000), 0.001)
    }
}
