package io.github.godyeh.marquee.core

import kotlin.math.roundToInt

// How much of the connection a video may take (docs/STANDARDS.md §8 "Quality"): its file as it is, or a smaller one
// that the server makes from it while it plays. The same rules, words and numbers as the other players
// (electron/quality.ts).

sealed interface Quality {
    /** The file as it is, and less once the connection doesn't keep up with it. */
    data object Auto : Quality

    data object Original : Quality

    /** At most so many bits a second. */
    data class Most(val bitrate: Long) : Quality

    /** As it's kept in the settings. */
    val saved: String
        get() = when (this) {
            Auto -> "auto"
            Original -> "original"
            is Most -> bitrate.toString()
        }

    companion object {
        /** Everything there is to choose from, for Settings. */
        val all: List<Quality> get() = listOf(Auto, Original) + LIMITS.map { Most(it.bitrate) }

        /** What was saved. A limit from another version counts as the next smaller one here. */
        fun from(saved: String?): Quality = when (saved) {
            "original" -> Original
            else -> saved?.toLongOrNull()?.let { Most(limitFor(it).bitrate) } ?: Auto
        }
    }
}

/** What the server keeps to when it makes a smaller one: bits a second, and the size that a picture of any shape fits in. */
data class Limit(val bitrate: Long, val width: Int, val height: Int)

/** From the best down. Jellyfin goes by the bitrate for the size as well, so each of these has enough for its own. */
val LIMITS: List<Limit> = listOf(
    Limit(40_000_000, 3840, 2160),
    Limit(20_000_000, 1920, 1080),
    Limit(10_000_000, 1920, 1080),
    Limit(4_000_000, 1280, 720),
    Limit(1_500_000, 854, 480),
    Limit(700_000, 640, 360),
)

private fun limitFor(bitrate: Long) = LIMITS.firstOrNull { it.bitrate <= bitrate } ?: LIMITS.last()

/** The limit that's chosen. */
val Quality.limit: Limit? get() = (this as? Quality.Most)?.let { limitFor(it.bitrate) }

/** "1080p" */
val Limit.name: String get() = if (height >= 2160) "4K" else "${height}p"

/** "52 Mbps", "1.5 Mbps" */
fun rateName(bits: Double): String {
    val tenths = (bits / 1e5).roundToInt()
    return if (bits >= 9_950_000) "${(bits / 1e6).roundToInt()} Mbps" else if (tenths % 10 == 0) "${tenths / 10} Mbps" else "${tenths / 10}.${tenths % 10} Mbps"
}

val Limit.rate: String get() = rateName(bitrate.toDouble())

/** "1080p · 10 Mbps", for a list where there's no room beside it. */
val Quality.name: String
    get() = when (this) {
        Quality.Auto -> "Auto"
        Quality.Original -> "Original"
        is Quality.Most -> limitFor(bitrate).let { "${it.name} · ${it.rate}" }
    }

/** What the player says when a server can't make a smaller one, when Auto comes down, and in the statistics. */
const val NOT_CONVERTED = "Your server can’t convert this video, so it plays as it is"
fun comingDown(to: Limit) = "Switching to ${to.name} for your connection"
fun convertedTo(limit: Limit) = "Converted by the server to ${limit.name}, at most ${limit.rate}"

/** Bits a second of a file as it is: what the server says, or else its size over its length. Null when neither is known. */
fun bitrateOf(source: MediaSource): Double? {
    source.bitrate?.takeIf { it > 0 }?.let { return it.toDouble() }
    val size = source.size?.takeIf { it > 0 } ?: return null
    val ticks = source.runTimeTicks?.takeIf { it > 0 } ?: return null
    return size * 8.0 / (ticks.toDouble() / TICKS_PER_SECOND)
}

/** The smaller ones there are for a file: less than it takes as it is, and no larger than its picture. */
fun limitsFor(source: MediaSource): List<Limit> {
    val width = source.videoStream?.width ?: 0
    val height = source.videoStream?.height ?: 0
    val bits = bitrateOf(source) ?: Double.POSITIVE_INFINITY
    // The smallest size that its picture fits in, whatever its shape.
    val own = LIMITS.lastOrNull { width <= it.width && height <= it.height } ?: LIMITS.first()
    val most = if (width > 0 && height > 0) own.width else Int.MAX_VALUE
    return LIMITS.filter { it.width <= most && it.bitrate < bits }
}

