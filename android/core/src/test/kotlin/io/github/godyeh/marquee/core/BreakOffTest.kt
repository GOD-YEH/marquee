package io.github.godyeh.marquee.core

import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class BreakOffTest {
    private val server = MockWebServer()
    private val ok = OkHttpClient.Builder().addInterceptor(BreakOff).build()

    @Before fun start() = server.start()
    @After fun stop() = server.shutdown()

    private fun get() = ok.newCall(Request.Builder().url(server.url("/film")).build()).execute()

    @Test
    fun aFilmThatIsNotReadToItsEndIsLeftAtOnce() {
        // It comes in slowly: there's no reading it to the end.
        server.enqueue(MockResponse().setBody(Buffer().write(ByteArray(4_000_000))).throttleBody(100_000, 50, TimeUnit.MILLISECONDS))
        server.enqueue(MockResponse().setBody("index"))
        val film = get()
        assertEquals(4_000_000, film.body!!.contentLength())
        film.body!!.source().readByteArray(1000)
        val since = System.nanoTime()
        film.close()
        val ms = (System.nanoTime() - since) / 1_000_000
        assertTrue("took $ms ms", ms < 50)
        // The next one goes over a connection of its own.
        assertEquals("index", get().use { it.body!!.string() })
        assertEquals(listOf(0, 0), List(2) { server.takeRequest().sequenceNumber })
    }

    @Test
    fun aConnectionIsUsedAgainWhenLittleIsLeftOfAnAnswer() {
        server.enqueue(MockResponse().setBody("x".repeat(20_000)))
        server.enqueue(MockResponse().setBody("the whole of it"))
        server.enqueue(MockResponse().setBody("more"))
        get().use { it.body!!.source().readByteArray(100) }
        assertEquals("the whole of it", get().use { it.body!!.string() })
        assertEquals("more", get().use { it.body!!.string() })
        assertEquals(listOf(0, 1, 2), List(3) { server.takeRequest().sequenceNumber })
    }

    @Test
    fun anAnswerOfUnknownLengthIsReadOrLeft() {
        server.enqueue(MockResponse().setChunkedBody("y".repeat(300_000), 8192))
        server.enqueue(MockResponse().setChunkedBody("y".repeat(300_000), 8192))
        assertEquals(300_000, get().use { it.body!!.string() }.length)
        get().use { it.body!!.source().readByteArray(100) }
        assertEquals(listOf(0, 1), List(2) { server.takeRequest().sequenceNumber })
    }
}
