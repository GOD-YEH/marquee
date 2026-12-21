package io.github.godyeh.marquee.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class FormatTest {
    @Test fun runtime() {
        assertEquals("", formatRuntime(null))
        assertEquals("45m", formatRuntime(45L * 60 * TICKS_PER_SECOND))
        assertEquals("2h 5m", formatRuntime(125L * 60 * TICKS_PER_SECOND))
        // Under half a minute still reads as a minute, not "0m".
        assertEquals("1m", formatRuntime(20L * TICKS_PER_SECOND))
    }

    @Test fun counts() {
        assertEquals("1 item", countLabel(1, "item"))
        assertEquals("1,204 items", countLabel(1204, "item"))
        assertEquals("1 Season", seasonsLabel(1))
        assertEquals("3 Seasons", seasonsLabel(3))
    }

    @Test fun episodeAndClock() {
        assertEquals("S2 · E5", episodeLabel(Item(type = "Episode", parentIndexNumber = 2, indexNumber = 5)))
        assertEquals("", episodeLabel(Item(type = "Movie")))
        assertEquals("1:23", formatClock(83))
        assertEquals("1:02:05", formatClock(3725))
    }

    @Test fun cardText() {
        // Seasons and episodes lead with the show's name.
        val season = Item(type = "Season", name = "Season 2", seriesName = "Harbor Lights", productionYear = 2024)
        assertEquals("Harbor Lights", cardTitle(season))
        assertEquals("Season 2 · 2024", cardMeta(season))
        assertEquals("Harbor Lights · Season 2", itemLabel(season))
        val ep = Item(type = "Episode", name = "Fog Bank", seriesName = "Harbor Lights", parentIndexNumber = 1, indexNumber = 3)
        assertEquals("Harbor Lights", cardTitle(ep))
        assertEquals("S1 · E3 · Fog Bank", cardMeta(ep))
        // Without the show's name, the item's own name stays the title and isn't repeated.
        val lone = Item(type = "Episode", name = "Fog Bank", parentIndexNumber = 1, indexNumber = 3)
        assertEquals("Fog Bank", cardTitle(lone))
        assertEquals("S1 · E3", cardMeta(lone))
        val movie = Item(type = "Movie", name = "Northbound", productionYear = 2023)
        assertEquals("Northbound", cardTitle(movie))
        assertEquals("2023", cardMeta(movie))
    }

    @Test fun badges() {
        val src = MediaSource(
            mediaStreams = listOf(
                MediaStream(type = "Video", width = 3840, codec = "hevc", videoRangeType = "DOVI"),
                MediaStream(type = "Audio", codec = "eac3", channels = 6),
                MediaStream(type = "Subtitle", codec = "srt"),
            ),
        )
        assertEquals(listOf("4K", "Dolby Vision", "HEVC", "DD+", "5.1", "CC"), mediaBadges(src))
    }

    @Test fun progress() {
        val it = Item(runTimeTicks = 1000, userData = UserData(playbackPositionTicks = 250))
        assertEquals(25.0, progressPct(it), 0.001)
    }
}

class PlaybackRulesTest {
    private val streams = listOf(
        MediaStream(index = 1, type = "Audio", language = "eng"),
        MediaStream(index = 2, type = "Audio", language = "jpn"),
        MediaStream(index = 3, type = "Subtitle", language = "eng", isForced = true),
        MediaStream(index = 4, type = "Subtitle", language = "eng"),
    )

    @Test fun remembersTracks() {
        assertEquals(2, pickAudio(streams, TrackMemory(audioLanguage = "jpn")))
        assertEquals(4, pickSubtitle(streams, TrackMemory(subtitleLanguage = "eng")))
        assertEquals(-1, pickSubtitle(streams, TrackMemory(subtitlesOff = true)))
        assertNull(pickAudio(streams, null))
    }

    @Test fun prompts() {
        val seg = Segments(introStart = 10.0, introEnd = 70.0, outroStart = 1200.0)
        assertEquals(Prompt.SkipIntro, promptAt(30.0, 1300.0, seg, hasNext = true))
        assertEquals(Prompt.None, promptAt(100.0, 1300.0, seg, hasNext = true))
        assertEquals(Prompt.UpNext, promptAt(1250.0, 1300.0, seg, hasNext = true))
        assertEquals(Prompt.None, promptAt(1250.0, 1300.0, seg, hasNext = false))
        assertEquals(Prompt.UpNext, promptAt(1290.0, 1300.0, Segments(), hasNext = true))
    }

    @Test fun profileTranscodesToHls() {
        val p = deviceProfile(DeviceCaps(setOf("h264", "hevc"), setOf("aac", "ac3")))
        val t = p["TranscodingProfiles"]!!.jsonArray[0].jsonObject
        assertEquals("hls", t["Protocol"]!!.jsonPrimitive.content)
        assertEquals("h264,hevc", t["VideoCodec"]!!.jsonPrimitive.content)
        val d = p["DirectPlayProfiles"]!!.jsonArray[0].jsonObject
        assertEquals("aac,ac3", d["AudioCodec"]!!.jsonPrimitive.content)
    }