/** "4K HEVC · 52 Mbps": the file as it is. */
fun fileName(source: MediaSource): String {
    val v = source.videoStream
    val picture = listOf(sizeName(v?.width), codecName(v?.codec)).filter { it.isNotEmpty() }.joinToString(" ")
    return listOf(picture, bitrateOf(source)?.let(::rateName).orEmpty()).filter { it.isNotEmpty() }.joinToString(" · ")
}

// ---- Auto

/** Not all of what a connection carries: it has worse moments, and so has a film. */
private const val SHARE = 0.85

/** What Auto comes down to from [bits] a second, over a connection that carries [speed]: the best that fits, and less than now in any case. */
fun lower(limits: List<Limit>, bits: Double, speed: Double): Limit? {
    val less = limits.filter { it.bitrate < bits }
    return less.firstOrNull { it.bitrate <= speed * SHARE } ?: less.lastOrNull()
}

/** What Auto starts with, over a connection whose [speed] is known from the video before: null for the file as it is. */
fun startsWith(source: MediaSource, speed: Double?): Limit? {
    val bits = bitrateOf(source) ?: return null
    return if (speed != null && speed > 0 && bits > speed * SHARE) lower(limitsFor(source), bits, speed) else null
}

/** A connection that has brought less than the video takes, for so many seconds, won't keep up: the first wait is enough to say so. */
private const val SURE = 4

/** One that brings enough and still leaves the video waiting, so many seconds of a minute: the server is too slow with it. */
private const val DRY_MOST = 6
private const val DRY_WITHIN = 60

/** After a jump there's always a wait: it doesn't count until the video has gone on, or this many seconds later. */
private const val SETTLING = 10

/**
 * Whether a connection keeps up with the video, asked once a second while it plays. When it doesn't, the answer is
 * how many bits a second it carries, for [lower].
 */
class KeepingUp {
    private var second = 0
    private var settling = SETTLING

    /** What came in each of the last seconds, in bits. */
    private val came = ArrayDeque<Double>()

    /** The seconds it stood still in. */
    private val dry = ArrayDeque<Int>()

    /** It was opened, or moved to another place: everything starts again. */
    fun jumped() {
        settling = second + SETTLING
        came.clear()
        dry.clear()
    }

    /** [waiting]: it stood still for the last second. [bits]: what came in it. [takes]: what a second of the video takes. */
    fun tick(waiting: Boolean, bits: Double, takes: Double): Double? {
        val now = ++second
        // It counts from the first of it on: until then the server was only getting ready.
        if (bits > 0 || came.isNotEmpty()) came.addLast(bits)
        if (came.size > 8) came.removeFirst()
        if (!waiting) settling = 0
        if (!waiting || now <= settling) return null
        // Nothing at all isn't slow: the connection is gone, and what comes after that is a start of its own.
        if (bits == 0.0 && (came.getOrNull(came.size - 2) ?: 0.0) == 0.0) {
            jumped()
            return null
        }
        while (dry.isNotEmpty() && now - dry.first() >= DRY_WITHIN) dry.removeFirst()
        dry.addLast(now)
        val speed = came.sum() / came.size
        val slow = came.size >= SURE && speed < takes * 0.95
        if (speed == 0.0 || !slow && dry.size < DRY_MOST) return null
        jumped()
        return speed
    }
}

// ---- For the player

/** A connection that didn't keep up counts as that slow for so long, for the videos after this one too. Then it's tried anew. */
private const val PACE_MS = 30 * 60_000L

/** What the player's sheet shows. [now]: what the server keeps to; null while the file plays as it is. [file]: "4K HEVC · 52 Mbps". */
data class QualityState(val chosen: Quality, val now: Limit?, val limits: List<Limit>, val file: String) {
    /** In one line: "Auto · 720p" while Auto has come down, "Original", "1080p · 10 Mbps". */
    val line: String get() = listOfNotNull(chosen.name, now?.name.takeIf { chosen == Quality.Auto }).joinToString(" · ")
}

