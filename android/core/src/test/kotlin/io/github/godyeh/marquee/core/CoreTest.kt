package io.github.godyeh.marquee.core

import java.util.Locale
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

    @Test fun numbersAreEnglishInAnyLanguage() {
        val before = Locale.getDefault()
        try {
            for (tag in listOf("de-DE", "ar-EG-u-nu-arab", "zh-CN")) {
                Locale.setDefault(Locale.forLanguageTag(tag))
                assertEquals("1,204 items", countLabel(1204, "item"))
                assertEquals("2.8 GB", formatBytes(2_800_000_000))
                assertEquals("1:02:05", formatClock(3725))
            }
        } finally {
            Locale.setDefault(before)
        }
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
        // On a wide card (Continue Watching) a title that was started says how much is left.
        val started = movie.copy(runTimeTicks = 6000 * TICKS_PER_SECOND, userData = UserData(playbackPositionTicks = 3000 * TICKS_PER_SECOND))
        assertEquals("50m left", cardMeta(started, landscape = true))
        assertEquals("2023", cardMeta(started))
    }

    @Test fun datesAreTheServersDays() {
        // Midnight where the server is, turned into UTC: the day before in Asia, the same day in America.
        assertEquals("Jan 7, 2022", formatDate("2022-01-06T16:00:00.0000000Z"))
        assertEquals("Jan 7, 2022", formatDate("2022-01-07T00:00:00.0000000Z"))
        assertEquals("Jan 7, 2022", formatDate("2022-01-07T08:00:00Z"))
        assertEquals("Jan 7, 2022", formatDate("2022-01-07T00:00:00.0000000"))
        assertEquals("", formatDate("soon"))
        assertEquals("", formatDate(null))
        assertEquals(2022, yearOf("2021-12-31T16:00:00Z"))
        assertEquals("2019–2023", yearLabel(Item(type = "Series", productionYear = 2019, endDate = "2023-05-01T00:00:00Z")))
        assertEquals("2019", yearLabel(Item(type = "Series", productionYear = 2019)))
        assertEquals("2019", yearLabel(Item(type = "Movie", productionYear = 2019, endDate = "2023-05-01T00:00:00Z")))
    }

    @Test fun lettersOfTheAlphabetBar() {
        assertEquals("E", letterOf("Élite"))
        assertEquals("#", letterOf("12 Monkeys"))
        assertEquals("A", letterOf(" after the rain"))
        assertEquals("", letterOf("千と千尋の神隠し"))
        assertEquals("", letterOf(""))
    }

    @Test fun errorsArePlainSentences() {
        assertEquals("You were signed out by the server.", httpMessage(401))
        assertEquals("The server ran into a problem (error 502).", httpMessage(502))
        assertEquals("The server turned that down (error 400).", httpMessage(400))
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

    /** The progress line, "left" and Resume all go by where playing it really carries on. */
    @Test fun progress() {
        fun left(at: Long, of: Long? = 6000) = Item(runTimeTicks = of?.times(TICKS_PER_SECOND), userData = UserData(playbackPositionTicks = at * TICKS_PER_SECOND))
        assertEquals(25.0, progressPct(left(1500)), 0.001)
        assertEquals("1h 15m left", remaining(left(1500)))
        assertTrue(left(1500).inProgress)
        // In its first half minute, at its very end, never started, or of unknown length.
        for (it in listOf(left(20), left(5995), left(0), Item(runTimeTicks = 1000), left(1500, null))) {
            assertEquals(0.0, progressPct(it), 0.0)
            assertEquals("", remaining(it))
        }
        assertEquals("2021", cardMeta(left(20).copy(type = "Movie", productionYear = 2021), landscape = true))
        assertEquals("1h 15m left", cardMeta(left(1500).copy(type = "Movie", productionYear = 2021), landscape = true))
    }
}

