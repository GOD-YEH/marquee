package io.github.godyeh.marquee.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong

// Downloads in less room than their file takes (docs/STANDARDS.md §11, Downloads): the server makes a smaller copy, and
// that's what comes down. Which titles get one, what's asked for, and what's in it. The same rules, words and numbers as
// the desktop's (electron/smaller.ts), and both are held to the examples in tests/examples/smaller.json.

/**
 * How large downloads may be: their file as it is, or a picture of at most so many lines. Less than streaming takes for the
 * same picture, since this is about room. Jellyfin goes by the bitrate for the size of the picture as well (under 6 Mbps of
 * it there's no 1080p), so each has just enough for its own.
 */
enum class DownloadSize(val limit: Limit?) {
    Original(null),
    Full(Limit(6_700_000, 1920, 1080)),
    Small(Limit(4_400_000, 1280, 720));

    /** As it's kept in the settings. */
    val saved: Int get() = limit?.height ?: 0

    /** "1080p · up to 3 GB an hour" */
    val label: String get() = limit?.let { "${it.name} · up to ${(it.bitrate * 3600 / 8e9).roundToInt()} GB an hour" } ?: "Original"

    companion object {
        fun from(saved: Int): DownloadSize = entries.firstOrNull { it.saved == saved } ?: Original
    }
}

/** A smaller copy that the server makes of a title's file: what it has to keep to, its sound, and the subtitles drawn into its picture. */
@Serializable
data class SmallerCopy(
    @SerialName("bitrate") val bitrate: Long,
    @SerialName("width") val width: Int,
    @SerialName("height") val height: Int,
    @SerialName("audio") val audio: Int? = null,
    @SerialName("drawn") val drawn: Int? = null,
) {
    val limit: Limit get() = Limit(bitrate, width, height)

    /** "1080p" */
    val name: String get() = limit.name
}

/** A copy has to save at least this share of the file: making one takes the server long, and the picture is never better for it. */
private const val WORTH = 0.25

/** What the server has to keep to for a download of this file, or null when its file is small enough as it is. */
fun copyOf(source: MediaSource, size: DownloadSize): Limit? {
    val bits = bitrateOf(source) ?: return null
    return size.limit?.takeIf { it.bitrate <= bits * (1 - WORTH) }
}

/** How many bytes a download of this file comes to: for a copy, at most. */
fun bytesOf(source: MediaSource, size: DownloadSize): Long {
    val limit = copyOf(source, size)
    val seconds = (source.runTimeTicks ?: 0) / TICKS_PER_SECOND.toDouble()
    return if (limit != null && seconds > 0) (limit.bitrate / 8.0 * seconds).roundToLong() else source.size ?: 0
}

/** Text comes beside the video. Subtitles that are pictures aren't here, so the server draws the chosen ones into it. */
private val BESIDE = listOf("srt", "subrip", "ass", "ssa", "vtt", "webvtt")

/**
 * The question for the server (`POST /Items/{id}/PlaybackInfo`). Every part is made anew, so that all of them begin with a
 * whole picture and fit together.
 */
fun askForCopy(userId: String, sourceId: String, copy: SmallerCopy): JsonObject = buildJsonObject {
    put("UserId", userId)
    put("MediaSourceId", sourceId)
    copy.audio?.let { put("AudioStreamIndex", it) }
    put("SubtitleStreamIndex", copy.drawn ?: -1)
    put("StartTimeTicks", 0)
    put("IsPlayback", true)
    put("AutoOpenLiveStream", true)
    put("EnableDirectPlay", false)
    put("EnableDirectStream", false)
    put("EnableTranscoding", true)
    put("AllowVideoStreamCopy", false)
    put("AllowAudioStreamCopy", false)
    put("MaxStreamingBitrate", copy.bitrate)
    putJsonObject("DeviceProfile") {
        put("Name", "Marquee (downloads)")
        put("MaxStreamingBitrate", copy.bitrate)
        put("MaxStaticBitrate", copy.bitrate)
        putJsonArray("DirectPlayProfiles") {}
        putJsonArray("TranscodingProfiles") {
            addJsonObject {
                put("Container", "mp4"); put("Type", "Video"); put("Protocol", "hls"); put("Context", "Streaming")
                put("VideoCodec", "h264"); put("AudioCodec", "aac"); put("MaxAudioChannels", "6")
                put("MinSegments", 1); put("BreakOnNonKeyFrames", false)
            }
        }
        putJsonArray("CodecProfiles") {
            addJsonObject {
                put("Type", "Video")
                putJsonArray("Conditions") {
                    for ((property, most) in listOf("Width" to copy.width, "Height" to copy.height)) addJsonObject {
                        put("Condition", "LessThanEqual"); put("Property", property); put("Value", most.toString()); put("IsRequired", false)
                    }
                }
            }
        }
        putJsonArray("SubtitleProfiles") { for (f in BESIDE) addJsonObject { put("Format", f); put("Method", "External") } }
    }
}

