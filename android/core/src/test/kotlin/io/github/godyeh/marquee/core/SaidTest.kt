package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The examples are the desktop's too (tests/said.test.ts). */
class SaidTest {
    @Serializable
    private data class Until(val what: String, val from: Double, val to: Double, val before: Double? = null, val until: Double? = null)

    @Serializable
    private data class Track(val what: String, val streams: List<MediaStream>, val audio: Int? = null, val sub: Int? = null, val index: Int? = null)

    @Serializable
    private data class Examples(val until: List<Until>, val track: List<Track>)

    private val examples = examples<Examples>("said")
    private fun ms(seconds: Double) = (seconds * 1000).toLong()

    @Test
    fun `until where it shows`() {
        for (x in examples.until) assertEquals(x.what, x.until?.let(::ms), saidUntil(ms(x.from), ms(x.to), x.before?.let(::ms)))
    }

    @Test
    fun `which subtitles say it`() {
        for (x in examples.track) assertEquals(x.what, x.index, saidIn(x.streams, x.audio, x.sub) { true })
    }

    @Test
    fun `only what can be here at once`() {
        assertNull(saidIn(examples.track.first().streams, 1, -1) { false })
    }

    @Test
    fun `it goes once the part is over, or the video has gone somewhere else`() {
        assertEquals(listOf(false, false, false, true, false, true), listOf(90.0, 100.0, 101.9, 102.1, 70.0, 60.0).map { saidIsOver(ms(it), 100_000) })
    }
}