class PlaybackRulesTest {
    @Test fun aTrackInPlaceOfOneThisPhoneCannotPlay() {
        fun audio(i: Int, codec: String, language: String?, channels: Int, title: String? = null) =
            MediaStream(index = i, type = "Audio", codec = codec, language = language, channels = channels, title = title)
        val tracks = listOf(
            audio(1, "truehd", "eng", 8), audio(2, "aac", "eng", 2, "Director’s Commentary"), audio(3, "aac", "en", 2),
            audio(4, "ac3", "eng", 6), audio(5, "aac", "jpn", 2), audio(6, "dts", "jpn", 6), audio(7, "dts", "fre", 6),
        )
        val plays = { s: MediaStream -> s.codec == "aac" || s.codec == "ac3" }
        // The same language, however it's written, in the fullest sound.
        assertEquals(4, standIn(tracks, 1, plays))
        assertEquals(3, standIn(tracks, 1) { it.codec == "aac" })
        assertEquals(5, standIn(tracks, 6, plays))
        // Never another language, nor someone talking over the film.
        assertEquals(null, standIn(tracks, 7, plays))
        assertEquals(null, standIn(tracks.take(2), 1, plays))
        assertEquals(null, standIn(tracks, null, plays))
    }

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

    @Test fun aDownloadPlaysByTheSameRulesAsAStream() {
        val caps = DeviceCaps(
            setOf("h264", "hevc", "mpeg4"), setOf("aac"),
            maxSize = mapOf("hevc" to DeviceCaps.Size(1920, 1088)), tenBit = setOf("hevc"), refuses = mapOf("mpeg4" to setOf("Advanced Simple Profile")),
        )
        fun video(codec: String?, profile: String? = null, height: Int? = 1080, bits: Int? = 8, range: String? = "SDR") =
            caps.plays(MediaStream(type = "Video", codec = codec, profile = profile, width = height?.let { it * 16 / 9 }, height = height, bitDepth = bits, videoRangeType = range))
        assertTrue(video("h264", "High") && video("hevc", bits = 10, range = "HDR10") && video(null) && video("h264", height = null, bits = null, range = null))
        assertFalse(video("hevc", height = 2160)) // larger than its decoder takes
        assertFalse(video("h264", bits = 10))
        assertFalse(video("hevc", bits = 10, range = "DOVI")) // nothing to fall back to
        assertFalse(video("mpeg2video"))
        assertTrue(video("mpeg4", "Simple Profile"))
        assertFalse(video("mpeg4", "Advanced Simple Profile"))
        assertTrue(caps.plays(MediaStream(type = "Audio", codec = "aac")) && !caps.plays(MediaStream(type = "Audio", codec = "eac3")))

        val mpeg4 = deviceProfile(caps)["CodecProfiles"]!!.jsonArray.map { it.jsonObject }.first { it["Codec"]!!.jsonPrimitive.content == "mpeg4" }
        val refused = mpeg4["Conditions"]!!.jsonArray.map { it.jsonObject }.first { it["Property"]!!.jsonPrimitive.content == "VideoProfile" }
        assertEquals("NotEquals" to "Advanced Simple Profile", refused["Condition"]!!.jsonPrimitive.content to refused["Value"]!!.jsonPrimitive.content)
    }

    @Test fun thumbnailTiles() {
        val t = Thumbs("s", TrickplayInfo(width = 320, tileWidth = 10, tileHeight = 10, thumbnailCount = 250, interval = 10_000))
        assertEquals(Triple(0, 0, 0), t.tileAt(0.0))
        assertEquals(Triple(0, 5, 1), t.tileAt(155.0))
        assertEquals(Triple(1, 0, 0), t.tileAt(1000.0))
        assertEquals(Triple(2, 9, 4), t.tileAt(99_999.0)) // clamped to the last thumbnail
    }

