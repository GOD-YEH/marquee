package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.arriving
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.rememberArrival
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

private class FavGroup(val title: String, val landscape: Boolean, vararg val types: String)

private val FAV_GROUPS = listOf(
    FavGroup("Movies", false, "Movie"),
    FavGroup("TV Shows", false, "Series", "Season"),
    FavGroup("Episodes", true, "Episode"),
    FavGroup("Collections", false, "BoxSet"),
    FavGroup("Videos", true, "Video", "MusicVideo"),
    FavGroup("People", false, "Person"),
)

/** Episodes in watching order: by show, then season, then episode. */
private val BY_EPISODE = compareBy<Item>({ it.seriesName.orEmpty().lowercase() }, { it.parentIndexNumber ?: 0 }, { it.indexNumber ?: 0 })

@Composable
fun FavoritesScreen() {
    val jf = LocalJf.current
    val load: suspend () -> List<Item> = {
        coroutineScope {
            val items = async { jf.favorites() }
            val people = async { runCatching { jf.favoritePeople() }.getOrDefault(emptyList()) }
            items.await() + people.await()
        }
    }
    // Last time's until the server answers; when that was none, there may be some by now.
    val fav = rememberLoad("favorites", before = { load().ifEmpty { throw NoSuchElementException() } }, loader = load)
    val all = fav.data
    val groups = remember(all) {
        FAV_GROUPS.map { g -> g to all.orEmpty().filter { it.type in g.types }.let { if ("Episode" in g.types) it.sortedWith(BY_EPISODE) else it } }
    }
    val list = rememberLazyListState()
    ScrollTopOn(Routes.FAVORITES, list)
    ListHeader(list, "Favorites")
    val come = rememberArrival(all != null)
    LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
        item("title") { PageTitle("Favorites", all?.takeIf { it.isNotEmpty() }?.let { countLabel(it.size, "item") } ?: "") }
        fav.error?.let { e -> item("failed") { Box(Modifier.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load your favorites.", e, fav::reload) } } }
        if (all == null && fav.loading) {
            item("waiting") { SkeletonRow("Movies") }
            item("waiting too") { SkeletonRow("TV Shows") }
        }
        if (all?.isEmpty() == true) {
            item("empty") {
                Box(Modifier.arriving(come)) {
                    EmptyState("No favorites yet", text = "Add movies, shows and episodes with the heart on their pages, and they’ll be here.", icon = R.drawable.ic_heart)
                }
            }
        }
        items(groups, key = { (g) -> g.title }, contentType = { "row" }) { (g, items) -> CardRow(g.title, items, Modifier.arriving(come), landscape = g.landscape) }
    }
}
