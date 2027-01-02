package io.github.godyeh.marquee.core

import java.text.Normalizer
import kotlin.math.abs
import kotlin.math.roundToLong
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.serialization.Serializable

// Skipping parts of a video (docs/STANDARDS.md §8 "Skipping"): Jellyfin's media segments (intros,
// recaps, previews, commercials and credits, from the server's segment providers), those an episode's
// chapters are named for or that its season repeats, and what to do in each, as chosen in Settings. The same rules as
// electron/segments.ts.

/** [plural] is its row in Settings; [noun] goes after "Skip". */
enum class SegmentType(val plural: String, private val noun: String) {
    Intro("Intros", "Intro"),
    Recap("Recaps", "Recap"),
    Preview("Previews", "Preview"),
    Commercial("Commercials", "Commercial"),
    Outro("Credits", "Credits"),
    ;

    val skip: String get() = "Skip $noun"
    val skipped: String get() = "Skipped $noun"
}

/** Show a Skip button, skip by itself, or leave it alone. */
@Serializable
enum class SkipMode(val label: String) {
    Button("Show Skip Button"),
    Auto("Skip Automatically"),
    Off("Don’t Skip"),
}

typealias SkipPrefs = Map<SegmentType, SkipMode>

/** What's chosen, in a word: what goes for all of them, or that they differ. */
fun skipSummary(prefs: SkipPrefs): String = SegmentType.entries.map { prefs[it] ?: SkipMode.Button }.distinct().singleOrNull()?.label ?: "Custom"

/** A part of the video, in seconds. */
data class Segment(val type: SegmentType, val start: Double, val end: Double) {
    val key: String get() = "$type@$start"

    /** Credits, or a look at the next episode, that run to the end: skipping them means the next episode or nothing. */
    fun isLast(duration: Double) = (type == SegmentType.Outro || type == SegmentType.Preview) && duration > 0 && end >= duration - 10
}

/** The server's segments that Marquee knows, in order, with no empty ones. */
fun segmentsFrom(list: List<MediaSegment>): List<Segment> = list
    .mapNotNull { x ->
        val type = SegmentType.entries.firstOrNull { it.name == x.type }
        if (type == null || x.endTicks <= x.startTicks) null
        else Segment(type, x.startTicks.toDouble() / TICKS_PER_SECOND, x.endTicks.toDouble() / TICKS_PER_SECOND)
    }
    .sortedBy { it.start }

/** As the server has it, which is how it's saved with a download. */
fun Segment.marked() = MediaSegment(type.name, (start * TICKS_PER_SECOND).roundToLong(), (end * TICKS_PER_SECOND).roundToLong())

/** Chinese, Japanese and Korean letters. A name in two languages often just has both: "片头 Opening". */
private const val CJK = "[\\u3005\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af]+"
private val IN_CJK = Regex(CJK)

/** In English the first words say it, up to what follows a colon, a dash or the like: a song's name, say. */
private val AFTER_NAME = Regex(CJK + "|[:|\"“”「」『』()\\[\\]–—-]+")
private val NOT_WORDS = Regex("\\bchapter\\b|[^a-z]+")

/** What chapters are called that can be skipped. The whole name says it: "Opening Night" is a part of the story. */
private val CALLED = listOf(
    SegmentType.Intro to "((intro|opening|op|ncop)( (theme|song|music|credits?|titles?|sequence|animation))*|(main )?titles|title sequence|theme song)",
    SegmentType.Intro to "(片[头頭]曲?|オープニング(テーマ|曲)?|오프닝)",
    SegmentType.Recap to "(recap|previously( on .+)?|last time( on .+)?|the story so far)",
    SegmentType.Recap to "(前情提要|前情回[顾顧]|上集回[顾顧]|(前回の)?あらすじ)",
    SegmentType.Preview to "((next )?(episode )?preview|next (time|episode)( on .+)?)",
    SegmentType.Preview to "(([下次][集回期])?[预預予]告)",
    SegmentType.Commercial to "(commercials?( breaks?)?|ad breaks?|cm)",
    SegmentType.Outro to "((outro|ending|ed|nced)( (theme|song|music|credits?|titles?|sequence|animation))*|((end|closing) )?credits|(end|closing) (titles?|theme|song))",
    SegmentType.Outro to "(片尾曲?|エンディング(テーマ|曲)?|엔딩)",
).map { (type, called) -> type to Regex(called) }

