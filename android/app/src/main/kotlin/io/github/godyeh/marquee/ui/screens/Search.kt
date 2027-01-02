package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.ui.Arrives
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.ScreenStore
import io.github.godyeh.marquee.ui.WENT_WRONG
import io.github.godyeh.marquee.ui.arriving
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.FailedPage
import io.github.godyeh.marquee.ui.components.LocalOnOpen
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqChip
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqSpinner
import io.github.godyeh.marquee.ui.components.MqTextField
import io.github.godyeh.marquee.ui.components.RowHead
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.components.rowGap
import io.github.godyeh.marquee.ui.rememberArrival
import io.github.godyeh.marquee.ui.rememberHeld
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.waits
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private data class Group(val type: String, val title: String, val landscape: Boolean = false)

private val GROUPS = listOf(
    Group("Movie", "Movies"), Group("Series", "TV Shows"), Group("BoxSet", "Collections"), Group("Episode", "Episodes", landscape = true), Group("Person", "People"),
)

/** How long typing rests before it's searched for. */
private const val REST_MS = 250L

/** One letter finds half the library; one Chinese or Japanese character is a word. */
internal fun enoughToSearch(q: String): Boolean = q.length >= 2 || q.any { it.code > 0x24F }

private class Found(val q: String, val items: List<Item>)

/** What was found, and for which words: it stays, dimmed, while the next search is on its way. */
@Stable
private class SearchModel(private val jf: Jellyfin, private val scope: CoroutineScope) {
    var found by mutableStateOf<Found?>(null)
        private set
    var failed by mutableStateOf<String?>(null)
        private set
    private var asked: String? = null
    private var seen: Int? = null
    private var seenAsked = 0
    private var job: Job? = null

    fun look(q: String) {
        if (q != asked) search(q, REST_MS)
    }

    fun again() {
        asked?.let { search(it, 0) }
    }

    /** The server is back: a search that failed, or was still on its way, is tried again. A reload ([times]) does it for any. */
    fun refreshed(key: Int, times: Int) {
        val before = seen
        val reload = seenAsked != times
        seen = key
        seenAsked = times
        if (before != null && before != key && (reload || found?.q != asked)) again()
    }

