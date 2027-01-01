package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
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
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlin.math.roundToLong

/** A smaller copy from its pieces: the file they make, and fetching them. The desktop is held to the same examples (pieces.test.ts). */
class PiecesTest {
    @Serializable
    class Track(val id: Int, val scale: Long)

    @Serializable
    class Example(
        val list: String, val tracks: List<Track>, val seconds: List<Double>, val head: String, val pieces: List<String>, val sizes: List<Int>,
        val begun: String, val whole: String, val short: String, val breaks: List<Break>,
    )

    @Serializable
    class Break(val what: String, val seconds: List<Double>, val head: String, val had: List<String>, val again: String, val more: List<String>, val file: String)

    private val e: Example = examples("pieces")
    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    private val head = hex(e.head)
    private val begun = hex(e.begun)
    private val whole = hex(e.whole)
    private val pieces = e.pieces.map(::hex)
    private val otherHead = hex(e.head.replace("61766331", "68766331"))

    @Test fun readsWhatAFileHoldsAndTheListOfItsPieces() {
        val is_ = readHead(head)!!
        assertEquals(e.tracks.map { it.id to it.scale }, is_.tracks.map { it.id to it.scale })
        assertNotEquals("another kind of picture", is_.packed, readHead(otherHead)!!.packed)
        assertNull(readHead(pieces[0]))
        assertNull(readHead(head.copyOf(60)))

        val at = "http://server/videos/film/"
        assertEquals(
            PieceList.Pieces("${at}hls1/main/-1.mp4?a=b&runtimeTicks=0".toHttpUrl(), (0..2).map { "${at}hls1/main/$it.mp4?a=b&runtimeTicks=${it * 30_000_000}".toHttpUrl() }, e.seconds),
            readList(e.list, "${at}main.m3u8?key=1".toHttpUrl()),
        )
        assertEquals(PieceList.Elsewhere("${at}main.m3u8?key=1".toHttpUrl()), readList("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nmain.m3u8?key=1\n", "${at}master.m3u8".toHttpUrl()))
        assertEquals("${at}4.mp4?a=b&runtimeTicks=85000000".toHttpUrl(), afterLast("${at}2.mp4?a=b&runtimeTicks=60000000".toHttpUrl(), 2, 8.5))
        assertNull(afterLast("${at}piece.mp4".toHttpUrl(), 1, 8.5))
        for (odd in listOf("", "<html>", e.list.replace(Regex("#EXT-X-MAP.*\n"), ""), "#EXT-X-STREAM-INF:BANDWIDTH=1\n")) assertNull(odd, readList(odd, at.toHttpUrl()))
    }

    @Test fun putsThePiecesIntoOneFile() {
        val tracks = readHead(head)!!.tracks
        val content = pieces.map(::contentOf)
        assertEquals(e.sizes, content.map { it.size })
        val put = content.map { Put(it.size, timesOf(it)) }
        assertArrayEquals(whole, head + indexOf(tracks, 3, put) + content[0] + content[1] + content[2])
        assertArrayEquals("one that ended early", hex(e.short), head + indexOf(tracks, 3, put.take(2)) + content[0] + content[1])
        assertArrayEquals(begun, head + recordOf(tracks, e.seconds, e.sizes.take(1)) + content[0])
        assertEquals(0, contentOf("<html>no</html>".toByteArray()).size)
    }

    @Test fun readsWhenAPieceBeginsAndEndsAndHowFarThatIsFromTheFilm() {
        assertEquals(mapOf(1 to 48_000L..96_000L, 2 to 156_000L..300_000L), timesOf(contentOf(pieces[1])))
        assertEquals(emptyMap<Int, LongRange>(), timesOf(head))
        val clocks = (listOf(head) + e.breaks.map { hex(it.again) }).map { clockOf(it).values.toList() }
        assertEquals(listOf(listOf(-8000.0, -12_000.0), listOf(24_000.0, 84_000.0), listOf(-8000.0, 0.0), listOf(-8000.0, 0.0)), clocks)
        assertEquals(emptyMap<Int, Double>(), clockOf("<html>".toByteArray()))
    }

