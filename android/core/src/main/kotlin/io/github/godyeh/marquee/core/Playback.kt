package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArrayBuilder
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * What this phone can decode, found by the app from MediaCodecList, and what a TV's receiver plays. Kept as plain data so the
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
    /** Profiles no decoder here takes, per codec, by the name the server gives them ("Advanced Simple Profile"). */
    val refuses: Map<String, Set<String>> = emptyMap(),
    /** Sound that nothing here decodes and the receiver gets as it is ([withReceiver]): how many channels it may have, per codec. */
    val untouched: Map<String, Set<Int>> = emptyMap(),
) {
    data class Size(val width: Int, val height: Int)

    /**
     * Whether this phone plays a track of a file as it is: what [deviceProfile] tells the server,
     * for a download, which plays without asking it. What isn't known about a track counts as fine, or about the [container] it's in.
     */
    fun plays(s: MediaStream, container: String? = null): Boolean {
        val codec = s.codec ?: return true
        if (s.type == "Audio") {
            if (codec !in audioCodecs) return false
            // What the decoders here do they do whatever it's like. A receiver has its limits.
            val taken = untouched[codec] ?: return true
            return (s.channels == null || s.channels in taken) && s.profile !in refuses[codec].orEmpty() && !(codec in LOST_IN_TS && container in TS)
        }
        val most = maxSize[codec]
        val ranges = videoRanges(this)[codec]
        return codec in videoCodecs &&
            s.profile !in refuses[codec].orEmpty() &&
            (most == null || (s.width ?: 0) <= most.width && (s.height ?: 0) <= most.height) &&
            (codec in tenBit || (s.bitDepth ?: 8) <= 8) &&
            (ranges == null || (s.videoRangeType ?: "Unknown") in ranges + "Unknown")
    }
}

/**
 * The kinds of sound a receiver may take as they are. The server has one codec name for several of them and tells them
 * apart by [profiles], FFmpeg's names; the kind without any is the codec's plain one.
 */
enum class Sound(val codec: String, val profiles: Set<String> = emptySet()) {
    Ac3("ac3"),
    Eac3("eac3"),
    Eac3Atmos("eac3", setOf("Dolby Digital Plus + Dolby Atmos")),

    /** With or without Atmos: it's the same to a receiver. */
    TrueHd("truehd"),
    Dts("dts"),
    DtsHd("dts", setOf("DTS-HD MA", "DTS-HD HRA", "DTS-HD MA + DTS:X", "DTS-HD MA + DTS:X IMAX")),
    DtsExpress("dts", setOf("DTS Express"));

    companion object {
        /** Null for what's never sent as it is. */
        fun of(s: MediaStream): Sound? = entries.filter { it.codec == s.codec }.let { of -> of.firstOrNull { s.profile in it.profiles } ?: of.firstOrNull { it.profiles.isEmpty() } }
    }
}

/** How a kind of sound gets to a receiver. */
enum class Sent {
    Whole,

    /** As plain DTS: the receiver plays the DTS inside it and leaves out what DTS-HD adds. */
    Core,
}

/** Channels in plain DTS, at most. Before Android 13 Media3 takes an output for one that plays 7.1 as plain DTS too. */
private const val CORE_CHANNELS = 6

/**
 * With what the receiver or soundbar plays besides, where nothing here decodes it. [sent] says how a kind of sound with
 * so many channels would get there, null when it wouldn't. When nothing does, these are the same caps.
 */
