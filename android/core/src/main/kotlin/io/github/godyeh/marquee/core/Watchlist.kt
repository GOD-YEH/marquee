package io.github.godyeh.marquee.core

import java.time.Instant
import kotlin.math.roundToLong

// The watchlist: films and shows saved for later, with the account on the server, so every device has the same. It's
// kept in the number from 0 to 10 that Jellyfin has with every title for everyone: 7, and as what's after the point the
// seconds since 1970 when it was saved, or 8 for a title that had been watched already. A title leaves the list by being
// watched. The same rules as src/watchlist.ts, which says why, with the same examples.

private const val SECONDS = 1e10

/** What other apps put there. When it was isn't known then. */
private const val LIKED = 10.0

/** So long after it was watched a title that was saved lets go of its number: until then, marking it unwatched brings it back. */
private const val DAY = 24 * 3600L

/** What's kept with a title that's saved at [now] (ms). */
fun savedAs(now: Long, watched: Boolean): Double = (if (watched) 8 else 7) + now / 1000 / SECONDS

/** When it was saved here, in seconds since 1970. 0 when that isn't known, or the number means something else: someone's own 7.5. */
fun savedAt(rating: Double?): Long {
    if (rating == null || rating < 7 || rating >= 9) return 0
    val s = (rating % 1 * SECONDS).roundToLong()
    return if (s % 100_000_000 != 0L && s in 1_700_000_001..<4_000_000_000) s else 0
}

private val UserData.watchedAt: Long? get() = lastPlayedDate?.let { runCatching { Instant.parse(it).epochSecond }.getOrNull() }

/** It's saved, and hasn't been watched since. */
val UserData.isSaved: Boolean
    get() {
        val at = savedAt(rating)
        if (at == 0L && rating != LIKED) return false
        // One to be watched again. A show doesn't say when it was: it stays until it's taken off.
        return played != true || at > 0 && rating!! >= 8 && (watchedAt ?: 0) <= at
    }

/** It was saved here and has been watched for a while: the server can forget that it was. */
fun UserData.isDone(now: Long): Boolean = savedAt(rating) > 0 && !isSaved && (watchedAt ?: Long.MAX_VALUE) < now / 1000 - DAY

/** The row: the last one saved first, without what's in Continue Watching, which is above it. */
fun watchlist(items: List<Item>, watching: List<Item>): List<Item> {
    val there = watching.map { it.seriesId?.ifEmpty { null } ?: it.id }.toSet()
    return items
        .filter { it.userData?.isSaved == true && it.id !in there }
        // A film that's in two libraries is saved in both at once.
        .distinctBy { if (savedAt(it.userData?.rating) > 0) it.name to it.userData?.rating else it.id }
        .sortedByDescending { savedAt(it.userData?.rating) }
}
