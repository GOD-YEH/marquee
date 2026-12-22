package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.zIndex
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.formatDate
import io.github.godyeh.marquee.ui.Flight
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.arriving
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.Clamp
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.ItemCard
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.SeenPicture
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.components.SkeletonGrid
import io.github.godyeh.marquee.ui.components.gridColumns
import io.github.godyeh.marquee.ui.components.gridGap
import io.github.godyeh.marquee.ui.components.gridRowGap
import io.github.godyeh.marquee.ui.flies
import io.github.godyeh.marquee.ui.rememberArrival
import io.github.godyeh.marquee.ui.rememberFlight
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqRadius
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

/** "Born Mar 4, 1978 in Bergen, Norway", and when they died. */
private fun life(p: Item): String {
    val born = formatDate(p.premiereDate).takeIf { it.isNotEmpty() }?.let { d -> "Born $d" + p.productionLocations.firstOrNull()?.takeIf { it.isNotEmpty() }?.let { " in $it" }.orEmpty() }
    val died = formatDate(p.endDate).takeIf { it.isNotEmpty() }?.let { "Died $it" }
    return listOfNotNull(born, died).joinToString(" · ")
}

private fun LazyGridScope.whole(key: String, content: @Composable () -> Unit) = item(key, span = { GridItemSpan(maxLineSpan) }, contentType = key) { content() }

@Composable
fun PersonScreen(id: String, title: String) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val known = remember(id) { app.titles.store.known(id) }
    val person = rememberLoad("person", id, refresh = 0, kept = true) { jf.item(id) }
    val credits = rememberLoad("credits", id, kept = true) { jf.personCredits(id) }
    val p = person.data ?: known?.takeIf { it.whole }?.item
    val flight = rememberFlight(MqRadius.sm)
    val grid = rememberLazyGridState()
    ScrollTopOn(Routes.person(id, title), grid)
    GridHeader(grid, title)
    val come = rememberArrival(credits.data != null)

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val gap = gridGap()
        val titles = remember(credits.data) { credits.data.orEmpty().distinctBy { it.id } }
        val words = Modifier.graphicsLayer { alpha = flight.body }
        LazyVerticalGrid(
            columns = GridCells.Fixed(gridColumns(maxWidth - layout.pad * 2, layout.posterW, gap)),
            state = grid,
            contentPadding = PaddingValues(start = layout.pad, end = layout.pad, top = headerTop() + pageTop(), bottom = bottomInset() + MqSpace.sp12),
            horizontalArrangement = Arrangement.spacedBy(gap),
            modifier = Modifier.fillMaxSize(),
        ) {
            // Over what follows it: the photo crosses the page on its way here from where it was tapped.
            item("head", span = { GridItemSpan(maxLineSpan) }, contentType = "head") { Box(Modifier.zIndex(1f)) { PersonHead(id, title, p, loading = person.loading, flight) } }
            person.error?.takeIf { p == null }?.let { e -> whole("failed") { ErrorBox("Couldn’t load more about $title.", e, person::reload) } }
            whole("section") {
                Text(
                    "In Your Library", style = MaterialTheme.typography.headlineMedium, color = MqColor.text,
                    modifier = words.padding(bottom = MqSpace.sp4).semantics { heading() },
                )
            }
            if (credits.data == null) {
                whole("waiting") {
                    val e = credits.error
                    if (e != null) ErrorBox("Couldn’t load $title’s titles.", e, credits::reload) else SkeletonGrid(words, rows = 2)
                }
            } else if (titles.isEmpty()) {
                whole("empty") { EmptyState("Not in your library", text = "None of the movies or shows with $title are in your library.") }
            }
            items(titles, key = { it.id }, contentType = { "card" }) { ItemCard(it, words.fillMaxWidth().arriving(come).padding(bottom = gridRowGap())) }
        }
    }
}

@Composable
private fun PersonHead(id: String, name: String, p: Item?, loading: Boolean, flight: Flight) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val body = MaterialTheme.typography.bodyLarge.copy(lineHeight = 1.6.em)
    val words = Modifier.graphicsLayer { alpha = flight.body }
    val more = @Composable { m: Modifier ->
        val overview = p?.overview
        when {
            !overview.isNullOrBlank() -> Clamp(overview, 5, body, MqColor.text2, m.padding(top = MqSpace.sp4))
            p == null && loading -> Column(m.padding(top = MqSpace.sp4).clearAndSetSemantics {}, verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                listOf(1f, 0.96f, 0.98f, 0.6f).forEach { SkeletonBox(Modifier.fillMaxWidth(it).height(12.dp)) }
            }
        }
    }
    Column(Modifier.padding(bottom = if (layout.compact) MqSpace.sp6 else 36.dp)) {
        Row(Modifier.zIndex(1f), horizontalArrangement = Arrangement.spacedBy(if (layout.compact) MqSpace.sp4 else MqSpace.sp8)) {
            Box(Modifier.zIndex(1f).width(if (layout.compact) 112.dp else 180.dp).aspectRatio(2f / 3f)) {
                Box(Modifier.fillMaxSize().flies(flight)) {
                    val came = flight.carried?.art
                    Artwork(p?.let { jf.primary(it) } ?: came, Modifier.fillMaxSize(), shape = null, fallback = if (p != null) name else null)
                    SeenPicture(came, Modifier.fillMaxSize().graphicsLayer { alpha = flight.cover })
                }
            }
            Column(words.weight(1f)) {
                val style = MaterialTheme.typography.displayMedium
                Text(name, style = if (layout.compact) style.copy(fontSize = MqType.phoneTitle) else style, color = MqColor.text, modifier = Modifier.semantics { heading() })
                Column(Modifier.padding(top = MqSpace.sp1), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                    if (p != null) {
                        life(p).takeIf { it.isNotEmpty() }?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = MqColor.muted) }
                        // Watched means nothing for a person; a favorite does.
                        val now = app.titles.current(p)
                        MqButton(
                            if (now.isFavorite) "Favorite" else "Add to Favorites", { app.setFavorite(now, !now.isFavorite) }, small = true,
                            icon = if (now.isFavorite) R.drawable.ic_heart_filled else R.drawable.ic_heart, lit = if (now.isFavorite) MqColor.fav else null,
                        )
                    }
                }
                if (!layout.compact) more(Modifier.width(680.dp))
            }
        }
        if (layout.compact) more(words)
    }
}
