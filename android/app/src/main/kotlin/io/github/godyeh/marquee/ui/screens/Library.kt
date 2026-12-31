package io.github.godyeh.marquee.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.ItemsResult
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.core.english
import io.github.godyeh.marquee.core.fromLastTime
import io.github.godyeh.marquee.core.letterOf
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalPageFocus
import io.github.godyeh.marquee.ui.LocalPlace
import io.github.godyeh.marquee.ui.MainFocusComes
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.ScreenStore
import io.github.godyeh.marquee.ui.arriving
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.FailedPage
import io.github.godyeh.marquee.ui.components.ItemCard
import io.github.godyeh.marquee.ui.components.Letters
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqChip
import io.github.godyeh.marquee.ui.components.MqPicker
import io.github.godyeh.marquee.ui.components.SkeletonCard
import io.github.godyeh.marquee.ui.components.SkeletonGrid
import io.github.godyeh.marquee.ui.components.gridColumns
import io.github.godyeh.marquee.ui.components.gridGap
import io.github.godyeh.marquee.ui.components.gridRowGap
import io.github.godyeh.marquee.ui.mainFocus
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.rememberSwap
import io.github.godyeh.marquee.ui.swaps
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

internal data class Sort(val label: String, val sortBy: String, val order: String, val shows: String = sortBy) {
    fun by(collectionType: String?) = if (collectionType == "tvshows") shows else sortBy
}

internal val SORTS = listOf(
    Sort("Title", "SortName", "Ascending"),
    // A show with a new episode is new again, as on Home.
    Sort("Recently Added", "DateCreated,SortName", "Descending", shows = "DateLastContentAdded,SortName"),
    Sort("Release Date", "PremiereDate,ProductionYear,SortName", "Descending"),
    Sort("Rating", "CommunityRating,SortName", "Descending"),
    Sort("Random", "Random", "Ascending"),
)

internal val RECENT = SORTS.indexOfFirst { it.label == "Recently Added" }

/** Titles come this many at a time, the ones in view first. */
internal const val PAGE = 60

/** Random order is new with every request, so it can't be asked for in pages: it's one list of this many. */
internal const val RANDOM = 300

/** A list goes past quickly when it's flung: only where it stops is asked for. */
private const val SETTLE_MS = 80L

/** Shorter lists don't need an alphabet to get around in. */
private const val LETTERS_FROM = 80

/** The title and the filters come before the first card. */
private const val HEADS = 1

private const val FIELDS = "Overview,PrimaryImageAspectRatio,ChildCount,Genres,Taglines,SortName"

internal fun typesFor(collectionType: String?): Map<String, Any?> = when (collectionType) {
    "movies" -> mapOf("includeItemTypes" to "Movie", "recursive" to true)
    "tvshows" -> mapOf("includeItemTypes" to "Series", "recursive" to true)
    "boxsets" -> mapOf("includeItemTypes" to "BoxSet", "recursive" to true)
    else -> mapOf("recursive" to false)
}

/** Which titles, in what order. [shuffles] makes a new random order of the same ones. */
internal data class Filters(val sort: Int, val unwatched: Boolean, val genre: String, val shuffles: Int = 0) {
    val random: Boolean get() = SORTS[sort].sortBy == "Random"
}

/** A list as far as it's here: how long it is, and the titles in the places that have come. */
@Stable
internal class LibraryList(val filters: Filters) {
    /** How many are shown, and how many there are (more, with a random pick). */
    var total by mutableIntStateOf(0)
    var of by mutableIntStateOf(0)
    private val pages = mutableStateMapOf<Int, List<Item>>()
    private val size = if (filters.random) RANDOM else PAGE

    operator fun get(i: Int): Item? = pages[i / size]?.getOrNull(i % size)

    fun put(page: Int, r: ItemsResult) {
        pages[page] = r.items
        of = r.totalRecordCount
        total = if (filters.random) r.items.size else r.totalRecordCount
    }
}