fun DeviceCaps.withReceiver(sent: (Sound, Int) -> Sent?): DeviceCaps {
    fun channels(kind: Sound): Set<Int> = (1..8).filterTo(mutableSetOf()) { n ->
        when (sent(kind, n)) {
            Sent.Whole -> kind != Sound.Dts || n <= CORE_CHANNELS
            // DTS Express has no plain DTS inside.
            Sent.Core -> kind != Sound.DtsExpress && n <= CORE_CHANNELS
            null -> false
        }
    }
    val more = mutableMapOf<String, Set<Int>>()
    val not = mutableMapOf<String, Set<String>>()
    for (plain in Sound.entries) {
        if (plain.profiles.isNotEmpty() || plain.codec in audioCodecs) continue
        val taken = channels(plain).ifEmpty { continue }
        val others = Sound.entries.filter { it.codec == plain.codec && it != plain }.associateWith(::channels)
        // Atmos counts as every number of channels to Media3, so it doesn't say how many the plain kind may have.
        more[plain.codec] = taken + others.filterKeys { it != Sound.Eac3Atmos }.values.flatten()
        val refused = others.filterValues { it.isEmpty() }.keys.flatMap { it.profiles }
        if (refused.isNotEmpty()) not[plain.codec] = refused.toSet()
    }
    if (more.isEmpty()) return this
    return copy(audioCodecs = audioCodecs + more.keys, refuses = refuses + not, untouched = more)
}

/** What Media3 doesn't find in an MPEG transport stream as Blu-rays have it: the video would play without a sound. */
private val LOST_IN_TS = setOf("dts", "truehd")
private val TS = setOf("ts", "mpegts", "m2ts", "mts")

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
 * Nothing the server sends is above [limit].
 */
