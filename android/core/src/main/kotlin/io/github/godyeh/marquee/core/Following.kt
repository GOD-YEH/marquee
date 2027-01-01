package io.github.godyeh.marquee.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// A show whose next episodes are always here (docs/STANDARDS.md §11, Downloads): the next few that haven't been watched
// come down by themselves, and go once they have been. What a person downloaded themself stays until they remove it. The
// same rules as the desktop's (electron/following.ts), and both are held to the examples in tests/examples/following.json.

/** A show whose next episodes a person wants here. [skip]: those they've removed, which don't come back. */
@Serializable
data class Follow(
    @SerialName("userId") val userId: String,
    @SerialName("seriesId") val seriesId: String,
    @SerialName("skip") val skip: List<String> = emptyList(),
)

/** How many of a show's next episodes are kept here. */
const val AHEAD = 3

/** The episode a show is at: the one that was stopped halfway, if that's the [last] thing watched of it, else the [next] in line. */
fun at(last: Item?, next: Item?): Item? = last?.takeIf { it.resumeTicks > 0 && !it.played } ?: next

/** Which episodes should be here: [from] is the one the show is at and those after it, in the show's order. [skip]: those removed by hand. */
fun ahead(from: List<Item>, skip: Collection<String>): List<String> {
    val specials = from.firstOrNull()?.parentIndexNumber == 0
    return from.filter { !it.played && isDownloadable(it) && it.id !in skip && (specials || it.parentIndexNumber != 0) }.take(AHEAD).map { it.id }
}

/** Those that came by themselves and have been watched. Not the one that's [open], nor any the server hasn't heard about. */
fun watchedOnes(entries: List<DownloadEntry>, open: String?): List<DownloadEntry> =
    entries.filter { it.auto && it.played && !it.unsynced && it.itemId != open }

/**
 * Those of a show that came by themselves and aren't among its next ones any more: it was watched on from somewhere else.
 * They stay for as long as those in their place aren't here, and for good once they've been begun.
 */
fun leftBehind(entries: List<DownloadEntry>, seriesId: String, wanted: List<String>, open: String?): List<DownloadEntry> {
    val here = entries.filter { it.done }.mapTo(HashSet()) { it.itemId }
    if (wanted.isEmpty() || !here.containsAll(wanted)) return emptyList()
    return entries.filter { it.auto && it.item.seriesId == seriesId && it.itemId !in wanted && it.positionTicks == 0L && it.itemId != open }
}
