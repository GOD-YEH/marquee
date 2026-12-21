package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * What this phone can decode, found by the app from MediaCodecList. Kept as plain data so the
 * profile Jellyfin sees can be unit-tested.
 */
data class DeviceCaps(
    val videoCodecs: Set<String>,
    val audioCodecs: Set<String>,
    val maxBitrate: Long = 120_000_000,
    /** Dolby Vision profiles a decoder here takes (5, 7, 8); empty on most phones. */
    val dolbyVision: Set<Int> = emptySet(),
    /** The largest picture each codec's decoder takes (hardware ones when there are any), by Jellyfin codec name. */
    val maxSize: Map<String, Size> = emptyMap(),
    /** Codecs whose decoders take 10-bit video. */
    val tenBit: Set<String> = emptySet(),
) {
    data class Size(val width: Int, val height: Int)
}

/**
 * Which kinds of HDR the server may send as they are, per codec (Jellyfin's VideoRangeType).
 * Dolby Vision profile 8 has an HDR10, HLG or SDR base layer, which Media3 plays with the HEVC
 * decoder when there's no Dolby Vision one. Profiles 5 and 7 have nothing it can fall back to
 * (5 comes out green and purple, 7 doesn't start), so they're sent only to a phone that decodes
 * them and converted for every other.
 */
fun videoRanges(caps: DeviceCaps): Map<String, List<String>> {
    val hdr = listOf("HDR10", "HDR10Plus", "HLG")
    val dvBase = listOf("DOVIWithSDR", "DOVIWithHDR10", "DOVIWithHDR10Plus", "DOVIWithHLG")
    val dv = buildList {
        if (5 in caps.dolbyVision) add("DOVI")
        if (7 in caps.dolbyVision) addAll(listOf("DOVIWithEL", "DOVIWithELHDR10Plus"))
    }
    return mapOf(
        "h264" to listOf("SDR", "DOVIWithSDR"),
        "hevc" to listOf("SDR") + hdr + dvBase + dv,
        "av1" to listOf("SDR") + hdr + dvBase,
        "vp9" to listOf("SDR") + hdr,
    )
}

/**
 * The Jellyfin DeviceProfile for ExoPlayer: direct play what the phone decodes, otherwise ask the
 * server for HLS (H.264 + AAC), which every Android device plays. STANDARDS §11 (Android).
 */
fun deviceProfile(caps: DeviceCaps): JsonObject = buildJsonObject {
    put("Name", "Marquee (Android)")
    put("MaxStreamingBitrate", caps.maxBitrate)
    put("MaxStaticBitrate", caps.maxBitrate)
    val video = caps.videoCodecs.joinToString(",")
    val audio = caps.audioCodecs.joinToString(",")
    putJsonArray("DirectPlayProfiles") {
        addJsonObject {
            put("Type", "Video"); put("Container", "mp4,m4v,mkv,webm,mov,ts")
            put("VideoCodec", video); put("AudioCodec", audio)
        }
        addJsonObject { put("Type", "Audio"); put("AudioCodec", audio) }
    }
    putJsonArray("TranscodingProfiles") {
        addJsonObject {
            put("Type", "Video"); put("Container", "ts"); put("Protocol", "hls"); put("Context", "Streaming")
            put("VideoCodec", if ("hevc" in caps.videoCodecs) "h264,hevc" else "h264")
            put("AudioCodec", "aac,mp3"); put("MaxAudioChannels", "6")
            put("BreakOnNonKeyFrames", true); put("MinSegments", 1)
        }
    }
    putJsonArray("ContainerProfiles") {}
    putJsonArray("CodecProfiles") {
        for ((codec, ranges) in videoRanges(caps)) {
            if (codec != "h264" && codec !in caps.videoCodecs) continue
            addJsonObject {
                put("Type", "Video"); put("Codec", codec)
                putJsonArray("Conditions") {
                    fun cond(c: String, prop: String, value: String) = addJsonObject {
                        put("Condition", c); put("Property", prop); put("Value", value); put("IsRequired", false)
                    }
                    cond("EqualsAny", "VideoRangeType", ranges.joinToString("|"))
                    caps.maxSize[codec]?.let {
                        cond("LessThanEqual", "Width", it.width.toString())
                        cond("LessThanEqual", "Height", it.height.toString())
                    }
                    if (codec !in caps.tenBit) cond("LessThanEqual", "VideoBitDepth", "8")
                }
            }
        }
    }
    // Text subtitles are fetched as separate files so they can be styled and turned off;
    // image subtitles (PGS, VobSub) are burned in by the server when chosen.
    putJsonArray("SubtitleProfiles") {
        for (f in listOf("srt", "subrip", "vtt", "webvtt", "ass", "ssa", "ttml")) addJsonObject { put("Format", f); put("Method", "External") }
        for (f in listOf("srt", "subrip", "ass", "ssa", "pgssub", "pgs", "dvdsub", "dvbsub")) addJsonObject { put("Format", f); put("Method", "Embed") }
        for (f in listOf("pgssub", "pgs", "dvdsub", "dvbsub")) addJsonObject { put("Format", f); put("Method", "Encode") }
    }
}

