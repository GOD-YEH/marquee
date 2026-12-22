package io.github.godyeh.marquee.core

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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.random.Random

/** Fetching a download's file, against a server that sends ranges the way Jellyfin does. */
class FetchTest {
    @get:Rule val folder = TemporaryFolder()
    private val server = MockWebServer()
    private val ok = OkHttpClient.Builder().readTimeout(2, TimeUnit.SECONDS).build()

    /** The server's file, when it was changed, and how many bytes a reply brings before the line drops. */
    private var file = Random(1).nextBytes(300_000)
    private var changed = "Mon, 01 Dec 2026 08:00:00 GMT"
    private var cutAfter: Int? = null
    private val target get() = File(folder.root, "title/Low Tide (2023).mkv")
    private val part get() = File(target.path + ".part")

    @Before fun start() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val asked = request.getHeader("Range")?.let { Regex("""bytes=(\d+)-""").matchEntire(it)!!.groupValues[1].toInt() }
                val same = request.getHeader("If-Range").let { it == null || it == changed }
                val from = asked?.takeIf { same } ?: 0
                val res = MockResponse().setHeader("Last-Modified", changed)
                if (asked != null && same && asked >= file.size) return res.setResponseCode(416).setHeader("Content-Range", "bytes */${file.size}")
                if (asked != null && same) res.setResponseCode(206).setHeader("Content-Range", "bytes $from-${file.size - 1}/${file.size}")
                res.setBody(Buffer().write(file, from, file.size - from))
                cutAfter?.let { res.setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY) }
                return res
            }
        }
        server.start()
    }

    @After fun stop() = server.shutdown()

    private var stamp: String? = null
    private var size = 0L

    private fun fetch(room: Long = Long.MAX_VALUE) = FileFetch(
        ok, Request.Builder().url(server.url("/Items/m-1/Download")).build(), target, stamp, size, { room },
        onAnswer = { total, s -> size = total; stamp = s },
    )

    private fun asked(): RecordedRequest = server.takeRequest(1, TimeUnit.SECONDS)!!

    private fun havePart(bytes: ByteArray) {
        target.parentFile.mkdirs()
        part.writeBytes(bytes)
    }

    @Test fun fetchesAWholeFile() {
        assertEquals(Fetched.Done(300_000), fetch().run())
        assertArrayEquals(file, target.readBytes())
        assertFalse(part.exists())
        assertEquals(changed, stamp)
        assertEquals(300_000L, size)
        val request = asked()
        assertNull(request.getHeader("Range"))
        assertEquals("identity", request.getHeader("Accept-Encoding"))
    }

    @Test fun goesOnFromWhereItWasCutOff() {
        cutAfter = 1
        val first = fetch().run()
        assertEquals(Fetched.Dropped(moved = true), first)
        val have = part.length()
        assertTrue("some of it is here", have in 1 until 300_000)
        cutAfter = null
        assertEquals(Fetched.Done(300_000), fetch().run())
        assertArrayEquals(file, target.readBytes())
        asked()
        val second = asked()
        assertEquals("bytes=$have-", second.getHeader("Range"))
        assertEquals(changed, second.getHeader("If-Range"))
    }

    @Test fun startsOverWhenTheServersFileChanged() {
        havePart(file.copyOf(100_000))
        stamp = changed
        size = 300_000
        file = Random(2).nextBytes(280_000)
        changed = "Tue, 02 Dec 2026 08:00:00 GMT"
        assertEquals(Fetched.Done(280_000), fetch().run())
        assertArrayEquals(file, target.readBytes())
    }

    @Test fun startsOverWhenItsAnotherSize() {
        // Swapped for one with the same date, which the server doesn't notice.
        havePart(file.copyOf(100_000))
        stamp = changed
        size = 300_000
        file = Random(3).nextBytes(310_000)
        assertEquals(Fetched.Done(310_000), fetch().run())
        assertArrayEquals(file, target.readBytes())
    }

    @Test fun takesTheWholeFileFromAServerThatCantGoOn() {
        havePart(Random(4).nextBytes(100_000))
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = MockResponse().setBody(Buffer().write(file))
        }
        assertEquals(Fetched.Done(300_000), fetch().run())
        assertArrayEquals(file, target.readBytes())
    }

    @Test fun finishesOneThatWasAllHere() {
        havePart(file)
        stamp = changed
        size = 300_000
        assertEquals(Fetched.Done(300_000), fetch().run())
        assertArrayEquals(file, target.readBytes())
    }

    @Test fun startsOverWhenMoreIsHereThanThereIs() {
        havePart(Random(5).nextBytes(400_000))
        assertEquals(Fetched.Done(300_000), fetch().run())
        assertArrayEquals(file, target.readBytes())
    }

    @Test fun saysWhyItCant() {
        fun answering(code: Int): Fetched {
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest) = MockResponse().setResponseCode(code)
            }
            return fetch().run()
        }
        assertEquals(Fetched.Failed("The server doesn’t allow downloads for your account.", 403), answering(403))
        assertEquals(Fetched.Failed("The server couldn’t find the file.", 404), answering(404))
        assertEquals(Fetched.Dropped(moved = false, status = 503), answering(503))
        assertEquals(Fetched.Dropped(moved = false, status = 429), answering(429))
    }

    @Test fun keepsWhatIsHereWhenThereIsNoRoom() {
        havePart(file.copyOf(100_000))
        assertEquals(Fetched.Failed(NO_ROOM), fetch(room = 199_999).run())
        assertEquals(100_000, part.length())
        assertEquals(Fetched.Done(300_000), fetch(room = 200_000).run())
    }

    @Test fun saysSoWhenTheFolderCantBeMade() {
        folder.newFile("title")
        assertEquals(Fetched.Failed(CANT_SAVE), fetch().run())
    }

    @Test fun stopsWhenToldAndKeepsWhatIsHere() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = MockResponse().setBody(Buffer().write(file)).throttleBody(20_000, 100, TimeUnit.MILLISECONDS)
        }
        val fetch = fetch()
        var how: Fetched? = null
        val run = thread { how = fetch.run() }
        while (part.length() < 20_000) Thread.sleep(5)
        fetch.cancel()
        run.join(2_000)
        assertEquals(Fetched.Cancelled, how)
        assertTrue(part.length() in 1 until 300_000)
        assertFalse(target.exists())
        // Told before it began: it doesn't.
        assertEquals(Fetched.Cancelled, fetch.run())
    }

    @Test fun noticesAServerThatIsGone() {
        val gone = fetch()
        server.shutdown()
        assertEquals(Fetched.Dropped(moved = false), gone.run())
    }

    @Test fun fetchesTheEndAgainAfterACrash() {
        part.parentFile!!.mkdirs()
        RandomAccessFile(part, "rw").use { it.setLength(40_000_000) }
        assertEquals(40_000_000L, partSize(target))
        cutLooseEnd(target)
        assertEquals("the last of it may never have been written", 8_000_000L, partSize(target))
        cutLooseEnd(target)
        assertEquals(0L, partSize(target))
        assertTrue(part.delete())
        cutLooseEnd(target)
        assertFalse("nothing to cut", part.exists())
        assertEquals(0L, partSize(target))
    }

    @Test fun tellsHowFastItGoes() {
        val speed = Speed()
        assertEquals(0L, speed.add(1_000, 5_000_000))
        assertEquals("too soon to tell", 0L, speed.add(2_000, 15_000_000))
        assertEquals(10_000_000L, speed.add(3_000, 25_000_000))
        // It slows down: the figure follows over some seconds.
        val next = speed.add(4_000, 27_000_000)
        assertTrue("$next", next in 8_000_000 until 9_000_000)
        // Started over.
        assertEquals(0L, speed.add(5_000, 1_000))
    }

    @Test fun waitsLongerEachTime() {
        assertEquals(listOf(5_000L, 10_000L, 20_000L, 40_000L, 80_000L, 160_000L, 300_000L, 300_000L), (1..8).map(::retryAfter))
    }
}
