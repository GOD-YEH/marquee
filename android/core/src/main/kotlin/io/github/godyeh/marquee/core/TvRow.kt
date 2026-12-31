package io.github.godyeh.marquee.core

import java.time.Instant
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

// What the TV's own home screen shows of Marquee: the same titles as Continue Watching (Watching.kt), one for each show,
// the last watched first. The TV puts them between those of other apps, by when they were watched.

/** One title there. */
data class OnTv(
    /** The show it's an episode of, or the title itself: whichever episode comes next, it's the same place in the row. */
    val card: String,
    val item: Item,
    /** Where it carries on, or null for an episode that comes next. */
    val positionMs: Long?,
    val lengthMs: Long,
    /** When it was watched last, or the episode before it. */
    val watchedAt: Long,
)

/** More than anyone goes along, on a screen that isn't ours. */
private const val MOST_ON_TV = 10

/** A home video is nobody's business but the family's, and the living room has guests. */
private val ON_TV = setOf("Movie", "Episode")

/**
 * [cards] is Continue Watching. An episode that comes next was never watched, so when its show was comes from [seen],
 * the episodes watched last; one of a show that isn't among those was watched before all of them.
 */
fun onTv(cards: List<Item>, seen: List<Item>, now: Long): List<OnTv> {
    val shows = seen.mapNotNull { e -> e.seriesId?.let { show -> e.watchedAt?.let { show to it } } }.groupBy({ it.first }, { it.second }).mapValues { it.value.max() }
    var before = shows.values.minOrNull() ?: now
    return cards.filter { it.type in ON_TV }.map { it ->
        val card = it.seriesId?.ifEmpty { null } ?: it.id
        val at = it.watchedAt.takeIf { _ -> it.resumeTicks > 0 } ?: shows[card] ?: (before - 1000).also { t -> before = t }
        OnTv(
            card, it,
            positionMs = if (it.resumeTicks > 0) carryOn(it.resumeTicks, it.runTimeTicks) / TICKS_PER_MS else null,
            lengthMs = (it.runTimeTicks ?: 0) / TICKS_PER_MS,
            watchedAt = at.coerceAtMost(now),
        )
    }.sortedByDescending { it.watchedAt }.take(MOST_ON_TV)
}

private const val TICKS_PER_MS = TICKS_PER_SECOND / 1000

/** Jellyfin's "2026-12-31T06:45:05.1234567Z", in milliseconds since 1970. */
private val Item.watchedAt: Long? get() = userData?.lastPlayedDate?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }

/**
 * What belongs there now, by what the server says; fails when that's away. [gone] are the cards that someone took out of
 * the TV's row: they're out of Continue Watching then too, on every device, until they're played again.
 */
suspend fun Jellyfin.onTv(gone: Collection<String>, now: Long): List<OnTv> = fromServer {
    coroutineScope {
        val seen = async { watchedLast() }
        val removed = try {
            removed()
        } catch (e: ApiException) {
            // It answers, but not this.
            if (e.status == 0 || e.status == 401) throw e
            emptyList()
        }
        val next = async { nextUp(toAsk(removed)).items }
        val halfway = resume(toAsk(removed)).items
        val out = gone.mapNotNull { card -> (halfway + next.await()).firstOrNull { it.id == card || it.seriesId == card } }.map { removal(it, halfway, next.await()) }
        out.forEach { takeOut(it) }
        onTv(continueWatching(halfway, next.await(), out.fold(removed, ::withRemoval)), seen.await(), now)
    }
}
