package io.github.godyeh.marquee.player

import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.random.Random
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class HeadTest {
    /** Too large for the end to be asked for along with anything before it. */
    private val all = Random(3).nextBytes(20_000_000)
    private val index = 19_900_000L
    private val server = MockWebServer()
    private val scope = CoroutineScope(SupervisorJob())
    private val asked = mutableListOf<String?>()

    /** What the server says to a part that's asked for. */
    private var answer: (from: Int, to: Int) -> MockResponse = ::part

    private fun part(from: Int, to: Int) = MockResponse().setResponseCode(206)
        .setHeader("Content-Range", "bytes $from-${minOf(to, all.size - 1)}/${all.size}")
        .setHeader("Content-Type", "video/x-matroska")
        .setBody(Buffer().write(all, from, minOf(to + 1, all.size) - from))

    @Before
    fun start() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val range = request.getHeader("Range")
                synchronized(asked) { asked += range }
                val (from, to) = range!!.removePrefix("bytes=").split('-').map(String::toInt)
                return answer(from, to)
            }
        }
        server.start()
    }

    @After
    fun stop() {
        scope.cancel()
        server.shutdown()
    }

    private fun head(first: Int = 65_536, look: (Parts) -> Unit) =
        Head(scope, OkHttpClient(), Request.Builder().url(server.url("/film")).header("Authorization", "me").build(), first, look).begin()

    /** Goes from the start to the index, as an extractor does. */
    private val toTheIndex: (Parts) -> Unit = { file ->
        assertArrayEquals(all.copyOf(16_384), file.read(0, 16_384))
        assertEquals(all.size.toLong(), file.length)
        file.read(index, index + 16_384)
        // What's left after this is little enough to come as well, however slowly it does.
        file.read(index + 16_384, index + 49_152)
    }

    /** All there is from [position] on without asking the server. */
    private fun Head.from(position: Long): ByteArray {
        val got = Buffer()
        var at = position
        val some = ByteArray(10_000)
        while (true) {
            val n = (at(at) ?: break).read(at, some, 0, some.size)
            if (n < 0) break
            got.write(some, 0, n)
            at += n
        }
        return got.readByteArray()
    }

    @Test
    fun theStartAndTheIndexAreThere() {
        val head = head(look = toTheIndex)
        assertArrayEquals(all.copyOf(65_536), head.from(0))
        assertArrayEquals("from the middle too", all.copyOfRange(30_000, 65_536), head.from(30_000))
        // To the end of the file, with one request.
        assertArrayEquals(all.copyOfRange(index.toInt(), all.size), head.from(index))
        assertEquals(listOf("bytes=0-65535", "bytes=$index-${all.size - 1}"), asked)
        assertEquals("video/x-matroska", head.headers!!["Content-Type"])
        assertEquals("me", server.takeRequest().getHeader("Authorization"))
        assertNull("the player asks for the place itself", head.at(1_000_000))
        assertEquals(2, asked.size)
    }

    private fun element(id: Long, size: Int) = Buffer().apply {
        for (shift in listOf(24, 16, 8, 0)) if (id shr shift != 0L) writeByte((id shr shift).toInt() and 0xFF)
        writeByte(0x08).writeInt(size) // five bytes for its length
    }.readByteArray()

    /** A film's fonts are left out of what the player reads, and never asked for; the video after them comes as ever. */
    @Test
    fun thePlayerReadsNothingOfTheFonts() {
        val before = element(0x1A45DFA3, 20) + ByteArray(20) + element(0x18538067, all.size - 34) + element(0x1549A966, 5_000) + ByteArray(5_000)
        val from = before.size.toLong()
        val fonts = 9_000_000
        (before + element(0x1941A469, fonts)).copyInto(all)
        val video = from + 9 + fonts
        element(0x1F43B675, 5_000_000).copyInto(all, video.toInt())
        val head = head { it.read(0, 100) }
        assertNotNull(head.at(0))
        assertArrayEquals("up to them", all.copyOf(from.toInt()), head.from(0))
        assertEquals(from until video, head.attached)
        val empty = ByteArray(fonts + 9) { 1 }
        var n = 0
        while (n < empty.size) n += head.emptied(from + n, empty, n, 7)
        assertEquals(0xEC.toByte(), empty[0])
        assertEquals(fonts.toLong(), Buffer().write(empty, 1, 8).readLong() and 0xFFFFFFFFFFFFFFL)
        assertTrue(empty.drop(9).all { it == 0.toByte() })
        assertEquals(listOf("bytes=0-65535"), asked)
    }

    @Test
    fun fontsComeOutOfAFile() {
        fun part(id: Long, bytes: ByteArray) = element(id, bytes.size) + bytes
        fun file(name: String, type: String, bytes: ByteArray) = part(0x61A7, part(0x466E, name.toByteArray()) + part(0x4660, type.toByteArray()) + part(0x465C, bytes) + part(0x46AE, ByteArray(4)))
        val some = ByteArray(300) { it.toByte() }
        val all = part(0x1941A469, file("cover.jpg", "image/jpeg", ByteArray(50)) + file("A.TTF", "application/octet-stream", some) + file("b", "font/otf", byteArrayOf(1, 2)))
        val found = mutableListOf<Font?>()
        fontsIn(Buffer().write(all)) { found += it }
        assertEquals(listOf(null, "A.TTF", "b"), found.map { it?.name })
        assertArrayEquals(some, found[1]!!.bytes)
        found.clear()
        fontsIn(Buffer().write(all), but = 2) { found += it }
        assertEquals("goes on after those that came", listOf("b"), found.map { it?.name })
    }

    /** What has come can be used before the rest is there. */
    @Test
    fun nothingWaitsForTheWholePart() {
        answer = { from, to -> part(from, to).throttleBody(16_384, 200, TimeUnit.MILLISECONDS) }
        val began = System.nanoTime()
        val head = head(first = 1_000_000) { it.read(0, 100) }
        val some = ByteArray(1_000)
        assertEquals(1_000, head.at(0)!!.read(0, some, 0, 1_000))
        assertArrayEquals(all.copyOf(1_000), some)
        // 12 s for all of it.
        assertTrue(System.nanoTime() - began < 2_000_000_000)
    }

    /** The player gets to where the index is as soon as whoever is looking for it, or sooner. */
    @Test
    fun thePlayerWaitsForWhatIsAboutToBeAskedFor() {
        val go = CountDownLatch(1)
        val head = head {
            it.read(0, 100)
            go.await()
            Thread.sleep(30)
            it.read(index, index + 100)
        }
        assertNotNull(head.at(0))
        go.countDown()
        val piece = head.at(index)
        assertNotNull(piece)
        assertEquals(100, piece!!.read(index, ByteArray(100), 0, 100))
    }

    @Test
    fun butNotForLong() {
        val go = CountDownLatch(1)
        val head = head {
            it.read(0, 100)
            go.await()
        }
        assertNotNull(head.at(0))
        val began = System.nanoTime()
        assertNull(head.at(5_000_000))
        assertTrue(System.nanoTime() - began in 80_000_000..1_000_000_000)
        go.countDown()
    }

    @Test
    fun aServerThatSaysNo() {
        for (no in listOf(MockResponse().setResponseCode(404), MockResponse().setBody("all of it"), MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))) {
            answer = { _, _ -> no }
            var said: Exception? = null
            val done = CountDownLatch(1)
            val head = head {
                try {
                    it.read(0, 100)
                } catch (e: Exception) {
                    said = e
                    throw e
                } finally {
                    done.countDown()
                }
            }
            assertNull(head.at(0))
            assertTrue(done.await(5, TimeUnit.SECONDS))
            assertTrue(said is IOException)
        }
    }

    /** The connection breaks off: what came before that is there, and the player asks for the rest. */
    @Test
    fun aPartThatBreaksOff() {
        answer = { from, to -> part(from, to).setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY) }
        val head = head { it.read(0, 100) }
        val got = head.from(0)
        assertTrue("${got.size}", got.size in 1..65_535)
        assertArrayEquals(all.copyOf(got.size), got)
        assertNull(head.at(got.size.toLong()))
    }

    /** A broken file can lead anywhere, and an index can be larger than it's worth. */
    @Test
    fun thereIsAnEndToIt() {
        val done = CountDownLatch(1)
        head { file ->
            try {
                file.read(0, 100)
                for (at in 1..100) file.read(at * 1_000_000L, at * 1_000_000L + 900_000)
            } finally {
                done.countDown()
            }
        }
        assertTrue(done.await(10, TimeUnit.SECONDS))
        assertTrue("${asked.size}", asked.size in 5..15)
    }

    @Test
    fun oneThatIsClosedHasNothing() {
        val head = head(look = toTheIndex)
        assertArrayEquals(all.copyOf(65_536), head.from(0))
        head.close()
        assertTrue(head.closed)
        assertNull(head.at(0))
    }
}