/** The copy to ask for: with the sound that's chosen, and with subtitles that are pictures drawn into it, since they can't come beside it. */
fun copyWith(source: MediaSource, limit: Limit, audio: Int?, subtitle: Int?): SmallerCopy = SmallerCopy(
    limit.bitrate, limit.width, limit.height,
    audio = (source.audioStreams.firstOrNull { it.index == audio } ?: source.audioStreams.firstOrNull())?.index,
    drawn = source.subtitleStreams.firstOrNull { it.index == subtitle && !it.isWords }?.index,
)

/**
 * The file as the copy has it, for the player and for its page without the server: a smaller picture, one sound, and the
 * subtitles that are text, which are beside it. The streams keep the server's numbers.
 */
fun copied(source: MediaSource, copy: SmallerCopy): MediaSource {
    val v = source.videoStream
    val (width, height) = (v?.width ?: 0) to (v?.height ?: 0)
    val scale = if (width > 0 && height > 0) min(1.0, min(copy.width.toDouble() / width, copy.height.toDouble() / height)) else 0.0
    fun even(n: Int): Int? = if (scale > 0) (n * scale / 2).roundToInt() * 2 else null
    val picture = v?.let {
        MediaStream(
            index = it.index, type = "Video", codec = "h264", bitDepth = 8, videoRange = "SDR", videoRangeType = "SDR", isDefault = true,
            width = even(width), height = even(height), averageFrameRate = it.averageFrameRate, realFrameRate = it.realFrameRate,
        )
    }
    val sounds = source.audioStreams.filter { it.index == copy.audio }.map {
        MediaStream(index = it.index, type = "Audio", codec = "aac", language = it.language, title = it.title, channels = min(it.channels?.takeIf { n -> n > 0 } ?: 2, 6), isDefault = true)
    }
    val words = source.subtitleStreams.filter { it.isWords }.map { it.copy(isExternal = true) }
    return MediaSource(
        id = source.id,
        name = source.name,
        container = "mp4",
        bitrate = copy.bitrate,
        runTimeTicks = source.runTimeTicks,
        mediaStreams = listOfNotNull(picture) + sounds + words,
        defaultAudioStreamIndex = copy.audio,
        defaultSubtitleStreamIndex = source.defaultSubtitleStreamIndex?.takeIf { first -> words.any { it.index == first } } ?: -1,
    )
}

/** The tracks to play something with, and which of them were picked by hand. */
data class Chosen(val audio: Int? = null, val subtitle: Int? = null, val audioByHand: Boolean = false, val subtitleByHand: Boolean = false)

/**
 * What to play of a smaller copy, for a page or a list that knows the server's file: the copy has one sound, and may have
 * subtitles in its picture already. Null when tracks were picked by hand that aren't in it: those are the server's.
 */
fun inCopy(e: DownloadEntry, want: Chosen): Chosen? {
    val copy = e.copy ?: return want
    val beside = e.source?.subtitleStreams.orEmpty().any { it.index == want.subtitle }
    val words = want.subtitle?.takeIf { it >= 0 }
    val otherSound = want.audioByHand && want.audio != copy.audio
    val otherWords = want.subtitleByHand && (if (beside) null else words) != copy.drawn
    if (otherSound || otherWords) return null
    val none = copy.drawn != null || (want.subtitle != null && !beside)
    return want.copy(audio = copy.audio, subtitle = if (none) -1 else want.subtitle)
}
