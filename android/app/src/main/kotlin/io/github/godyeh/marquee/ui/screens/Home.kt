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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.continueWatching
import io.github.godyeh.marquee.core.fromLastTime
import io.github.godyeh.marquee.core.removal
import io.github.godyeh.marquee.core.toAsk
import io.github.godyeh.marquee.ui.Arrives
import io.github.godyeh.marquee.ui.Load
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.SUPPORTED_LIBRARIES
import io.github.godyeh.marquee.ui.ScreenHeader
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.Hero
import io.github.godyeh.marquee.ui.components.LibraryTiles
import io.github.godyeh.marquee.ui.components.RowHead
import io.github.godyeh.marquee.ui.components.SkeletonHero
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.components.SkeletonTiles
import io.github.godyeh.marquee.ui.components.heroHeight
import io.github.godyeh.marquee.ui.components.heroOverlap
import io.github.godyeh.marquee.ui.components.rowGap
import io.github.godyeh.marquee.ui.makesRoom
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay

/** What Home says without the server and without downloads. */
private const val AWAY = "What you see is from last time. Marquee keeps trying."

/** The server is away, and for longer than a moment: a request that didn't get through moves nothing on the page. */
@Composable
private fun rememberAway(): Boolean {
    val offline = LocalApp.current.graph.connection.offline
    var away by remember { mutableStateOf(offline) }
    LaunchedEffect(offline) {
        if (offline) delay(HICCUP_MS)
        away = offline
    }
    return away
}

private const val HICCUP_MS = 1500L

@Composable
fun HomeScreen() {
    val app = LocalApp.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val libs = app.views?.filter { it.collectionType in SUPPORTED_LIBRARIES }

    val watching = rememberWatching()
    val picks = rememberPicks()
    // Asked for here rather than by each row, so they're ready before they scroll into view.
    val latest = libs.orEmpty().filter { it.collectionType != "boxsets" }.map { v ->
        key(v.id) { v to rememberLoad("home.latest", v.id, kept = true) { jf.latest(v.id) } }
    }

    val saved = app.graph.downloads.entries.count { it.done }
    // Also when nothing failed because all of it could be shown from last time.
    val away = rememberAway()
    val failed = app.viewsError ?: watching.error ?: AWAY.takeIf { away }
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
                Spacer(Modifier.height(headerTop() + MqSpace.sp8))
            } else {
                // The rows start a little way up into it, so it's drawn taller than the room it takes.
                Arrives(featured.isNotEmpty(), Modifier.height(height - heroOverlap()).wrapContentHeight(Alignment.Top, unbounded = true), waiting = { SkeletonHero(height) }) {
                    Hero(featured, height, scrolled = { if (list.firstVisibleItemIndex == 0) list.firstVisibleItemScrollOffset.toFloat() else heightPx })
                }
            }
        }
        if (failed != null) {
            item("failed", contentType = "note") {
                Box(Modifier.makesRoom(this).padding(horizontal = layout.pad).padding(bottom = rowGap())) {
                    if (saved > 0) OfflineNote(saved, app::reload)
                    else if (watching.data != null) ErrorBox("Couldn’t reach your server", if (away) AWAY else "What you see is from last time. $failed", app::reload)
                    else ErrorBox("Couldn’t load your library", failed, app::reload)
                }
            }
        }
        item("continue", contentType = "landscape-row") {
            Arrives(watching.data != null || !watching.loading, Modifier.makesRoom(this, fades = false), waiting = { SkeletonRow("Continue Watching", landscape = true) }) {
                val lists = watching.data ?: return@Arrives
                val cards = remember(lists, app.takenOut.toList()) { continueWatching(lists.halfway, lists.next, lists.removed + app.takenOut) }
                CardRow("Continue Watching", cards, landscape = true, playOnClick = true, onRemove = { app.takeOut(removal(it, lists.halfway, lists.next)) })
            }
        }
        items(latest, key = { (v) -> "latest-" + v.id }, contentType = { "poster-row" }) { (v, load) -> Latest(v, load, quiet = failed != null, Modifier.makesRoom(this, fades = false)) }
        if (libs == null && app.viewsError == null) item("waiting", contentType = "poster-row") { SkeletonRow() }
        if (!nothing && (libs != null || app.viewsError == null)) {
            item("tiles", contentType = "tiles") {
                Column(Modifier.makesRoom(this, fades = false).padding(bottom = rowGap())) {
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

/** What's new in one library. [quiet] leaves out its own error when Home already says the server can't be reached. */
@Composable
private fun Latest(v: Item, load: Load<List<Item>>, quiet: Boolean, modifier: Modifier) {
    val nav = LocalNav.current
    val title = "Recently Added in ${v.name}"
    val items = load.data
    val error = load.error
    if (items == null && error != null) {
        if (!quiet) Box(modifier.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load what’s new in ${v.name}", error, load::reload) }
        return
    }
    Arrives(items != null, modifier, waiting = { SkeletonRow(title) }) {
        CardRow(title, items.orEmpty(), onOpen = { nav.go(Routes.library(v.id, v.name, v.collectionType, recent = true)) })
    }
}

/** What Continue Watching is made of (core, Watching.kt): what was stopped halfway, what comes next, and what was taken out. */
private class Watching(val halfway: List<Item>, val next: List<Item>, val removed: List<String>)

@Composable
private fun rememberWatching(): Load<Watching> {
    val jf = LocalJf.current
    var load: Load<Watching>? = null
    // How many to ask for depends on what was taken out. All of it changes at once: a card that goes makes room for the next.
    suspend fun lists(removed: List<String>) = coroutineScope {
        val next = async { runCatching { jf.nextUp(toAsk(removed)).items } }
        val halfway = jf.resume(toAsk(removed)).items
        val known = load?.data
        // With nothing there yet it doesn't wait for what comes next, which takes some servers a while.
        if (known == null) load?.set(Watching(halfway, emptyList(), removed))
        Watching(halfway, next.await().getOrElse { known?.next.orEmpty() }, removed)
    }
    load = rememberLoad("home.watching", before = { lists(jf.removed()) }) {
        lists(runCatching { jf.removed() }.getOrElse { load?.data?.removed.orEmpty() })
    }
    return load
}

private val PICKS = mapOf(
    "recursive" to true, "includeItemTypes" to "Movie,Series", "sortBy" to "Random", "limit" to 6,
    "imageTypes" to "Backdrop", "isPlayed" to false, "hasOverview" to true,
)

/**
 * The picks at the top: random titles not watched yet, with artwork. Home opens with those of last time,
 * less any watched or removed since, so there's no wait; the server's new ones are for next time. A reload
 * goes by those that are there too: other pictures would come out of nowhere.
 */
@Composable
private fun rememberPicks(): Load<List<Item>> {
    val jf = LocalJf.current
    var load: Load<List<Item>>? = null
    load = rememberLoad("home.picks", refresh = 0, before = { jf.items(PICKS).items }) {
        val last = load?.data ?: runCatching { fromLastTime { jf.items(PICKS).items } }.getOrDefault(emptyList())
        coroutineScope {
            val next = async { runCatching { jf.items(PICKS).items } }
            if (last.isEmpty()) return@coroutineScope next.await().getOrThrow()
            val now = jf.items(mapOf("ids" to last.joinToString(",") { it.id })).items.associateBy { it.id }
            last.mapNotNull { now[it.id] }.filter { !it.played }.ifEmpty { next.await().getOrThrow() }
        }
    }
    return load
}
