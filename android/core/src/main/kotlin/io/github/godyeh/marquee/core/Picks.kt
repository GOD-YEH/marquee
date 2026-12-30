package io.github.godyeh.marquee.core

// The picks at the top of Home. Chance chooses them from every movie and show there is, watched or not. What was up
// lately waits until the rest has had its turn, and whenever Home is come back to there are others. The same rules as
// src/picks.ts, with the same examples.

/** How many are up at a time. */
private const val PICKS = 6

/** How many of those that were up are remembered. */
private const val MOST = 60

/** What the server is asked for: titles in random order, more than are put up, so there's something to choose from. */
val RANDOM = mapOf(
    "recursive" to true, "includeItemTypes" to "Movie,Series", "sortBy" to "Random", "limit" to 24,
    "imageTypes" to "Backdrop", "hasOverview" to true, "enableTotalRecordCount" to false,
)

/** Those of the random ones to put up: the ones that never were, then what was up the longest ago. [before] has the latest last. */
fun choosePicks(random: List<Item>, before: List<String>): List<Item> =
    random.sortedBy { before.lastIndexOf(it.id) }.take(PICKS)

/** [others] in place of [picks]. The one that's [showing] stays where it is, until its time is up. */
fun picksAround(picks: List<Item>, showing: Item?, others: List<Item>): List<Item> {
    if (showing == null) return others
    val at = picks.indexOfFirst { it.id == showing.id }.coerceAtLeast(0)
    val rest = others.filter { it.id != showing.id }.take(PICKS - 1)
    return rest.take(at) + showing + rest.drop(at)
}

/** What was up, with these as the latest. */
fun rememberPicks(before: List<String>, picks: List<Item>): List<String> {
    val now = picks.map { it.id }
    return (before - now.toSet() + now).takeLast(MOST)
}