    @Test fun theFileItselfSaysWhatIsHereOfIt() {
        val is_ = readBegun(begun, begun.size.toLong())!!
        assertEquals(listOf(e.sizes[0]), is_.sizes)
        assertEquals(3, is_.count)
        assertEquals(8.5, is_.seconds, 0.001)
        assertArrayEquals(head, is_.head)
        assertEquals("the last of it never reached the storage", emptyList<Int>(), readBegun(begun, begun.size - 1L)!!.sizes)
        assertNull("it’s whole already", readBegun(whole, whole.size.toLong()))
        for (odd in listOf(head, ByteArray(0), ByteArray(5000), begun.copyOf(head.size + 40))) assertNull(readBegun(odd, odd.size.toLong()))
    }

    // ---- Fetching

    @get:Rule val folder = TemporaryFolder()
    private val server = MockWebServer()
    private val target get() = File(folder.root, "title/Low Tide.mp4")
    private val part get() = File(target.path + ".part")
    private var first = head
    private var have = pieces
    private var list = e.list
    private var answer = """{"PlaySessionId":"one","MediaSources":[{"Id":"film","TranscodingUrl":"/videos/film/master.m3u8?key=1"}]}"""
    private val odd = HashMap<String, MockResponse>()
    private var ask: (String) -> MockResponse? = { null }
    private val asked = CopyOnWriteArrayList<String>()
    private val told = ArrayList<Pair<Long, Long>>()
    private val released = ArrayList<String>()

