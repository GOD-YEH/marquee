package io.github.godyeh.marquee.core

import java.io.File
import java.nio.file.Files
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test

/**
 * Android's client with a real Jellyfin server: what the app asks for, and what it makes of the answers. tests/server/start.mjs
 * starts the server and writes where it is and who may sign in to a file; MARQUEE_SERVER says where that is. Without it
 * these are left out.
 */
class RealServerTest {
    @Serializable
    private data class SignIn(val name: String, val password: String)

    @Serializable
    private data class Real(val url: String, val version: String, val people: Map<String, SignIn>)

    private companion object {
        val file = System.getenv("MARQUEE_SERVER")?.let(::File)
        val real by lazy { MarqueeJson.decodeFromString(Real.serializer(), file!!.readText()) }
        val ok = OkHttpClient()
        val http = JellyfinHttp(ok, ClientInfo("Checks, android", "checks-android", "1"))
        val auth = JellyfinAuth(http)

        /** The film the server knows nothing about is called what its folder is. */
        const val PLAIN = "The Quiet Orchard (2021)"
        val jf by lazy { runBlocking { signIn("android") } }

        /** What a phone of today plays: not Dolby's sound, and HEVC in 8 bits only. */
        val phone = DeviceCaps(videoCodecs = setOf("h264", "hevc", "vp9"), audioCodecs = setOf("aac", "mp3", "opus", "flac"))

        suspend fun signIn(who: String) = real.people.getValue(who).let { Jellyfin(auth.login(real.url, it.name, it.password), http) }

        /** Whether the server is at least 10.[minor]. */
        fun since(minor: Int): Boolean = real.version.split('.').map { it.toInt() }.let { (a, b) -> a > 10 || b >= minor }
    }

    @Before fun thereIsOne() = assumeTrue(file != null)

    private fun asked(url: String) = Request.Builder().url(url).apply { jf.signIn(url).forEach { (k, v) -> header(k, v) } }.build()

    /** What's at [url], which has to be there. */
    private fun bytes(url: String): ByteArray = ok.newCall(asked(url)).execute().use { r ->
        assertEquals(url, 200, r.code)
        r.body!!.bytes()
    }

    private suspend fun named(name: String, by: Jellyfin = jf): Item =
        by.items(mapOf("recursive" to true, "includeItemTypes" to "Movie,Series,Episode", "limit" to 100)).items.first { it.name == name }

    private fun names(list: List<Item>) = list.map { it.name }

    /** Watches [it] up to [seconds], as the player tells the server. */
    private suspend fun watch(it: Item, seconds: Int) {
        val said = PlaybackReport(itemId = it.id, mediaSourceId = it.id, positionTicks = seconds * TICKS_PER_SECOND, isPaused = false, playMethod = PlayMethod.DirectPlay.wire)
        assertTrue(jf.report(PlaybackEvent.Start, said.copy(positionTicks = 0)))
        assertTrue(jf.report(PlaybackEvent.Progress, said.copy(eventName = "timeupdate")))
        assertTrue(jf.report(PlaybackEvent.Stopped, said))
    }

    /** Asked as an app asks: everyone on the network, which the server's container is on as well. */
    @Test fun answersWhoeverLooksForIt() = runBlocking {
        val found = nearbyServers().toList()
        assertEquals("$found", 1, found.size)
        assertEquals(auth.findServer(real.url).info.serverName, found.single().name)
        // What it says is where it is.
        assertEquals(found.single().id, auth.findServer(found.single().address).info.id)
    }

    @Test fun findingItAndSigningIn() = runBlocking {
        val found = auth.findServer(real.url.removePrefix("http://"))
        assertEquals(real.url to real.version, found.server to found.info.version)
        assertEquals(listOf("guest", "web").map { real.people.getValue(it).name }.sorted(), auth.publicUsers(real.url).map { it.name }.sorted())
        val wrong = runCatching { auth.login(real.url, real.people.getValue("android").name, "wrong") }.exceptionOrNull() as ApiException
        assertEquals(401, wrong.status)
        assertEquals(real.people.getValue("android").name, jf.me().name)
    }

