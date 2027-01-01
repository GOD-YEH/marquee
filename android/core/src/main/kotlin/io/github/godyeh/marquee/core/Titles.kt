package io.github.godyeh.marquee.core

/**
 * What's known about the titles on screen, shared by every screen (the same as src/titles.ts):
 *  - each title as it last came from the server, so its page opens at once and fills in the rest;
 *  - whether it's watched, a favorite, saved for later and how far along it is. A change shows everywhere at once,
 *    before the server has answered, and is taken back if the server says no.
 *
 * [changed] is told of every new state, for the screens showing that title.
 */
class Titles(private val clock: () -> Long = System::nanoTime, private val changed: (id: String, data: UserData) -> Unit = { _, _ -> }) {
    /** In the order they were last seen. */
    private val seen = LinkedHashMap<String, Item>()

    /** The titles that came with everything their page shows (cast, tracks, file details), and when that was asked for. */
    private val whole = HashMap<String, Long>()

    /** [at] is when it was asked for, or changed here: older news never replaces newer. */
    private class State(val data: UserData, val at: Long)
    private val states = HashMap<String, State>()

    /** Titles with a change on its way to the server, which it might not know about yet. */
    private val changing = HashMap<String, Int>()

    class Known(val item: Item, val whole: Boolean)

    /** The moment, for [learn]: note it before asking the server. */
    fun now(): Long = clock()

    private fun put(id: String, data: UserData, at: Long) {
        val cur = states[id]
        // A list may leave out what is "no" (a person's Played): that's the same as saying it.
        val same = cur != null && (cur.data.played == true) == (data.played == true) && (cur.data.isFavorite == true) == (data.isFavorite == true) &&
            (cur.data.playbackPositionTicks ?: 0) == (data.playbackPositionTicks ?: 0) && cur.data.unplayedItemCount == data.unplayedItemCount &&
            (cur.data.rating ?: 0.0) == (data.rating ?: 0.0)
        states[id] = State(if (same) cur!!.data else data, at)
        if (!same) changed(id, data)
    }

    /** Remembers titles that came from the server, asked for at [asked] ([now]). */
    @Synchronized
    fun learn(items: List<Item>, asked: Long, everything: Boolean = false) {
        for (it in items) {
            if (it.id.isEmpty()) continue
            val before = seen.remove(it.id) // newest last, so the oldest go first below
            seen[it.id] = if (before == null || everything) it else it.filledFrom(before)
            if (everything) whole[it.id] = asked
            val data = it.userData
            if (data != null && it.id !in changing && asked >= (states[it.id]?.at ?: Long.MIN_VALUE)) put(it.id, data, asked)
        }
        val oldest = seen.keys.iterator()
        while (seen.size > MAX_SEEN && oldest.hasNext()) {
            whole.remove(oldest.next())
            oldest.remove()
        }
    }

    /** A title seen before in any list, and whether everything its page shows is there. */
    @Synchronized
    fun known(id: String): Known? = seen[id]?.let { Known(it, id in whole) }

    /** A title with everything its page shows, as the server said it after [since] ([now]) and as it is by now. Null when it hasn't. */
    @Synchronized
    fun fresh(id: String, since: Long = LAST_TIME): Item? = seen[id]?.takeIf { (whole[id] ?: LAST_TIME) > since }?.let(::current)

    /** Watched, favorite and progress of a title, when they're known. */
    @Synchronized
    fun data(id: String): UserData? = states[id]?.data

    /** The title with its newest watched state. */
    fun current(item: Item): Item = data(item.id)?.takeIf { it != item.userData }?.let { item.copy(userData = it) } ?: item

    /** Forget everything: another person signs in. */
    @Synchronized
    fun forget() {
        seen.clear()
        whole.clear()
        states.clear()
        changing.clear()
    }

    /** The titles seen so far that belong to a show or season. */
    private fun inside(it: Item): List<Item> = when (it.type) {
        "Series" -> seen.values.filter { x -> x.seriesId == it.id }
        "Season" -> seen.values.filter { x -> x.seasonId == it.id }
        else -> emptyList()
    }

    private fun stateOf(id: String): UserData = states[id]?.data ?: seen[id]?.userData ?: UserData()

