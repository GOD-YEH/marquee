package io.github.godyeh.marquee.core

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.roundToLong

// Wording follows STANDARDS §10, and matches src/api/jellyfin.ts on desktop.

/** Marquee speaks English on every phone, so its numbers do too: "2.8", "1,500". */
fun english(pattern: String, vararg args: Any?): String = String.format(Locale.US, pattern, *args)

fun formatRuntime(ticks: Long?): String {
    if (ticks == null || ticks <= 0) return ""
    // At least a minute, so under half a minute to go isn't "0m left".
    val mins = max(1, (ticks.toDouble() / TICKS_PER_SECOND / 60).roundToInt())
    val h = mins / 60
    val m = mins % 60
    return if (h > 0) "${h}h ${m}m" else "${m}m"
}

/**
 * Where a title carries on, in ticks: where it was left ([at]), or 0 (its start) when that's in its
 * first half minute, or so near its end ([length]) that there's nothing left to see.
 */
fun carryOn(at: Long, length: Long?): Long {
    val end = length?.takeIf { it > 0 } ?: Long.MAX_VALUE
    return if (at > 30 * TICKS_PER_SECOND && at < end - 10 * TICKS_PER_SECOND) at else 0
}

/** After a break this long a title goes on so much before where it was left. The server only keeps when it was last started, so it's longer than a film. */
private const val BREAK_MS = 3 * 3_600_000L
private const val BEFORE_S = 10

/** Where playing it begins, in ticks: where it carries on or, after a long break, a little before that, so one is back in the scene. (electron/playerInfo.ts; tests/examples/resuming.json) */
fun goesOnFrom(it: Item, now: Long = System.currentTimeMillis()): Long {
    val at = carryOn(it.resumeTicks, it.runTimeTicks)
    val last = isoMillis(it.userData?.lastPlayedDate)
    return if (at > 0 && last != null && now - last > BREAK_MS) at - BEFORE_S * TICKS_PER_SECOND else at
}

/** Playing it carries on where it was left, so its button says Resume. */
val Item.inProgress: Boolean get() = carryOn(resumeTicks, runTimeTicks) > 0

/** How far along a title is, 0 to 100: 0 when playing it starts at its start. */
fun progressPct(it: Item): Double {
    val length = it.runTimeTicks?.takeIf { n -> n > 0 } ?: return 0.0
    return carryOn(it.resumeTicks, length) * 100.0 / length
}

/** "1h 20m left", or nothing when playing it starts at its start. */
fun remaining(it: Item): String {
    val length = it.runTimeTicks?.takeIf { n -> n > 0 } ?: return ""
    val at = carryOn(it.resumeTicks, length)
    return if (at > 0) "${formatRuntime(length - at)} left" else ""
}

fun episodeLabel(it: Item): String {
    if (it.type != "Episode") return ""
    val s = it.parentIndexNumber?.let { n -> "S$n" }.orEmpty()
    val e = it.indexNumber?.let { n -> "E$n" }.orEmpty()
    return if (s.isNotEmpty() && e.isNotEmpty()) "$s · $e" else s + e
}

/** "1 item", "24 items" (with thousands separators). */
fun countLabel(n: Int, one: String, many: String = "${one}s"): String =
    if (n == 1) "1 $one" else english("%,d %s", n, many)

/** "1 Season", "3 Seasons". */
fun seasonsLabel(n: Int): String = if (n == 1) "1 Season" else "$n Seasons"

private const val DAY_SECONDS = 86_400.0
private val DATE = DateTimeFormatter.ofPattern("MMM d, uuuu", Locale.US)

/** The day a date stands for: servers keep it as midnight where they are, turned into UTC, so it's the nearest UTC midnight. */
private fun dayOf(iso: String?): LocalDate? {
    if (iso.isNullOrBlank()) return null
    val at = runCatching { Instant.parse(iso) }.recoverCatching { LocalDateTime.parse(iso).toInstant(ZoneOffset.UTC) }.getOrNull() ?: return null
    return LocalDate.ofEpochDay((at.epochSecond / DAY_SECONDS).roundToLong())
}

/** A release date or birthday: "Jan 7, 2022". */
fun formatDate(iso: String?): String = dayOf(iso)?.format(DATE).orEmpty()

fun yearOf(iso: String?): Int? = dayOf(iso)?.year

/** "2022", or "2019–2023" for a show that has ended. */
fun yearLabel(it: Item): String {
    val y = it.productionYear ?: return ""
    val end = if (it.type == "Series") yearOf(it.endDate) else null
    return if (end != null && end != y) "$y–$end" else "$y"
}

/** Where a title goes in the alphabet: its first letter without accents, "#" for a digit, else "". */
fun letterOf(name: String): String {
    val c = java.text.Normalizer.normalize(name.trim(), java.text.Normalizer.Form.NFD).firstOrNull() ?: return ""
    return when {
        c.isDigit() -> "#"
        c.uppercaseChar() in 'A'..'Z' -> c.uppercase()
        else -> ""
    }
}

/** What an error answer from the server means, in words people can act on (same as electron/http.ts). */
fun httpMessage(status: Int): String = when {
    status == 401 -> "You were signed out by the server."
    status == 403 -> "The server doesn’t allow your account to do that."
    status == 404 -> "The server couldn’t find that. It may have been removed."
    status >= 500 -> "The server ran into a problem (error $status)."
    else -> "The server turned that down (error $status)."
}

