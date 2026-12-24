package io.github.godyeh.marquee.player

import androidx.media3.common.C
import java.io.EOFException
import java.io.File
import java.io.IOException
import kotlin.random.Random
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class FilmTest {
    /** A file that's in memory, and what was read of it. */
    private class Kept(private val all: ByteArray, private val known: Boolean = true) : Parts() {
        val asked = mutableListOf<LongRange>()

        override fun read(from: Long, to: Long): ByteArray {
            asked += from until to
            if (known) length = all.size.toLong()
            return all.copyOfRange(minOf(from, all.size.toLong()).toInt(), minOf(to, all.size.toLong()).toInt())
        }
    }

    private val all = Random(7).nextBytes(1_000_000)

    @Test
    fun whatIsPassedOverIsNotLoaded() {
        val file = Kept(all)
        val input = Leaps(file)
        val head = ByteArray(100)
        input.readFully(head, 0, 100)
        assertArrayEquals(all.copyOf(100), head)
        input.skipFully(700_000)
        input.readFully(head, 0, 100)
        assertArrayEquals(all.copyOfRange(700_100, 700_200), head)
        assertEquals(listOf(0L until 65_536, 700_100L until 765_636), file.asked)
        assertEquals(700_200, input.position)
        assertEquals(1_000_000, input.length)
        // What's here already isn't asked for again, and a leap back is one too.
        input.leapTo(700_110)
        input.readFully(head, 0, 100)
        assertArrayEquals(all.copyOfRange(700_110, 700_210), head)
        assertEquals(2, file.asked.size)
    }

    @Test
    fun aLongPartComesWithOneAnswer() {
        val file = Kept(all)
        val input = Leaps(file)
        input.skipFully(5000)
        val part = ByteArray(300_000)
        input.readFully(part, 0, part.size)
        assertArrayEquals(all.copyOfRange(5000, 305_000), part)
        assertEquals(listOf(0L until 65_536, 65_536L until 305_000), file.asked)
        assertEquals(305_000, input.loaded)
    }

    @Test
    fun peekingLeavesThePlace() {
        val input = Leaps(Kept(all))
        val some = ByteArray(10)
        input.skipFully(50)
        input.advancePeekPosition(20)
        input.peekFully(some, 0, 10)
        assertArrayEquals(all.copyOfRange(70, 80), some)
        assertEquals(listOf(50L, 80L), listOf(input.position, input.peekPosition))
        // Far ahead of what's loaded, and what's between stays.
        input.advancePeekPosition(70_000)
        input.peekFully(some, 0, 10)
        assertArrayEquals(all.copyOfRange(70_080, 70_090), some)
        input.resetPeekPosition()
        input.peekFully(some, 0, 10)
        assertArrayEquals(all.copyOfRange(50, 60), some)
        // Reading takes the peek position along.
        input.readFully(some, 0, 10)
        assertArrayEquals(all.copyOfRange(50, 60), some)
        assertEquals(60, input.peekPosition)
    }

    @Test
    fun theFilesEnd() {
        for (known in listOf(true, false)) {
            val input = Leaps(Kept(all, known))
            val some = ByteArray(100)
            input.leapTo(999_950)
            assertEquals(50, input.read(some, 0, 100))
            assertArrayEquals(all.copyOfRange(999_950, 1_000_000), some.copyOf(50))
            assertEquals(C.RESULT_END_OF_INPUT, input.read(some, 0, 100))
            assertFalse(input.readFully(some, 0, 100, true))
            assertThrows(EOFException::class.java) { input.readFully(some, 0, 100) }
            input.leapTo(999_990)
            // Half of it is there: that's no clean end.
            assertThrows(EOFException::class.java) { input.readFully(some, 0, 100, true) }
        }
        val input = Leaps(Kept(all))
        input.leapTo(999_990)
        assertEquals(10, input.skip(100))
        assertEquals(C.RESULT_END_OF_INPUT, input.skip(100))
        assertFalse(input.skipFully(1, true))
        assertFalse(input.advancePeekPosition(1, true))
    }

    /** A broken file can say that a frame is as large as it likes. */
    @Test
    fun nothingIsLoadedThatCantBeRight() {
        val file = Kept(all)
        val input = Leaps(file)
        input.skipFully(100)
        assertThrows(EOFException::class.java) { input.peekFully(ByteArray(0), 0, Int.MAX_VALUE) }
        assertThrows(EOFException::class.java) { input.readFully(ByteArray(0), 0, Int.MAX_VALUE) }
        assertEquals(1, file.asked.size)
    }

    @Test
    fun aFileOnThePhone() {
        val file = File.createTempFile("film", ".bin").apply { writeBytes(all) }
        try {
            PartsOnPhone(file).use {
                assertArrayEquals(all.copyOfRange(1000, 3000), it.read(1000, 3000))
                assertEquals(1_000_000, it.length)
                assertEquals(1000, it.read(999_000, 2_000_000).size)
                assertEquals(0, it.read(2_000_000, 2_000_100).size)
            }
        } finally {
            file.delete()
        }
    }

    @Test
    fun aFileOnTheServer() {
        val server = MockWebServer()
        server.start()
        try {
            val file = PartsFromServer(OkHttpClient(), server.url("/film").toString(), "MediaBrowser Token=\"t\"")
            assertTrue(file.length < 0)
            server.enqueue(MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes 10-13/900000").setBody("abcd"))
            assertEquals("abcd", String(file.read(10, 14)))
            assertEquals(900_000, file.length)
            server.enqueue(MockResponse().setResponseCode(206).setBody("more than was asked for"))
            assertEquals("more", String(file.read(10, 14)))
            server.takeRequest().let {
                assertEquals("bytes=10-13", it.getHeader("Range"))
                assertEquals("MediaBrowser Token=\"t\"", it.getHeader("Authorization"))
            }
            server.enqueue(MockResponse().setResponseCode(416))
            assertEquals(0, file.read(900_000, 900_100).size)
            // Away for now, as a proxy says it, or busy.
            server.enqueue(MockResponse().setResponseCode(503))
            assertFalse(assertThrows(IOException::class.java) { file.read(0, 10) } is NoParts)
            // All of it, instead of the part that was asked for, and no.
            for (code in listOf(200, 401, 404)) {
                server.enqueue(MockResponse().setResponseCode(code).setBody("x".repeat(100_000)))
                assertThrows(NoParts::class.java) { file.read(0, 10) }
            }
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun aPictureIsAsWideAsThereIsRoomAndAnUprightOneNoTaller() {
        assertEquals(Room(200f, 112.5f), roomFor(1920f, 1080f))
        assertEquals(Room(200f, 150f), roomFor(640f, 480f))
        assertEquals(Room(84.375f, 150f), roomFor(1080f, 1920f))
    }
}
