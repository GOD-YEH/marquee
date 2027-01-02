package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same examples as the web's (tests/pinyin.test.ts). */
class PinyinTest {
    @Serializable
    private class Examples(val titles: List<String>, val searches: List<Search>) {
        @Serializable
        class Search(val typed: String, val finds: List<String>)
    }

    @Test
    fun `a title in Chinese is found by how it's said, and in the other characters`() {
        val all = examples<Examples>("pinyin")
        val titles = all.titles.mapNotNull { Chinese.inUse.named(it, listOf(it)) }
        for (s in all.searches) assertEquals(s.typed, s.finds, Chinese.inUse.find(s.typed, titles))
    }

    @Test
    fun `by its original name too, and only what has one in Chinese takes part`() {
        val title = Chinese.inUse.named("a", listOf("Crouching Tiger, Hidden Dragon", "臥虎藏龍"))!!
        assertEquals(listOf("a"), Chinese.inUse.find("wohu", listOf(title)))
        assertNull(Chinese.inUse.named("b", listOf("Her", "")))
    }
}
