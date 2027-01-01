package io.github.godyeh.marquee.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Smaller copies: when there is one, what's asked for and what's in it. The desktop is held to the same examples (smaller.test.ts). */
class SmallerTest {
    @Serializable
    class Worth(
        val what: String, val bitrate: Long? = null, val minutes: Long, val size: Long,
        @SerialName("1080") val full: Long, @SerialName("720") val small: Long,
    )

    @Serializable
    class Copy(val what: String, val size: Int, val audio: Int, val subtitle: Int, val copy: SmallerCopy)

    @Serializable
    class Copied(val streams: List<MediaStream>, val audio: Int, val subtitle: Int)

    @Serializable
    class Req(val audio: Int? = null, val subtitle: Int? = null, val byHand: List<String> = emptyList())

    @Serializable
    class Plays(val what: String, val drawn: Int? = null, val req: Req, val `is`: Req? = null)

    @Serializable
    class Examples(val names: Map<String, String>, val worth: List<Worth>, val source: MediaSource, val copies: List<Copy>, val copied: Copied, val plays: List<Plays>)

    private val examples: Examples = examples("smaller")

    @Test fun theChoicesSayWhatTheyTake() {
        assertEquals(examples.names.values.toList(), DownloadSize.entries.map { it.label })
        assertEquals(listOf(DownloadSize.Full, DownloadSize.Small, DownloadSize.Original, DownloadSize.Original), listOf(1080, 720, 0, 480).map(DownloadSize::from))
        DownloadSize.entries.forEach { assertEquals(it, DownloadSize.from(it.saved)) }
    }

    @Test fun aCopyHasToBeWorthIt() {
        for (e in examples.worth) {
            val file = MediaSource(bitrate = e.bitrate, size = e.size, runTimeTicks = e.minutes * 600_000_000)
            assertEquals(e.what, e.size, bytesOf(file, DownloadSize.Original))
            for ((size, bytes) in listOf(DownloadSize.Full to e.full, DownloadSize.Small to e.small)) {
                assertEquals("${e.what} $size", bytes, bytesOf(file, size))
                assertEquals("${e.what} $size", bytes != e.size, copyOf(file, size) != null)
            }
        }
    }

    @Test fun whatTheServerIsAsked() {
        for (e in examples.copies) {
            val copy = copyWith(examples.source, copyOf(examples.source, DownloadSize.from(e.size))!!, e.audio, e.subtitle)
            assertEquals(e.what, e.copy, copy)
            val ask = askForCopy("ann", "film", copy)
            fun number(name: String) = ask.getValue(name).jsonPrimitive.int
            assertEquals(listOf(e.copy.audio, e.copy.drawn ?: -1), listOf(number("AudioStreamIndex"), number("SubtitleStreamIndex")))
            assertEquals(e.copy.bitrate, ask.getValue("MaxStreamingBitrate").jsonPrimitive.long)
            // Every piece is made anew, and the picture is no larger than that.
            for (not in listOf("EnableDirectPlay", "EnableDirectStream", "AllowVideoStreamCopy", "AllowAudioStreamCopy")) assertEquals("false", ask.getValue(not).toString())
            assertTrue("\"${e.copy.height}\"" in ask.getValue("DeviceProfile").toString())
        }
    }

    @Test fun itsDetailsAreThoseOfWhatComesDown() {
        val one = copied(examples.source, examples.copies[0].copy.copy(audio = 1))
        assertEquals("mp4", one.container)
        assertEquals(listOf(examples.copied.audio, examples.copied.subtitle), listOf(one.defaultAudioStreamIndex, one.defaultSubtitleStreamIndex))
        assertEquals(
            examples.copied.streams,
            one.mediaStreams.map { MediaStream(it.index, it.type, it.codec, it.language, isExternal = it.isExternal, width = it.width, height = it.height, channels = it.channels) },
        )
        // And each of them is saved beside it.
        assertEquals(listOf(3), subtitlesToSave(one).map { it.first.index })
    }

    @Test fun whatPlaysFromACopy() {
        for (e in examples.plays) {
            val copy = examples.copies[0].copy.copy(audio = 1, drawn = e.drawn)
            val item = Item(id = "m", mediaSources = listOf(copied(examples.source, copy)))
            val entry = DownloadEntry(itemId = "m", server = "s", userId = "u", item = item, sourceId = "film", folder = "/x", copy = copy)
            val got = inCopy(entry, Chosen(e.req.audio, e.req.subtitle, "audio" in e.req.byHand, "sub" in e.req.byHand))
            assertEquals(e.what, e.`is`?.let { it.audio to it.subtitle }, got?.let { it.audio to it.subtitle })
        }
        // A download of the file itself plays what's asked for.
        val whole = DownloadEntry(itemId = "m", server = "s", userId = "u", item = Item(), sourceId = "film", folder = "/x")
        assertEquals(Chosen(2, 4, true, true), inCopy(whole, Chosen(2, 4, true, true)))
    }
}
