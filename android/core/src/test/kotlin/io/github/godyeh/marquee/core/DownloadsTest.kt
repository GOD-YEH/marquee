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
        assertEquals("The server doesn't allow downloads for your account.", downloadError(403))
        assertEquals("The server couldn't find the file.", downloadError(404))
        assertEquals("The server returned an error (HTTP 500).", downloadError(500))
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
    fun linesAndSizesReadWell() {
        assertEquals("740 MB", formatBytes(740_000_000))
        assertEquals("9.8 GB", formatBytes(9_800_000_000))
        assertEquals("48 GB", formatBytes(48_300_000_000))
        val e = entry(Item(id = "m", type = "Movie", runTimeTicks = 90 * 60 * TICKS_PER_SECOND), DownloadState.Downloading).copy(bytes = 420_000_000, total = 1_000_000_000)
        assertEquals("Downloading 42% · 420 MB of 1.0 GB", downloadLine(e))
        assertEquals("1h 30m · 1.0 GB", downloadLine(e.copy(state = DownloadState.Done)))
        assertEquals("Waiting for Wi-Fi", downloadLine(e.copy(state = DownloadState.WaitingForWifi)))
    }

    @Test
    fun theNewerPlaceWins() {
        val e = entry(episode("a", 1, 2)).copy(positionTicks = 600, positionAt = 2_000)
        assertEquals(PositionSync.Nothing, positionSync(e, 5_000))
        val watchedHere = e.copy(unsynced = true)
        assertEquals(PositionSync.Send, positionSync(watchedHere, 1_000))
        assertEquals(PositionSync.Send, positionSync(watchedHere, null))
        assertEquals(PositionSync.Adopt, positionSync(watchedHere, 3_000))
        assertEquals(1_766_131_215_758L, isoMillis("2025-12-19T08:00:15.7580000Z"))
        assertNull(isoMillis("not a date"))
    }

    @Test
    fun theListSurvivesBeingSavedAndRead() {
        val e = entry(episode("a", 1, 2)).copy(subtitles = listOf(SavedSubtitle(2, "subtitle-2.srt")), positionTicks = 42, unsynced = true)
        val text = MarqueeJson.encodeToString(DownloadIndex.serializer(), DownloadIndex(listOf(e)))
        assertEquals(e, MarqueeJson.decodeFromString(DownloadIndex.serializer(), text).entries.single())
    }
}
