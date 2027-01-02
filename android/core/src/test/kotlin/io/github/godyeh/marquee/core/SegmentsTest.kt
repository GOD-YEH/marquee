package io.github.godyeh.marquee.core

import java.io.IOException
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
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
        // After a look at the next episode comes the next episode.
        val preview = Segment(SegmentType.Preview, 1200.0, 1298.0)
        assertEquals(SegmentAction.Button(early), at(1150.0, segs = listOf(early, preview)))
        assertEquals(SegmentAction.Next, at(1210.0, segs = listOf(early, preview)))
        assertEquals(SegmentAction.None, at(1210.0, segs = listOf(early, preview), next = false))
        assertEquals(SegmentAction.AutoNext(preview), at(1210.0, segs = listOf(early, preview), prefs = mapOf(SegmentType.Preview to SkipMode.Auto)))
    }

    @Test fun withoutCreditsUpNextComesInTheLastHalfMinute() {
        assertEquals(SegmentAction.None, at(1269.0, segs = emptyList()))
        assertEquals(SegmentAction.Next, at(1270.0, segs = emptyList()))
        assertEquals(SegmentAction.None, at(1270.0, segs = emptyList(), next = false))
        // A clip of two minutes has no room for it.
        assertEquals(SegmentAction.None, at(100.0, segs = emptyList(), length = 120.0))
    }

    @Serializable private data class Name(val name: String, @SerialName("is") val kind: SegmentType?)
    @Serializable private data class Video(val why: String, val type: String, val length: Long, val chapters: List<JsonArray>, val marked: List<JsonArray>, val parts: List<JsonArray>)
    @Serializable private data class Chapters(val names: List<Name>, val videos: List<Video>)

    private fun parts(list: List<JsonArray>) = list.map { (type, from, to) -> Segment(SegmentType.valueOf(type.jsonPrimitive.content), from.jsonPrimitive.double, to.jsonPrimitive.double) }

    /** The examples are the desktop's too (tests/segments.test.ts). */
    @Test fun aChaptersNameSaysWhetherItsOneToSkip() {
        val x = examples<Chapters>("chapters")
        for (n in x.names) assertEquals(n.name, n.kind, kindOfChapter(n.name))
        for (v in x.videos) {
            val item = Item(
                id = "e", type = v.type, runTimeTicks = v.length * TICKS_PER_SECOND,
                chapters = v.chapters.map { (at, name) -> Chapter(at.jsonPrimitive.long * TICKS_PER_SECOND, name.jsonPrimitive.content) },
            )
            assertEquals(v.why, parts(v.parts), withChapters(parts(v.marked), item))
        }
    }

    @Test fun asksAgainWhatIsMarkedWhenTheServerCouldntSay() = runBlocking {
        val item = Item(id = "e", type = "Episode", runTimeTicks = 1000 * TICKS_PER_SECOND, chapters = listOf(Chapter(0, "Opening"), Chapter(90 * TICKS_PER_SECOND, "Part A")))
        val marks = listOf(MediaSegment("Intro", 2 * TICKS_PER_SECOND, 88 * TICKS_PER_SECOND))
        val named = listOf(Segment(SegmentType.Intro, 0.0, 90.0))
        val marked = listOf(Segment(SegmentType.Intro, 2.0, 88.0))
        suspend fun run(vararg answers: Any, saved: List<MediaSegment>? = null): List<List<Segment>> {
            val kept = mutableListOf<List<Segment>>()
            val left = answers.toMutableList()
            @Suppress("UNCHECKED_CAST")
            findSegments({ left.removeAt(0).let { if (it is Exception) throw it else it as List<MediaSegment> } }, saved, { item }, again = listOf(1L, 1L)) { kept += it }
            assertEquals(0, left.size)
            return kept
        }
        val away = IOException("away")
        // The names do until it answers, and it isn't asked for ever.
        assertEquals(listOf(named, marked), run(marks))
        assertEquals(listOf(named, marked), run(away, marks))
        assertEquals(listOf(named), run(away, away, away))
        // A server that doesn't know the question isn't asked twice. A download has its own.
        assertEquals(listOf(named), run(ApiException(404, "old")))
        assertEquals(listOf(marked), run(ApiException(404, "old"), saved = marks))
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
