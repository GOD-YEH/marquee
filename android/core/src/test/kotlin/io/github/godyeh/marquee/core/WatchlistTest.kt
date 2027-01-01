package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** The examples are the desktop's too (tests/watchlist.test.ts). */
class WatchlistTest {
    @Serializable
    private data class Example(val what: String, val items: List<Item>, val watching: List<Item> = emptyList(), val row: List<String>)

    @Test fun theSameAsOnTheDesktop() {
        for (x in examples<List<Example>>("watchlist")) assertEquals(x.what, x.row, watchlist(x.items, x.watching).map { it.id })
    }

    private val now = Instant.parse("2027-01-01T08:00:10.400Z").toEpochMilli()

    @Test fun theNumberSaysWhenItWasSaved() {
        assertEquals(7.179879041, savedAs(now, false), 0.0)
        assertEquals(8.179879041, savedAs(now, true), 0.0)
        for (watched in listOf(false, true)) {
            assertEquals(now / 1000, savedAt(savedAs(now, watched)))
            assertTrue(UserData(rating = savedAs(now, watched), played = watched).isSaved)
        }
        for (r in listOf(null, 0.0, 5.0, 7.0, 7.5, 8.0, 9.18, 10.0)) assertEquals("$r", 0L, savedAt(r))
    }

    @Test fun theServerCanForgetWhatWasWatchedMoreThanADayAgo() {
        val r = savedAs(now - 10 * 24 * 3600_000L, false)
        fun on(rating: Double, played: Boolean, at: String?) = UserData(rating = rating, played = played, lastPlayedDate = at).isDone(now)
        assertTrue(on(r, true, "2026-12-31T07:00:00Z"))
        assertFalse("it may have been a slip", on(r, true, "2026-12-31T09:00:00Z"))
        assertFalse("a show may get new episodes", on(r, true, null))
        assertFalse(on(r, false, "2026-12-25T09:00:00Z"))
        assertFalse("another app’s", on(10.0, true, "2026-12-25T09:00:00Z"))
        assertFalse("to be watched again", on(savedAs(now, true), true, "2026-12-25T09:00:00Z"))
    }
}
