package io.github.godyeh.marquee.core

import java.util.Locale

// What's in a file, named the way people know it: languages, codecs, channels and tracks. The same
// names as on desktop and the web (electron/names.ts).

/** Codes that say there's no one language. "Undetermined" says nothing at all, so the track goes by its name or number. */
private val NOT_LANGUAGES = mapOf("und" to "", "mis" to "", "qaa" to "Original", "mul" to "Several languages", "zxx" to "No words")

/** Three-letter codes with a two-letter one, in both spellings: "ger" and "deu" are "de". */
private val SHORT_CODES: Map<String, String> by lazy {
    Locale.getISOLanguages().filter { it.length == 2 }.associateBy { Locale.forLanguageTag(it).isO3Language } + mapOf(
        "alb" to "sq", "arm" to "hy", "baq" to "eu", "bur" to "my", "chi" to "zh", "cze" to "cs", "dut" to "nl", "fre" to "fr", "geo" to "ka", "ger" to "de",
        "gre" to "el", "ice" to "is", "mac" to "mk", "mao" to "mi", "may" to "ms", "per" to "fa", "rum" to "ro", "slo" to "sk", "tib" to "bo", "wel" to "cy",
    )
}

/** "Japanese" for "jpn" or "ja". A code nobody knows stays as it is, in capitals. */
fun languageName(code: String?): String {
    val c = code.orEmpty().trim().lowercase().replace('_', '-')
    if (c.isEmpty()) return ""
    NOT_LANGUAGES[c]?.let { return it }
    val main = c.substringBefore('-')
    val locale = Locale.forLanguageTag((SHORT_CODES[main] ?: main) + c.removePrefix(main))
    val name = locale.getDisplayLanguage(Locale.ENGLISH)
    if (name.isEmpty() || name.equals(locale.language, ignoreCase = true)) return c.uppercase()
    val where = listOf(locale.getDisplayScript(Locale.ENGLISH).removeSuffix(" Han"), locale.getDisplayCountry(Locale.ENGLISH)).filter { it.isNotEmpty() }
    return if (where.isEmpty()) name else "$name (${where.joinToString(", ")})"
}

private val CODECS = mapOf(
    "h264" to "H.264", "avc" to "H.264", "avc1" to "H.264", "h265" to "HEVC", "hvc1" to "HEVC", "hev1" to "HEVC", "vc1" to "VC-1", "wmv3" to "WMV",
    "prores" to "ProRes", "theora" to "Theora", "mpeg1video" to "MPEG-1", "mpeg2video" to "MPEG-2", "mpeg4" to "MPEG-4", "msmpeg4v3" to "MPEG-4",
    "ac3" to "DD", "eac3" to "DD+", "truehd" to "TrueHD", "opus" to "Opus", "vorbis" to "Vorbis", "wmav2" to "WMA", "wmapro" to "WMA", "wmalossless" to "WMA",
    "subrip" to "SRT", "webvtt" to "VTT", "hdmv_pgs_subtitle" to "PGS", "pgssub" to "PGS", "dvd_subtitle" to "VobSub", "dvdsub" to "VobSub",
    "dvb_subtitle" to "DVB", "dvbsub" to "DVB", "mov_text" to "Text", "tx3g" to "Text", "eia_608" to "CC", "cc_dec" to "CC",
)

/** "DD+", "TrueHD Atmos", "DTS-HD MA", "HEVC", "SRT": a codec, with what its profile adds to a soundtrack. */
fun codecName(codec: String?, profile: String? = null): String {
    val c = codec.orEmpty().trim().lowercase()
    val p = profile.orEmpty().lowercase()
    if (c.isEmpty()) return ""
    if (c.startsWith("pcm")) return "PCM"
    if (c == "dts" || c == "dca") return if ("dts:x" in p) "DTS:X" else if ("hd ma" in p) "DTS-HD MA" else if ("hd" in p) "DTS-HD" else "DTS"
    val name = CODECS[c] ?: c.uppercase()
    return if ("atmos" in p) "$name Atmos" else name
}

/** "4K", "1080p", "720p" or "SD", by how wide a picture is: a film in cinema format has fewer lines than its size is called. */
fun sizeName(width: Int?): String = when {
    width == null || width <= 0 -> ""
    width >= 3800 -> "4K"
    width >= 1900 -> "1080p"
    width >= 1260 -> "720p"
    else -> "SD"
}

/** "5.1" for six channels. */
fun channelsName(n: Int?): String = when {
    n == null || n < 1 -> ""
    n >= 8 -> "7.1"
    else -> listOf("Mono", "Stereo", "2.1", "4.0", "5.0", "5.1", "6.1")[n - 1]
}

/** A track in a list: its language or name, and beside it what tells it from the others. */
data class TrackName(val main: String, val extra: String) {
    /** In one piece: "English · DD+ 5.1". */
    val line: String get() = if (extra.isEmpty()) main else "$main · $extra"
}

/** [number] stands in for a track with no language and no name: "Track 2". */
fun trackName(t: MediaStream, number: Int): TrackName {
    val named = t.title?.trim().orEmpty()
    val main = languageName(t.language).ifEmpty { named.ifEmpty { "Track $number" } }
    val title = if (named != main && !SUBTITLE_FILE.matches(named)) named else ""
    // What the title says already isn't said again. "DD" isn't in "Add-on", so whole words only.
    fun said(word: String) = Regex("(^|[^a-z0-9])${Regex.escape(word)}($|[^a-z0-9])", RegexOption.IGNORE_CASE).containsMatchIn(title)
    val codec = codecName(t.codec, t.profile)
    val words = if (codec.endsWith(" Atmos")) listOf(codec.removeSuffix(" Atmos"), "Atmos") else listOf(codec)
    val tech = (words + channelsName(t.channels)).filter { it.isNotEmpty() && !said(it) }.joinToString(" ")
    val marks = listOf("SDH" to t.isHearingImpaired, "Forced" to t.isForced, "External" to t.isExternal)
    return TrackName(main, (listOf(title, tech) + marks.map { (word, on) -> if (on == true && !said(word)) word else "" }).filter { it.isNotEmpty() }.joinToString(" · "))
}

/** What the player says when a key changes the track: "English", with more when two would read the same. */
fun List<MediaStream>.nameAt(i: Int): String {
    val name = trackName(this[i], i + 1)
    return if (indices.count { trackName(this[it], it + 1).main == name.main } == 1) name.main else name.line
}

/** A subtitle file named after itself, which says nothing about the track. */
private val SUBTITLE_FILE = Regex("""^[\w\-. ]+\.(srt|ass|ssa|vtt|sub|sup|idx|smi|txt)$""", RegexOption.IGNORE_CASE)