/** A library's titles, page by page as they come into view. Kept while the screen is on the back stack. */
internal class LibraryModel(private val jf: Jellyfin, private val id: String, private val type: String?, private val scope: CoroutineScope) {
    /** The list on screen. It stays until the one for other filters is here. */
    var list by mutableStateOf<LibraryList?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    private var wanted by mutableStateOf<Filters?>(null)
    private var seen = 0

    /** Pages asked for since the filters changed, or the last refresh. That one asks for those in view again, and the rest as they come by. */
    private var asked = HashSet<Int>()
    private var view = 0..0
    private val before = HashMap<String, Int>()

    val stale: Boolean get() = list.let { it != null && it.filters != wanted }

    fun show(f: Filters, refresh: Int) {
        val same = wanted == f
        if (same && refresh == seen) return
        seen = refresh
        if (same && f.random && list != null) return // a new random order after every video would lose your place in it
        wanted = f
        // Other filters start from the top; a refresh stays where it is.
        if (!same) view = 0..0
        again()
    }

    fun again() {
        error = null
        asked = HashSet()
        before.clear()
        ask()
    }

    fun inView(range: IntRange) {
        view = range
        ask()
    }

    private fun ask() {
        val f = wanted ?: return
        val round = asked
        val pages = if (f.random) 0..0 else view.first / PAGE..view.last / PAGE
        for (p in pages) if (round.add(p)) scope.launch { get(f, p, round) }
    }

    private suspend fun get(f: Filters, page: Int, round: HashSet<Int>) {
        val want: suspend () -> ItemsResult = { jf.items(params(f) + mapOf("startIndex" to page * PAGE, "limit" to if (f.random) RANDOM else PAGE)) }
        try {
            // Nothing here yet: what the server said last time shows until it answers.
            if (list == null && !f.random) {
                val last = try { fromLastTime(want) } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
                if (last != null && round === asked && list == null) put(f, page, last)
            }
            val r = want()
            if (round !== asked) return
            error = null
            put(f, page, r)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (round !== asked) return
            round -= page
            error = e.message ?: "Something went wrong."
        }
    }

    private fun put(f: Filters, page: Int, r: ItemsResult) {
        val l = list?.takeIf { it.filters == f } ?: LibraryList(f)
        l.put(page, r)
        list = l
    }

    private fun params(f: Filters): Map<String, Any?> = mapOf(
        "parentId" to id, "sortBy" to SORTS[f.sort].by(type), "sortOrder" to SORTS[f.sort].order,
        "isPlayed" to if (f.unwatched) false else null, "genres" to f.genre.ifEmpty { null },
        "fields" to FIELDS, "enableTotalRecordCount" to true,
    ) + typesFor(type)

    /** Where a letter starts: after everything sorted before it. Null when the server can't say. */
    suspend fun placeOf(letter: String): Int? {
        if (letter == "#") return 0
        before[letter]?.let { return it }
        val f = wanted ?: return null
        return try {
            jf.items(params(f) + mapOf("nameLessThan" to letter, "limit" to 0)).totalRecordCount.also { if (f == wanted) before[letter] = it }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }
}

@Composable
fun LibraryScreen(id: String, title: String, collectionType: String?, recent: Boolean = false) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val prefs = app.graph.prefs
    // Sort and the Unwatched filter are remembered per library, once they're chosen here.
    val saved = remember(id) { prefs.library(id) }
    var sort by rememberSaveable(id) { mutableIntStateOf(if (recent) RECENT else saved.sort.coerceIn(SORTS.indices)) }
    var unwatched by rememberSaveable(id) { mutableStateOf(saved.unwatched) }
    var genre by rememberSaveable(id) { mutableStateOf("") }
    var shuffles by rememberSaveable(id) { mutableIntStateOf(0) }
    val chooseSort = { n: Int -> sort = n; prefs.setLibrary(id, prefs.library(id).copy(sort = n)) }
    val chooseUnwatched = { on: Boolean -> unwatched = on; prefs.setLibrary(id, prefs.library(id).copy(unwatched = on)) }