    private fun search(q: String, rest: Long) {
        asked = q
        job?.cancel()
        failed = null
        if (!enoughToSearch(q)) {
            found = null
            return
        }
        job = scope.launch {
            delay(rest)
            try {
                val items = coroutineScope {
                    val titles = async { jf.search(q, 60).items }
                    val people = async { runCatching { jf.searchPeople(q) }.getOrDefault(emptyList()) }
                    titles.await() + people.await()
                }
                found = Found(q, items)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // A failed search isn't "no results": say it failed and offer to try again.
                found = null
                failed = e.message ?: WENT_WRONG
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SearchScreen() {
    val app = LocalApp.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val prefs = app.graph.prefs
    // Opens where the last search of this session left off.
    var term by rememberSaveable { mutableStateOf(app.searched) }
    val q = term.trim()
    val store: ScreenStore = viewModel()
    val model = remember(store) { store.loads.getOrPut("search") { SearchModel(jf, store.viewModelScope) } as SearchModel }
    LaunchedEffect(model, q) { model.look(q) }
    LaunchedEffect(jf) { jf.readyNames() }
    LaunchedEffect(model, app.refreshKey) { model.refreshed(app.refreshKey, app.asked) }
    LaunchedEffect(term) { app.searched = term }
    var recent by remember { mutableStateOf(prefs.searches(jf.session.userId)) }

    val focus = remember { FocusRequester() }
    val focused = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    // The keyboard goes, and with a remote the next thing to choose is what was found, once it's there.
    val keys = LocalInputModeManager.current
    val firstRow = remember { FocusRequester() }
    var toFound by remember { mutableStateOf(false) }
    val putAway = {
        keyboard?.hide()
        if (keys.inputMode == InputMode.Keyboard) toFound = true else focused.clearFocus()
    }
    // Opens ready to type; not on coming back to it, and not over something that was found before.
    var opened by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (!opened && term.isEmpty()) runCatching { focus.requestFocus() }
        opened = true
    }

    // Before anything is typed: some movies and shows not started yet, for when there's nothing in mind. The same ones until the page is opened anew.
    val ideas = listOf("Unwatched Movies" to "Movie", "Unwatched Shows" to "Series").map { (title, type) ->
        key(type) {
            title to rememberLoad("search.ideas", type, refresh = 0) {
                jf.items(mapOf("recursive" to true, "includeItemTypes" to type, "sortBy" to "Random", "limit" to 20, "imageTypes" to "Primary", "isPlayed" to false))
                    .items.filter { progressPct(it) == 0.0 }
            }
        }
    }

    val list = rememberLazyListState()
    ScrollTopOn(Routes.SEARCH, list)
    ListHeader(list, "Search")
    // Looking through what was found: the keyboard makes room.
    val dragged by list.interactionSource.collectIsDraggedAsState()
    LaunchedEffect(dragged) { if (dragged) keyboard?.hide() }

    val found = model.found
    val failed = model.failed
    val searching = enoughToSearch(q) && failed == null && found?.q != q
    val busy = rememberHeld(searching, 150)
    val come = rememberArrival(found != null)
    LaunchedEffect(toFound, searching) {
        if (!toFound || searching) return@LaunchedEffect
        withFrameNanos {}
        if (found?.items?.isNotEmpty() == true) runCatching { firstRow.requestFocus(FocusDirection.Down) }
        toFound = false
    }
    LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize().imePadding()) {
        item("title") { PageTitle("Search") }
        item("box") {
            MqTextField(
                term, { term = it }, "Search your library",
                placeholder = "Movies, shows, episodes, people…",
                imeAction = ImeAction.Search,
                onIme = putAway,
                leading = { Icon(painterResource(R.drawable.ic_search), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(18.dp)) },
                trailing = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (busy) MqSpinner(Modifier.semantics { contentDescription = "Searching" }, 18.dp)
                        if (term.isEmpty()) Spacer(Modifier.width(MqSpace.sp3))
                        else MqIconButton(R.drawable.ic_close, "Clear Search", { term = ""; runCatching { focus.requestFocus() } }, iconSize = 18.dp)
                    }
                },
                modifier = Modifier
                    .padding(horizontal = layout.pad)
                    .padding(bottom = if (layout.compact) MqSpace.sp6 else MqSpace.sp8)
                    .widthIn(max = 640.dp)
                    .fillMaxWidth()
                    .focusRequester(focus),
            )
        }
        if (failed != null) item("failed") { FailedPage("Search didn’t work", failed, model::again) }
        if (!enoughToSearch(q)) {
            if (recent.isNotEmpty()) {
                item("recent") {
                    Column(Modifier.padding(horizontal = layout.pad).padding(bottom = rowGap())) {
                        RowHead("Recent Searches") { MqButton("Clear", { prefs.clearSearches(); recent = emptyList() }, kind = ButtonKind.Link, height = 28.dp) }
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2),
                            modifier = Modifier.padding(top = MqSpace.sp3),
                        ) {
                            recent.forEach { r -> MqChip(r, on = null, onClick = { term = r; putAway() }, icon = R.drawable.ic_clock) }
                        }
                    }
                }
            }
            ideas.forEach { (title, load) ->
                // Nothing is said about ideas that didn't come: they're only ideas.
                if (load.data != null || load.error == null) {
                    item("ideas $title") { Arrives(load.data != null, waiting = { SkeletonRow(title) }) { CardRow(title, load.data.orEmpty()) } }
                }
            }
        }
        if (searching && found == null) item("waiting") { SkeletonRow() }
        if (found != null && found.items.isEmpty()) {
            item("none") {
                Box(Modifier.arriving(come).waits(searching)) {
                    EmptyState("No results", text = "Nothing matches “${found.q}”. Check the spelling, or try fewer words.", icon = R.drawable.ic_search)
                }
            }
        }
        if (found != null) {
            val first = GROUPS.firstOrNull { g -> found.items.any { it.type == g.type } }
            items(GROUPS, key = { it.type }, contentType = { "row" }) { g ->
                // Opening something is what makes a search worth remembering.
                CompositionLocalProvider(LocalOnOpen provides { prefs.rememberSearch(jf.session.userId, found.q) }) {
                    CardRow(g.title, remember(found) { found.items.filter { it.type == g.type } }, (if (g == first) Modifier.focusRequester(firstRow) else Modifier).arriving(come).waits(searching), landscape = g.landscape)
                }
            }
        }
    }
}
