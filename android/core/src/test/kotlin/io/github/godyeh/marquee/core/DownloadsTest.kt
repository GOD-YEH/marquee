package io.github.godyeh.marquee.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DownloadsTest {
    private val source = MediaSource(
        id = "src", container = "mkv", size = 9_800_000_000,
        mediaStreams = listOf(
            MediaStream(index = 0, type = "Video", codec = "h264"),
            MediaStream(index = 1, type = "Audio", codec = "eac3"),
            MediaStream(index = 2, type = "Subtitle", codec = "subrip", isExternal = true),
            MediaStream(index = 3, type = "Subtitle", codec = "ass", isExternal = true),
            MediaStream(index = 4, type = "Subtitle", codec = "PGSSUB", isExternal = true),
            MediaStream(index = 5, type = "Subtitle", codec = "subrip", isExternal = false),
            MediaStream(index = 6, type = "Subtitle", codec = "mov_text", isExternal = true),
        ),
    )

    private fun episode(id: String, season: Int, ep: Int, series: String = "show") =
        Item(id = id, name = "Ep $ep", type = "Episode", seriesId = series, seriesName = "Show", parentIndexNumber = season, indexNumber = ep)

    private fun entry(item: Item, state: DownloadState = DownloadState.Done) =
        DownloadEntry(itemId = item.id, server = "s", userId = "u", item = item, sourceId = "src", folder = "/x", state = state)

    @Test
    fun failuresSayWhatHappened() {
        assertEquals("The server doesn’t allow downloads for your account.", downloadError(403))
        assertEquals("The server couldn’t find the file.", downloadError(404))
        assertEquals("You were signed out by the server.", downloadError(401))
        assertEquals("The server ran into a problem (error 500).", downloadError(500))
    }

    @Test
    fun fileNamesAreSafeAndKeepTheContainer() {
        val movie = Item(id = "m", name = "Spider-Man: Into the Spider/Verse?", type = "Movie", productionYear = 2018)
        assertEquals("Spider-Man Into the Spider Verse (2018).mkv", downloadFileName(movie, source))
        val ep = Item(id = "e", name = "Fog Bank", type = "Episode", seriesName = "Harbor Lights", parentIndexNumber = 1, indexNumber = 3)
        assertEquals("Harbor Lights - S1 E3 - Fog Bank.mp4", downloadFileName(ep, source.copy(container = "mov,mp4,m4a")))
        assertEquals("video.mkv", downloadFileName(Item(id = "x", name = "***", type = "Movie"), source.copy(container = null)))
        assertTrue(downloadFileName(Item(id = "l", name = "a".repeat(200), type = "Movie"), source).length <= 84)
    }

    @Test
    fun onlyExternalTextSubtitlesAreSaved() {
        val saved = subtitlesToSave(source).map { (s, ext) -> s.index to ext }
        assertEquals(listOf(2 to "srt", 3 to "ass", 6 to "srt"), saved)
    }

    @Test
    fun downloadableNeedsAFileAndPermission() {
        val movie = Item(id = "m", type = "Movie", mediaSources = listOf(source))
        assertTrue(isDownloadable(movie))
        assertFalse(isDownloadable(movie.copy(canDownload = false)))
        assertFalse(isDownloadable(movie.copy(mediaSources = listOf(source.copy(isRemote = true)))))
        assertFalse(isDownloadable(movie.copy(type = "Series")))
        assertFalse(isDownloadable(movie.copy(mediaSources = emptyList())))
    }

    @Test
    fun activeDownloadsComeFirstThenByShowAndEpisode() {
        val a = entry(episode("a", 1, 2))
        val b = entry(episode("b", 1, 1))
        val c = entry(Item(id = "c", name = "Apple", type = "Movie"))
        val d = entry(Item(id = "d", name = "Zebra", type = "Movie"), DownloadState.Downloading)
        assertEquals(listOf("d", "c", "b", "a"), sortDownloads(listOf(a, b, c, d)).map { it.itemId })
    }

    @Test
    fun nextDownloadedEpisodeSkipsGapsAndOtherShows() {
        val entries = listOf(
            entry(episode("s1e1", 1, 1)),
            entry(episode("s1e4", 1, 4)),
            entry(episode("s2e1", 2, 1)),
            entry(episode("other", 1, 2, series = "other")),
            entry(episode("s1e3", 1, 3), DownloadState.Downloading),
        )
        assertEquals("s1e4", nextDownloadedEpisode(entries, episode("s1e1", 1, 1))?.id)
        assertEquals("s2e1", nextDownloadedEpisode(entries, episode("s1e4", 1, 4))?.id)
        assertNull(nextDownloadedEpisode(entries, episode("s2e1", 2, 1)))
    }

    @Test
    fun afterTheLastSpecialThereIsNothing() {
        val entries = listOf(entry(episode("s0e2", 0, 2)), entry(episode("s1e1", 1, 1)))
        assertEquals("s0e2", nextDownloadedEpisode(entries, episode("s0e1", 0, 1))?.id)
        assertNull(nextDownloadedEpisode(entries, episode("s0e2", 0, 2)))
        // From the server's list, which has the specials first. One set between two episodes is followed by the second.
        assertFalse(episode("s1e1", 1, 1).follows(episode("s0e2", 0, 2)))
        assertTrue(episode("s0e2", 0, 2).follows(episode("s0e1", 0, 1)))
        assertTrue(episode("s1e5", 1, 5).follows(episode("s0e2", 0, 2)))
        assertTrue(episode("s2e1", 2, 1).follows(episode("s1e4", 1, 4)))
    }

    @Test
    fun linesAndSizesReadWell() {
        assertEquals("740 MB", formatBytes(740_000_000))
        assertEquals("9.8 GB", formatBytes(9_800_000_000))
        assertEquals("48 GB", formatBytes(48_300_000_000))
        val e = entry(Item(id = "m", type = "Movie", runTimeTicks = 90 * 60 * TICKS_PER_SECOND), DownloadState.Downloading).copy(bytes = 420_000_000, total = 1_000_000_000)
        assertEquals("42% of 1.0 GB", downloadLine(e))
        assertEquals("42% of 1.0 GB · 10m left", downloadLine(e, perSecond = 1_000_000))
        assertEquals("420 MB so far", downloadLine(e.copy(total = 0)))
        assertEquals("Paused · 42% of 1.0 GB", downloadLine(e.copy(state = DownloadState.Paused)))
        assertEquals("Waiting for the server", downloadLine(e.copy(state = DownloadState.Retrying)))
        assertEquals("1m left", timeLeft(1_000_000, 1_000_000))
        assertEquals("2h 47m left", timeLeft(10_000_000_000, 1_000_000))
        assertEquals("1h 30m · 1.0 GB", downloadLine(e.copy(state = DownloadState.Done)))
        assertEquals("Waiting for Wi-Fi", downloadLine(e.copy(state = DownloadState.WaitingForWifi)))
    }

    @Test
    fun aSmallerCopyAndOneOfAShowsNextEpisodesSayWhatTheyAre() {
        val e = entry(Item(id = "m", type = "Movie", runTimeTicks = 90 * 60 * TICKS_PER_SECOND), DownloadState.Downloading)
            .copy(bytes = 420_000_000, total = 1_000_000_000, copy = SmallerCopy(1, 1920, 1080))
        assertEquals("how large it gets is known once it’s made", "42% of about 1.0 GB", downloadLine(e))
        assertEquals("1h 30m · 1080p · 1.0 GB", downloadLine(e.copy(state = DownloadState.Done)))
        assertEquals("1.0 GB · Until watched", downloadLine(e.copy(state = DownloadState.Done, auto = true, copy = null)))
    }

    @Test
    fun theNewerPlaceWins() {
        val at = 1_766_131_215_758L
        val e = entry(episode("a", 1, 2)).copy(positionTicks = 600, positionAt = at)
        fun there(ticks: Long, playedAt: String?, played: Boolean = false) =
            e.item.copy(userData = UserData(playbackPositionTicks = ticks, played = played, lastPlayedDate = playedAt))
        val before = "2025-12-19T08:00:14.0000000Z"
        val after = "2025-12-19T08:00:17.0000000Z"

        // Watched here without a connection.
        val watchedHere = e.copy(unsynced = true)
        assertEquals(PositionSync.Send, positionSync(watchedHere, there(100, before), at + 5_000))
        assertEquals(PositionSync.Send, positionSync(watchedHere, there(0, null), at + 5_000))
        assertEquals(PositionSync.Adopt, positionSync(watchedHere, there(900, after), at + 5_000))

        // Watched somewhere else since the server heard of it: this phone follows.
        assertEquals(PositionSync.Adopt, positionSync(e, there(900, after), at + 5_000))
        assertEquals(PositionSync.Adopt, positionSync(e, there(0, after, played = true), at + 5_000))
        assertEquals(PositionSync.Nothing, positionSync(e, there(600, after), at + 5_000))
        // Played here since the question was asked, or nothing said about it.
        assertEquals(PositionSync.Nothing, positionSync(e, there(100, before), at - 5_000))
        assertEquals(PositionSync.Nothing, positionSync(e, e.item, at + 5_000))
        assertEquals(1_766_131_215_758L, isoMillis("2025-12-19T08:00:15.7580000Z"))
        assertNull(isoMillis("not a date"))
        assertEquals(600L, e.copy(item = there(5, null)).asLeft.resumeTicks)
        // When it was left here counts, unless it was played later than that.
        assertEquals(at, isoMillis(e.copy(item = there(5, before)).asLeft.userData?.lastPlayedDate))
        assertEquals(after, e.copy(item = there(5, after)).asLeft.userData?.lastPlayedDate)
        assertNull(e.copy(item = there(5, null), positionAt = 0).asLeft.userData?.lastPlayedDate)
    }

    @Test
    fun theListSurvivesBeingSavedAndRead() {
        val e = entry(episode("a", 1, 2)).copy(subtitles = listOf(SavedSubtitle(2, "subtitle-2.srt")), positionTicks = 42, unsynced = true)
        val text = MarqueeJson.encodeToString(DownloadIndex.serializer(), DownloadIndex(listOf(e)))
        assertEquals(e, MarqueeJson.decodeFromString(DownloadIndex.serializer(), text).entries.single())

        val follows = listOf(Follow("u", "show", listOf("a", "b")), Follow("u", "other"))
        val both = MarqueeJson.encodeToString(DownloadIndex.serializer(), DownloadIndex(listOf(e), follows))
        assertEquals(follows, readDownloads(both).follows)
        val odd = readDownloads(both.replace("\"seriesId\":\"show\",\"skip\"", "\"seriesId\":{},\"skip\""))
        assertTrue(odd.whole)
        assertEquals(listOf("other"), odd.follows.map { it.seriesId })
    }

    @Test
    fun aListThatIsPartlyUnreadableKeepsTheRest() {
        val list = listOf(entry(episode("a", 1, 1)), entry(episode("b", 1, 2)).copy(stamp = "\"abc\"", state = DownloadState.Paused))
        val text = MarqueeJson.encodeToString(DownloadIndex.serializer(), DownloadIndex(list))
        val back = readDownloads(text)
        assertTrue(back.whole)
        assertEquals(list, back.entries)

        val odd = readDownloads(text.replaceFirst("\"itemId\":\"a\"", "\"itemId\":{}"))
        assertFalse(odd.whole)
        assertEquals(listOf("b"), odd.entries.map { it.itemId })

        assertTrue(readDownloads("{}").run { whole && entries.isEmpty() })
        assertFalse(readDownloads("{\"entries\":3}").whole)
        assertFalse(readDownloads("").whole)
        assertFalse(readDownloads("{\"entries\":[{").whole)
        // What an older version wrote when Android had stopped a download.
        assertEquals(DownloadState.Stopped, readDownloads(text.replace("\"Held\"", "\"Paused\"")).entries[1].state)
    }

    @Test
    fun twoPeopleKeepTheirOwn() {
        val mine = entry(episode("a", 1, 1))
        val theirs = mine.copy(userId = "someone-else")
        assertFalse(mine.key == theirs.key)
        val taken = setOf("a", "a-2")
        assertEquals("a-3", downloadFolderName("a") { it in taken })
        assertEquals("b", downloadFolderName("b") { it in taken })
    }

    @Test
    fun placesAreKeptApart() {
        val a = entry(episode("a", 1, 1)).copy(positionTicks = 100, positionAt = 1_000)
        val b = a.copy(positionTicks = 700, unsynced = true, positionAt = 9_000)
        val saved = DownloadPlaces.of(listOf(b))
        assertEquals(b, MarqueeJson.decodeFromString(DownloadPlaces.serializer(), MarqueeJson.encodeToString(DownloadPlaces.serializer(), saved)).put(a))
        // The list was saved later than the place.
        assertEquals(a.copy(positionAt = 10_000), saved.put(a.copy(positionAt = 10_000)))
    }

    @Test
    fun onlySomeGoOnByThemselves() {
        val by = DownloadState.entries.associateWith { entry(episode("a", 1, 1), it).active }
        assertEquals(setOf(DownloadState.Paused, DownloadState.Done, DownloadState.Failed), by.filterValues { !it }.keys)
    }

    // ---- Choosing several at once

    @Test
    fun downloadsOffersWhatsWatchedAndEachShowWithMoreThanOne() {
        fun film(id: String) = Item(id = id, name = id, type = "Movie")
        fun show(id: String, name: String) = episode(id, 1, 1, series = name).copy(seriesName = name)
        val list = listOf(
            entry(show("z1", "Zebra")), entry(film("m1")).copy(played = true), entry(show("a1", "apple")), entry(show("z2", "Zebra"), DownloadState.Queued).copy(played = true),
            entry(show("a2", "apple")), entry(show("one", "Once")),
        )
        assertEquals(
            listOf(
                Group("All", listOf("z1", "m1", "a1", "z2", "a2", "one")),
                Group("Watched", listOf("m1")), // what's on its way has no tick yet
                Group("apple", listOf("a1", "a2")),
                Group("Zebra", listOf("z1", "z2")),
            ),
            downloadGroups(list),
        )
        // What all of them are says nothing.
        assertEquals(listOf("All"), downloadGroups(list.take(1)).map { it.name })
        assertEquals(listOf("All"), downloadGroups(listOf(list[0], list[3])).map { it.name })
        assertEquals(listOf("All"), downloadGroups(listOf(entry(film("m")).copy(played = true))).map { it.name })
    }

    @Test
    fun aSeasonOffersWhatIsntWatchedYetAndWhatsHere() {
        val list = listOf(Pickable("a", true, DownloadState.Done), Pickable("b", false, DownloadState.Downloading), Pickable("c", false, null))
        assertEquals(listOf(Group("All", listOf("a", "b", "c")), Group("Unwatched", listOf("b", "c")), Group("Downloaded", listOf("a"))), seasonGroups(list))
        assertEquals(listOf("All"), seasonGroups(list.drop(1)).map { it.name })
    }

    @Test
    fun aPressChoosesAndLetsGoAgain() {
        assertEquals(setOf("a"), pressed(emptySet(), listOf("a")))
        assertEquals(setOf("b"), pressed(setOf("a", "b"), listOf("a")))
        // A group with some of it chosen gets the rest. What else is chosen stays.
        assertEquals(setOf("a", "b", "x"), pressed(setOf("a", "x"), listOf("a", "b")))
        assertEquals(setOf("x"), pressed(setOf("a", "b", "x"), listOf("a", "b")))
        val four = listOf("a", "b", "c", "d")
        assertEquals(listOf("b", "c", "d"), stretch(four, "b", "d"))
        assertEquals(listOf("a", "b", "c"), stretch(four, "c", "a"))
        assertEquals(listOf("b"), stretch(four, "gone", "b"))
        assertEquals(listOf("b"), stretch(four, null, "b"))
    }

    @Test
    fun whichOfThoseChosenAnActionIsFor() {
        val states = listOf(null) + DownloadState.entries
        val came = setOf(null, DownloadState.Done, DownloadState.Failed, DownloadState.Paused)
        assertEquals(listOf(null, DownloadState.Failed), states.filter(Act.Download.on))
        assertEquals(states - came, states.filter(Act.Pause.on))
        assertEquals(listOf(DownloadState.Paused, DownloadState.Failed), states.filter(Act.Resume.on))
        assertEquals(DownloadState.entries, states.filter(Act.Remove.on))
        assertEquals(listOf("Pause", "Pause 2", "Pause", "Pause"), listOf(0 to 3, 2 to 3, 3 to 3, 0 to 0).map { (of, chosen) -> Act.Pause.label(of, chosen) })
    }

    @Test
    fun saysWhatWasRemoved() {
        fun e(state: DownloadState) = entry(Item(id = "x", name = "Low Tide", type = "Movie"), state)
        assertEquals("Removed Low Tide from this phone", removedLine(listOf(e(DownloadState.Done)), "this phone"))
        assertEquals("Removed Low Tide", removedLine(listOf(e(DownloadState.Failed)), "this phone"))
        assertEquals("Cancelled Low Tide", removedLine(listOf(e(DownloadState.Paused)), "this phone"))
        assertEquals("Removed 2 downloads", removedLine(listOf(e(DownloadState.Done), e(DownloadState.Paused)), "this phone"))
    }

    @Test
    fun newDownloadsHaveTheRoomThatTheOthersLeave() {
        val list = listOf(
            entry(episode("a", 1, 1)).copy(total = 5_000_000_000, bytes = 5_000_000_000),
            entry(episode("b", 1, 2), DownloadState.Paused).copy(total = 3_000_000_000, bytes = 1_000_000_000),
            entry(episode("c", 1, 3), DownloadState.Failed).copy(total = 9_000_000_000),
        )
        assertEquals(18_000_000_000 - SPARE_BYTES, roomFor(20_000_000_000, list))
    }
}
