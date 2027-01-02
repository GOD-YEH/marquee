package io.github.godyeh.marquee.core

import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same library as the desktop's test has (tests/api.test.ts). */
class SearchTest {
    private val films = listOf(
        Triple("a", "Spider-Man", null), Triple("b", "Iron Man", null), Triple("c", "Le Fabuleux Destin", "Amélie"),
        Triple("d", "流浪地球", null), Triple("e", "Crouching Tiger", "臥虎藏龍"), Triple("f", "Long Way Home", null), Triple("g", "恐龙", null),
    )
    private val names = AtomicInteger()
    private var namesTakeMs = 0L
    private val server = MockWebServer().apply {
        dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val url = request.requestUrl!!
                val term = url.queryParameter("searchTerm")
                val ids = url.queryParameter("ids")?.split(",")
                val all = term == null && ids == null
                if (all) names.incrementAndGet()
                val found = films.filter { (id, name) -> if (ids != null) id in ids else term == null || name.contains(term, ignoreCase = true) }
                val items = found.joinToString(",") { (id, name, original) -> """{"Id":"$id","Name":"$name","Type":"Movie"${if (original != null) ""","OriginalTitle":"$original"""" else ""}}""" }
                return MockResponse().setBody("""{"Items":[$items],"TotalRecordCount":${found.size}}""").apply { if (all) setHeadersDelay(namesTakeMs, TimeUnit.MILLISECONDS) }
            }
        }
        start()
    }
    private val jf = Jellyfin(Session(server.url("/").toString().trimEnd('/'), "tok", "u1", "chai"), JellyfinHttp(OkHttpClient(), ClientInfo("Pixel", "d", "1")))

    @After fun stop() = server.shutdown()

    private suspend fun found(term: String) = jf.search(term).items.joinToString("") { it.id }

    @Test
    fun `what was probably meant, and titles in Chinese by how they're said`() = runBlocking {
        jf.readyNames()
        assertEquals(listOf("b", "a", "c", ""), listOf("iron", "spiderman", "amelie", "zebra").map { found(it) })
        // After what has the word in it, and never twice.
        assertEquals(listOf("d", "e", "feg", "g"), listOf("liulang", "wohucanglong", "long", "恐龍").map { found(it) })
        assertEquals("they're kept", 1, names.get())
    }

    @Test
    fun `what was found doesn't wait for a large library's names`() = runBlocking {
        namesTakeMs = 5000
        val began = System.nanoTime()
        assertEquals("b", found("iron"))
        assertTrue((System.nanoTime() - began) / 1_000_000 < 3000)
    }
}
