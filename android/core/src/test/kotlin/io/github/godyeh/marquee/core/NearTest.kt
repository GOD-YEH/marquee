package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Test

/** The same examples as the web's (tests/near.test.ts). */
class NearTest {
    @Serializable
    private class Examples(val titles: List<String>, val searches: List<Search>) {
        @Serializable
        class Search(val typed: String, val finds: List<String>)
    }

    @Test
    fun `what was probably meant, when nothing has what was typed in it`() {
        val all = examples<Examples>("near")
        val titles = all.titles.map { Named(it, listOf(it)) }
        for (s in all.searches) assertEquals(s.typed, s.finds, nearest(s.typed, titles))
    }

    @Test
    fun `a title is found by its original name too`() =
        assertEquals(listOf("a"), nearest("sen to chihro", listOf(Named("a", listOf("Spirited Away", "Sen to Chihiro no Kamikakushi")))))

    @Test
    fun `slips are counted against the beginning`() =
        assertEquals(listOf(0, 1, 1, 1, 1, 3), listOf("abcd" to "abcdefgh", "abdc" to "abcdefgh", "abxd" to "abcd", "acd" to "abcd", "abbcd" to "abcd", "abc" to "").map { (w, t) -> slips(w, t) })
}
