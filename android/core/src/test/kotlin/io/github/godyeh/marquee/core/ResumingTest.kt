package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Test

/** The examples are the desktop's too (tests/player.test.ts). */
class ResumingTest {
    @Serializable
    private data class Example(val what: String, val at: Long, val length: Long, val lastPlayed: String? = null, val now: String, val from: Long)

    @Test
    fun `where playing a title begins`() {
        for (x in examples<List<Example>>("resuming")) {
            val it = Item(id = "film", runTimeTicks = x.length * TICKS_PER_SECOND, userData = UserData(playbackPositionTicks = x.at * TICKS_PER_SECOND, lastPlayedDate = x.lastPlayed))
            assertEquals(x.what, x.from * TICKS_PER_SECOND, goesOnFrom(it, isoMillis(x.now)!!))
        }
    }
}
