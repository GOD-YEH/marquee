package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

private data class FavGroup(val types: Set<String>, val title: String, val landscape: Boolean)

private val FAV_GROUPS = listOf(
    FavGroup(setOf("Movie"), "Movies", false),
    FavGroup(setOf("Series"), "TV Shows", false),
    FavGroup(setOf("Episode"), "Episodes", true),
    FavGroup(setOf("BoxSet"), "Collections", false),
    FavGroup(setOf("Video", "MusicVideo"), "Videos", true),
    FavGroup(setOf("Person"), "People", false),
)

@Composable
fun FavoritesScreen() {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val layout = LocalMqLayout.current
    val fav = rememberLoad("favorites", refresh = app.refreshKey) {
        coroutineScope {
            val items = async { jf.favorites() }
            val people = async { runCatching { jf.favoritePeople() }.getOrDefault(emptyList()) }
            items.await() + people.await()
        }
    }
    val all = fav.data.orEmpty()
    val list = rememberLazyListState()
    ScrollTopOn(Routes.FAVORITES, list)
    Page {
        LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
            item("title") { PageTitle("Favorites", fav.data?.let { countLabel(all.size, "item") }) }
            if (fav.loading && fav.data == null) item("sk") { SkeletonRow() }
            fav.error?.let { e -> item("err") { ErrorBox("Couldn't load your favorites.", e, { fav.reload() }, Modifier.padding(horizontal = layout.pad)) } }
            if (fav.data != null && all.isEmpty()) {
                item("empty") { EmptyState("No favorites yet", text = "Add movies, shows and episodes with the heart on their pages, and they'll be here.", icon = R.drawable.ic_heart) }
            }
            items(FAV_GROUPS, key = { it.title }) { g ->
                var items = all.filter { it.type in g.types }
                // Episodes in watching order: by show, then season, then episode.
                if ("Episode" in g.types) {
                    items = items.sortedWith(compareBy({ it.seriesName.orEmpty() }, { it.parentIndexNumber ?: 0 }, { it.indexNumber ?: 0 }))
                }
                CardRow(g.title, items, landscape = g.landscape)
            }
        }
    }
}
