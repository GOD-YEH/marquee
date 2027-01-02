package io.github.godyeh.marquee.core

import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable

// What the player says about a video and its chapters, how it draws subtitles, and the queue its
// reports go through. The same rules as the desktop and web players (src/overlay and
// electron/playerInfo.ts).

/** A length in words: "30 s", "1 min", "1 min 10 s". */
fun span(seconds: Int): String {
    val m = seconds / 60
    val s = seconds % 60
    return listOfNotNull(if (m > 0) "$m min" else null, if (s > 0 || m == 0) "$s s" else null).joinToString(" ")
}

// ---- Chapters

/** When each chapter starts, in seconds. */
fun chapterStarts(chapters: List<Chapter>): List<Double> = chapters.map { it.startPositionTicks.toDouble() / TICKS_PER_SECOND }

/** The name of the chapter that's on at [seconds]; empty when it has none. */
fun chapterAt(chapters: List<Chapter>, seconds: Double): String =
    chapters.lastOrNull { it.startPositionTicks <= seconds * TICKS_PER_SECOND }?.name?.trim().orEmpty()

/** Where Next chapter goes from [seconds]; null in the last one. */
fun nextChapter(starts: List<Double>, seconds: Double): Double? = starts.firstOrNull { it > seconds + 1 }

/** Where Previous chapter goes: the start of this one, or of the one before when this one has only just begun. */
fun previousChapter(starts: List<Double>, seconds: Double): Double = starts.lastOrNull { it < seconds - 3 } ?: 0.0

// ---- The next episode

/** The next episode is made ready with so many seconds left of this one, or as soon as it's offered. */
private const val NEXT_S = 60

/** That doesn't keep, so it's done again after a while. */
const val NEXT_AGAIN_MS = 30_000L

/**
 * Whether it's time for that. The one that plays comes first: it has to be here to its end, or a little ahead. All in
 * seconds; [offered]: Up Next shows.
 */
fun nearNext(at: Double, duration: Double, loaded: Double, offered: Boolean): Boolean =
    duration > 0 && (offered || duration - at < NEXT_S) && loaded >= minOf(duration - 1, at + 10)

// ---- Subtitles

/**
 * How the player draws text subtitles, from its sheet's Subtitles tab. [outline] and [shadow] are in
 * lines of a 720-line picture, like the desktop's; [position] is how far down the picture, in percent.
 * The defaults are the desktop's too (electron/types.ts, PLAYER_DEFAULTS). [size] and [position] are for
 * one file's own subtitles and picture, so they're kept with the movie or the show ([TrackMemory]); the
 * rest is somebody's taste, and goes for everything.
 */
@Serializable
data class SubtitleStyle(
    val size: Int = 100,
    val bold: Boolean = false,
    val italic: Boolean = false,
    val color: SubtitleColor = SubtitleColor.White,
    val background: SubtitleBackground = SubtitleBackground.None,
    val outline: Float = 2.5f,
    val shadow: Float = 1f,
    val position: Int = 100,
    /** Also for subtitles with a look of their own (ASS), which keep it otherwise. */
    val styledToo: Boolean = false,
) {
    /** In a title that this is known of. */
    fun inTitle(known: TrackMemory?): SubtitleStyle = SubtitleStyle().let { copy(size = known?.subtitleSize ?: it.size, position = known?.subtitlePosition ?: it.position) }

    /** What of it goes for everything. */
    val forAll: SubtitleStyle get() = inTitle(null)
}

@Serializable
enum class SubtitleColor(val label: String, val rgb: Int) {
    White("White", 0xFFFFFF),
    Yellow("Yellow", 0xFFE14D),
    LightBlue("Light blue", 0xA8E6FF),
    Gray("Gray", 0xBDBDBD),
}

/** [alpha] is how dark the black behind the text is. */
@Serializable
enum class SubtitleBackground(val alpha: Float) { None(0f), Box(0.85f), Shade(0.55f) }

enum class SubtitleSpot { Top, Middle, Bottom }

/**
 * Where a line of text goes: the file can send one to the top or the middle (a sign, or a speaker over
 * text in the picture); everything else is at the bottom. [line] is a share of the picture's height,
 * or with [inLines] counts lines of text, from the top when it isn't negative. Null when the file
 * doesn't say.
 */
fun subtitleSpot(line: Float?, inLines: Boolean, centered: Boolean): SubtitleSpot = when {
    line == null -> SubtitleSpot.Bottom
    inLines -> if (line >= 0 && line < 5) SubtitleSpot.Top else SubtitleSpot.Bottom
    centered && line in 0.4f..0.6f -> SubtitleSpot.Middle
    // Servers put "90 %" on everything they convert, so only the upper part of the picture counts.
    line < 0.4f -> SubtitleSpot.Top
    else -> SubtitleSpot.Bottom
}

// ---- How it plays

/** How the video reaches the phone, for the playback stats: as it is, or what the server changes on the way. [limit]: what it keeps to. */
fun howItPlays(source: MediaSource?, plan: StreamPlan?, local: Boolean, convert: Convert, burnedIn: Boolean, limit: Limit? = null): String {
    if (local) return "The downloaded file"
    if (plan == null || plan.method == PlayMethod.DirectPlay) return "Direct (the original file)"
    val burned = if (burnedIn) ", subtitles burned in" else ""
    if (limit != null) return convertedTo(limit) + burned
    return (if (onlySound(source, convert, burnedIn)) "Sound converted by the server, picture as it is" else "Converted by the server") + burned
}

/** Whether the server leaves the picture as it is. It says in the stream's address what this phone couldn't take. */
fun onlySound(source: MediaSource?, convert: Convert, burnedIn: Boolean): Boolean {
    val reasons = source?.transcodingUrl.orEmpty().substringAfter('?', "").split('&')
        .firstOrNull { it.startsWith("TranscodeReasons=", ignoreCase = true) }?.substringAfter('=').orEmpty()
        .replace("%2C", ",", ignoreCase = true).split(',').filter { it.isNotEmpty() }
    return convert != Convert.All && !burnedIn && reasons.isNotEmpty() && reasons.all { SOUND_REASON.containsMatchIn(it) }
}

private val SOUND_REASON = Regex("^(Audio|SecondaryAudio|Container)")

// ---- Reports

/**
 * Sends the player's reports to the server one after another, so "stopped" can't arrive after the
 * next video's "playing". Nothing waits for them to play, and a slow server doesn't pile them up: the
 * regular "still playing" ones are left out while others are on their way.
 */
class ReportQueue(private val scope: CoroutineScope) {
    // Lets them through in the order they came.
    private val turn = Mutex()
    private val waiting = AtomicInteger()

    /** Done once this one has been sent, or couldn't be. Null for a [regular] one that was left out. */
    fun add(regular: Boolean = false, send: suspend () -> Unit): Job? {
        if (regular && waiting.get() > 0) return null
        waiting.incrementAndGet()
        // Started here, not later: its place in the queue is the order of the calls.
        return scope.launch(start = CoroutineStart.UNDISPATCHED) {
            try {
                turn.withLock { withTimeoutOrNull(LIMIT_MS) { send() } }
            } finally {
                waiting.decrementAndGet()
            }
        }
    }

    private companion object {
        /** A server that doesn't answer holds up the ones behind it this long at most. */
        const val LIMIT_MS = 10_000L
    }
}
