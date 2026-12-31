package io.github.godyeh.marquee.core

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the server is told when a receiver or soundbar plays what the TV can't decode. */
class ReceiverTest {
    private val tv = DeviceCaps(
        setOf("h264", "hevc", "mpeg4"), setOf("aac", "mp3", "flac", "opus", "vorbis"),
        refuses = mapOf("mpeg4" to setOf("Advanced Simple Profile")),
    )

    /** A receiver that takes [kinds] with up to so many channels, asked as Media3 asks: DTS-HD goes to one with plain DTS only as that. */
    private fun DeviceCaps.on(vararg kinds: Pair<Sound, Int>): DeviceCaps {
        val most = kinds.toMap()
        return withReceiver { kind, channels ->
            val own = most[kind]
            when {
                own != null -> Sent.Whole.takeIf { channels <= own }
                kind == Sound.Eac3Atmos -> Sent.Whole.takeIf { channels <= (most[Sound.Eac3] ?: 0) }
                kind == Sound.DtsHd || kind == Sound.DtsExpress -> Sent.Core.takeIf { channels <= (most[Sound.Dts] ?: 0) }
                else -> null
            }
        }
    }

    private val everything = arrayOf(
        Sound.Ac3 to 6, Sound.Eac3 to 8, Sound.Eac3Atmos to 8, Sound.TrueHd to 8, Sound.Dts to 6, Sound.DtsHd to 8, Sound.DtsExpress to 8,
    )

    private fun sound(codec: String, channels: Int? = 6, profile: String? = null) = MediaStream(type = "Audio", codec = codec, channels = channels, profile = profile)

    private fun JsonObject.text(name: String) = getValue(name).jsonPrimitive.content
    private fun JsonObject.list(name: String) = getValue(name).jsonArray.map { it.jsonObject }

    /** The codecs that play as they are, by container. */
    private fun direct(caps: DeviceCaps): Map<String, List<String>> = deviceProfile(caps).list("DirectPlayProfiles").filter { it.text("Type") == "Video" }
        .flatMap { p -> p.text("Container").split(",").map { it to p.text("AudioCodec").split(",") } }.toMap()

    /** The conditions on sound, by codec: "EqualsAny AudioChannels 1|2". */
    private fun conditions(caps: DeviceCaps): Map<String, List<String>> = deviceProfile(caps).list("CodecProfiles").filter { it.text("Type") == "VideoAudio" }
        .associate { p -> p.text("Codec") to p.list("Conditions").map { "${it.text("Condition")} ${it.text("Property")} ${it.text("Value")}" } }

    @Test fun withoutAReceiverTheServerIsToldTheSame() {
        val none = tv.withReceiver { _, _ -> null }
        assertSame(tv, none)
        assertEquals(setOf("mp4", "m4v", "mkv", "webm", "mov", "ts"), direct(none).keys)
        assertTrue(conditions(none).isEmpty())
    }

    @Test fun whatTheTvDecodesStaysAsItWas() {
        val decodes = tv.copy(audioCodecs = tv.audioCodecs + setOf("ac3", "eac3", "truehd", "dts"))
        assertSame(decodes, decodes.on(*everything))
        assertSame(decodes, decodes.on(Sound.Dts to 2))
        // Only what's missing comes from the receiver, and only that has conditions.
        val some = tv.copy(audioCodecs = tv.audioCodecs + "eac3").on(*everything)
        assertEquals(setOf("ac3", "truehd", "dts"), some.untouched.keys)
        assertTrue(some.plays(sound("eac3", 8)))
    }

    @Test fun aReceiverThatTakesEverythingGetsEverything() {
        val caps = tv.on(*everything)
        assertEquals(tv.audioCodecs + setOf("ac3", "eac3", "truehd", "dts"), direct(caps).getValue("mkv").toSet())
        assertEquals(
            mapOf(
                "ac3" to listOf("EqualsAny AudioChannels 1|2|3|4|5|6"),
                "eac3" to listOf("EqualsAny AudioChannels 1|2|3|4|5|6|7|8"),
                "truehd" to listOf("EqualsAny AudioChannels 1|2|3|4|5|6|7|8"),
                "dts" to listOf("EqualsAny AudioChannels 1|2|3|4|5|6|7|8"),
            ),
            conditions(caps),
        )
        assertTrue(caps.plays(sound("truehd", 8, "Dolby TrueHD + Dolby Atmos")) && caps.plays(sound("eac3", 6, "Dolby Digital Plus + Dolby Atmos")))
        assertTrue(caps.plays(sound("dts", 8, "DTS-HD MA + DTS:X")) && caps.plays(sound("dts", 6, "DTS Express")))
    }