    @Test fun profileKeepsDolbyVisionProfile5FromPhonesWithoutTheDecoder() {
        fun hevcRanges(caps: DeviceCaps): List<String> {
            val p = deviceProfile(caps)["CodecProfiles"]!!.jsonArray.map { it.jsonObject }.first { it["Codec"]!!.jsonPrimitive.content == "hevc" }
            val c = p["Conditions"]!!.jsonArray.map { it.jsonObject }.first { it["Property"]!!.jsonPrimitive.content == "VideoRangeType" }
            return c["Value"]!!.jsonPrimitive.content.split("|")
        }
        val plain = DeviceCaps(setOf("h264", "hevc"), setOf("aac"))
        assertTrue("HDR10" in hevcRanges(plain) && "DOVIWithHDR10" in hevcRanges(plain))
        assertFalse("DOVI" in hevcRanges(plain))
        assertFalse("DOVIWithEL" in hevcRanges(plain))
        assertTrue("DOVI" in hevcRanges(plain.copy(dolbyVision = setOf(5, 8))))
    }

    @Test fun profileLimitsSizeAndBitDepthToTheDecoder() {
        val caps = DeviceCaps(
            setOf("h264", "hevc"), setOf("aac"),
            maxSize = mapOf("hevc" to DeviceCaps.Size(1920, 1088)), tenBit = setOf("hevc"),
        )
        val profiles = deviceProfile(caps)["CodecProfiles"]!!.jsonArray.map { it.jsonObject }
        fun conds(codec: String) = profiles.first { it["Codec"]!!.jsonPrimitive.content == codec }["Conditions"]!!.jsonArray
            .associate { it.jsonObject["Property"]!!.jsonPrimitive.content to it.jsonObject["Value"]!!.jsonPrimitive.content }
        assertEquals("1920", conds("hevc")["Width"])
        assertEquals("1088", conds("hevc")["Height"])
        assertFalse("VideoBitDepth" in conds("hevc"))
        assertEquals("8", conds("h264")["VideoBitDepth"]) // no 10-bit H.264 decoder
        assertFalse(profiles.any { it["Codec"]!!.jsonPrimitive.content == "av1" }) // not decodable here
    }

    @Test fun thumbnailTiles() {
        val t = Thumbs("s", TrickplayInfo(width = 320, tileWidth = 10, tileHeight = 10, thumbnailCount = 250, interval = 10_000))
        assertEquals(Triple(0, 0, 0), t.tileAt(0.0))
        assertEquals(Triple(0, 5, 1), t.tileAt(155.0))
        assertEquals(Triple(1, 0, 0), t.tileAt(1000.0))
        assertEquals(Triple(2, 9, 4), t.tileAt(99_999.0)) // clamped to the last thumbnail
    }
}

class JellyfinClientTest {
    private lateinit var server: MockWebServer
    private val http = JellyfinHttp(OkHttpClient(), ClientInfo("Pixel \"8\" ✓", "dev-1", "0.2.0"))

    @Before fun start() { server = MockWebServer().apply { start() } }
    @After fun stop() { server.shutdown() }

    private val base get() = server.url("/jf").toString()

    @Test fun signsInAndSendsHeader() = runTest {
        server.enqueue(MockResponse().setBody("""{"AccessToken":"tok","User":{"Id":"u1","Name":"chai"},"Extra":1}"""))
        val s = JellyfinAuth(http).login(normalizeServer(base), "chai", "pw")
        assertEquals("tok", s.token)
        val req = server.takeRequest()
        assertEquals("/jf/Users/AuthenticateByName", req.path)
        val auth = req.getHeader("Authorization")!!
        assertTrue(auth.contains("Device=\"Pixel _8_ _\""))
        assertFalse(auth.contains("Token="))
    }

    @Test fun wrongPasswordIsAPlainSentence() = runTest {
        server.enqueue(MockResponse().setResponseCode(401))
        try {
            JellyfinAuth(http).login(base, "chai", "nope")
            fail()
        } catch (e: ApiException) {
            assertEquals(401, e.status)
            assertEquals("That username or password isn't right.", e.message)
        }
    }

    @Test fun expiredTokenCallsBack() = runTest {
        var expired = false
        val jf = Jellyfin(Session(base, "old", "u1", "chai"), http) { expired = true }
        server.enqueue(MockResponse().setResponseCode(401))
        try {
            jf.views()
            fail()
        } catch (e: ApiException) {
            assertEquals(401, e.status)
        }
        assertTrue(expired)
    }

    @Test fun parsesItemsAndBuildsImageUrls() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"Items":[{"Id":"e1","Name":"Pilot","Type":"Episode","SeriesId":"s1","SeriesPrimaryImageTag":"t9","ImageTags":{"Primary":"p1"},"UserData":{"Played":true}}],"TotalRecordCount":1}""",
            ),
        )
        val jf = Jellyfin(Session(base, "tok", "u1", "chai"), http)
        val r = jf.resume()
        val ep = r.items.single()
        assertTrue(ep.played)
        assertEquals("$base/Items/s1/Images/Primary?tag=t9&quality=90&maxWidth=400", jf.poster(ep))
        assertTrue(jf.landscape(ep)!!.contains("/Items/e1/Images/Primary"))
        val req = server.takeRequest()
        assertTrue(req.path!!.startsWith("/jf/UserItems/Resume?userId=u1"))
        assertTrue(req.getHeader("Authorization")!!.contains("Token=\"tok\""))
    }

    @Test fun offlineServerHasStatusZero() = runTest {
        server.shutdown()
        try {
            JellyfinAuth(http).publicInfo(base)
            fail()
        } catch (e: ApiException) {
            assertEquals(0, e.status)
            assertEquals("Couldn't reach the server.", e.message)
        }
    }
}