/** What kind of part a chapter of this name is, if it's one to skip. */
fun kindOfChapter(name: String): SegmentType? {
    val plain = Normalizer.normalize(name, Normalizer.Form.NFKC).lowercase()
    val words = plain.split(AFTER_NAME).map { NOT_WORDS.replace(it, " ").trim().replace(Regex(" +"), " ") }.firstOrNull { it.isNotEmpty() }
    val said = IN_CJK.findAll(plain).map { it.value }.toList() + listOfNotNull(words)
    return CALLED.firstOrNull { (_, called) -> said.any(called::matches) }?.first
}

/** How long a chapter is that's what its name says: an intro of five seconds isn't worth a button, and one of ten minutes isn't one. */
private const val SHORTEST_S = 10.0
private const val LONGEST_S = 240.0

/**
 * With the parts of an episode that its chapters are named for, of each kind the server hasn't
 * [marked]. A movie's "Opening" is a scene.
 */
fun withChapters(marked: List<Segment>, item: Item): List<Segment> {
    if (item.type != "Episode") return marked
    val starts = item.chapters.map { it.startPositionTicks.toDouble() / TICKS_PER_SECOND } + (item.runTimeTicks ?: 0L).toDouble() / TICKS_PER_SECOND
    val named = item.chapters.mapIndexedNotNull { n, c ->
        val type = kindOfChapter(c.name.orEmpty()) ?: return@mapIndexedNotNull null
        Segment(type, starts[n], starts[n + 1]).takeIf { it.end - it.start in SHORTEST_S..LONGEST_S && marked.none { m -> m.type == type } }
    }
    return (marked + named).sortedBy { it.start }
}

/** An opening or an ending is a song cut for television: a minute and a half, in nearly every show. */
private val SONG_S = 80.0..100.0

/** Two that are the same differ by no more than where the cut is. */
private const val SAME_S = 1.5
private val Segment.length get() = end - start
private val NOT_A_LETTER = Regex("[^\\p{L}]+")

/** The chapters of that length whose names say nothing: a number or a time, or the word that another has with another number ("Chapter 3"). */
private fun songsIn(item: Item): List<Segment> {
    val words = item.chapters.map { NOT_A_LETTER.replace(Normalizer.normalize(it.name.orEmpty(), Normalizer.Form.NFKC).lowercase(), "") }
    val length = (item.runTimeTicks ?: 0L).toDouble() / TICKS_PER_SECOND
    val starts = item.chapters.map { it.startPositionTicks.toDouble() / TICKS_PER_SECOND } + length
    return words.indices.mapNotNull { n ->
        val nameless = words[n].isEmpty() || words.count { it == words[n] } > 1
        Segment(if (starts[n] < length / 2) SegmentType.Intro else SegmentType.Outro, starts[n], starts[n + 1]).takeIf { nameless && it.length in SONG_S }
    }
}

/** What could be the opening or the ending, where nothing says so yet. */
private fun unsaid(known: List<Segment>, item: Item): List<Segment> =
    if (item.type != "Episode") emptyList()
    else songsIn(item).filter { s -> known.none { it.type == s.type || it.start < s.end && s.start < it.end } }

/**
 * The opening and the ending of an episode whose chapters have no names: one as long as a song, in
 * the same half of most of the [others] around it too. When two could be it, neither is.
 */
