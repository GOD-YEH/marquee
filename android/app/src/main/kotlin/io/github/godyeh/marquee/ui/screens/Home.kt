package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.RANDOM
import io.github.godyeh.marquee.core.choosePicks
import io.github.godyeh.marquee.core.continueWatching
import io.github.godyeh.marquee.core.fromLastTime
import io.github.godyeh.marquee.core.isDone
import io.github.godyeh.marquee.core.picksAround
import io.github.godyeh.marquee.core.rememberPicks
import io.github.godyeh.marquee.core.removal
import io.github.godyeh.marquee.core.toAsk
import io.github.godyeh.marquee.core.watchlist
import io.github.godyeh.marquee.ui.Arrives
import io.github.godyeh.marquee.ui.KeepsPlace
import io.github.godyeh.marquee.ui.Load
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.SUPPORTED_LIBRARIES
import io.github.godyeh.marquee.ui.ScreenHeader
import io.github.godyeh.marquee.ui.ScreenStore
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.Hero
import io.github.godyeh.marquee.ui.components.LibraryTiles
import io.github.godyeh.marquee.ui.components.RowHead
import io.github.godyeh.marquee.ui.components.SkeletonHero
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.components.SkeletonTiles
import io.github.godyeh.marquee.ui.components.StageHome
import io.github.godyeh.marquee.ui.components.heroHeight
import io.github.godyeh.marquee.ui.components.heroOverlap
import io.github.godyeh.marquee.ui.components.leavesOver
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
    val cards = watching.data?.let { l -> remember(l, app.takenOut.toList()) { continueWatching(l.halfway, l.next, l.removed + app.takenOut) } }
    val later = rememberWatchlist(cards.orEmpty())
    /** The pick that's up, by its id. */
    var showing by rememberSaveable { mutableStateOf<String?>(null) }
    val picks = rememberPicks { showing }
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
    // A TV's rows are on a stage of their own (Stage.kt). A server with nothing on it has none.
    val stage = viewModel<ScreenStore>().stage.takeIf { layout.tv && !nothing }
    // Nothing to pick from, and nothing that may still come.
    val bare = featured.isEmpty() && (!picks.loading || failed != null || nothing)
    // A TV's header leaves the rows their room, but not what's first on the page: without picks the first row, or what there's to say about the server.
    var onNote by remember { mutableStateOf(false) }
    ScreenHeader(if (stage != null) (solid || stage.down && !bare) && !onNote else solid, overArt = featured.isNotEmpty())

    val height = heroHeight()
    val heightPx = with(LocalDensity.current) { height.toPx() }
    val ready = cards != null || !watching.loading
    val saves = later.isNotEmpty() && ready
    KeepsPlace(list, listOfNotNull("hero".takeIf { stage == null }, "failed".takeIf { failed != null }, "continue", "watchlist".takeIf { saves }) + latest.map { (v) -> "latest-" + v.id } + "tiles")
    val scrolled = { if (list.firstVisibleItemIndex == 0) list.firstVisibleItemScrollOffset.toFloat() else heightPx }
    // Content types let a row scrolling in reuse the composition of one that scrolled out.
    val rows: LazyListScope.() -> Unit = {
        if (failed != null) {
            item("failed", contentType = "note") {
                DisposableEffect(Unit) { onDispose { onNote = false } }
                val leaves = if (onNote) Modifier else Modifier.leavesOver(list, "failed")
                Box(Modifier.onFocusChanged { onNote = it.hasFocus }.makesRoom(this).then(leaves).padding(horizontal = layout.pad).padding(bottom = rowGap())) {
                    if (saved > 0) OfflineNote(saved, app::reload)
                    else if (watching.data != null) ErrorBox("Couldn’t reach your server", if (away) AWAY else "What you see is from last time. $failed", app::reload)
                    else ErrorBox("Couldn’t load your library", failed, app::reload)
                }
            }
        }
        item("continue", contentType = "landscape-row") {
            Arrives(watching.data != null || !watching.loading, Modifier.makesRoom(this, fades = false).leavesOver(list, "continue"), waiting = { SkeletonRow("Continue Watching", landscape = true) }) {
                val lists = watching.data ?: return@Arrives
                CardRow("Continue Watching", cards.orEmpty(), landscape = true, playOnClick = true, onRemove = { app.takeOut(removal(it, lists.halfway, lists.next)) })
            }
        }
        if (saves) {
            item("watchlist", contentType = "poster-row") { CardRow("Watchlist", later, Modifier.makesRoom(this).leavesOver(list, "watchlist")) }
        }
        items(latest, key = { (v) -> "latest-" + v.id }, contentType = { "poster-row" }) { (v, load) ->
            Latest(v, load, quiet = failed != null, Modifier.makesRoom(this, fades = false).leavesOver(list, "latest-" + v.id))
        }
        if (libs == null && app.viewsError == null) item("waiting", contentType = "poster-row") { SkeletonRow() }
        // On a TV they're in the header, one press away from anywhere.
        if (!layout.tv && !nothing && (libs != null || app.viewsError == null)) {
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
    if (stage != null) {
        StageHome(stage, list, height, start = if (bare) null else height - heroOverlap(), note = failed != null, hero = { quiet ->
            if (!bare) Arrives(featured.isNotEmpty(), waiting = { SkeletonHero(height) }) { Hero(featured, showing, onShow = { showing = it }, height, scrolled, quiet = quiet) }
        }, rows)
        return
    }
    LazyColumn(state = list, contentPadding = listPadding(underHeader = true), modifier = Modifier.fillMaxSize()) {
        item("hero", contentType = "hero") {
            if (bare) {
                Spacer(Modifier.height(headerTop() + MqSpace.sp8))
            } else {
                // The rows start a little way up into it, so it's drawn taller than the room it takes.
                Arrives(featured.isNotEmpty(), Modifier.height(height - heroOverlap()).wrapContentHeight(Alignment.Top, unbounded = true), waiting = { SkeletonHero(height) }) {
                    Hero(featured, showing, onShow = { showing = it }, height, scrolled)
                }
            }
        }
        rows()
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

/** What's saved for later (core, Watchlist.kt), without what's in Continue Watching. What changes here shows at once. */
@Composable
private fun rememberWatchlist(watching: List<Item>): List<Item> {
    val app = LocalApp.current
    val jf = LocalJf.current
    val load = rememberLoad("home.watchlist", kept = true) { jf.saved() }
    val all = app.titles.current((app.savedHere + load.data.orEmpty()).distinctBy { it.id })
    // What was watched a while ago is off the list, and the server needn't say it again each time. What it said last time may have changed since.
    LaunchedEffect(load.data, load.lastTime) {
        if (load.lastTime) return@LaunchedEffect
        for (it in load.data.orEmpty()) if (it.userData?.isDone(System.currentTimeMillis()) == true) runCatching { jf.setSaved(it.id, null) }
    }
    return remember(all, watching) { watchlist(all, watching) }
}

/**
 * The picks at the top (core, Picks.kt). Home opens with some of what came last time, so there's no wait, and what comes
 * now is for the next time it's come back to. Then the one that's [showing] stays until its time is up; after a reload
 * it makes way at once.
 */
@Composable
private fun rememberPicks(showing: () -> String?): Load<List<Item>> {
    val app = LocalApp.current
    val jf = LocalJf.current
    val me = jf.session.userId
    // How often it was come to: from another page, from the player or from another app.
    var visits by rememberSaveable { mutableIntStateOf(0) }
    LifecycleStartEffect(Unit) {
        visits++
        onStopOrDispose { }
    }
    // A reload of another page is none of this one.
    var heard by remember { mutableIntStateOf(app.asked) }
    var load: Load<List<Item>>? = null

    /** Puts others up. */
    suspend fun change(all: Boolean): List<Item> {
        val random = fromLastTime { jf.items(RANDOM).items }
        val before = app.graph.prefs.picked(me)
        val up = load?.data.orEmpty()
        return picksAround(up, up.find { it.id == showing() }.takeUnless { all }, choosePicks(random, before))
            .also { app.graph.prefs.setPicked(me, rememberPicks(before, it)) }
    }
    load = rememberLoad("home.picks", refresh = app.refreshKey + visits.coerceAtLeast(1), before = { change(all = true) }) {
        val here = checkNotNull(load)
        val all = heard != app.asked
        heard = app.asked
        val up = here.data.orEmpty()
        if (up.isNotEmpty() && !here.lastTime) {
            here.set(change(all))
        } else if (up.isNotEmpty()) {
            // Some may be gone from the server since last time.
            val still = jf.items(mapOf("ids" to up.joinToString(",") { it.id })).items.associateBy { it.id }
            val left = up.mapNotNull { still[it.id] }
            // None at all: they're up until others are here, or there'd be nothing in between.
            if (left.isEmpty()) {
                jf.items(RANDOM)
                return@rememberLoad change(all = true)
            }
            here.set(left)
        }
        jf.items(RANDOM)
        here.data?.ifEmpty { null } ?: change(all = true)
    }
    return load
}
