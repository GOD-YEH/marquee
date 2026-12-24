package io.github.godyeh.marquee.core

import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same as tests/quality.test.ts says of the other players. */
class QualityTest {
    /** A file with a picture that large. */
    private fun file(bitrate: Long?, width: Int? = null, height: Int? = null, codec: String = "hevc") =
        MediaSource(id = "s", bitrate = bitrate, mediaStreams = listOf(MediaStream(type = "Video", width = width, height = height, codec = codec)))

    private fun names(source: MediaSource) = limitsFor(source).map { Quality.Most(it.bitrate).name }

    @Test fun saysWhatThereIsToChooseFrom() {
        assertEquals(
            listOf("Auto", "Original", "4K · 40 Mbps", "1080p · 20 Mbps", "1080p · 10 Mbps", "720p · 4 Mbps", "480p · 1.5 Mbps", "360p · 0.7 Mbps"),
            Quality.all.map { it.name },
        )
    }

    @Test fun offersOnlyWhatsSmallerThanTheFile() {
        assertEquals(listOf("4K · 40 Mbps", "1080p · 20 Mbps", "1080p · 10 Mbps", "720p · 4 Mbps", "480p · 1.5 Mbps", "360p · 0.7 Mbps"), names(file(62_000_000, 3840, 1606)))
        // Not 4K for a 1080p file, however much it takes.
        assertEquals(listOf("1080p · 20 Mbps", "1080p · 10 Mbps", "720p · 4 Mbps", "480p · 1.5 Mbps", "360p · 0.7 Mbps"), names(file(45_000_000, 1920, 800)))
        assertEquals(listOf("720p · 4 Mbps", "480p · 1.5 Mbps", "360p · 0.7 Mbps"), names(file(8_000_000, 1440, 1080)))
        assertEquals(listOf("480p · 1.5 Mbps", "360p · 0.7 Mbps"), names(file(6_000_000, 720, 480)))
        assertEquals(emptyList<String>(), names(file(500_000, 640, 360)))
    }

    @Test fun aFileNothingIsKnownAboutMayBeAnything() {
        assertEquals(LIMITS, limitsFor(MediaSource()))
        assertEquals("", fileName(MediaSource()))
    }

    @Test fun worksOutWhatAFileTakes() {
        assertEquals(5_000_000.0, bitrateOf(file(5_000_000))!!, 0.0)
        assertEquals(5_000_000.0, bitrateOf(MediaSource(size = 4_500_000_000, runTimeTicks = 7200 * TICKS_PER_SECOND))!!, 0.0)
        assertNull(bitrateOf(MediaSource(size = 4_500_000_000)))
    }

    @Test fun namesTheFile() {
        assertEquals("4K HEVC · 52 Mbps", fileName(file(52_400_000, 3840, 1606)))
        assertEquals("SD MPEG-2 · 1.5 Mbps", fileName(file(1_540_000, 720, 576, "mpeg2video")))
    }

    @Test fun keepsTheChoice() {
        for (q in Quality.all) assertEquals(q, Quality.from(q.saved))
        assertEquals(Quality.Auto, Quality.from(null))
        assertEquals(Quality.Auto, Quality.from("something else"))
        // A limit from another version counts as the next smaller one.
        assertEquals(Quality.Most(4_000_000), Quality.from("8000000"))
        assertEquals(Quality.Most(700_000), Quality.from("100000"))
    }

    private val caps = DeviceCaps(videoCodecs = setOf("h264", "hevc"), audioCodecs = setOf("aac"), maxSize = mapOf("hevc" to DeviceCaps.Size(3840, 2160)))

    @Test fun tellsTheServerWhatToKeepTo() {
        val asIs = deviceProfile(caps)
        val limited = deviceProfile(caps, LIMITS[3])
        assertEquals(4_000_000L, limited["MaxStreamingBitrate"]!!.jsonPrimitive.long)
        val codecs = limited["CodecProfiles"]!!.jsonArray
        assertEquals(asIs["CodecProfiles"]!!.jsonArray.size + 1, codecs.size)
        val last = codecs.last().jsonObject
        assertFalse("Codec" in last)
        assertEquals(
            listOf("LessThanEqual Width 1280", "LessThanEqual Height 720"),
            last["Conditions"]!!.jsonArray.map { it.jsonObject }.map { c -> listOf("Condition", "Property", "Value").joinToString(" ") { c[it]!!.jsonPrimitive.content } },
        )
        val asked = playbackInfoRequest("u", caps, "s", 0, null, -1, limit = LIMITS[3])
        assertEquals(4_000_000L, asked["MaxStreamingBitrate"]!!.jsonPrimitive.long)
        assertFalse(asked["EnableDirectPlay"]!!.jsonPrimitive.boolean)
        assertTrue(asked["EnableDirectStream"]!!.jsonPrimitive.boolean)
        assertTrue(playbackInfoRequest("u", caps, "s", 0, null, -1)["EnableDirectPlay"]!!.jsonPrimitive.boolean)
    }