fun playbackInfoRequest(
    userId: String,
    caps: DeviceCaps,
    mediaSourceId: String?,
    startTicks: Long,
    audioIndex: Int?,
    subtitleIndex: Int?,
): JsonObject = buildJsonObject {
    put("UserId", userId)
    mediaSourceId?.let { put("MediaSourceId", it) }
    put("StartTimeTicks", startTicks)
    audioIndex?.let { put("AudioStreamIndex", it) }
    subtitleIndex?.let { put("SubtitleStreamIndex", it) }
    put("IsPlayback", true)
    put("AutoOpenLiveStream", true)
    put("EnableDirectPlay", true)
    put("EnableDirectStream", true)
    put("EnableTranscoding", true)
    put("AllowVideoStreamCopy", true)
    put("AllowAudioStreamCopy", true)
    put("MaxStreamingBitrate", caps.maxBitrate)
    putJsonObject("DeviceProfile") { deviceProfile(caps).forEach { (k, v) -> put(k, v) } }
}

/** Per-show audio and subtitle choices, reused for the show's other episodes (STANDARDS §8). */
@Serializable
data class TrackMemory(val audioLanguage: String? = null, val subtitleLanguage: String? = null, val subtitlesOff: Boolean = false)

fun pickAudio(streams: List<MediaStream>, memory: TrackMemory?): Int? {
    val lang = memory?.audioLanguage ?: return null
    return streams.firstOrNull { it.type == "Audio" && it.language.equals(lang, ignoreCase = true) }?.index
}

/** -1 = subtitles off. null = no remembered choice. */
fun pickSubtitle(streams: List<MediaStream>, memory: TrackMemory?): Int? {
    if (memory == null) return null
    if (memory.subtitlesOff) return -1
    val lang = memory.subtitleLanguage ?: return null
    val subs = streams.filter { it.type == "Subtitle" && it.language.equals(lang, ignoreCase = true) }
    return (subs.firstOrNull { it.isForced != true } ?: subs.firstOrNull())?.index
}

enum class PlayMethod(val wire: String) { DirectPlay("DirectPlay"), Transcode("Transcode") }

/** How to play one media source, decided from the PlaybackInfo answer. */
data class StreamPlan(val url: String, val method: PlayMethod, val isHls: Boolean)

fun streamPlan(jf: Jellyfin, itemId: String, source: MediaSource, playSessionId: String?): StreamPlan {
    val remote = source.path
    val transcode = source.transcodingUrl
    return when {
        source.isRemote == true && remote != null && remote.startsWith("http", ignoreCase = true) ->
            StreamPlan(remote, PlayMethod.DirectPlay, remote.contains(".m3u8"))
        source.supportsDirectPlay != false || transcode == null ->
            StreamPlan(jf.streamUrl(itemId, source.id, playSessionId), PlayMethod.DirectPlay, false)
        else ->
            StreamPlan(jf.absolute(transcode), PlayMethod.Transcode, source.transcodingSubProtocol == "hls" || transcode.contains(".m3u8"))
    }
}

/** Intro to skip and where the credits start, in seconds. */
data class Segments(val introStart: Double? = null, val introEnd: Double? = null, val outroStart: Double? = null)

fun segmentsFrom(list: List<MediaSegment>): Segments {
    val intro = list.firstOrNull { it.type == "Intro" }
    val outro = list.firstOrNull { it.type == "Outro" }
    return Segments(
        intro?.let { it.startTicks.toDouble() / TICKS_PER_SECOND },
        intro?.let { it.endTicks.toDouble() / TICKS_PER_SECOND },
        outro?.let { it.startTicks.toDouble() / TICKS_PER_SECOND },
    )
}

/** Which prompt the player shows at [position] seconds. */
enum class Prompt { None, SkipIntro, UpNext }

fun promptAt(position: Double, duration: Double, seg: Segments, hasNext: Boolean): Prompt {
    if (seg.introStart != null && seg.introEnd != null && position >= seg.introStart && position < seg.introEnd - 1) return Prompt.SkipIntro
    if (hasNext && duration > 0) {
        val creditsAt = seg.outroStart ?: (duration - 30)
        if (position >= creditsAt && position < duration) return Prompt.UpNext
    }
    return Prompt.None
}

/** The trickplay resolution closest to 320 px wide for this source. */
data class Thumbs(val sourceId: String, val info: TrickplayInfo) {
    val perSheet: Int get() = (info.tileWidth * info.tileHeight).coerceAtLeast(1)

    /** Sheet number and tile (column, row) for [seconds]. */
    fun tileAt(seconds: Double): Triple<Int, Int, Int> {
        val n = ((seconds * 1000) / info.interval.coerceAtLeast(1)).toInt().coerceIn(0, (info.thumbnailCount - 1).coerceAtLeast(0))
        val inSheet = n % perSheet
        return Triple(n / perSheet, inSheet % info.tileWidth.coerceAtLeast(1), inSheet / info.tileWidth.coerceAtLeast(1))
    }
}

fun thumbsFor(item: Item, sourceId: String): Thumbs? {
    val byWidth = item.trickplay[sourceId] ?: item.trickplay.values.firstOrNull() ?: return null
    val best = byWidth.values.filter { it.thumbnailCount > 0 && it.tileWidth > 0 }.minByOrNull { kotlin.math.abs(it.width - 320) } ?: return null
    return Thumbs(sourceId, best)
}

/** Title and the line under it in the player, e.g. "Show name" / "S1 · E2 · Pilot". */
fun playerTitles(item: Item): Pair<String, String> =
    if (item.type == "Episode") (item.seriesName ?: item.name) to listOf(episodeLabel(item), item.name).filter { it.isNotEmpty() }.joinToString(" · ")
    else item.name to (item.productionYear?.toString() ?: "")
