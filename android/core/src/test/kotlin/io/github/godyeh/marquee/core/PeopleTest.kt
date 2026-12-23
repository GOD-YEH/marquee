package io.github.godyeh.marquee.core

import java.io.File
import kotlinx.coroutines.runBlocking
import okhttp3.Cache
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PeopleTest {
    @Test fun everyoneOnceWithAllTheirParts() {
        val cast = castOf(
            listOf(
                Person(id = "a", name = "Ava Chen", role = "Mara", type = "Actor"),
                Person(id = "b", name = "Jo Park", type = "Director"),
                Person(id = "c", name = "Someone", type = "Writer"),
                Person(id = "a", name = "Ava Chen", type = "Director"),
                Person(id = "a", name = "Ava Chen", role = "Mara", type = "GuestStar"),
                Person(id = "", name = "No id", role = "X", type = "Actor"),
            ),
        )
        assertEquals(listOf("Ava Chen" to "Mara · Director", "Jo Park" to "Director"), cast.map { it.person.name to it.part })
        assertEquals("", castOf(listOf(Person(id = "a", name = "Ava Chen", type = "Actor"))).single().part)
    }

    @Test fun initialsOfAName() {
        assertEquals("AC", initials("Ava Chen"))
        assertEquals("AM", initials("Ava  Marie Chen"))
        assertEquals("C", initials("Cher"))
        assertEquals("", initials(" "))
    }
}

/** A page showing last time's answers while the real ones are on their way. */
class LastTimeTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun keptAnswersAreOldNews() {
        MockWebServer().use { server ->
            val ok = OkHttpClient.Builder().cache(Cache(File(folder.root, "old"), 1_000_000)).build()
            fun jf(titles: Titles) = Jellyfin(Session(server.url("/").toString().trimEnd('/'), "t", "u", "Tester"), JellyfinHttp(ok, ClientInfo("Phone", "d", "1")), titles)
            fun movie(at: Long) = Item(id = "m", name = "Low Tide", type = "Movie", userData = UserData(playbackPositionTicks = at))
            server.enqueue(
                MockResponse().setHeader("Content-Type", "application/json").setHeader("Cache-Control", "max-age=0")
                    .setBody("""{"Id":"m","Name":"Low Tide","Type":"Movie","UserData":{"PlaybackPositionTicks":100}}"""),
            )
            val first = Titles()
            runBlocking { jf(first).item("m") }
            assertEquals(100L, first.data("m")?.playbackPositionTicks)

            // Watched since: what the server said back then doesn't bring the old place back.
            first.learn(listOf(movie(900)), first.now())
            runBlocking { fromLastTime { jf(first).item("m") } }
            assertEquals(900L, first.data("m")?.playbackPositionTicks)

            // The app starts again without the server: where the download was left counts, in whichever order they're read.
            for (downloadFirst in listOf(true, false)) {
                val later = Titles()
                if (downloadFirst) later.learn(listOf(movie(500)), Titles.ON_THIS_DEVICE)
                runBlocking { fromLastTime { jf(later).item("m") } }
                if (!downloadFirst) later.learn(listOf(movie(500)), Titles.ON_THIS_DEVICE)
                assertEquals(500L, later.data("m")?.playbackPositionTicks)
                // Until the server is heard from.
                later.learn(listOf(movie(700)), later.now())
                assertEquals(700L, later.data("m")?.playbackPositionTicks)
            }
        }
    }

    @Test fun keptAnswersDontAskTheServer() {
        val server = MockWebServer().apply { start() }
        try {
            val ok = OkHttpClient.Builder().cache(Cache(File(folder.root, "kept"), 1_000_000)).build()
            val jf = Jellyfin(Session(server.url("/").toString().trimEnd('/'), "token", "u1", "Tester", null), JellyfinHttp(ok, ClientInfo("Pixel", "dev-1", "0.7.0")))
            server.enqueue(MockResponse().setBody("""{"Items":[{"Id":"v1","Name":"Movies"}]}""").setHeader("Cache-Control", "max-age=60"))
            assertEquals("Movies", runBlocking { jf.views().items.single().name })
            assertEquals("Movies", runBlocking { fromLastTime { jf.views().items.single().name } })
            assertEquals(1, server.requestCount)
            // Never asked before, so there's nothing to show, and still no request.
            try {
                runBlocking { fromLastTime { jf.item("nothing") } }
                fail()
            } catch (_: ApiException) {
            }
            assertEquals(1, server.requestCount)
        } finally {
            server.shutdown()
        }
    }
}
