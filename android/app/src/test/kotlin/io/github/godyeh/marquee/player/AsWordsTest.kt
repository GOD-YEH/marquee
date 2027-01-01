package io.github.godyeh.marquee.player

import androidx.media3.common.text.Cue
import org.junit.Assert.assertEquals
import org.junit.Test

/** What a styled track (ASS) says, when it's to look like the other subtitles. */
class AsWordsTest {
    private fun cues(vararg lines: String) = lines.map { Cue.Builder().setText(it).build() }

    @Test
    fun `shapes aren't words, and a line that's there several times is said once`() {
        val said = asWords(cues("m 0 0 l 100 0 100 50 0 50", "Where were you?", "Where were you? ", "  ", "m 10.5 -4 b 1 2 3 4 5 6", "In the harbor."))
        assertEquals(listOf("Where were you?", "In the harbor."), said.map { it.text.toString() })
    }

    @Test
    fun `a line that only begins like a shape stays`() =
        assertEquals(listOf("m 5 is the motorway"), asWords(cues("m 5 is the motorway")).map { it.text.toString() })
}