    val isFolder = collectionType !in setOf("movies", "tvshows", "boxsets")
    val genres = rememberLoad("lib.genres", id, refresh = 0, kept = true) { if (isFolder) emptyList() else jf.genres(id) }

    val store: ScreenStore = viewModel()
    val model = remember(store, id) { store.loads.getOrPut("library.$id") { LibraryModel(jf, id, collectionType, store.viewModelScope) } as LibraryModel }
    val filters = Filters(sort, unwatched, genre, shuffles)
    LaunchedEffect(model, filters, app.refreshKey) { model.show(filters, app.refreshKey) }

    val grid = rememberLazyGridState()
    ScrollTopOn(Routes.library(id, title, collectionType), grid)
    GridHeader(grid, title)
    LaunchedEffect(grid, model) {
        snapshotFlow {
            val cards = grid.layoutInfo.visibleItemsInfo.filter { it.contentType == CARD }
            if (cards.isEmpty()) null else cards.first().index - HEADS..cards.last().index - HEADS
        }.collectLatest { range ->
            if (range == null) return@collectLatest
            delay(SETTLE_MS)
            model.inView(range)
        }
    }

    val list = model.list
    val total = list?.total ?: 0
    // Another list starts from the top, from the very frame it shows in.
    val shown = list?.filters
    val first = remember { arrayOf(shown) }
    val nth = remember { intArrayOf(0) }
    val which = remember(shown) {
        if (first[0] != null && first[0] != shown) {
            grid.requestScrollToItem(0)
            nth[0]++
        }
        first[0] = shown
        nth[0]
    }
    val dim by animateFloatAsState(if (model.stale) 0.4f else 1f, MqMotion.fading(MqMotion.base), label = "waits")
    val come = rememberSwap(shown)

    val byTitle = shown != null && SORTS[shown.sort].sortBy == "SortName" && total >= LETTERS_FROM
    val scope = rememberCoroutineScope()
    var picked by remember { mutableStateOf("") }
    val latest by rememberUpdatedState(list)
    // Which letter you're at. A row where one starts counts as that letter's (components/Grid.tsx).
    val atTop by remember {
        derivedStateOf {
            val row = grid.firstVisibleItemIndex - HEADS
            val last = if (row < 0) 0 else row + (grid.layoutInfo.maxSpan - 1).coerceAtLeast(0)
            latest?.let { l -> l[last.coerceAtMost(l.total - 1).coerceAtLeast(0)] }?.let { letterOf(it.sortName ?: it.name) }
        }
    }
    val going = remember { arrayOfNulls<Job>(1) }

