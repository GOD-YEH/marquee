package io.github.godyeh.marquee.core

import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class ServerSearchTest {
    private lateinit var server: MockWebServer
    private val auth = JellyfinAuth(JellyfinHttp(OkHttpClient(), ClientInfo("Pixel", "dev-1", "0.7.0")))
    private val info = """{"ServerName":"Home","Version":"10.10.3","Id":"abc"}"""

    @Before fun start() { server = MockWebServer().apply { start() } }
    @After fun stop() { server.shutdown() }

    private fun wrong(input: String): String = try {
        runBlocking { auth.findServer(input) }
        fail()
        ""
    } catch (e: ApiException) {
        e.message!!
    }

    @Test fun triesTheLikelyAddresses() {
        assertEquals(listOf("https://jf.example.com", "http://jf.example.com:8096", "http://jf.example.com"), serverCandidates(" jf.example.com/ "))
        assertEquals(listOf("https://jf.example.com/media", "http://jf.example.com:8096/media", "http://jf.example.com/media"), serverCandidates("jf.example.com/media"))
        assertEquals(listOf("http://192.168.1.10:8096", "https://192.168.1.10:8096"), serverCandidates("192.168.1.10:8096"))
        assertEquals(listOf("https://jf.example.com:8920", "http://jf.example.com:8920"), serverCandidates("jf.example.com:8920"))
        assertEquals(listOf("HTTP://jf.example.com"), serverCandidates("HTTP://jf.example.com//"))
    }

    @Test fun findsTheServerWithoutASchemeTyped() {
        server.enqueue(MockResponse().setBody(info))
        server.enqueue(MockResponse().setBody(info)) // the https:// try, if it gets this far
        val found = runBlocking { auth.findServer("${server.hostName}:${server.port}") }
        assertEquals("http://${server.hostName}:${server.port}", found.server)
        assertEquals("Home", found.info.serverName)
    }

    @Test fun signsInAtTheAddressTheServerMovedTo() {
        val moved = MockWebServer().apply { start() }
        try {
            server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", moved.url("/jf/System/Info/Public")))
            moved.enqueue(MockResponse().setBody(info))
            val found = runBlocking { auth.findServer(server.url("/").toString()) }
            assertEquals(moved.url("/jf").toString(), found.server)
        } finally {
            moved.shutdown()
        }
    }

    @Test fun saysWhenSomethingElseAnswers() {
        server.enqueue(MockResponse().setBody("<html>router</html>"))
        assertEquals("That address answers, but it isn’t a Jellyfin server.", wrong(server.url("/").toString()))
        server.enqueue(MockResponse().setResponseCode(404))
        assertEquals("That address answers, but it isn’t a Jellyfin server.", wrong(server.url("/").toString()))
    }

    @Test fun saysWhenNothingAnswers() {
        val url = server.url("/").toString()
        server.shutdown()
        assertEquals("Couldn’t reach the server.", wrong(url))
    }
}