    private val broken = MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST)
    private fun says(status: Int) = MockResponse().setResponseCode(status)

    @Before fun start() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                assertEquals("me", request.getHeader("Authorization"))
                val name = request.requestUrl!!.pathSegments.last()
                if (name.endsWith(".mp4")) asked += name
                odd[name]?.let { return it }
                ask(name)?.let { return it }
                fun body(b: ByteArray) = MockResponse().setBody(Buffer().write(b))
                return when (name) {
                    "PlaybackInfo" -> MockResponse().setBody(answer)
                    "master.m3u8" -> MockResponse().setBody("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nmain.m3u8?key=1\n")
                    "main.m3u8" -> MockResponse().setBody(list)
                    "-1.mp4" -> body(first)
                    else -> have.getOrNull(name.substringBefore('.').toInt())?.let(::body) ?: says(404)
                }
            }
        }
        server.start()
    }

    @After fun stop() = server.shutdown()

    private fun fetch(room: Long = Long.MAX_VALUE): PieceFetch {
        val session = Session(server.url("/").toString(), "t", "ann", "Ann")
        val jf = Jellyfin(session, JellyfinHttp(OkHttpClient(), ClientInfo("Test", "d", "1")))
        val ask = jf.copyRequest("film", "film", SmallerCopy(1, 2, 3)).newBuilder().header("Authorization", "me").build()
        return PieceFetch(OkHttpClient(), ask, "film", jf::absolute, target, { room }, { released += it }, { bytes, total -> told += bytes to total })
    }

    @Test fun fetchesAllOfThemAndSaysHowLargeItWillBe() {
        assertEquals(Fetched.Done(whole.size.toLong()), fetch().run())
        assertArrayEquals(whole, target.readBytes())
        assertFalse(part.exists())
        assertEquals(listOf(begun.size, begun.size + e.sizes[1], whole.size).map { it.toLong() }, told.map { it.first })
        assertEquals(listOf((begun.size * 8.5 / 3).roundToLong(), whole.size.toLong()), listOf(told[0].second, told[2].second))
        assertEquals("the server can stop", listOf("one"), released)
    }

    @Test fun goesOnFromThePieceItStoppedAt() {
        odd["1.mp4"] = broken
        assertEquals(Fetched.Dropped(moved = true), fetch().run())
        assertArrayEquals(begun, part.readBytes())
        odd["1.mp4"] = says(503)
        assertEquals(Fetched.Dropped(moved = false, 503), fetch().run())
        odd.clear()
        asked.clear()
        assertEquals(Fetched.Done(whole.size.toLong()), fetch().run())
        assertArrayEquals(whole, target.readBytes())
        assertEquals(listOf("-1.mp4", "1.mp4", "-1.mp4", "2.mp4"), asked)
    }

    /** The first answer is how the file was begun, and the next one is how the server begins anew. */
    private fun anew(b: Break) {
        var heads = 0
        odd.clear()
        ask = { name -> if (name == "-1.mp4") MockResponse().setBody(Buffer().write(hex(if (heads++ == 0) b.head else b.again))) else null }
    }

    @Test fun beginsAnewAfterABreak() {
        for (b in e.breaks) {
            target.delete()
            asked.clear()
            b.seconds.forEachIndexed { i, s -> list = list.replace(Regex("[\\d.]+, nodesc\nhls1/main/$i"), "$s, nodesc\nhls1/main/$i") }
            ask = { null }
            first = hex(b.head)
            have = b.had.map(::hex)
            odd["2.mp4"] = says(503)
            assertEquals(b.what, Fetched.Dropped(moved = true, 503), fetch().run())
            // The list says three pieces. What the server makes from the earlier picture on can be more.
            anew(b)
            have = (b.had + b.more).map(::hex)
            assertEquals(b.what, Fetched.Done(b.file.length / 2L), fetch().run())
            assertArrayEquals(b.what, hex(b.file), target.readBytes())
            assertEquals(b.what, listOf("-1.mp4", "2.mp4", "-1.mp4") + b.more.drop(1).indices.map { "${it + 3}.mp4" }, asked.drop(4))
        }
    }

    @Test fun aServerThatBeginsAnewByItself() {
        val b = e.breaks[0]
        anew(b)
        have = (b.had + b.more).map(::hex)
        assertTrue(fetch().run() is Fetched.Done)
        assertArrayEquals(hex(b.file), target.readBytes())
    }

    @Test fun startsOverWhenTheServerMakesItDifferentlyByNow() {
        odd["1.mp4"] = broken
        fetch().run()
        odd.clear()
        asked.clear()
        first = otherHead
        assertEquals(Fetched.Done(whole.size.toLong()), fetch().run())
        assertArrayEquals(hex(e.whole.replace("61766331", "68766331")), target.readBytes())
        assertEquals(listOf("-1.mp4", "0.mp4", "1.mp4", "2.mp4"), asked)
    }

    @Test fun aFilmThatIsOverALittleBeforeItShouldBe() {
        have = pieces.take(2)
        assertTrue(fetch().run() is Fetched.Done)
        assertArrayEquals(hex(e.short), target.readBytes())
    }

    @Test fun oneThatStopsInTheMiddleIsNotOver() {
        list = e.list.replace("3.000000", "60.000000")
        odd["1.mp4"] = says(404)
        assertEquals(Fetched.Dropped(moved = true, 500), fetch().run())
        odd["1.mp4"] = MockResponse().setBody("<html>")
        assertEquals(Fetched.Dropped(moved = false, 500), fetch().run())
        odd["1.mp4"] = says(401)
        assertEquals(Fetched.Failed(downloadError(401), 401), fetch().run())
    }

    @Test fun stopsWhenItIsToldToAndWhenThereIsNoRoom() {
        odd["1.mp4"] = MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE)
        val f = fetch()
        var is_: Fetched? = null
        val over = thread { is_ = f.run() }
        while ("1.mp4" !in asked) Thread.sleep(5)
        f.cancel()
        over.join(5_000)
        assertEquals(Fetched.Cancelled, is_)
        assertArrayEquals(begun, part.readBytes())
        assertEquals(listOf("one"), released)
        odd.clear()
        assertEquals(Fetched.Failed(NO_ROOM), fetch(room = 10).run())
    }

    @Test fun saysSoWhenTheServerDoesNotMakeOne() {
        answer = """{"MediaSources":[{"Id":"film"}]}"""
        assertEquals(Fetched.Failed(NO_COPY), fetch().run())
        answer = """{"MediaSources":[{"Id":"film","TranscodingUrl":"/videos/film/main.m3u8"}]}"""
        list = "#EXTM3U\n#EXTINF:6,\n0.ts\n"
        assertEquals(Fetched.Failed(NO_COPY), fetch().run())
        odd["PlaybackInfo"] = says(403)
        assertEquals(Fetched.Failed(downloadError(403), 403), fetch().run())
    }
}