    @Test fun plainDtsAloneTakesTheDtsInsideOfDtsHd() {
        val caps = tv.on(Sound.Ac3 to 6, Sound.Dts to 6)
        assertEquals(listOf("EqualsAny AudioChannels 1|2|3|4|5|6", "NotEquals AudioProfile DTS Express"), conditions(caps)["dts"])
        assertTrue(caps.plays(sound("dts", 6, "DTS")) && caps.plays(sound("dts", 6, "DTS-HD MA")))
        assertFalse(caps.plays(sound("dts", 8, "DTS-HD MA"))) // Media3 wouldn't send 7.1 as plain DTS
        assertFalse(caps.plays(sound("dts", 6, "DTS Express"))) // has no plain DTS inside
        assertFalse(caps.plays(sound("eac3")) || caps.plays(sound("truehd")))
    }

    @Test fun anOutputThatDoesntSayHowManyChannelsStillGetsNo71AsPlainDts() {
        // Before Android 13 an output says which formats it takes, and Media3 counts up to ten channels for each.
        val caps = tv.on(Sound.Dts to 10)
        assertTrue(caps.plays(sound("dts", 6, "DTS-HD MA")))
        assertFalse(caps.plays(sound("dts", 8, "DTS-HD MA")))
        assertTrue(tv.on(Sound.Dts to 10, Sound.DtsHd to 10).plays(sound("dts", 8, "DTS-HD MA")))
    }

    @Test fun dtsHdWithoutPlainDtsIsntTold() {
        assertSame(tv, tv.on(Sound.DtsHd to 8, Sound.DtsExpress to 8))
        assertSame(tv, tv.on(Sound.Eac3Atmos to 8))
    }

    @Test fun onlyTheChannelsItTakes() {
        val caps = tv.withReceiver { kind, channels -> Sent.Whole.takeIf { kind == Sound.Ac3 && (channels == 2 || channels == 6) } }
        assertEquals(listOf("EqualsAny AudioChannels 2|6"), conditions(caps)["ac3"])
        assertTrue(caps.plays(sound("ac3", 6)) && caps.plays(sound("ac3", null)))
        assertFalse(caps.plays(sound("ac3", 1)))
    }

    @Test fun atmosDoesntSayHowManyChannels() {
        val caps = tv.withReceiver { kind, channels -> Sent.Whole.takeIf { kind == Sound.Eac3Atmos || kind == Sound.Eac3 && channels in setOf(2, 6, 8) } }
        assertEquals(listOf("EqualsAny AudioChannels 2|6|8"), conditions(caps)["eac3"])
        assertTrue(caps.plays(sound("eac3", 6, "Dolby Digital Plus + Dolby Atmos")))
    }

    @Test fun atmosThatWouldntGoIsRefusedByItsName() {
        val caps = tv.withReceiver { kind, _ -> Sent.Whole.takeIf { kind == Sound.Eac3 } }
        assertTrue("NotEquals AudioProfile Dolby Digital Plus + Dolby Atmos" in conditions(caps).getValue("eac3"))
        assertTrue(caps.plays(sound("eac3")) && !caps.plays(sound("eac3", 6, "Dolby Digital Plus + Dolby Atmos")))
    }

    @Test fun transportStreamsKeepTheirDtsAndTrueHdToTheServer() {
        assertEquals(tv.audioCodecs + setOf("ac3", "eac3"), direct(tv.on(*everything)).getValue("ts").toSet())
        assertEquals(tv.audioCodecs + "ac3", direct(tv.on(Sound.Ac3 to 6)).getValue("ts").toSet())
    }

    /** The same for a download, which nobody asks the server about. */
    @Test fun aSavedTransportStreamTheSame() {
        val caps = tv.on(*everything)
        assertFalse(caps.plays(sound("dts"), "ts") || caps.plays(sound("truehd"), "mpegts"))
        assertTrue(caps.plays(sound("dts"), "mkv") && caps.plays(sound("ac3"), "ts") && caps.plays(sound("dts")))
        assertTrue(tv.copy(audioCodecs = tv.audioCodecs + "dts").on(*everything).plays(sound("dts"), "ts"))
    }

    @Test fun whichKindItIs() {
        assertEquals(Sound.Eac3Atmos, Sound.of(sound("eac3", 6, "Dolby Digital Plus + Dolby Atmos")))
        assertEquals(Sound.Eac3, Sound.of(sound("eac3")))
        assertEquals(Sound.DtsHd, Sound.of(sound("dts", 8, "DTS-HD MA")))
        assertEquals(Sound.Dts, Sound.of(sound("dts", 6, "DTS-ES")))
        assertEquals(Sound.TrueHd, Sound.of(sound("truehd", 8, "Dolby TrueHD + Dolby Atmos")))
        assertEquals(null, Sound.of(sound("aac")))
    }

    @Test fun theOldRefusalsStay() {
        assertEquals(setOf("Advanced Simple Profile"), tv.on(Sound.Dts to 6).refuses["mpeg4"])
    }

    @Test fun convertedSoundIsWhatItWas() {
        val sound = { caps: DeviceCaps -> deviceProfile(caps).list("TranscodingProfiles").map { it.text("AudioCodec") } }
        assertEquals(sound(tv), sound(tv.on(*everything)))
    }
}
