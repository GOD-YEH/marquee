package io.github.godyeh.marquee.core

// "What did they say?" Skipping back a little shows what's said there, in the language it's said in, up to where one
// came from. Then it goes again. Nobody has to have chosen subtitles for that, and it chooses none: the sheet, what the
// server hears and what's kept for the show all stay as they were. The rules are the desktop's and the web's too
// (electron/said.ts), with the same examples (tests/examples/said.json).

/** Someone who goes back further than this wants to see it again, not to catch a line. */
private const val MOST_MS = 30_500L

/** The last line can be read to its end. */
private const val READ_MS = 2_000L

/**
 * Until where, in milliseconds, what's said shows after a skip [from] somewhere [to] somewhere else; null when it doesn't.
 * [until] is what that was before the skip: presses add up, and one ahead leaves it as long as it isn't reached.
 */
fun saidUntil(from: Long, to: Long, until: Long? = null): Long? {
    val end = (if (to < from) maxOf(from, until ?: 0) else until) ?: return null
    return end.takeIf { to < end && end - to <= MOST_MS }
}

/** Whether what's said can go again: the part is over, or the video has gone somewhere else. */
fun saidIsOver(at: Long, until: Long): Boolean = at > until + READ_MS || until - at > MOST_MS + 1_000

/** Subtitles with only what's in another language, on signs, or sung. Whoever has those on has none for the rest. */
private val PARTLY = Regex("\\b(forced|signs?|songs?)\\b", RegexOption.IGNORE_CASE)
private val MediaStream.partly get() = isForced == true || PARTLY.containsMatchIn(title.orEmpty())
private val EVERY_SOUND = Regex("\\b(sdh|cc)\\b", RegexOption.IGNORE_CASE)
private val PICTURES = setOf("pgs", "pgssub", "hdmv_pgs_subtitle", "dvdsub", "dvd_subtitle", "dvbsub", "dvb_subtitle", "vobsub", "xsub")

/** Subtitles that are text, and not pictures of it. */
val MediaStream.isWords: Boolean get() = isTextSubtitleStream != false && codec?.lowercase() !in PICTURES

/**
 * The subtitles that say what's heard in the sound at [audio]: in its language and with all of it, rather text than
 * pictures, rather the words alone than every sound as well. Null when there are none, and when subtitles are on anyway
 * ([subtitle]). [can]: whether they can be here at once.
 */
fun saidIn(streams: List<MediaStream>, audio: Int?, subtitle: Int?, can: (MediaStream) -> Boolean): Int? {
    val subtitles = streams.filter { it.type == "Subtitle" }
    if (subtitles.firstOrNull { it.index == subtitle }?.partly == false) return null
    val lang = langKey(streams.firstOrNull { it.type == "Audio" && (audio == null || it.index == audio) }?.language)
    if (lang.isEmpty()) return null
    fun less(s: MediaStream) = (if (s.isHearingImpaired == true || EVERY_SOUND.containsMatchIn(s.title.orEmpty())) 1 else 0) + (if (s.isWords) 0 else 2)
    return subtitles.filter { langKey(it.language) == lang && !it.partly && !it.title.orEmpty().contains("comment", ignoreCase = true) && can(it) }.minByOrNull(::less)?.index
}
