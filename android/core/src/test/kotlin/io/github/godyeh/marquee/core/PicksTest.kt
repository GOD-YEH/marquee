package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The examples are the desktop's too (tests/picks.test.ts). */
class PicksTest {
    @Serializable
    private data class Example(
        val what: String,
        val random: List<String>,
        val before: List<String> = emptyList(),
        val picks: List<String> = emptyList(),
        val showing: String? = null,
        val up: List<String>,
        val remembered: List<String>,
    )

    private fun titles(ids: List<String>) = ids.map { Item(id = it) }

    @Test fun theSameAsOnTheDesktop() {
        for (x in examples<List<Example>>("picks")) {
            val up = picksAround(titles(x.picks), x.showing?.let { Item(id = it) }, choosePicks(titles(x.random), x.before))
            assertEquals(x.what, x.up, up.map { it.id })
            assertEquals(x.what, x.remembered, rememberPicks(x.before, up))
        }
    }

    @Test fun whatWasUpTheLongestAgoIsForgotten() {
        val before = (0 until 70).fold(emptyList<String>()) { all, i -> rememberPicks(all, titles(listOf("t$i"))) }
        assertEquals(Triple(60, "t10", "t69"), Triple(before.size, before.first(), before.last()))
    }

    @Test fun nothingIsSaidAboutWhatWasWatched() = assertTrue(RANDOM.keys.none { it.contains("played", ignoreCase = true) })
}
