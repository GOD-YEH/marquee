package io.github.godyeh.marquee.core

import kotlin.math.max
import kotlin.math.roundToInt

// Wording follows STANDARDS §10, and matches src/api/jellyfin.ts on desktop.

fun formatRuntime(ticks: Long?): String {
    if (ticks == null || ticks <= 0) return ""
    // At least a minute, so under half a minute to go isn't "0m left".
    val mins = max(1, (ticks.toDouble() / TICKS_PER_SECOND / 60).roundToInt())
    val h = mins / 60
    val m = mins % 60
    return if (h > 0) "${h}h ${m}m" else "${m}m"
}

fun remaining(it: Item): String {
    val pos = it.resumeTicks
    val run = it.runTimeTicks ?: return ""
    if (pos <= 0) return ""
    return "${formatRuntime(max(0, run - pos))} left"
}

fun episodeLabel(it: Item): String {
    if (it.type != "Episode") return ""
    val s = it.parentIndexNumber?.let { n -> "S$n" }.orEmpty()
    val e = it.indexNumber?.let { n -> "E$n" }.orEmpty()
    return if (s.isNotEmpty() && e.isNotEmpty()) "$s · $e" else s + e
}

/** 0..100 */
fun progressPct(it: Item): Double {
    val ud = it.userData ?: return 0.0
    ud.playedPercentage?.let { p -> if (p > 0) return p }
    val pos = ud.playbackPositionTicks ?: 0
    val run = it.runTimeTicks ?: 0
    return if (pos > 0 && run > 0) pos.toDouble() / run * 100 else 0.0
}

/** "1 item", "24 items" (with thousands separators). */
fun countLabel(n: Int, one: String, many: String = "${one}s"): String =
    if (n == 1) "1 $one" else "%,d %s".format(n, many)

/** "1 Season", "3 Seasons". */
fun seasonsLabel(n: Int): String = if (n == 1) "1 Season" else "$n Seasons"

fun yearLabel(it: Item): String {
    val y = it.productionYear ?: return ""
    val end = it.endDate?.take(4)?.toIntOrNull()
    return if (it.type == "Series" && end != null && end != y) "$y–$end" else "$y"
}

/** 83 -> "1:23", 3725 -> "1:02:05". */
fun formatClock(totalSeconds: Long): String {
    val s = max(0, totalSeconds)
    val h = s / 3600
    val m = (s % 3600) / 60
    val sec = s % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, sec) else "%d:%02d".format(m, sec)
}

/** The show an episode or season belongs to, when the server says. */
private fun showName(it: Item): String? =
    it.seriesName?.takeIf { s -> s.isNotEmpty() && (it.type == "Episode" || it.type == "Season") }

/**
 * A card's title. Episodes and seasons lead with the show's name, so a card never reads only
 * "Season 2" or an episode's name. Same rule as desktop and web.
 */
fun cardTitle(it: Item): String = showName(it) ?: it.name

/** The line under a card title: "S1 · E3 · Fog Bank" or "Season 2 · 2024" under a show's name. */
fun cardMeta(it: Item): String {
    val show = showName(it)
    val year = it.productionYear?.toString().orEmpty()
    return when {
        it.type == "Episode" -> listOf(episodeLabel(it), if (show != null) it.name else "").filter { s -> s.isNotEmpty() }.joinToString(" · ")
        show != null -> listOf(it.name, year).filter { s -> s.isNotEmpty() }.joinToString(" · ")
        it.type == "Series" && it.childCount != null && it.childCount > 0 -> seasonsLabel(it.childCount)
        it.type == "Person" -> ""
        else -> year
    }
}

/** An item's full name for menus and read-aloud labels: "Show · Season 2" for seasons and episodes. */
fun itemLabel(it: Item): String = showName(it)?.let { s -> "$s · ${it.name}" } ?: it.name

/** Quality badges (4K, HDR, Dolby Vision, Atmos, 5.1 …) for a media source. Same rules as desktop. */
fun mediaBadges(src: MediaSource?): List<String> {
    if (src == null || src.mediaStreams.isEmpty()) return emptyList()
    val out = mutableListOf<String>()
    val v = src.videoStream
    v?.width?.let { w ->
        out += when {
            w >= 3800 -> "4K"
            w >= 1900 -> "1080p"
            w >= 1260 -> "720p"
            else -> "SD"
        }
    }
    val range = (v?.videoRangeType ?: v?.videoRange ?: "").uppercase()
    when {
        range.contains("DOVI") -> out += "Dolby Vision"
        range.contains("HDR10PLUS") -> out += "HDR10+"
        range.contains("HDR") || range.contains("HLG") || range.contains("PQ") -> out += "HDR"
    }
    v?.codec?.let { out += it.uppercase().replace("H264", "H.264") }
    val a = src.mediaStreams.firstOrNull { it.type == "Audio" && (it.isDefault ?: true) } ?: src.audioStreams.firstOrNull()
    if (a != null) {
        val t = "${a.displayTitle.orEmpty()} ${a.profile.orEmpty()}".lowercase()
        if (t.contains("atmos")) out += "Atmos"
        else a.codec?.let { out += it.uppercase().replace("EAC3", "DD+").replace("AC3", "DD").replace("TRUEHD", "TrueHD") }
        a.channels?.let { c -> out += if (c >= 8) "7.1" else if (c >= 6) "5.1" else if (c == 2) "Stereo" else "${c}ch" }
    }
    if (src.subtitleStreams.isNotEmpty()) out += "CC"
    return out.distinct()
}