    @Test fun autoComesDownToWhatFits() {
        val all = limitsFor(file(62_000_000, 3840, 2160))
        assertEquals(20_000_000L, lower(all, 62e6, 30e6)?.bitrate)
        assertEquals(4_000_000L, lower(all, 62e6, 11e6)?.bitrate)
        // A little more than it takes is enough.
        assertEquals(10_000_000L, lower(all, 62e6, 12e6)?.bitrate)
        // The connection is fast enough, but the server isn't: the next one down.
        assertEquals(4_000_000L, lower(all, 10e6, 90e6)?.bitrate)
        assertEquals(700_000L, lower(all, 62e6, 50e3)?.bitrate)
        assertNull(lower(all, 700e3, 50e3))
    }

    @Test fun autoStartsWithTheFile() {
        val film = file(25_000_000, 1920, 1080)
        assertNull(startsWith(film, null))
        assertNull(startsWith(film, 40e6))
        // Unless the connection is known to be too slow for it.
        assertEquals(20_000_000L, startsWith(film, 26e6)?.bitrate)
        assertEquals(4_000_000L, startsWith(film, 6e6)?.bitrate)
        assertNull(startsWith(MediaSource(), 6e6))
    }

    /** Runs seconds: '.' it plays, 'w' it waits while something comes, '-' it waits and nothing comes, 'j' it's moved elsewhere. The film takes 8 Mbit/s. */
    private fun run(what: String, came: Double): Pair<Int, Double>? {
        val k = KeepingUp()
        var second = 0
        for (c in what) {
            if (c == 'j') {
                k.jumped()
                continue
            }
            second++
            k.tick(c != '.', if (c == '-') 0.0 else came, 8e6)?.let { return second to it }
        }
        return null
    }

    @Test fun tooLittleIsTooSlowAtTheFirstWait() {
        assertEquals(7 to 5e6, run("......w", 5e6))
        // Not before it has been looked at for a few seconds.
        assertEquals(4 to 5e6, run(".www", 5e6))
        assertNull(run("............", 5e6))
    }

    @Test fun enoughThatStillKeepsTheVideoWaitingNeedsMore() {
        assertNull(run("....ww.....www", 90e6))
        assertEquals(15 to 90e6, run("....ww.....wwww", 90e6))
        // Not when the waits are far apart.
        assertNull(run("....www${".".repeat(60)}www", 90e6))
    }

    @Test fun waitingAfterAJumpDoesntCount() {
        // As a server takes some seconds to convert from another place.
        assertNull(run("wwwwww....jwwwwww...jwwwwww...", 5e6))
        // But once it has gone on, and waits again.
        assertEquals(10 to 5e6, run(".....jwww.w", 5e6))
        // And not for ever.
        assertEquals(13 to 5e6, run("..j${"w".repeat(20)}", 5e6))
    }

    @Test fun aServerThatTakesAWhileToBeginIsntASlowConnection() {
        assertNull(run("j-----....w", 9e6))
        // And one that is slow is only as slow as it is.
        assertEquals(10 to 6e6, run("j-----....w", 6e6))
    }

    @Test fun aConnectionThatsGoneIsntASlowOne() {
        assertNull(run("....----------", 90e6))
        assertNull(run("....-----ww......", 90e6))
    }

    // ---- What the player keeps

    private var now = 0L
    private var standing: Quality = Quality.Auto
    private val keeper = QualityKeeper({ now }) { standing }
    private val film = file(25_000_000, 1920, 1080)

    /** Four seconds that go well, and one that doesn't: in [passed] seconds it played [played]. With [bits] in each. */
    private fun slow(bits: Double, limit: Limit? = null, passed: Double = 1.0, played: Double = 0.4, rate: Float = 1f, ahead: Double = 2.0, waited: Boolean = true): Limit? {
        repeat(4) { assertNull(keeper.second("wifi", film, limit, Look(1.0, 1.0, 1f, 2.0, false, bits))) }
        return keeper.second("wifi", film, limit, Look(passed, played, rate, ahead, waited, bits))
    }