    @Test fun thumbnailsOfAnotherVersionAreAskedForUnderItsId() {
        val info = TrickplayInfo(width = 320, height = 180, tileWidth = 10, tileHeight = 10, thumbnailCount = 9, interval = 10_000)
        val it = Item(trickplay = mapOf("hd" to mapOf("320" to info, "640" to info.copy(width = 640))))
        assertEquals("hd", thumbsFor(it, "uhd")!!.sourceId)
        assertEquals(320, thumbsFor(it, "hd")!!.info.width)
        assertNull(thumbsFor(Item(), "hd"))
    }

    @Test fun picturesOutOfTheFileOnlyWhereTheyWouldBeRight() {
        fun file(range: String?, remote: Boolean? = null) = MediaSource(isRemote = remote, mediaStreams = listOf(MediaStream(type = "Video", videoRangeType = range)))
        for (range in listOf(null, "SDR", "HDR10", "HLG", "DOVIWithHDR10")) assertTrue(file(range).givesStills())
        assertFalse("Dolby Vision's own colours", file("DOVI").givesStills())
        assertFalse("another server's", file("SDR", remote = true).givesStills())
        assertFalse("no video", MediaSource(mediaStreams = listOf(MediaStream(type = "Audio"))).givesStills())
    }
}

class JellyfinClientTest {
    private lateinit var server: MockWebServer
    private val http = JellyfinHttp(OkHttpClient(), ClientInfo("Pixel \"8\" ✓", "dev-1", "0.2.0"))

    @Before fun start() { server = MockWebServer().apply { start() } }
    @After fun stop() { server.shutdown() }

    private val base get() = server.url("/jf").toString()

    @Test
    fun theSignInGoesToTheServerOnly() {
        fun jf(server: String) = Jellyfin(Session(server, "secret", "u1", "chai"), http)
        val nas = jf("http://nas:8096")
        for (url in listOf("http://nas:8096/Videos/1/stream", "HTTP://NAS:8096/", "http://nas:8096")) assertEquals(url, nas.authorization, nas.signIn(url)["Authorization"])
        for (url in listOf("http://nas/Videos/1", "https://nas:8096/Videos/1", "http://nas:8096.example.com/", "http://other:8096/", "/storage/a.mkv", "")) assertEquals(url, emptyMap<String, String>(), nas.signIn(url))
        val home = jf("https://home.example.com/jellyfin/")
        assertTrue(home.signIn("https://home.example.com/jellyfin/Videos/1").isNotEmpty())
        assertEquals("beside it", emptyMap<String, String>(), home.signIn("https://home.example.com/jellyfin2/Videos/1"))
    }

    @Test fun signsInAndSendsHeader() = runTest {
        server.enqueue(MockResponse().setBody("""{"AccessToken":"tok","User":{"Id":"u1","Name":"chai"},"Extra":1}"""))
        val s = JellyfinAuth(http).login(base.trimEnd('/'), "chai", "pw")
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
            assertEquals("That username and password don’t match.", e.message)
        }
    }

    @Test fun expiredTokenCallsBack() = runTest {
        var expired = false
        val jf = Jellyfin(Session(base, "old", "u1", "chai"), http, onUnauthorized = { expired = true })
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
        assertEquals("$base/Items/s1/Images/Primary?tag=t9&quality=90&maxWidth=400", jf.poster(ep)!!.url)
        assertTrue(jf.landscape(ep)!!.url.contains("/Items/e1/Images/Primary"))
        val req = server.takeRequest()
        assertTrue(req.path!!.startsWith("/jf/UserItems/Resume?userId=u1"))
        assertTrue(req.getHeader("Authorization")!!.contains("Token=\"tok\""))
    }

    @Test fun offlineServerHasStatusZero() = runTest {
        server.shutdown()
        try {
            JellyfinAuth(http).publicUsers(base)
            fail()
        } catch (e: ApiException) {
            assertEquals(0, e.status)
            assertEquals("Couldn’t reach the server.", e.message)
        }
        assertFalse(http.answers(base))
    }

    @Test fun anyAnswerMeansTheServerIsThere() = runTest {
        server.enqueue(MockResponse().setResponseCode(503))
        assertTrue(http.answers(base))
    }
}
