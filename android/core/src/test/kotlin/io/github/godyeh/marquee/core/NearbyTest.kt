package io.github.godyeh.marquee.core

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NearbyTest {
    private val sockets = mutableListOf<DatagramSocket>()
    private val home = """{"Address":"http://192.168.1.10:8096","Id":"abc","Name":"Home","EndpointAddress":null}"""

    @After fun stop() = sockets.forEach { it.close() }

    /** Something on this computer that gives these answers to the first question it hears; and what it was asked. */
    private fun answering(vararg answers: String): Pair<InetSocketAddress, List<String>> {
        val socket = DatagramSocket(0, InetAddress.getLoopbackAddress()).also { sockets += it }
        val heard = CopyOnWriteArrayList<String>()
        thread(isDaemon = true) {
            runCatching {
                while (true) {
                    val p = DatagramPacket(ByteArray(1_000), 1_000)
                    socket.receive(p)
                    heard += String(p.data, 0, p.length)
                    if (heard.size == 1) for (a in answers) a.toByteArray().let { socket.send(DatagramPacket(it, it.size, p.socketAddress)) }
                }
            }
        }
        return InetSocketAddress(socket.localAddress, socket.localPort) to heard
    }

    private fun search(vararg at: InetSocketAddress, forMs: Long = 500) = runBlocking { nearbyServers(forMs) { at.toList() }.toList() }

    @Test fun findsAServer() {
        val (at, heard) = answering(home)
        assertEquals(listOf(NearbyServer("abc", "http://192.168.1.10:8096", "Home")), search(at))
        assertEquals(listOf("Who is JellyfinServer?"), heard)
    }

    @Test fun saysSoAtOnce() {
        val (at) = answering(home)
        val began = System.nanoTime()
        assertEquals("Home", runBlocking { nearbyServers(20_000) { listOf(at) }.first() }.name)
        assertTrue((System.nanoTime() - began) / 1_000_000 < 10_000)
    }

    @Test fun countsAServerOnce() {
        val (at) = answering(home, home.replace("192.168.1.10", "10.0.0.10"), home.replace("abc", "def").replace("Home", "Attic"))
        assertEquals(listOf("Home", "Attic"), search(at).map { it.name })
        // It hears the question on two networks.
        val (one) = answering(home)
        val (two) = answering(home)
        assertEquals(listOf("abc"), search(one, two).map { it.id })
    }

    @Test fun ignoresRubbish() {
        val (at) = answering(
            "", "hello", "[]", "null", "{}", "{\"Address\":",
            """{"Address":"http://192.168.1.11:8096","Name":"No id"}""",
            """{"Address":"http://192.168.1.11:8096","Id":" ","Name":"Blank id"}""",
            """{"Id":"x","Name":"No address"}""",
            """{"Address":null,"Id":"x","Name":"Null"}""",
            """{"Address":"javascript:alert(1)","Id":"x","Name":"Not a server's address"}""",
            home,
        )
        assertEquals(listOf("Home"), search(at).map { it.name })
    }

    @Test fun nobodyFillsThePage() {
        val (at) = answering(*Array(40) { home.replace("abc", "id-$it").replace("Home", "x".repeat(4_000)) })
        val found = search(at)
        assertEquals(12, found.size)
        assertEquals("x".repeat(59) + "…", found.first().name)
    }

    @Test fun tidiesWhatItSays() {
        val (at) = answering("""{"Address":"https://jf.example.com/media/","Id":"x"}""")
        assertEquals(listOf(NearbyServer("x", "https://jf.example.com/media", "Jellyfin")), search(at))
    }

    @Test fun endsWithoutAnAnswer() {
        val (at, heard) = answering()
        val began = System.nanoTime()
        assertEquals(emptyList<NearbyServer>(), search(at, forMs = 1_300))
        val took = (System.nanoTime() - began) / 1_000_000
        assertTrue("$took ms", took in 1_250..5_000)
        // A lost question is asked again.
        assertEquals(2, heard.size)
    }

    @Test fun neverFailsWithoutANetwork() {
        assertEquals(emptyList<NearbyServer>(), search(forMs = 300))
        // Nobody can be reached there: a port nothing listens on, and a name that couldn't be looked up.
        val closed = InetSocketAddress(InetAddress.getLoopbackAddress(), 9)
        assertEquals(emptyList<NearbyServer>(), search(closed, InetSocketAddress.createUnresolved("nowhere.invalid", 7359), forMs = 300))
    }
}