fun repeatedIn(known: List<Segment>, item: Item, others: List<Item>): List<Segment> {
    val theirs = others.filter { it.id != item.id && it.chapters.size > 1 }.map(::songsIn)
    val enough = maxOf(2, (theirs.size + 1) / 2)
    val found = unsaid(known, item).filter { s -> theirs.count { o -> o.any { it.type == s.type && abs(it.length - s.length) <= SAME_S } } >= enough }
    return found.filter { s -> found.count { it.type == s.type } == 1 }
}

/** Finds those, with a look at the episodes around this one if it's worth one. [around] asks the server for them, from a place in the season on. */
suspend fun findRepeated(known: List<Segment>, item: Item, around: suspend (from: Int) -> List<Item>): List<Segment> {
    if (item.seriesId == null || item.seasonId == null || unsaid(known, item).isEmpty()) return emptyList()
    // Openings change in the course of a long season. Its numbers may go on from the one before, though.
    val from = maxOf(0, (item.indexNumber ?: 0) - 7)
    val others = around(from)
    return repeatedIn(known, item, if (from > 0 && others.size < 3) around(0) else others)
}

/** How long until a server that couldn't say what's marked is asked again. */
private val AGAIN_MS = listOf(3_000L, 10_000L, 30_000L, 60_000L)

/**
 * Finds out what can be skipped in the [item] that plays, and gives it to [keep]: at once what a
 * download has [saved] of it and its chapters tell, then what the server says, and then what the
 * episodes [around] it tell. A server that can't say is asked [again], for as long as this runs:
 * until another video is on.
 */
suspend fun findSegments(
    ask: suspend () -> List<MediaSegment>,
    saved: List<MediaSegment>?,
    item: () -> Item,
    again: List<Long> = AGAIN_MS,
    around: suspend (from: Int) -> List<Item> = { emptyList() },
    keep: (List<Segment>) -> Unit,
) {
    var known = withChapters(segmentsFrom(saved.orEmpty()), item())
    keep(known)
    for (wait in again + null) {
        try {
            known = withChapters(segmentsFrom(ask()), item())
            keep(known)
            break
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // One older than 10.10 doesn't know the question.
            if (e is ApiException && e.status in 400..499) break
            if (wait == null) return
        }
        delay(wait)
    }
    val more = try {
        findRepeated(known, item(), around)
    } catch (_: ApiException) {
        return
    }
    if (more.isNotEmpty()) keep((known + more).sortedBy { it.start })
}

/** What the player does at a moment of the video ([segmentAt]). */
sealed interface SegmentAction {
    data object None : SegmentAction

    /** Show Skip; pressing it goes to the segment's end. */
    data class Button(val seg: Segment) : SegmentAction

    /** Skip it now, once. */
    data class Auto(val seg: Segment) : SegmentAction

    /** Show Up Next: from the credits or the preview that run to the end, else for the last 30 seconds. */
    data object Next : SegmentAction

    /** Those set to skip by themselves, with an episode after: play it now. */
    data class AutoNext(val seg: Segment) : SegmentAction
}

/**
 * [done] holds the segments already skipped by themselves ([Segment.key]), so going back into one
 * shows its button instead of skipping again.
 */
fun segmentAt(t: Double, duration: Double, segs: List<Segment>, prefs: SkipPrefs, hasNext: Boolean, done: Set<String>): SegmentAction {
    for (seg in segs) {
        // The last second of a segment isn't worth a button.
        if (t < seg.start || t >= seg.end - 1) continue
        val mode = prefs[seg.type] ?: SkipMode.Button
        if (mode == SkipMode.Off) continue
        val auto = mode == SkipMode.Auto && seg.key !in done
        if (seg.isLast(duration)) {
            if (!hasNext) continue // nothing after them to skip to
            return if (auto) SegmentAction.AutoNext(seg) else SegmentAction.Next
        }
        return if (auto) SegmentAction.Auto(seg) else SegmentAction.Button(seg)
    }
    // No credits marked to the end, or they're set to Don't Skip: Up Next for the last 30 seconds.
    if (hasNext && duration > 120 && t >= duration - 30 && t < duration) return SegmentAction.Next
    return SegmentAction.None
}