/**
 * What the player saw of a video since it last looked, about a second ago: [passed] seconds since then, [played] seconds
 * of the video at the [rate] it's meant to play, how many more seconds are loaded, whether it had to wait for more of it
 * in that time (as Media3 says), and the [bits] a second that came in.
 */
data class Look(val passed: Double, val played: Double, val rate: Float, val ahead: Double, val waited: Boolean, val bits: Double)

/** After so many seconds without a look (it was paused with the screen off, say) nobody knows what happened in between. */
private const val BLIND = 3

/** Two looks closer together than this come from a player that was busy: the second one isn't another second. */
private const val BUSY = 0.5

/**
 * With enough loaded for so many seconds, it's something else than the connection that it waits for: Media3 says so too
 * when the phone is slow with the picture. After a wait the player goes on with less than that.
 */
private const val LOADED = 3

/**
 * What the app keeps about quality: what's chosen, and how its connections do. A connection's key says which server it
 * goes to and by what kind of network. [standing]: the choice in Settings. [clock]: milliseconds.
 */
class QualityKeeper(private val clock: () -> Long, private val standing: () -> Quality) {
    /** Picked in the player. It stays for the episodes that follow, until the player is closed. */
    var picked: Quality? = null
    private var keeping = KeepingUp()

    private data class Pace(val connection: String, val speed: Double, val at: Long)

    /** How fast a connection was when it didn't keep up. */
    private var pace: Pace? = null

    val chosen: Quality get() = picked ?: standing()

    /** What the server has to keep to for a video, by what's chosen: null when its file takes no more than that. */
    fun limitFor(connection: String, source: MediaSource): Limit? {
        val known = pace?.takeIf { it.connection == connection && clock() - it.at < PACE_MS }
        val limit = if (chosen == Quality.Auto) startsWith(source, known?.speed) else chosen.limit
        return limit?.takeIf { (bitrateOf(source) ?: Double.POSITIVE_INFINITY) > it.bitrate }
    }

    /** Whether a converted video that has to be loaded from another place anyway can be had better than [now]: that limit, or null for its file. */
    fun better(connection: String, source: MediaSource, now: Limit): Better? {
        val limit = limitFor(connection, source)
        return if (limit == null || limit.bitrate > now.bitrate) Better(limit) else null
    }

    data class Better(val limit: Limit?)

    /** For the sheet. [limit]: what the server keeps to now. Null when there's nothing smaller to choose. */
    fun state(source: MediaSource, limit: Limit?): QualityState? {
        val limits = limitsFor(source).ifEmpty { return null }
        val q = chosen
        // A choice this file takes less than, or that can't be had, comes to the same as its file.
        return QualityState(if (q is Quality.Most && limit == null) Quality.Original else q, limit, limits, fileName(source))
    }

    /** Another stream is open. */
    fun opened() {
        keeping = KeepingUp()
    }

    /** It's in another place now: what it waits for there says nothing about the connection yet. */
    fun moved() = keeping.jumped()

    /** How fast a converted video comes, once the connection is known to be slow. */
    fun brings(speed: Double) {
        pace = pace?.copy(speed = speed, at = clock())
    }

    /**
     * Another second of a video that plays (see [KeepingUp]). The answer is what it has to come down to, when that's
     * left to Marquee and the connection doesn't keep up.
     */
    fun second(connection: String, source: MediaSource, limit: Limit?, look: Look): Limit? {
        val takes = limit?.bitrate?.toDouble() ?: bitrateOf(source) ?: return null
        if (chosen != Quality.Auto || look.passed > BLIND || look.passed < BUSY) return null
        val waiting = look.waited && look.played < look.passed * look.rate / 2 && look.ahead < LOADED * look.rate
        val speed = keeping.tick(waiting, look.bits, takes * look.rate) ?: return null
        val to = lower(limitsFor(source), takes, speed) ?: return null
        pace = Pace(connection, speed, clock())
        return to
    }
}