fun deviceProfile(caps: DeviceCaps, limit: Limit? = null): JsonObject = buildJsonObject {
    put("Name", "Marquee (Android)")
    put("MaxStreamingBitrate", limit?.bitrate ?: caps.maxBitrate)
    put("MaxStaticBitrate", limit?.bitrate ?: caps.maxBitrate)
    val video = caps.videoCodecs.joinToString(",")
    val audio = caps.audioCodecs.joinToString(",")
    putJsonArray("DirectPlayProfiles") {
        val lost = caps.untouched.keys intersect LOST_IN_TS
        addJsonObject {
            put("Type", "Video"); put("Container", if (lost.isEmpty()) "mp4,m4v,mkv,webm,mov,ts" else "mp4,m4v,mkv,webm,mov")
            put("VideoCodec", video); put("AudioCodec", audio)
        }
        if (lost.isNotEmpty()) addJsonObject {
            put("Type", "Video"); put("Container", "ts")
            put("VideoCodec", video); put("AudioCodec", (caps.audioCodecs - lost).joinToString(","))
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
        fun JsonArrayBuilder.cond(c: String, prop: String, value: String) = addJsonObject {
            put("Condition", c); put("Property", prop); put("Value", value); put("IsRequired", false)
        }
        fun JsonArrayBuilder.atMost(width: Int, height: Int) {
            cond("LessThanEqual", "Width", width.toString())
            cond("LessThanEqual", "Height", height.toString())
        }
        val ranges = videoRanges(caps)
        for (codec in caps.videoCodecs + "h264") {
            addJsonObject {
                put("Type", "Video"); put("Codec", codec)
                putJsonArray("Conditions") {
                    ranges[codec]?.let { cond("EqualsAny", "VideoRangeType", it.joinToString("|")) }
                    for (profile in caps.refuses[codec].orEmpty()) cond("NotEquals", "VideoProfile", profile)
                    caps.maxSize[codec]?.let { atMost(it.width, it.height) }
                    if (codec !in caps.tenBit) cond("LessThanEqual", "VideoBitDepth", "8")
                }
            }
        }
        for ((codec, channels) in caps.untouched) addJsonObject {
            put("Type", "VideoAudio"); put("Codec", codec)
            putJsonArray("Conditions") {
                cond("EqualsAny", "AudioChannels", channels.sorted().joinToString("|"))
                for (profile in caps.refuses[codec].orEmpty()) cond("NotEquals", "AudioProfile", profile)
            }
        }
        // Without a codec it's for all of them.
        if (limit != null) addJsonObject {
            put("Type", "Video")
            putJsonArray("Conditions") { atMost(limit.width, limit.height) }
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

/** How much of a video the server is asked to convert. */
enum class Convert {
    /** Only what this phone can't play. */
    Needed,

    /** The file as it is won't do (a sound track this phone can't play, a broken container), but its picture and sound may stay as they are. */
    Container,

    /** All of it: this phone couldn't decode it. */
    All,
}

/**
 * [subtitleIndex] is -1 for none: left out, the server would pick its own, and burn it in when it converts the picture.
 * With a [limit] the file as it is takes too much, whatever this phone could play of it.
 */
fun playbackInfoRequest(
    userId: String,
    caps: DeviceCaps,
    mediaSourceId: String?,
    startTicks: Long,
    audioIndex: Int?,
    subtitleIndex: Int?,
    convert: Convert = Convert.Needed,
    limit: Limit? = null,
): JsonObject = buildJsonObject {
    put("UserId", userId)
    mediaSourceId?.let { put("MediaSourceId", it) }
    put("StartTimeTicks", startTicks)
    audioIndex?.let { put("AudioStreamIndex", it) }
    subtitleIndex?.let { put("SubtitleStreamIndex", it) }
    put("IsPlayback", true)
    put("AutoOpenLiveStream", true)
    put("EnableDirectPlay", convert == Convert.Needed && limit == null)
    put("EnableDirectStream", convert != Convert.All)
    put("EnableTranscoding", true)
    put("AllowVideoStreamCopy", convert != Convert.All)
    put("AllowAudioStreamCopy", convert != Convert.All)
    put("MaxStreamingBitrate", limit?.bitrate ?: caps.maxBitrate)
    putJsonObject("DeviceProfile") { deviceProfile(caps, limit).forEach { (k, v) -> put(k, v) } }
}

/**
 * Per-show audio and subtitle choices, reused for the show's other episodes (STANDARDS §8): the
 * language first, then what tells its tracks apart. The same rules as electron/tracks.ts.
 */
@Serializable
data class TrackMemory(
    val audioLanguage: String? = null,
    val subtitleLanguage: String? = null,
    val subtitlesOff: Boolean = false,
    val audioTitle: String? = null,
    val subtitleTitle: String? = null,
    val subtitleCodec: String? = null,
    val subtitleForced: Boolean = false,
) {
    /** With the audio track at [index] as the show's choice. */
    fun withAudio(streams: List<MediaStream>, index: Int?): TrackMemory {
        val s = streams.firstOrNull { it.type == "Audio" && it.index == index } ?: return this
        return copy(audioLanguage = langKey(s.language), audioTitle = s.title)
    }

    /** With the subtitle track at [index] as the show's choice; -1 is off. */
    fun withSubtitle(streams: List<MediaStream>, index: Int): TrackMemory {
        if (index < 0) return copy(subtitlesOff = true)
        val s = streams.firstOrNull { it.type == "Subtitle" && it.index == index } ?: return this
        return copy(subtitlesOff = false, subtitleLanguage = langKey(s.language), subtitleTitle = s.title, subtitleCodec = s.codec, subtitleForced = s.isForced == true)
    }
}

fun pickAudio(streams: List<MediaStream>, memory: TrackMemory?): Int? {
    val lang = langKey(memory?.audioLanguage ?: return null)
    val same = streams.filter { it.type == "Audio" && langKey(it.language) == lang }
    return (same.firstOrNull { memory.audioTitle != null && it.title == memory.audioTitle } ?: same.firstOrNull())?.index
}

/** Tracks where someone talks over the film: its makers, or a voice that describes the picture. */
private val TALKED_OVER = Regex("comment|descri|narrat", RegexOption.IGNORE_CASE)

/**
 * The track to hear when the one at [index] isn't one this phone [plays]: the same sound in another
 * form, so in the same language, and with the most channels. Null when the file has none.
 */
fun standIn(tracks: List<MediaStream>, index: Int?, plays: (MediaStream) -> Boolean): Int? {
    val wanted = tracks.firstOrNull { it.index == index } ?: return null
    return tracks
        .filter { it !== wanted && langKey(it.language) == langKey(wanted.language) && !TALKED_OVER.containsMatchIn(it.title.orEmpty()) && plays(it) }
        .maxByOrNull { it.channels ?: 0 }?.index
}

/** -1 = subtitles off. null = no remembered choice. */
fun pickSubtitle(streams: List<MediaStream>, memory: TrackMemory?): Int? {
    if (memory == null) return null
    if (memory.subtitlesOff) return -1
    val lang = langKey(memory.subtitleLanguage ?: return null)
    val same = streams.filter { it.type == "Subtitle" && langKey(it.language) == lang && (it.isForced == true) == memory.subtitleForced }
    return (
        same.firstOrNull { memory.subtitleTitle != null && it.title == memory.subtitleTitle }
            ?: same.firstOrNull { memory.subtitleCodec != null && it.codec == memory.subtitleCodec }
            ?: same.firstOrNull()
        )?.index
}

/** A comparable language code: files carry two- and three-letter ones, and two spellings of the longer kind. Empty when unknown. */
fun langKey(code: String?): String {
    val c = code.orEmpty().trim().lowercase().split('-', '_')[0]
    return if (c == "und") "" else SAME_LANGUAGE[c] ?: c
}

private val SAME_LANGUAGE = mapOf(
    "en" to "eng", "ja" to "jpn", "zh" to "chi", "zho" to "chi", "fr" to "fre", "fra" to "fre", "de" to "ger", "deu" to "ger", "es" to "spa", "it" to "ita",
    "ko" to "kor", "pt" to "por", "ru" to "rus", "nl" to "dut", "nld" to "dut", "cs" to "cze", "ces" to "cze", "el" to "gre", "ell" to "gre", "ms" to "may",
    "msa" to "may", "ar" to "ara", "hi" to "hin", "sv" to "swe", "no" to "nor", "nb" to "nor", "nob" to "nor", "da" to "dan", "fi" to "fin", "pl" to "pol",
    "tr" to "tur", "th" to "tha", "vi" to "vie", "id" to "ind", "he" to "heb", "hu" to "hun", "uk" to "ukr", "ro" to "rum", "ron" to "rum", "fa" to "per",
    "fas" to "per", "sk" to "slo", "slk" to "slo", "is" to "ice", "isl" to "ice", "tl" to "tgl", "fil" to "tgl",
)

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

/** Scrubbing thumbnails, in the resolution closest to 320 px wide. [sourceId] is the version they were made from. */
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
    // Another version's pictures show the same moments, but they have to be asked for under its id.
    val (source, byWidth) = item.trickplay.entries.firstOrNull { it.key == sourceId } ?: item.trickplay.entries.firstOrNull() ?: return null
    val best = byWidth.values.filter { it.thumbnailCount > 0 && it.tileWidth > 0 && it.tileHeight > 0 }.minByOrNull { kotlin.math.abs(it.width - 320) } ?: return null
    return Thumbs(source, best)
}

/**
 * Whether the app may make the timeline's pictures out of the video's own file (§8). Not from another server's, and not of
 * Dolby Vision's own colours: without its data they'd be wrong.
 */
fun MediaSource.givesStills(): Boolean = isRemote != true && videoStream.let { it != null && it.videoRangeType != "DOVI" }

/** Title and the line under it in the player, e.g. "Show name" / "S1 · E2 · Pilot". */
fun playerTitles(item: Item): Pair<String, String> =
    if (item.type == "Episode") (item.seriesName ?: item.name) to listOf(episodeLabel(item), item.name).filter { it.isNotEmpty() }.joinToString(" · ")
    else item.name to (item.productionYear?.toString() ?: "")
