package io.github.godyeh.marquee.core

import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the server is told of the sound that plays here. */
class SoundTest {
    private val plain = setOf("aac", "mp3", "flac", "opus", "vorbis")
    private val caps = DeviceCaps(setOf("h264", "hevc"), plain + setOf("ac3", "eac3", "truehd", "dts"))

    private fun sound(codec: String, channels: Int? = 6, profile: String? = null) = MediaStream(type = "Audio", codec = codec, channels = channels, profile = profile)

    /** The codecs that play as they are, by container. */
    private fun direct(caps: DeviceCaps): Map<String, List<String>> = deviceProfile(caps).getValue("DirectPlayProfiles").jsonArray.map { it.jsonObject }
        .filter { it.getValue("Type").jsonPrimitive.content == "Video" }
        .flatMap { p -> p.getValue("Container").jsonPrimitive.content.split(",").map { it to p.getValue("AudioCodec").jsonPrimitive.content.split(",") } }.toMap()

    @Test fun dolbyAndDtsPlayWhateverTheyAreLike() {
        assertEquals(caps.audioCodecs, direct(caps).getValue("mkv").toSet())
        assertTrue(caps.plays(sound("truehd", 8, "Dolby TrueHD + Dolby Atmos"), "mkv") && caps.plays(sound("dts", 8, "DTS-HD MA + DTS:X"), "mkv") && caps.plays(sound("ac3", null)))
    }

    @Test fun transportStreamsKeepTheirDtsAndTrueHdToTheServer() {
        assertEquals(plain + setOf("ac3", "eac3"), direct(caps).getValue("ts").toSet())
        assertEquals(setOf("mp4", "m4v", "mkv", "webm", "mov", "ts"), direct(caps.copy(audioCodecs = plain)).keys)
        // The same for a download, which nobody asks the server about.
        assertFalse(caps.plays(sound("dts"), "ts") || caps.plays(sound("truehd"), "mpegts"))
        assertTrue(caps.plays(sound("ac3"), "ts") && caps.plays(sound("dts")))
    }

    @Test fun whichKindItIs() {
        assertEquals(Sound.Eac3Atmos, Sound.of(sound("eac3", 6, "Dolby Digital Plus + Dolby Atmos")))
        assertEquals(Sound.Eac3, Sound.of(sound("eac3")))
        assertEquals(Sound.DtsHd, Sound.of(sound("dts", 8, "DTS-HD MA")))
        assertEquals(Sound.Dts, Sound.of(sound("dts", 6, "DTS-ES")))
        assertEquals(Sound.TrueHd, Sound.of(sound("truehd", 8, "Dolby TrueHD + Dolby Atmos")))
        assertEquals(null, Sound.of(sound("aac")))
    }
}