    @Test fun quickConnect() = runBlocking {
        assertTrue(auth.quickConnectEnabled(real.url))
        // Whoever asks for the code is who's signed in, and signing in again on the same device ends what it had before.
        val other = JellyfinAuth(JellyfinHttp(ok, ClientInfo("Checks, quick", "checks-android-quick", "1")))
        val start = other.quickConnectStart(real.url)
        assertFalse(other.quickConnectApproved(real.url, start.secret))
        http.call<Unit>(real.url, "QuickConnect/Authorize", jf.session.token, mapOf("code" to start.code), method = "POST", reader = null)
        assertTrue(other.quickConnectApproved(real.url, start.secret))
        assertEquals(jf.session.userId, other.quickConnectLogin(real.url, start.secret).userId)
        assertEquals("the device it was approved on is still signed in", jf.session.userId, jf.me().id)
    }

    @Test fun homeAndTheLibraries() = runBlocking {
        val views = jf.views().items
        assertEquals(setOf("Movies" to "movies", "Shows" to "tvshows"), views.map { it.name to it.collectionType }.toSet())
        val movies = views.first { it.collectionType == "movies" }
        assertEquals(setOf("Northbound", "Paper Lanterns", PLAIN), names(jf.latest(movies.id)).toSet())
        assertEquals(listOf("Adventure", "Drama", "Romance"), jf.genres(movies.id))
        // Only what has a wide picture and a description.
        assertEquals(setOf("Northbound", "Harbor Lights"), names(jf.items(RANDOM).items).toSet())
        assertEquals(listOf("Northbound"), names(jf.search("north").items))
        // Not quite what it's called.
        assertEquals(listOf("Paper Lanterns"), names(jf.search("paperlantrens").items))
        assertEquals(listOf("Ava Chen"), names(jf.searchPeople("ava")))
        assertEquals(setOf("Paper Lanterns", "Northbound"), names(jf.personCredits(jf.searchPeople("ava").first().id)).toSet())
        jf.similar(named("Northbound").id)
        jf.setFavorite(named("Paper Lanterns").id, true)
        assertEquals(listOf("Paper Lanterns"), names(jf.favorites()))
        jf.setFavorite(named("Paper Lanterns").id, false)
        assertEquals(emptyList<Item>(), jf.favoritePeople())
    }

    @Test fun aFilmAndItsPictures() = runBlocking {
        val film = jf.item(named("Northbound").id)
        assertEquals(listOf(2023, "PG-13", 360L), listOf(film.productionYear, film.officialRating, film.runTimeTicks!! / TICKS_PER_SECOND))
        assertEquals(listOf("Setting Out", "The Crossing", "Landfall"), film.chapters.map { it.name })
        assertEquals(listOf(0.0, 90.0, 240.0), chapterStarts(film.chapters))
        val source = film.mediaSources.single()
        assertEquals("720p H.264", fileName(source).substringBefore(" ·"))
        assertEquals(listOf(480, 360), limitsFor(source).map { it.height })
        for (art in listOf(jf.poster(film), jf.backdrop(film), jf.landscape(film))) {
            assertNotNull("a soft version comes along", art!!.hash)
            assertTrue(bytes(art.url).size > 1000)
        }
        assertTrue(bytes(jf.logo(film)!!.url).size > 100)
        val thumbs = thumbsFor(film, source.id)!!
        assertTrue(bytes(jf.trickplaySheet(film.id, thumbs.sourceId, thumbs.info.width, 0)).size > 5000)
        assertEquals(real.version, since(10), runCatching { jf.segments(film.id) }.getOrNull()?.isEmpty() ?: false)
    }

    @Test fun nothingToContinueAtFirst() = runBlocking {
        val guest = signIn("guest")
        assertEquals(emptyList<Item>(), guest.resume().items + guest.nextUp().items)
    }

    @Test fun aShowAndWhatPlayPlays() = runBlocking {
        val show = named("Harbor Lights")
        val seasons = jf.seasons(show.id).items
        val first = seasons.first { it.indexNumber == 1 }
        val episodes = jf.episodes(show.id, first.id).items
        assertEquals(listOf("Fog Bank", "Low Water", "The Keeper"), names(episodes))
        assertEquals("Fog Bank", jf.nextEpisode(show.id)?.name)
        watch(episodes[0], 325)
        assertEquals("Low Water", jf.nextEpisode(show.id)?.name)
        jf.setPlayed(first.id, true)
        assertEquals("Second Light", jf.nextEpisode(show.id)?.name)
        // When the show was watched last, for the row on a TV's home.
        val seen = jf.watchedLast()
        assertTrue(names(seen).toString(), "Fog Bank" in names(seen) && seen.all { it.userData?.lastPlayedDate != null && it.seriesId == show.id })
        assertEquals("Low Water", jf.episodeAfter(episodes[0])?.name)
        assertEquals("Second Light", jf.episodeAfter(episodes[2])?.name)
        assertNull(jf.episodeAfter(named("The Making Of")))
        jf.setPlayed(show.id, false)
        assertEquals("Fog Bank", jf.nextInSeason(first)?.name)
    }

