package io.github.godyeh.marquee.core

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayerTest {
    @Test fun lengthsInWords() {
        assertEquals("30 s", span(30))
        assertEquals("1 min", span(60))
        assertEquals("1 min 10 s", span(70))
        assertEquals("0 s", span(0))
    }

    private val chapters = listOf(Chapter(0, "Opening"), Chapter(30 * TICKS_PER_SECOND, "The Pier"), Chapter(90 * TICKS_PER_SECOND, null))

    @Test fun chaptersByTime() {
        val starts = chapterStarts(chapters)
        assertEquals(listOf(0.0, 30.0, 90.0), starts)
        assertEquals("Opening", chapterAt(chapters, 29.9))
        assertEquals("The Pier", chapterAt(chapters, 30.0))
        assertEquals("", chapterAt(chapters, 95.0))
        assertEquals("", chapterAt(emptyList(), 5.0))
        assertEquals(30.0, nextChapter(starts, 28.0)!!, 0.0)
        // Standing right before a chapter goes to the one after it.
        assertEquals(90.0, nextChapter(starts, 29.5)!!, 0.0)
        assertNull(nextChapter(starts, 90.0))
        assertEquals(30.0, previousChapter(starts, 45.0), 0.0)
        assertEquals(0.0, previousChapter(starts, 32.0), 0.0)
        assertEquals(0.0, previousChapter(emptyList(), 32.0), 0.0)
    }

    @Test fun whenTheNextOneIsMadeReady() {
        assertFalse(nearNext(at = 600.0, duration = 1400.0, loaded = 700.0, offered = false))
        assertTrue(nearNext(at = 1345.0, duration = 1400.0, loaded = 1399.0, offered = false))
        // It's offered already.
        assertTrue(nearNext(at = 600.0, duration = 1400.0, loaded = 700.0, offered = true))
        // The connection has enough to do.
        assertFalse(nearNext(at = 1345.0, duration = 1400.0, loaded = 1348.0, offered = false))
        assertTrue(nearNext(at = 1345.0, duration = 1400.0, loaded = 1356.0, offered = false))
        assertTrue(nearNext(at = 1398.0, duration = 1400.0, loaded = 1399.5, offered = false))
        assertFalse(nearNext(at = 0.0, duration = 0.0, loaded = 0.0, offered = false))
    }

    private val streams = listOf(
        MediaStream(index = 1, type = "Audio", language = "eng", title = "Main"),
        MediaStream(index = 2, type = "Audio", language = "eng", title = "Commentary"),
        MediaStream(index = 3, type = "Subtitle", language = "eng", isForced = true),
        MediaStream(index = 4, type = "Subtitle", language = "eng", codec = "srt"),
        MediaStream(index = 5, type = "Subtitle", language = "eng", codec = "ass", title = "Signs"),
        MediaStream(index = 6, type = "Subtitle"),
    )
    /** Another episode, with its tracks in another order and its languages spelled another way. */
    private val other = listOf(
        MediaStream(index = 1, type = "Audio", language = "en", title = "Commentary"),
        MediaStream(index = 2, type = "Audio", language = "en", title = "Main"),
        MediaStream(index = 7, type = "Subtitle", language = "en", codec = "ass", title = "Signs"),
        MediaStream(index = 8, type = "Subtitle", language = "en", codec = "srt"),
        MediaStream(index = 9, type = "Subtitle", language = "en", codec = "srt", isForced = true),
        MediaStream(index = 10, type = "Subtitle", language = "und"),
    )

    @Test fun theSameTracksInTheNextEpisode() {
        val m = TrackMemory()
        assertEquals(1, pickAudio(other, m.withAudio(streams, 2)))
        assertEquals(2, pickAudio(other, m.withAudio(streams, 1)))
        assertEquals(9, pickSubtitle(other, m.withSubtitle(streams, 3)))
        assertEquals(8, pickSubtitle(other, m.withSubtitle(streams, 4)))
        assertEquals(7, pickSubtitle(other, m.withSubtitle(streams, 5)))
        assertEquals(10, pickSubtitle(other, m.withSubtitle(streams, 6)))
        val off = m.withSubtitle(streams, 4).withSubtitle(streams, -1)
        assertEquals(-1, pickSubtitle(other, off))
        // Switched off, the language is still known for when they come back on.
        assertEquals("eng", off.subtitleLanguage)
        assertNull(pickAudio(other, m))
        assertNull(pickAudio(listOf(MediaStream(index = 1, type = "Audio", language = "jpn")), m.withAudio(streams, 1)))
    }

    @Test fun subtitlesGoWhereTheFileSays() {
        assertEquals(SubtitleSpot.Bottom, subtitleSpot(null, inLines = false, centered = false))
        assertEquals(SubtitleSpot.Bottom, subtitleSpot(0.9f, inLines = false, centered = false))
        assertEquals(SubtitleSpot.Bottom, subtitleSpot(0.92f, inLines = false, centered = false))
        assertEquals(SubtitleSpot.Top, subtitleSpot(0.08f, inLines = false, centered = false))
        assertEquals(SubtitleSpot.Middle, subtitleSpot(0.5f, inLines = false, centered = true))
        assertEquals(SubtitleSpot.Bottom, subtitleSpot(0.5f, inLines = false, centered = false))
        assertEquals(SubtitleSpot.Top, subtitleSpot(0f, inLines = true, centered = false))
        assertEquals(SubtitleSpot.Bottom, subtitleSpot(-1f, inLines = true, centered = false))
        assertEquals(SubtitleSpot.Bottom, subtitleSpot(14f, inLines = true, centered = false))
    }

    @Test fun subtitleStyleIsKept() {
        val s = SubtitleStyle(size = 130, bold = true, color = SubtitleColor.Yellow, background = SubtitleBackground.Shade, outline = 0f, position = 90)
        assertEquals(s, MarqueeJson.decodeFromString(SubtitleStyle.serializer(), MarqueeJson.encodeToString(SubtitleStyle.serializer(), s)))
        assertEquals(SubtitleStyle(), MarqueeJson.decodeFromString(SubtitleStyle.serializer(), "{}"))
    }

    @Test fun howLargeSubtitlesAreStaysWithTheTitle() {
        val film = Item(id = "m", type = "Movie")
        val episodes = listOf("e1", "e2").map { Item(id = it, type = "Episode", seriesId = "s") }
        assertEquals(listOf("m", "s", "s"), (listOf(film) + episodes).map { it.keptUnder })

        val set = SubtitleStyle(size = 140, position = 90, color = SubtitleColor.Yellow)
        val known = TrackMemory(audioLanguage = "jpn").withLook(set)
        assertEquals(set, set.forAll.inTitle(known))
        assertEquals(SubtitleStyle(color = SubtitleColor.Yellow), set.forAll.inTitle(null))
        assertEquals("jpn", known.audioLanguage)
        // Back as usual, there's nothing to keep.
        assertEquals(TrackMemory(audioLanguage = "jpn"), known.withLook(SubtitleStyle()))
    }

    @Test fun asksTheServerForWhatIsNeeded() {
        val caps = DeviceCaps(setOf("h264"), setOf("aac"))
        fun ask(convert: Convert, sub: Int) = playbackInfoRequest("u", caps, "src", 0, 1, sub, convert)
        val asIs = ask(Convert.Needed, -1)
        // Off is said out loud: the server would choose a track of its own.
        assertEquals(-1, asIs["SubtitleStreamIndex"]!!.jsonPrimitive.int)
        assertTrue(asIs["EnableDirectPlay"]!!.jsonPrimitive.boolean)
        val container = ask(Convert.Container, 4)
        assertFalse(container["EnableDirectPlay"]!!.jsonPrimitive.boolean)
        assertTrue(container["AllowVideoStreamCopy"]!!.jsonPrimitive.boolean)
        val all = ask(Convert.All, 4)
        assertFalse(all["EnableDirectPlay"]!!.jsonPrimitive.boolean)
        assertFalse(all["AllowVideoStreamCopy"]!!.jsonPrimitive.boolean)
    }

    @Test fun saysHowItPlays() {
        val direct = StreamPlan("http://s/stream", PlayMethod.DirectPlay, false)
        val converted = StreamPlan("http://s/master.m3u8", PlayMethod.Transcode, true)
        fun source(why: String) = MediaSource(transcodingUrl = "/videos/1/master.m3u8?VideoCodec=h264&TranscodeReasons=$why")
        assertEquals("The downloaded file", howItPlays(null, direct, true, Convert.Needed, false))
        assertEquals("Direct (the original file)", howItPlays(source(""), direct, false, Convert.Needed, false))
        assertEquals("Sound converted by the server, picture as it is", howItPlays(source("AudioCodecNotSupported%2CContainerNotSupported"), converted, false, Convert.Needed, false))
        assertEquals("Converted by the server", howItPlays(source("AudioCodecNotSupported,VideoCodecNotSupported"), converted, false, Convert.Needed, false))
        assertEquals("Converted by the server", howItPlays(source("AudioCodecNotSupported"), converted, false, Convert.All, false))
        assertEquals("Converted by the server, subtitles burned in", howItPlays(source("SubtitleCodecNotSupported"), converted, false, Convert.Needed, true))
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test fun reportsArriveInOrder() = runTest {
        val sent = mutableListOf<String>()
        val q = ReportQueue(backgroundScope)
        val slow = CompletableDeferred<Unit>()
        q.add { slow.await(); sent += "stopped" }
        val second = q.add { sent += "playing" }
        // A regular one is left out while others wait.
        assertNull(q.add(regular = true) { sent += "progress" })
        runCurrent()
        assertEquals(emptyList<String>(), sent)
        slow.complete(Unit)
        second!!.join()
        assertEquals(listOf("stopped", "playing"), sent)
        runCurrent()
        assertNotNull(q.add(regular = true) { sent += "progress" })
        assertEquals("progress", sent.last())
        // One the server never answers, and one that fails, don't hold up the next for good.
        q.add { awaitCancellation() }
        q.add { sent += "later" }
        advanceTimeBy(9_000)
        assertEquals("progress", sent.last())
        advanceTimeBy(2_000)
        assertEquals("later", sent.last())
    }
}
