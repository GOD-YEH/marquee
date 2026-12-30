package io.github.godyeh.marquee.core

// Continue Watching: what was stopped halfway and what comes next, one card for each show. Jellyfin has no
// way to take something out of it, so Marquee keeps a list of what was, with the account on the server
// (Jellyfin.takeOut), and every device leaves that out. It's back once it's played again, or once another
// episode comes next. The same rules as src/watching.ts, with the same examples.

/** At most so many that were stopped halfway, and so many that come next. */
private const val CARDS = 16

/** What was taken out longest ago is forgotten past this. */
private const val MOST = 300

/** A show has one card, whichever of its episodes it's for. */
private val Item.card: String get() = seriesId?.ifEmpty { null } ?: id

/** When it was last played, to the second. Never is before any time. */
private val Item.playedAt: String get() = userData?.lastPlayedDate.orEmpty().take(19)

/** What's kept about a title that's taken out: "show or title|when it was last played|the episode that came next". */
fun removal(it: Item, resume: List<Item>, nextUp: List<Item>): String {
    val last = (resume + nextUp).filter { x -> x.card == it.card }.maxOfOrNull { x -> x.playedAt }.orEmpty()
    return listOf(it.card, last, nextUp.firstOrNull { x -> x.card == it.card }?.id.orEmpty()).joinToString("|")
}

/** The list with one more, in place of what it said about the same title. The newest is last. */
fun withRemoval(removed: List<String>, one: String): List<String> =
    (removed.filter { it.substringBefore('|') != one.substringBefore('|') } + one).takeLast(MOST)

/** The row. */
fun continueWatching(resume: List<Item>, nextUp: List<Item>, removed: List<String>): List<Item> {
    val out = removed.map { it.split('|') }.filter { it.size == 3 }.associateBy { it[0] }
    /** What was kept about it, unless it was played since: when, and what came next. */
    fun kept(it: Item) = out[it.card]?.takeIf { (_, last) -> it.playedAt <= last }
    val halfway = resume.filter { kept(it) == null }.take(CARDS)
    val next = nextUp.filter { kept(it)?.get(2) != it.id }.take(CARDS)
    return (halfway + next).distinctBy { it.card }
}

/** How many to ask the server for, so that the row is as long without what was taken out. In steps, so that one more changes nothing. */
fun toAsk(removed: List<String>): Int = CARDS + minOf(24, (removed.size + 7) / 8 * 8)
