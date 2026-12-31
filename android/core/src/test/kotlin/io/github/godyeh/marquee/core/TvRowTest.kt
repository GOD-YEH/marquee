package io.github.godyeh.marquee.core

import java.time.Instant
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TvRowTest {
    private val now = Instant.parse("2026-12-31T20:00:00Z").toEpochMilli()
    private fun at(time: String) = Instant.parse(time).toEpochMilli()
    private fun minutes(n: Int) = n * 60 * TICKS_PER_SECOND

    private fun film(id: String, left: Int, played: String) =
        Item(id = id, name = id, type = "Movie", runTimeTicks = minutes(100), userData = UserData(playbackPositionTicks = minutes(left), lastPlayedDate = played))

    private fun episode(id: String, show: String, played: String? = null) =
        Item(id = id, name = id, type = "Episode", seriesId = show, seriesName = show, runTimeTicks = minutes(40), userData = UserData(played = played != null, lastPlayedDate = played))

    @Test fun theLastWatchedComesFirst() {
        val cards = listOf(film("film", 30, "2026-12-29T20:00:00.1234567Z"), episode("a5", "a"), episode("b2", "b"))
        val seen = listOf(episode("a4", "a", "2026-12-30T21:00:00Z"), episode("a3", "a", "2026-12-30T20:00:00Z"), episode("b1", "b", "2026-12-01T20:00:00Z"))
        val row = onTv(cards, seen, now)
        assertEquals(listOf("a", "film", "b"), row.map { it.card })
        assertEquals(listOf(at("2026-12-30T21:00:00Z"), at("2026-12-29T20:00:00.123Z"), at("2026-12-01T20:00:00Z")), row.map { it.watchedAt })
        // Only what was begun has a place to carry on from.
        assertEquals(listOf(null, 30 * 60_000L, null), row.map { it.positionMs })
        assertEquals(listOf(40 * 60_000L, 100 * 60_000L, 40 * 60_000L), row.map { it.lengthMs })
    }

    @Test fun aShowNobodyKnowsTheTimeOfIsOlderThanAllThatAreKnown() {
        val cards = listOf(film("old", 30, "2026-01-01T20:00:00Z"), episode("x1", "x"), episode("y1", "y"), episode("a5", "a"))
        val row = onTv(cards, listOf(episode("a4", "a", "2026-12-01T20:00:00Z")), now)
        assertEquals(listOf("a", "x", "y", "old"), row.map { it.card })
        // Nothing was seen at all, by what the server says.
        assertEquals(listOf("x", "y", "a", "old"), onTv(cards, emptyList(), now).map { it.card })
    }

    @Test fun aClockThatIsAheadDoesntPutItFirstForGood() {
        assertEquals(now, onTv(listOf(film("film", 30, "2027-05-01T00:00:00Z")), emptyList(), now).single().watchedAt)
    }

    @Test fun homeVideosStayInMarquee() {
        val cards = listOf(Item(id = "birthday", type = "Video", userData = UserData(playbackPositionTicks = minutes(3))), film("film", 30, "2026-12-29T20:00:00Z"))
        assertEquals(listOf("film"), onTv(cards, emptyList(), now).map { it.card })
    }

    @Test fun noMoreThanAnyoneGoesAlong() {
        val films = List(16) { film("f$it", 30, "2026-12-%02dT20:00:00Z".format(it + 1)) }
        assertEquals(List(10) { "f${15 - it}" }, onTv(films, emptyList(), now).map { it.card })
    }

    @Test fun whatIsTakenOutThereIsTakenOutEverywhere() = runBlocking {
        val posted = mutableListOf<String>()
        var away = false
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.requestUrl!!.encodedPath
                if (away) return MockResponse().setResponseCode(503)
                if (request.method == "POST") return MockResponse().setResponseCode(204).also { posted += request.body.readUtf8() }
                return MockResponse().setBody(
                    when (path) {
                        "/UserItems/Resume" -> """{"Items":[{"Id":"m1","Type":"Movie","RunTimeTicks":60000000000,"UserData":{"PlaybackPositionTicks":30000000000,"LastPlayedDate":"2026-12-30T20:00:00Z"}}]}"""
                        "/Shows/NextUp" -> """{"Items":[{"Id":"e5","Type":"Episode","SeriesId":"s1","RunTimeTicks":60000000000}]}"""
                        "/Items" -> """{"Items":[{"Id":"e4","Type":"Episode","SeriesId":"s1","UserData":{"LastPlayedDate":"2026-12-31T19:00:00Z"}}]}"""
                        "/DisplayPreferences/marquee" -> """{"SortBy":"SortName","CustomPrefs":{}}"""
                        else -> return MockResponse().setResponseCode(404)
                    },
                )
            }
        }
        server.start()
        val jf = Jellyfin(Session(server.url("/").toString().trimEnd('/'), "k", "me", ""), JellyfinHttp(OkHttpClient(), ClientInfo("TV", "d", "1")))
        assertEquals(listOf("s1", "m1"), jf.onTv(emptyList(), now).map { it.card })
        assertTrue(posted.isEmpty())
        assertEquals(listOf("m1"), jf.onTv(listOf("s1", "long gone"), now).map { it.card })
        assertTrue(posted.single(), "\"removedFromContinueWatching\":\"s1||e5\"" in posted.single())
        // A server that's in trouble doesn't empty the row.
        away = true
        assertTrue(runCatching { jf.onTv(emptyList(), now) }.exceptionOrNull() is ApiException)
        server.shutdown()
    }
}