    Box(Modifier.fillMaxSize()) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val gap = gridGap()
            val cols = gridColumns(maxWidth - layout.pad * 2, layout.posterW, gap)
            val whole: androidx.compose.foundation.lazy.grid.LazyGridItemSpanScope.() -> GridItemSpan = { GridItemSpan(maxLineSpan) }
            LazyVerticalGrid(
                columns = GridCells.Fixed(cols),
                state = grid,
                contentPadding = gridPadding(),
                horizontalArrangement = Arrangement.spacedBy(gap),
                modifier = Modifier.fillMaxSize(),
            ) {
                item(span = whole, key = "head") {
                    val sub = when {
                        list == null -> null
                        list.filters.random && list.of > total -> english("%,d of %s, picked at random", total, countLabel(list.of, "item"))
                        else -> countLabel(total, "item")
                    }
                    val filters = @Composable {
                        LibraryFilters(if (genres.loading) genres.data else genres.data.orEmpty(), genre, { genre = it }, sort, chooseSort, unwatched, { chooseUnwatched(!unwatched) }, { shuffles++ })
                    }
                    PageTitle(title, sub ?: "", padded = false, action = filters)
                }
                if (list == null) {
                    item(span = whole, key = "waiting") {
                        val e = model.error
                        if (e != null) FailedPage("Couldn’t load this library", e, model::again)
                        else {
                            // Not the filters over it, which are there at once.
                            MainFocusComes()
                            SkeletonGrid()
                        }
                    }
                } else {
                    // Places, not titles, are what's counted: a title the server moved between two pages is
                    // then only seen twice.
                    items(total, key = { "$which at $it" }, contentType = { CARD }) { i ->
                        val it = list[i]
                        val m = Modifier.swaps(this).fillMaxWidth().arriving(come, rise = 8.dp).graphicsLayer { alpha = dim }.padding(bottom = gridRowGap())
                        if (it != null) ItemCard(it, if (i == 0) m.mainFocus() else m) else SkeletonCard(m)
                    }
                    if (total == 0 && !model.stale) {
                        item(span = whole, key = "empty") {
                            if (unwatched || genre.isNotEmpty()) {
                                EmptyState(
                                    "Nothing matches these filters", text = "Clear them to see everything in this library.", icon = R.drawable.ic_libraries,
                                    action = "Clear Filters", onAction = { chooseUnwatched(false); genre = "" },
                                )
                            } else {
                                EmptyState("This library is empty", text = "Titles added to it on the server show up here.", icon = R.drawable.ic_libraries)
                            }
                        }
                    }
                }
            }
        }
        // A part that fails says so where you are, and is asked for again from there.
        val e = model.error
        if (list != null && e != null) {
            Box(Modifier.align(Alignment.BottomCenter).padding(horizontal = layout.pad).padding(bottom = bottomInset())) { ErrorBox("Couldn’t load more", e, model::again, floating = true) }
        }
        AnimatedVisibility(
            byTitle && !model.stale,
            Modifier.align(Alignment.CenterEnd).padding(top = headerTop(), bottom = bottomInset()),
            enter = fadeIn(MqMotion.fading(MqMotion.base)), exit = fadeOut(MqMotion.fading()), label = "letters",
        ) {
            // Where the letter chosen last starts: the focus goes on from there.
            val starts = remember { arrayOfNulls<Int>(1) }
            val place = LocalPlace.current
            val focus = LocalPageFocus.current
            Letters(atTop?.ifEmpty { null } ?: picked, onLeave = { starts[0]?.let { list?.get(it) }?.let { focus?.passes("$place/${it.id}") } == true }) { l ->
                going[0]?.cancel()
                going[0] = scope.launch {
                    val at = model.placeOf(l)?.coerceAtMost(total - 1) ?: return@launch
                    picked = l
                    starts[0] = at
                    grid.scrollToItem(if (at == 0) 0 else HEADS + at)
                }
            }
        }
    }
}

private const val CARD = "card"

/** Genre, order and Unwatched, on one line. On a phone it goes on past the edge when they don't all fit. */
@Composable
private fun LibraryFilters(
    /** Null while they're on their way: the place is kept. */
    genres: List<String>?, genre: String, onGenre: (String) -> Unit,
    sort: Int, onSort: (Int) -> Unit, unwatched: Boolean, onUnwatched: () -> Unit, onShuffle: () -> Unit,
) {
    val layout = LocalMqLayout.current
    Row(
        if (layout.compact) Modifier.pastMargins(layout.pad).horizontalScroll(rememberScrollState()).padding(horizontal = layout.pad) else Modifier,
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
    ) {
        if (SORTS[sort].sortBy == "Random") MqButton("Shuffle Again", onShuffle, small = true, icon = R.drawable.ic_shuffle)
        if (genres == null || genres.isNotEmpty()) {
            val all = genres.orEmpty()
            MqPicker("Genre", listOf("All Genres") + all, (all.indexOf(genre) + 1).coerceAtLeast(0), { onGenre(if (it == 0) "" else all[it - 1]) })
        }
        MqPicker("Sort By", SORTS.map { it.label }, sort, onSort, icon = R.drawable.ic_sort)
        MqChip("Unwatched", unwatched, onUnwatched)
    }
}
