package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.fromLastTime
import io.github.godyeh.marquee.ui.Arrives
import io.github.godyeh.marquee.ui.Load
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.SUPPORTED_LIBRARIES
import io.github.godyeh.marquee.ui.ScreenHeader
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.Hero
import io.github.godyeh.marquee.ui.components.LibraryTiles
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.RowHead
import io.github.godyeh.marquee.ui.components.SkeletonHero
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.components.SkeletonTiles
import io.github.godyeh.marquee.ui.components.heroHeight
import io.github.godyeh.marquee.ui.components.heroOverlap
import io.github.godyeh.marquee.ui.components.rowGap
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

@Composable
fun HomeScreen() {
    val app = LocalApp.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val libs = app.views?.filter { it.collectionType in SUPPORTED_LIBRARIES }

    val resume = rememberLoad("home.resume", kept = true) { jf.resume().items }
    val nextUp = rememberLoad("home.nextUp", kept = true) { jf.nextUp().items }
    val picks = rememberPicks()
    // Asked for here rather than by each row, so they're ready before they scroll into view.
    val latest = libs.orEmpty().filter { it.collectionType != "boxsets" }.map { v ->
        key(v.id) { v to rememberLoad("home.latest", v.id, kept = true) { jf.latest(v.id) } }
    }

    // Continue Watching and Next Up are shown together, like most streaming apps: one card for each show.
    val watching = remember(resume.data, nextUp.data) {
        val seen = HashSet<String>()
        (resume.data.orEmpty() + nextUp.data.orEmpty()).filter { seen.add(it.seriesId ?: it.id) }
    }
    val saved = app.graph.downloads.entries.count { it.done }
    val failed = app.viewsError ?: resume.error
    val nothing = libs != null && libs.isEmpty()
    val featured = picks.data.orEmpty()

    val list = rememberLazyListState()
    ScrollTopOn(Routes.HOME, list)
    val solid by rememberSolidHeader(list)
    ScreenHeader(solid, overArt = featured.isNotEmpty())

    val height = heroHeight()
    val heightPx = with(LocalDensity.current) { height.toPx() }
    LazyColumn(state = list, contentPadding = listPadding(underHeader = true), modifier = Modifier.fillMaxSize()) {
        // Content types let a row scrolling in reuse the composition of one that scrolled out.
        item("hero", contentType = "hero") {
            if (featured.isEmpty() && (!picks.loading || failed != null || nothing)) {
                Spacer(Modifier.height(headerTop() + pageTop()))
            } else {
                // The rows start a little way up into it, so it's drawn taller than the room it takes.
                Arrives(featured.isNotEmpty(), Modifier.height(height - heroOverlap()).wrapContentHeight(Alignment.Top, unbounded = true), waiting = { SkeletonHero(height) }) {
                    Hero(featured, height, scrolled = { if (list.firstVisibleItemIndex == 0) list.firstVisibleItemScrollOffset.toFloat() else heightPx })
                }
            }
        }
        if (failed != null) {
            item("failed", contentType = "note") {
                Box(Modifier.padding(horizontal = layout.pad).padding(bottom = rowGap())) {
                    if (saved > 0) OfflineNote(saved, app::reload)
                    else ErrorBox(if (resume.data != null) "Couldn’t reach your server. This is from last time." else "Couldn’t load your library.", failed, app::reload)
                }
            }
        }
        item("continue", contentType = "landscape-row") {
            Arrives(resume.data != null || !resume.loading, Modifier.moves(this), waiting = { SkeletonRow("Continue Watching", landscape = true) }) {
                CardRow("Continue Watching", watching, landscape = true, playOnClick = true)
            }
        }
        items(latest, key = { (v) -> "latest-" + v.id }, contentType = { "poster-row" }) { (v, load) -> Latest(v, load, quiet = failed != null, Modifier.moves(this)) }
        if (libs == null && app.viewsError == null) item("waiting", contentType = "poster-row") { SkeletonRow() }
        if (!nothing && (libs != null || app.viewsError == null)) {
            item("tiles", contentType = "tiles") {
                Column(Modifier.moves(this).padding(bottom = rowGap())) {
                    RowHead("Libraries", Modifier.padding(horizontal = layout.pad))
                    Spacer(Modifier.height(MqSpace.sp3))
                    Arrives(libs != null, waiting = { SkeletonTiles() }) { LibraryTiles(libs.orEmpty()) }
                }
            }
        }
        if (nothing) {
            item("nothing", contentType = "note") {
                EmptyState(
                    "No movies or shows yet", text = "Libraries of movies, shows and other videos on your server show up here.",
                    icon = R.drawable.ic_libraries, action = "Check Again", onAction = app::reload,
                )
            }
        }
    }
}

/** Makes room, or closes up, when a row above it comes or goes. */
private fun Modifier.moves(scope: androidx.compose.foundation.lazy.LazyItemScope): Modifier =
    with(scope) { this@moves.animateItem(fadeInSpec = null, placementSpec = MqMotion.moving(), fadeOutSpec = MqMotion.fading()) }

/** What's new in one library. [quiet] leaves out its own error when Home already says the server can't be reached. */
@Composable
private fun Latest(v: Item, load: Load<List<Item>>, quiet: Boolean, modifier: Modifier) {
    val nav = LocalNav.current
    val title = "Recently Added in ${v.name}"
    val items = load.data
    val error = load.error
    if (items == null && error != null) {
        if (!quiet) Box(modifier.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load what’s new in ${v.name}.", error, load::reload) }
        return
    }
    Arrives(items != null, modifier, waiting = { SkeletonRow(title) }) {
        CardRow(title, items.orEmpty()) {
            MqButton("See All", { nav.go(Routes.library(v.id, v.name, v.collectionType)) }, kind = ButtonKind.Link, small = true)
        }
    }
}

private val PICKS = mapOf(
    "recursive" to true, "includeItemTypes" to "Movie,Series", "sortBy" to "Random", "limit" to 6,
    "imageTypes" to "Backdrop", "isPlayed" to false, "hasOverview" to true,
)

/**
 * The picks at the top: random titles not watched yet, with artwork. Home opens with those of last time,
 * less any watched or removed since, so there's no wait; the server's new ones are for next time.
 */
@Composable
private fun rememberPicks(): Load<List<Item>> {
    val jf = LocalJf.current
    return rememberLoad("home.picks", refresh = 0, before = { jf.items(PICKS).items }) {
        val last = runCatching { fromLastTime { jf.items(PICKS).items } }.getOrDefault(emptyList())
        coroutineScope {
            val next = async { runCatching { jf.items(PICKS).items } }
            if (last.isEmpty()) return@coroutineScope next.await().getOrThrow()
            val now = jf.items(mapOf("ids" to last.joinToString(",") { it.id })).items.associateBy { it.id }
            last.mapNotNull { now[it.id] }.filter { !it.played }.ifEmpty { next.await().getOrThrow() }
        }
    }
}