    @Test fun theWatchlist() = runBlocking {
        val film = named("Northbound")
        val show = named("Harbor Lights")
        suspend fun list() = names(watchlist(jf.saved(), emptyList()))
        assertEquals(emptyList<String>(), list())
        val now = System.currentTimeMillis()
        jf.setSaved(show.id, savedAs(now - 5000, false))
        jf.setSaved(film.id, savedAs(now, false))
        assertEquals(listOf("Northbound", "Harbor Lights"), list())
        assertEquals(now / 1000, savedAt(jf.item(film.id).userData?.rating))
        jf.setPlayed(film.id, true)
        assertEquals(listOf("Harbor Lights"), list())
        jf.setPlayed(film.id, false)
        for (it in listOf(film, show)) jf.setSaved(it.id, null)
        assertEquals(emptyList<Item>(), jf.saved())
    }

    @Test fun continueWatchingLetsGo() = runBlocking {
        val film = named(PLAIN)
        suspend fun row(): List<Item> = jf.removed().let { gone -> continueWatching(jf.resume(toAsk(gone)).items, jf.nextUp(toAsk(gone)).items, gone) }
        watch(film, 200)
        assertEquals(200 * TICKS_PER_SECOND, jf.item(film.id).resumeTicks)
        assertTrue(PLAIN in names(row()))
        val now = System.currentTimeMillis()
        jf.onTv(emptyList(), now).first().let { assertEquals(listOf(film.id, 200_000L), listOf(it.card, it.positionMs)) }
        jf.takeOut(removal(film, jf.resume().items, jf.nextUp().items))
        assertFalse(PLAIN in names(row()))
        delay(1_100)
        watch(film, 100)
        assertTrue(PLAIN in names(row()))
        // Taken out on the TV's home, it's out here too.
        assertFalse(film.id in jf.onTv(listOf(film.id), now).map { it.card })
        assertFalse(PLAIN in names(row()))
        jf.setPlayed(film.id, false)
    }

