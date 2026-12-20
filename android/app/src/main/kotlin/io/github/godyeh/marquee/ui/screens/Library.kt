package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.data.Prefs
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.ScreenStore
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.ItemCard
import io.github.godyeh.marquee.ui.components.MqChip
import io.github.godyeh.marquee.ui.components.MqSelect
import io.github.godyeh.marquee.ui.components.SkeletonGrid
import io.github.godyeh.marquee.ui.components.gridColumns
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSpace
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch

internal data class Sort(val label: String, val sortBy: String, val order: String)

internal val SORTS = listOf(
    Sort("Title", "SortName", "Ascending"),
    Sort("Recently Added", "DateCreated,SortName", "Descending"),
    Sort("Release Date", "PremiereDate,ProductionYear,SortName", "Descending"),
    Sort("Rating", "CommunityRating,SortName", "Descending"),
    Sort("Random", "Random", "Ascending"),
)

private const val PAGE = 60

internal fun typesFor(collectionType: String?): Map<String, Any?> = when (collectionType) {
    "movies" -> mapOf("includeItemTypes" to "Movie", "recursive" to true)
    "tvshows" -> mapOf("includeItemTypes" to "Series", "recursive" to true)
    "boxsets" -> mapOf("includeItemTypes" to "BoxSet", "recursive" to true)
    else -> mapOf("recursive" to false)
}

/** Paged grid state for one library and filter set. Kept while the screen is on the back stack. */
class LibraryPager {
    var items by mutableStateOf<List<Item>>(emptyList())
    var total by mutableStateOf<Int?>(null)
    var loading by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var key: String? = null
    var job: Job? = null
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LibraryScreen(id: String, title: String, collectionType: String?) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val layout = LocalMqLayout.current
    val prefs = app.graph.prefs
    val saved = remember(id) { prefs.library(id) }
    var sort by rememberSaveable(id) { mutableStateOf(saved.sort.coerceIn(SORTS.indices)) }
    var unwatched by rememberSaveable(id) { mutableStateOf(saved.unwatched) }
    var genre by rememberSaveable(id) { mutableStateOf("") }
    val isFolder = collectionType !in setOf("movies", "tvshows", "boxsets")

    LaunchedEffect(sort, unwatched) { prefs.setLibrary(id, Prefs.LibraryPrefs(sort, unwatched)) }

    val genres = rememberLoad("lib.genres", id) { if (isFolder) emptyList() else jf.genres(id) }

    val store: ScreenStore = viewModel()
    val pager = remember(store, id) { store.loads.getOrPut("pager.$id") { LibraryPager() } as LibraryPager }
    val key = "$sort|$unwatched|$genre|${app.refreshKey}"

    fun loadMore(reset: Boolean) {
        if (!reset && (pager.loading || (pager.total != null && pager.items.size >= pager.total!!))) return
        pager.job?.cancel()
        val start = if (reset) 0 else pager.items.size
        val s = SORTS[sort]
        val wasBackground = reset && pager.items.isNotEmpty() && pager.key?.substringBeforeLast('|') == key.substringBeforeLast('|')
        if (reset && !wasBackground) {
            pager.items = emptyList()
            pager.total = null
        }
        pager.key = key
        pager.loading = true
        pager.error = null
        pager.job = store.viewModelScope.launch {
            try {
                val r = jf.items(
                    mapOf(
                        "parentId" to id, "sortBy" to s.sortBy, "sortOrder" to s.order,
                        "startIndex" to start, "limit" to if (wasBackground) pager.items.size.coerceAtLeast(PAGE) else PAGE,
                        "filters" to if (unwatched) "IsUnplayed" else null,
                        "genres" to genre.ifEmpty { null },
                        "enableTotalRecordCount" to true,
                    ) + typesFor(collectionType),
                )
                pager.items = if (reset) r.items else pager.items + r.items
                pager.total = r.totalRecordCount
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // A background refresh that fails keeps what's on screen (§6).
                if (!wasBackground) pager.error = e.message ?: "Something went wrong."
            } finally {
                pager.loading = false
            }
        }
    }

    LaunchedEffect(key) { if (pager.key != key) loadMore(reset = true) }

    val grid = rememberLazyGridState()
    ScrollTopOn(Routes.library(id, title, collectionType), grid)
    LaunchedEffect(grid) {
        snapshotFlow { grid.layoutInfo.let { (it.visibleItemsInfo.lastOrNull()?.index ?: 0) >= it.totalItemsCount - 12 } }
            .distinctUntilChanged()
            .filter { it }
            .collect { if (pager.items.isNotEmpty()) loadMore(reset = false) }
    }

    Page {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val cols = gridColumns(maxWidth - layout.pad * 2, layout.posterW)
            LazyVerticalGrid(
                columns = GridCells.Fixed(cols),
                state = grid,
                contentPadding = PaddingValues(start = layout.pad, end = layout.pad, top = headerTop() + MqSpace.sp4, bottom = bottomInset() + MqSpace.sp12),
                horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
                verticalArrangement = Arrangement.spacedBy(MqSpace.sp5),
                modifier = Modifier.fillMaxSize(),
            ) {
                item(span = { GridItemSpan(maxLineSpan) }, key = "head") {
                    PageTitle(title, pager.total?.let { countLabel(it, "item") }, padded = false)
                }
                item(span = { GridItemSpan(maxLineSpan) }, key = "filters") {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                        val g = genres.data.orEmpty()
                        if (!isFolder && g.isNotEmpty()) {
                            MqSelect("Genre", listOf("All Genres") + g, (g.indexOf(genre) + 1).coerceAtLeast(0), { genre = if (it == 0) "" else g[it - 1] })
                        }
                        MqSelect("Sort by", SORTS.map { it.label }, sort, { sort = it })
                        MqChip("Unwatched", unwatched, { unwatched = !unwatched })
                    }
                }
                pager.error?.let { e ->
                    item(span = { GridItemSpan(maxLineSpan) }, key = "err") {
                        ErrorBox("Couldn't load this library.", e, { loadMore(reset = true) })
                    }
                }
                items(pager.items, key = { it.id }) { ItemCard(it, layout.posterW, modifier = Modifier.fillMaxWidth()) }
                if (!pager.loading && pager.total == 0) {
                    item(span = { GridItemSpan(maxLineSpan) }, key = "empty") {
                        if (unwatched || genre.isNotEmpty()) {
                            EmptyState("Nothing matches these filters", text = "Clear them to see everything in this library.", icon = R.drawable.ic_libraries, action = "Clear Filters", onAction = { unwatched = false; genre = "" })
                        } else {
                            EmptyState("This library is empty", text = "Titles added to it on the server show up here.", icon = R.drawable.ic_libraries)
                        }
                    }
                }
                if (pager.loading && pager.items.isEmpty() && pager.error == null) {
                    item(span = { GridItemSpan(maxLineSpan) }, key = "sk") { SkeletonGrid(padded = false) }
                }
                if (pager.loading && pager.items.isNotEmpty()) {
                    item(span = { GridItemSpan(maxLineSpan) }, key = "more") {
                        Box(Modifier.fillMaxWidth().padding(MqSpace.sp6), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(Modifier.size(24.dp), color = MqColor.muted, strokeWidth = 2.dp)
                        }
                    }
                }
            }
        }
    }
}
