package io.github.godyeh.marquee.core

import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Test

class SegmentsTest {
    private val recap = Segment(SegmentType.Recap, 0.0, 30.0)
    private val intro = Segment(SegmentType.Intro, 30.0, 90.0)
    private val credits = Segment(SegmentType.Outro, 1200.0, 1295.0)
    private val all = listOf(recap, intro, credits)

    private fun at(t: Double, segs: List<Segment> = all, prefs: SkipPrefs = emptyMap(), next: Boolean = true, done: Set<String> = emptySet(), length: Double = 1300.0) =
        segmentAt(t, length, segs, prefs, next, done)

    @Test fun keepsTheKindsItKnowsInOrder() {
        fun seg(type: String, from: Int, to: Int) = MediaSegment(type, from * TICKS_PER_SECOND, to * TICKS_PER_SECOND)
        val r = segmentsFrom(listOf(seg("Outro", 100, 120), seg("Unknown", 0, 10), seg("Intro", 5, 20), seg("Recap", 30, 30)))
        assertEquals(listOf(Segment(SegmentType.Intro, 5.0, 20.0), Segment(SegmentType.Outro, 100.0, 120.0)), r)
        assertEquals("Skip Credits", SegmentType.Outro.skip)
        assertEquals("Skipped Intro", SegmentType.Intro.skipped)
    }

    @Test fun showsTheButtonUntilTheLastSecond() {
        assertEquals(SegmentAction.Button(recap), at(0.0))
        assertEquals(SegmentAction.Button(intro), at(30.0))
        assertEquals(SegmentAction.Button(intro), at(88.9))
        assertEquals(SegmentAction.None, at(89.0))
        assertEquals(SegmentAction.None, at(600.0))
    }

    @Test fun skipsByItselfOnlyOnce() {
        val prefs = mapOf(SegmentType.Intro to SkipMode.Auto, SegmentType.Recap to SkipMode.Off)
        assertEquals(SegmentAction.None, at(10.0, prefs = prefs))
        assertEquals(SegmentAction.Auto(intro), at(40.0, prefs = prefs))
        assertEquals(SegmentAction.Button(intro), at(40.0, prefs = prefs, done = setOf(intro.key)))
    }

    @Test fun creditsToTheEndMeanTheNextEpisode() {
        assertEquals(SegmentAction.Next, at(1210.0))
        assertEquals(SegmentAction.None, at(1210.0, next = false))
        assertEquals(SegmentAction.AutoNext(credits), at(1210.0, prefs = mapOf(SegmentType.Outro to SkipMode.Auto)))
        assertEquals(SegmentAction.Next, at(1210.0, prefs = mapOf(SegmentType.Outro to SkipMode.Auto), done = setOf(credits.key)))
        // With a scene after them, they're skipped like any other part.
        val early = Segment(SegmentType.Outro, 1100.0, 1200.0)
        assertEquals(SegmentAction.Button(early), at(1150.0, segs = listOf(early)))
    }

    @Test fun withoutCreditsUpNextComesInTheLastHalfMinute() {
        assertEquals(SegmentAction.None, at(1269.0, segs = emptyList()))
        assertEquals(SegmentAction.Next, at(1270.0, segs = emptyList()))
        assertEquals(SegmentAction.None, at(1270.0, segs = emptyList(), next = false))
        // A clip of two minutes has no room for it.
        assertEquals(SegmentAction.None, at(100.0, segs = emptyList(), length = 120.0))
    }

    @Serializable
    private data class Summary(val prefs: Map<SegmentType, String>, val says: String)

    /** The examples are the desktop's too (tests/segments.test.ts). */
    @Test fun saysInAWordWhatIsChosen() {
        for (x in examples<List<Summary>>("skipping")) {
            assertEquals(x.says, skipSummary(x.prefs.mapValues { (_, mode) -> SkipMode.entries.first { it.name.equals(mode, ignoreCase = true) } }))
        }
    }
}