    /** The first piece of a video that the server converts, by way of its playlists. */
    private fun firstPiece(plan: StreamPlan): Pair<String, ByteArray> {
        assertEquals(PlayMethod.Transcode to true, plan.method to plan.isHls)
        val main = String(bytes(plan.url))
        fun first(list: String, at: String) = asked(at).url.resolve(list.lines().first { it.isNotBlank() && !it.startsWith("#") })!!.toString()
        val pieces = first(main, plan.url)
        val playlist = String(bytes(pieces))
        // Newer containers have a beginning of their own.
        Regex("""#EXT-X-MAP:URI="([^"]+)"""").find(playlist)?.let { assertTrue(bytes(asked(pieces).url.resolve(it.groupValues[1])!!.toString()).isNotEmpty()) }
        return main to bytes(first(playlist, pieces))
    }

    private suspend fun ask(it: Item, audio: Int? = null, limit: Limit? = null, start: Int = 0, caps: DeviceCaps = phone) =
        jf.playbackInfo(it.id, playbackInfoRequest(jf.session.userId, caps, it.id, start * TICKS_PER_SECOND, audio, -1, limit = limit))

    @Test fun whatPlays() = runBlocking {
        val film = named("Northbound")
        // As it is.
        val info = ask(film)
        val source = info.mediaSources.single()
        val plan = streamPlan(jf, film.id, source, info.playSessionId)
        assertEquals(PlayMethod.DirectPlay, plan.method)
        ok.newCall(asked(plan.url).newBuilder().header("Range", "bytes=1000-1999").build()).execute().use { assertEquals(206 to 1000, it.code to it.body!!.bytes().size) }
        // Its sound in Dolby Digital, which this phone doesn't play: only that is converted.
        val french = source.mediaStreams.first { it.type == "Audio" && langKey(it.language) == "fre" }
        val converted = ask(film, audio = french.index, start = 100)
        val (_, piece) = firstPiece(streamPlan(jf, film.id, converted.mediaSources.single(), converted.playSessionId))
        assertTrue("${piece.size} bytes", piece.size > 100_000)
        jf.stopConverting(converted.playSessionId!!)
        // A smaller one.
        val small = ask(film, limit = LIMITS.last())
        val (list, less) = firstPiece(streamPlan(jf, film.id, small.mediaSources.single(), small.playSessionId))
        assertTrue(list, Regex("""RESOLUTION=(\d+)x(\d+)""").find(list)!!.groupValues[2].toInt() <= 360)
        assertTrue("${less.size} bytes", less.size in 10_000 until piece.size)
        jf.stopConverting(small.playSessionId!!)
        // Ten bits a colour, and Dolby Digital Plus.
        val lanterns = named("Paper Lanterns")
        val other = ask(lanterns)
        assertTrue(firstPiece(streamPlan(jf, lanterns.id, other.mediaSources.single(), other.playSessionId)).second.size > 10_000)
        jf.stopConverting(other.playSessionId!!)
    }

    /** Dolby sound comes as it is to an app that decodes it, and converted to one that doesn't. */
    @Test fun dolbySound() = runBlocking {
        val phone = phone.copy(tenBit = setOf("hevc"))
        for ((name, codec) in listOf("Northbound" to "ac3", "Paper Lanterns" to "eac3")) {
            val film = named(name)
            val sound = jf.item(film.id).mediaSources.single().mediaStreams.first { it.type == "Audio" && it.codec == codec }
            assertEquals(6, sound.channels)
            for ((own, method) in listOf(setOf(codec) to PlayMethod.DirectPlay, emptySet<String>() to PlayMethod.Transcode)) {
                val info = ask(film, audio = sound.index, caps = phone.copy(audioCodecs = phone.audioCodecs - codec + own))
                assertEquals("$codec with $own", method, streamPlan(jf, film.id, info.mediaSources.single(), info.playSessionId).method)
            }
        }
    }

    @Test fun subtitles() = runBlocking {
        val film = jf.item(named("Northbound").id)
        val source = film.mediaSources.single()
        suspend fun words(url: String) = String(fetchSubtitles(ok, asked(url))!!)
        // With a download comes the one beside the file; the others are inside it.
        val (beside, format) = subtitlesToSave(source).single()
        assertEquals("ger" to "srt", langKey(beside.language) to format)
        assertTrue("(DE) Every light" in words(jf.subtitleUrl(film.id, source.id, beside.index, format)))
        // All of them come with a video that the server converts.
        val made = ask(film, limit = LIMITS.last())
        val streams = made.mediaSources.single().subtitleStreams
        assertEquals(streams.toString(), listOf("chi", "eng", "eng", "ger"), streams.filter { it.deliveryMethod == "External" }.map { langKey(it.language) }.sortedBy { it })
        val said = streams.map { words(jf.absolute(it.deliveryUrl!!)) }
        for (line in listOf("Every light has a story.", "(DE) Every light", "每一盏灯都有故事。", "[V4+ Styles]")) assertTrue("$line isn’t in ${said.map { it.take(300) }}", said.any { line in it })
        jf.stopConverting(made.playSessionId!!)
    }

    @Test fun downloading() = runBlocking {
        val film = jf.item(named("Northbound").id)
        val source = film.mediaSources.single()
        val folder = Files.createTempDirectory("marquee").toFile()
        try {
            val target = File(folder, downloadFileName(film, source))
            val size = source.size!!
            var stamp: String? = null
            lateinit var fetch: FileFetch
            fetch = FileFetch(ok, asked(jf.downloadUrl(source.id)), target, onAnswer = { _, s -> stamp = s; fetch.cancel() })
            assertEquals(Fetched.Cancelled, fetch.run())
            val part = partSize(target)
            val done = FileFetch(ok, asked(jf.downloadUrl(source.id)), target, stamp, size).run()
            assertEquals("after $part bytes", Fetched.Done(size), done)
            assertEquals(size, target.length())
            // Somebody who may not.
            val guest = signIn("guest")
            assertEquals(false, guest.item(film.id).canDownload)
            val refused = Request.Builder().url(guest.downloadUrl(source.id)).header("Authorization", guest.authorization).build()
            assertTrue(FileFetch(ok, refused, File(folder, "guest.mkv")).run() is Fetched.Failed)
        } finally {
            folder.deleteRecursively()
        }
    }
}
