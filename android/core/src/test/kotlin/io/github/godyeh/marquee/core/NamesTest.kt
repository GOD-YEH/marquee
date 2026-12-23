package io.github.godyeh.marquee.core

import org.junit.Assert.assertEquals
import org.junit.Test

class NamesTest {
    @Test fun languages() {
        val said = mapOf(
            "jpn" to "Japanese", "ja" to "Japanese", "JPN" to "Japanese", "chi" to "Chinese", "zho" to "Chinese", "ger" to "German", "deu" to "German",
            "rum" to "Romanian", "yue" to "Cantonese", "pt-BR" to "Portuguese (Brazil)", "zh_Hans" to "Chinese (Simplified)", "und" to "",
            "qaa" to "Original", "xyz" to "XYZ", "" to "",
        )
        said.forEach { (code, name) -> assertEquals(code, name, languageName(code)) }
        assertEquals("", languageName(null))
    }

    @Test fun codecs() {
        assertEquals("TrueHD Atmos", codecName("truehd", "Dolby TrueHD + Dolby Atmos"))
        assertEquals("DD+", codecName("EAC3"))
        assertEquals("DTS-HD MA", codecName("dts", "DTS-HD MA"))
        assertEquals("DTS:X", codecName("dts", "DTS-HD MA + DTS:X"))
        assertEquals("DTS", codecName("dts", "DTS"))
        assertEquals("PCM", codecName("pcm_s24le"))
        assertEquals("H.264", codecName("h264", "High"))
        assertEquals("FLAC", codecName("flac"))
        assertEquals("PGS", codecName("hdmv_pgs_subtitle"))
        assertEquals("", codecName(null))
        assertEquals(listOf("", "Mono", "Stereo", "5.1", "6.1", "7.1", "7.1"), listOf(0, 1, 2, 6, 7, 8, 12).map(::channelsName))
    }

    @Test fun trackNames() {
        assertEquals(TrackName("English", "AAC Stereo"), trackName(MediaStream(language = "eng", codec = "aac", channels = 2), 1))
        assertEquals(TrackName("Japanese", "Commentary · DD+ 5.1"), trackName(MediaStream(language = "jpn", title = "Commentary", codec = "eac3", channels = 6), 1))
        assertEquals(TrackName("English", "SRT · Forced · External"), trackName(MediaStream(language = "en", codec = "subrip", isForced = true, isExternal = true, title = "movie.en.srt"), 1))
        assertEquals(TrackName("Signs", "PGS"), trackName(MediaStream(title = "Signs", codec = "PGSSUB"), 3))
        assertEquals(TrackName("Track 3", ""), trackName(MediaStream(), 3))
        assertEquals(TrackName("Track 2", "AAC Stereo"), trackName(MediaStream(language = "und", codec = "aac", channels = 2), 2))
        assertEquals("English · SRT · SDH", trackName(MediaStream(language = "eng", codec = "subrip", isHearingImpaired = true), 1).line)
        // What the name already says isn't said twice.
        assertEquals(TrackName("English", "Surround 5.1 · DD"), trackName(MediaStream(language = "eng", title = "Surround 5.1", codec = "ac3", channels = 6), 1))
        assertEquals(TrackName("English", "TrueHD 7.1 Atmos"), trackName(MediaStream(language = "eng", title = "TrueHD 7.1 Atmos", codec = "truehd", profile = "Dolby TrueHD + Dolby Atmos", channels = 8), 1))
        assertEquals(TrackName("English", "Add-on · DD Stereo"), trackName(MediaStream(language = "eng", title = "Add-on", codec = "ac3", channels = 2), 1))
    }

    @Test fun saidWhenTheTrackChanges() {
        val list = listOf(
            MediaStream(language = "eng", codec = "subrip"), MediaStream(language = "chi", codec = "subrip"), MediaStream(language = "eng", codec = "ass"),
        )
        assertEquals(listOf("English · SRT", "Chinese", "English · ASS"), list.indices.map(list::nameAt))
    }
}
