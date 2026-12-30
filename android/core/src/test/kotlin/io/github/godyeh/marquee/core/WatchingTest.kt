package io.github.godyeh.marquee.core

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The examples are the desktop's too (tests/watching.test.ts). */
class WatchingTest {
    @Serializable
    private data class Later(val `when`: String, val resume: List<Item> = emptyList(), val nextUp: List<Item> = emptyList(), val row: List<String>)

    @Serializable
    private data class Example(
        val what: String,
        val resume: List<Item> = emptyList(),
        val nextUp: List<Item> = emptyList(),
        val removed: List<String> = emptyList(),
        val takeOut: List<String> = emptyList(),
        val kept: List<String> = emptyList(),
        val row: List<String>,
        val later: List<Later> = emptyList(),
    )

    private fun ids(row: List<Item>) = row.map { it.id }

    @Test fun theSameAsOnTheDesktop() {
        for (x in examples<List<Example>>("watching")) {
            var removed = x.removed
            for (id in x.takeOut) removed = withRemoval(removed, removal((x.resume + x.nextUp).first { it.id == id }, x.resume, x.nextUp))
            assertEquals(x.what, x.kept, removed)
            assertEquals(x.what, x.row, ids(continueWatching(x.resume, x.nextUp, removed)))
            for (l in x.later) assertEquals("${x.what}, when ${l.`when`}", l.row, ids(continueWatching(l.resume, l.nextUp, removed)))
        }
    }

    @Test fun theRowStaysAsLongWithoutWhatWasTakenOut() {
        val films = List(24) { Item(id = "f$it") }
        assertEquals(16, continueWatching(films, emptyList(), emptyList()).size)
        val removed = films.take(8).map { removal(it, films, emptyList()) }
        assertEquals(24, toAsk(removed))
        assertEquals(ids(films.drop(8)), ids(continueWatching(films, emptyList(), removed)))
        assertEquals(listOf(16, 24, 32, 40, 40), listOf(0, 1, 9, 17, 300).map { toAsk(List(it) { "" }) })
    }

    @Test fun whatWasTakenOutLongestAgoIsForgotten() {
        val removed = (0 until 305).fold(emptyList<String>()) { all, i -> withRemoval(all, "f$i||") }
        assertEquals(Triple(300, "f5||", "f304||"), Triple(removed.size, removed.first(), removed.last()))
    }

    @Test fun whatWasTakenOutIsKeptWithTheAccount() = runBlocking {
        // As Jellyfin has them: more than what was put in, and all of it is wanted back.
        var preferences = """{"Id":"x","SortBy":"SortName","CustomPrefs":{"skipForwardLength":"30000","tvhome":null}}"""
        var refuses = false
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                assertEquals("/DisplayPreferences/marquee?userId=me&client=Marquee", request.path)
                if (refuses) return MockResponse().setResponseCode(500)
                if (request.method == "GET") return MockResponse().setBody(preferences)
                preferences = request.body.readUtf8()
                return MockResponse().setResponseCode(204)
            }
        }
        server.start()
        val jf = Jellyfin(Session(server.url("/").toString().trimEnd('/'), "k", "me", ""), JellyfinHttp(OkHttpClient(), ClientInfo("Pixel", "d", "1")))
        assertEquals(emptyList<String>(), jf.removed())
        listOf("film|2026-12-30T20:00:00|", "show||e5").map { async { jf.takeOut(it) } }.awaitAll()
        assertEquals(listOf("film|2026-12-30T20:00:00|", "show||e5"), jf.removed())
        val now = MarqueeJson.parseToJsonElement(preferences).jsonObject
        assertEquals(JsonPrimitive("SortName"), now["SortBy"])
        assertEquals(JsonPrimitive("30000"), now["CustomPrefs"]!!.jsonObject["skipForwardLength"])
        assertTrue("tvhome" in now["CustomPrefs"] as JsonObject)
        // Another device took one out meanwhile.
        preferences = preferences.replace("show||e5", "show||e5,other||o2")
        jf.takeOut("film|2026-12-31T20:00:00|")
        assertEquals(listOf("show||e5", "other||o2", "film|2026-12-31T20:00:00|"), jf.removed())
        // One that doesn't get through doesn't hold up the next.
        refuses = true
        assertTrue(runCatching { jf.takeOut("a||") }.exceptionOrNull() is ApiException)
        refuses = false
        jf.takeOut("b||")
        assertEquals("b||", jf.removed().last())
        server.shutdown()
    }
}
