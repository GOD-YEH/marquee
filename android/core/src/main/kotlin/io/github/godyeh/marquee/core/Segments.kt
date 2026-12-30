package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable

// Skipping parts of a video (docs/STANDARDS.md §8 "Skipping"): Jellyfin's media segments (intros,
// recaps, previews, commercials and credits, from the server's segment providers) and what to do in
// each, as chosen in Settings. The same rules as electron/segments.ts.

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

    /** Credits that run to the end, so skipping them means the next episode or nothing. */
    fun toTheEnd(duration: Double) = duration > 0 && end >= duration - 10
}

/** The server's segments that Marquee knows, in order, with no empty ones. */
fun segmentsFrom(list: List<MediaSegment>): List<Segment> = list
    .mapNotNull { x ->
        val type = SegmentType.entries.firstOrNull { it.name == x.type }
        if (type == null || x.endTicks <= x.startTicks) null
        else Segment(type, x.startTicks.toDouble() / TICKS_PER_SECOND, x.endTicks.toDouble() / TICKS_PER_SECOND)
    }
    .sortedBy { it.start }

/** What the player does at a moment of the video ([segmentAt]). */
sealed interface SegmentAction {
    data object None : SegmentAction

    /** Show Skip; pressing it goes to the segment's end. */
    data class Button(val seg: Segment) : SegmentAction

    /** Skip it now, once. */
    data class Auto(val seg: Segment) : SegmentAction

    /** Show Up Next: from the credits when they run to the end, else for the last 30 seconds. */
    data object Next : SegmentAction

    /** Credits set to skip by themselves, with an episode after: play it now. */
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
        if (seg.type == SegmentType.Outro && seg.toTheEnd(duration)) {
            if (!hasNext) continue // nothing after them to skip to
            return if (auto) SegmentAction.AutoNext(seg) else SegmentAction.Next
        }
        return if (auto) SegmentAction.Auto(seg) else SegmentAction.Button(seg)
    }
    // No credits marked to the end, or they're set to Don't Skip: Up Next for the last 30 seconds.
    if (hasNext && duration > 120 && t >= duration - 30 && t < duration) return SegmentAction.Next
    return SegmentAction.None
}
