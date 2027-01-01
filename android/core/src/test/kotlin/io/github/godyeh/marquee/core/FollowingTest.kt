package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Test

/** Which episodes come by themselves, and which go. The desktop is held to the same examples (following.test.ts). */
class FollowingTest {
    @Serializable
    class Example(val what: String, val last: Item? = null, val next: Item? = null, val at: String? = null, val from: List<Item>, val skip: List<String>, val ahead: List<String>)

    @Test fun theNextOnes() {
        for (e in examples<List<Example>>("following")) {
            assertEquals(e.what, e.at, at(e.last, e.next)?.id)
            assertEquals(e.what, e.ahead, ahead(e.from, e.skip))
        }
    }

    private fun entry(id: String, state: DownloadState = DownloadState.Done, auto: Boolean = true, played: Boolean = false, series: String = "show") =
        DownloadEntry(itemId = id, server = "s", userId = "u", item = Item(id = id, seriesId = series), sourceId = "src", folder = "/x", state = state, auto = auto, played = played)

    @Test fun thoseWatchedGoOnceTheServerKnowsAndNotWhileOneIsOpen() {
        val list = listOf(entry("e1", played = true), entry("e2", played = true).copy(unsynced = true), entry("e3", played = true, auto = false), entry("e5"))
        assertEquals(listOf("e1"), watchedOnes(list, null).map { it.itemId })
        assertEquals(emptyList<String>(), watchedOnes(list, "e1").map { it.itemId })
    }

    @Test fun thoseLeftBehindGoOnceTheOnesInTheirPlaceAreHere() {
        fun list(last: DownloadState) =
            listOf(entry("e1"), entry("e2").copy(positionTicks = 5), entry("e3", auto = false), entry("e7"), entry("e8", last), entry("x1", series = "other"))
        val wanted = listOf("e7", "e8")
        fun left(last: DownloadState, wanted: List<String>, open: String? = null) = leftBehind(list(last), "show", wanted, open).map { it.itemId }
        assertEquals("one of them is still coming", emptyList<String>(), left(DownloadState.Downloading, wanted))
        assertEquals("not one that was begun, or that was asked for", listOf("e1"), left(DownloadState.Done, wanted))
        assertEquals(emptyList<String>(), left(DownloadState.Done, wanted, open = "e1"))
        assertEquals("nobody knows what comes next", emptyList<String>(), left(DownloadState.Done, emptyList()))
    }
}