    @Test fun autoKnowsASlowConnectionForAWhile() {
        assertNull(keeper.limitFor("wifi", film))
        assertEquals(4_000_000L, slow(6e6)?.bitrate)
        // The next video starts there, on that connection only.
        assertEquals(4_000_000L, keeper.limitFor("wifi", film)?.bitrate)
        assertNull(keeper.limitFor("mobile", film))
        // Not a file that fits.
        assertNull(keeper.limitFor("wifi", file(3_000_000, 1920, 1080)))
        now += 31 * 60_000
        assertNull(keeper.limitFor("wifi", film))
    }

    @Test fun autoGoesUpAgainWhereItHasToLoadAnyway() {
        val at = slow(6e6)!!
        assertNull(keeper.better("wifi", film, at))
        keeper.brings(14e6)
        assertEquals(10_000_000L, keeper.better("wifi", film, at)?.limit?.bitrate)
        keeper.brings(90e6)
        assertEquals(QualityKeeper.Better(null), keeper.better("wifi", film, at))
    }

    @Test fun aVideoStandsStillWhenItPlaysLessThanHalfOfWhatItShould() {
        assertNull(slow(6e6, played = 0.6))
        assertNull(slow(6e6, passed = 2.0, played = 1.2))
        assertEquals(4_000_000L, slow(6e6, played = 0.9, rate = 2f)?.bitrate)
    }

    @Test fun withPlentyLoadedItIsntTheConnection() {
        // Someone paused it for a moment: what came in is only as much as it took, because no more was needed.
        assertNull(slow(20e6, ahead = 45.0))
        assertNull(keeper.limitFor("wifi", film))
        // At twice the speed that lasts half as long.
        assertEquals(4_000_000L, slow(6e6, rate = 2f, ahead = 5.0)?.bitrate)
    }

    @Test fun aPhoneThatsSlowWithThePictureIsntASlowConnection() {
        // It draws the first pictures of another stream one at a time, and doesn't wait for more of it.
        assertNull(slow(3e6, LIMITS[3], played = 0.1, waited = false))
        // Media3 says that it does, but there are a few seconds loaded.
        assertNull(slow(3e6, LIMITS[3], played = 0.1, ahead = 3.6))
        // It didn't answer for a while, and then twice at once.
        assertNull(slow(6e6, passed = 0.01, played = 0.0))
    }

    @Test fun whatHappenedWhileNobodyLookedSaysNothing() {
        assertNull(slow(6e6, passed = 3600.0, played = 1.0))
        assertNull(keeper.limitFor("wifi", film))
    }

    @Test fun aFastConnectionIsntKeptNoteOf() {
        keeper.brings(1e6)
        assertNull(keeper.limitFor("wifi", film))
    }

    @Test fun aChoiceStaysWhatItIs() {
        standing = Quality.Most(10_000_000)
        assertEquals(10_000_000L, keeper.limitFor("wifi", film)?.bitrate)
        assertNull(slow(2e6, LIMITS[2]))
        assertNull(keeper.better("wifi", film, LIMITS[2]))
        keeper.picked = Quality.Original
        assertNull(keeper.limitFor("wifi", film))
        assertNull(slow(2e6))
        assertEquals(QualityKeeper.Better(null), keeper.better("wifi", film, LIMITS[2]))
    }

    @Test fun saysWhatTheSheetShows() {
        assertEquals(QualityState(Quality.Auto, null, LIMITS.drop(1), "1080p HEVC · 25 Mbps"), keeper.state(film, null))
        assertEquals("Auto", keeper.state(film, null)?.line)
        assertEquals("Auto · 720p", keeper.state(film, LIMITS[3])?.line)
        keeper.picked = Quality.Most(4_000_000)
        assertEquals(Quality.Most(4_000_000), keeper.state(film, LIMITS[3])?.chosen)
        assertEquals("720p · 4 Mbps", keeper.state(film, LIMITS[3])?.line)
        // It couldn't be had, or the file takes less: it plays as it is.
        assertEquals(Quality.Original, keeper.state(film, null)?.chosen)
        assertEquals("Original", keeper.state(film, null)?.line)
        assertNull(keeper.state(file(500_000, 640, 360), null))
        assertNotNull(keeper.state(MediaSource(), null))
    }
}