    /** Shows the new states at once, tells the server, and puts things back if that fails. */
    private suspend fun change(next: Map<String, UserData>, send: suspend () -> Unit) {
        val before = synchronized(this) {
            val now = clock()
            next.keys.associateWith(::stateOf).also {
                for ((id, data) in next) {
                    changing[id] = (changing[id] ?: 0) + 1
                    put(id, data, now)
                }
            }
        }
        fun settle(data: Map<String, UserData>) = synchronized(this) {
            for ((id, d) in data) {
                val left = (changing[id] ?: 1) - 1
                if (left > 0) changing[id] = left else changing -= id
                // A second change made meanwhile (a double tap) has the last word.
                if (left <= 0) put(id, d, clock())
            }
        }
        try {
            send()
        } catch (e: Throwable) {
            settle(before)
            throw e
        }
        settle(synchronized(this) { next.keys.associateWith(::stateOf) })
    }

    /** Marks a title, season or show watched or not (which also clears where it was left). */
    suspend fun setPlayed(jf: Jellyfin, item: Item, played: Boolean) {
        val next = synchronized(this) {
            (listOf(item) + inside(item)).associate { x ->
                val now = states[x.id]?.data ?: x.userData ?: UserData()
                x.id to now.copy(
                    played = played, playbackPositionTicks = 0,
                    unplayedItemCount = if (played && x.type in GROUPS) 0 else now.unplayedItemCount,
                )
            }
        }
        change(next) { jf.setPlayed(item.id, played) }
        // How many are left in the season and the show is the server's to say.
        runCatching { refresh(jf, listOf(item.id)) }
    }

    suspend fun setFavorite(jf: Jellyfin, item: Item, on: Boolean) {
        val now = synchronized(this) { states[item.id]?.data ?: item.userData ?: UserData() }
        change(mapOf(item.id to now.copy(isFavorite = on))) { jf.setFavorite(item.id, on) }
    }

    /** Saves a film or show for later, or takes it off the watchlist (Watchlist.kt). */
    suspend fun setSaved(jf: Jellyfin, item: Item, on: Boolean, at: Long = System.currentTimeMillis()) {
        val now = synchronized(this) { states[item.id]?.data ?: item.userData ?: UserData() }
        val rating = if (on) savedAs(at, now.played == true) else null
        change(mapOf(item.id to now.copy(rating = rating))) { jf.setSaved(item.id, rating) }
    }

    /** Asks again how titles stand, with the seasons and shows they belong to (after playing them). */
    suspend fun refresh(jf: Jellyfin, ids: Collection<String>) {
        val want = LinkedHashSet<String>()
        synchronized(this) {
            for (id in ids) {
                want += id
                val it = seen[id] ?: continue
                listOfNotNull(it.seasonId, it.seriesId).filterTo(want) { x -> x.isNotEmpty() }
                if (it.type == "Series") inside(it).filter { x -> x.type == "Season" }.mapTo(want) { x -> x.id }
            }
        }
        if (want.isNotEmpty()) jf.byIds(want.toList())
    }

    companion object {
        /** For [learn]: answers kept from last time, older than anything heard since. */
        const val LAST_TIME = Long.MIN_VALUE

        /** For [learn]: where downloads were left, the last word until the server is heard from. */
        const val ON_THIS_DEVICE = Long.MIN_VALUE + 1

        /** Enough for every list of a long session; past this the ones seen longest ago go. */
        private const val MAX_SEEN = 5000
        private val GROUPS = setOf("Series", "Season", "BoxSet")
    }
}

/** This title, with what a list leaves out taken from [before], when more of it was known. */
private fun Item.filledFrom(before: Item): Item = copy(
    sortName = sortName ?: before.sortName,
    overview = overview ?: before.overview,
    taglines = taglines.ifEmpty { before.taglines },
    genres = genres.ifEmpty { before.genres },
    studios = studios.ifEmpty { before.studios },
    people = people.ifEmpty { before.people },
    childCount = childCount ?: before.childCount,
    mediaSources = mediaSources.ifEmpty { before.mediaSources },
    chapters = chapters.ifEmpty { before.chapters },
    trickplay = trickplay.ifEmpty { before.trickplay },
    productionLocations = productionLocations.ifEmpty { before.productionLocations },
    imageBlurHashes = imageBlurHashes.ifEmpty { before.imageBlurHashes },
    primaryImageAspectRatio = primaryImageAspectRatio ?: before.primaryImageAspectRatio,
    canDownload = canDownload ?: before.canDownload,
)
