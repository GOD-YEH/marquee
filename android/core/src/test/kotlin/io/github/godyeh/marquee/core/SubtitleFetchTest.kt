package io.github.godyeh.marquee.core

import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class SubtitleFetchTest {
    private val server = MockWebServer()
    // As the app's own client: nothing for a second, and it gives up.
    private val ok = OkHttpClient.Builder().readTimeout(1, TimeUnit.SECONDS).build()

    @Before fun start() = server.start()
    @After fun stop() = server.shutdown()

    private fun fetch(limitMs: Long = 20_000) = runBlocking {
        withTimeoutOrNull(limitMs) { fetchSubtitles(ok, Request.Builder().url(server.url("/Subtitles/3/0/Stream.srt")).build()) }?.decodeToString()
    }

    private fun answer(status: Int = 200, body: String = "words") = MockResponse().setResponseCode(status).setBody(body)

    @Test fun oneThatIsThere() {
        server.enqueue(answer())
        assertEquals("words", fetch())
    }

    @Test fun aServerThatTakesLongerThanTheClientWaits() {
        server.enqueue(answer().setHeadersDelay(2, TimeUnit.SECONDS))
        assertEquals("words", fetch())
        assertEquals(1, server.requestCount)
    }

    @Test fun aProxyThatGivesUpWaiting() {
        server.enqueue(answer(504))
        server.enqueue(answer(524))
        server.enqueue(answer())
        assertEquals("words", fetch())
        // But not for ever.
        repeat(8) { server.enqueue(answer(504)) }
        assertNull(fetch())
        assertEquals(3 + 6, server.requestCount)
    }

    @Test fun aConnectionThatBreaks() {
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))
        server.enqueue(answer(502))
        server.enqueue(answer(body = "a longer one".repeat(1000)).setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY))
        server.enqueue(answer())
        assertEquals("words", fetch())
    }

    @Test fun oneThatCantBeHad() {
        server.enqueue(answer(404))
        assertNull(fetch())
        server.enqueue(answer(500))
        assertNull(fetch())
        assertEquals(2, server.requestCount)
    }
}