/** 83 -> "1:23", 3725 -> "1:02:05". */
fun formatClock(totalSeconds: Long): String {
    val s = max(0, totalSeconds)
    val h = s / 3600
    val m = (s % 3600) / 60
    val sec = s % 60
    return if (h > 0) english("%d:%02d:%02d", h, m, sec) else english("%d:%02d", m, sec)
}

/** The show an episode or season belongs to, when the server says. */
private fun showName(it: Item): String? =
    it.seriesName?.takeIf { s -> s.isNotEmpty() && (it.type == "Episode" || it.type == "Season") }

/**
 * A card's title. Episodes and seasons lead with the show's name, so a card never reads only
 * "Season 2" or an episode's name. Same rule as desktop and web.
 */
fun cardTitle(it: Item): String = showName(it) ?: it.name

/**
 * The line under a card title: "S1 · E3 · Fog Bank" or "Season 2 · 2024" under a show's name, the year
 * under anything else, or on a wide card (Continue Watching) how much is left.
 */
fun cardMeta(it: Item, landscape: Boolean = false): String {
    val show = showName(it)
    val year = it.productionYear?.toString().orEmpty()
    return when {
        it.type == "Episode" -> listOf(episodeLabel(it), if (show != null) it.name else "").filter { s -> s.isNotEmpty() }.joinToString(" · ")
        show != null -> listOf(it.name, year).filter { s -> s.isNotEmpty() }.joinToString(" · ")
        it.type == "Person" -> ""
        else -> (if (landscape) remaining(it) else "").ifEmpty { year }
    }
}

/** An item's full name for menus and read-aloud labels: "Show · Season 2" for seasons and episodes. */
fun itemLabel(it: Item): String = showName(it)?.let { s -> "$s · ${it.name}" } ?: it.name

/** Someone in a title: who, and every part they had. */
data class CastMember(val person: Person, val part: String)

/** Everyone named once, with every part they had: "Ada Holt", "Director · Mara". */
fun castOf(people: List<Person>): List<CastMember> {
    val parts = LinkedHashMap<String, Pair<Person, LinkedHashSet<String>>>()
    for (p in people) {
        if (p.id.isEmpty() || p.type != "Actor" && p.type != "GuestStar" && p.type != "Director") continue
        val part = if (p.type == "Director") "Director" else p.role.orEmpty()
        parts.getOrPut(p.id) { p to LinkedHashSet() }.second += part
    }
    return parts.values.take(30).map { (p, all) -> CastMember(p, all.filter { it.isNotEmpty() }.joinToString(" · ")) }
}

/** "AC" for Ava Chen, for a photo that isn't there. */
fun initials(name: String): String = name.split(' ').filter { it.isNotEmpty() }.joinToString("") { it.take(1) }.take(2)

/** The kind of HDR in a file's picture, or nothing for a plain one: "HDR10", "Dolby Vision (HDR10)". */
fun rangeName(v: MediaStream?): String {
    val type = v?.videoRangeType.orEmpty().uppercase()
    val other = listOf("HDR10PLUS" to "HDR10+", "HDR10" to "HDR10", "HLG" to "HLG").firstOrNull { it.first in type }?.second
    return when {
        type.startsWith("DOVI") && type != "DOVIINVALID" -> if (other != null) "Dolby Vision ($other)" else "Dolby Vision"
        other != null -> other
        else -> if (v?.videoRange.equals("HDR", true)) "HDR" else ""
    }
}

/**
 * The picture, for the statistics: its [size] now and what the file has, or, when the server [made] another out of it,
 * what it was made from. Same words as desktop.
 */
fun pictureLine(size: String?, v: MediaStream?, made: Boolean): String {
    val codec = codecName(v?.codec)
    val fps = (v?.realFrameRate ?: v?.averageFrameRate)?.takeIf { it > 0 }?.let { String.format(Locale.ROOT, "%.3f", it).trimEnd('0').trimEnd('.') + " fps" }
    val source = listOf(codec, v?.width?.let { "$it×${v.height}" }, rangeName(v)).filter { !it.isNullOrEmpty() }.joinToString(" ")
    val parts = if (made) listOf(size, fps, "source $source".takeIf { v != null }) else listOf(size, codec, fps, rangeName(v))
    return parts.filter { !it.isNullOrEmpty() }.joinToString(" · ").ifEmpty { "None" }
}

/** Quality badges (4K, HDR, Dolby Vision, Atmos, 5.1 …) for a media source. Same rules as desktop. */
fun mediaBadges(src: MediaSource?): List<String> {
    if (src == null || src.mediaStreams.isEmpty()) return emptyList()
    val out = mutableListOf<String>()
    val v = src.videoStream
    sizeName(v?.width).ifEmpty { null }?.let { out += it }
    val range = (v?.videoRangeType ?: v?.videoRange ?: "").uppercase()
    when {
        range.contains("DOVI") -> out += "Dolby Vision"
        range.contains("HDR10PLUS") -> out += "HDR10+"
        range.contains("HDR") || range.contains("HLG") || range.contains("PQ") -> out += "HDR"
    }
    v?.codec?.let { out += codecName(it) }
    val a = src.mediaStreams.firstOrNull { it.type == "Audio" && (it.isDefault ?: true) } ?: src.audioStreams.firstOrNull()
    if (a != null) {
        val t = "${a.displayTitle.orEmpty()} ${a.profile.orEmpty()}".lowercase()
        if (t.contains("atmos")) out += "Atmos"
        else a.codec?.let { out += codecName(it, a.profile) }
        channelsName(a.channels).ifEmpty { null }?.let { out += it }
    }
    if (src.subtitleStreams.isNotEmpty()) out += "CC"
    return out.distinct()
}
