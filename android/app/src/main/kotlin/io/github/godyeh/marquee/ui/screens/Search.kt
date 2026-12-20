package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqTextField
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay

private data class Group(val type: String, val title: String, val landscape: Boolean)

private val GROUPS = listOf(
    Group("Movie", "Movies", false),
    Group("Series", "TV Shows", false),
    Group("BoxSet", "Collections", false),
    Group("Episode", "Episodes", true),
    Group("Person", "People", false),
)

@Composable
fun SearchScreen() {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val layout = LocalMqLayout.current
    var term by rememberSaveable { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Item>?>(null) }
    var loading by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf("") }
    var attempt by remember { mutableIntStateOf(0) }
    val focus = remember { FocusRequester() }
    val q = term.trim()

    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }

    // Search as you type, 300 ms after the last key. Re-runs after watched/favourite changes.
    LaunchedEffect(q, app.refreshKey, attempt) {
        if (q.length < 2) {
            results = null
            failed = ""
            loading = false
            return@LaunchedEffect
        }
        loading = true
        delay(300)
        try {
            val r = coroutineScope {
                val items = async { jf.search(q, 60).items }
                val people = async { runCatching { jf.searchPeople(q) }.getOrDefault(emptyList()) }
                items.await() + people.await()
            }
            results = r
            failed = ""
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Don't call a failed search "no results": say it failed and offer to try again.
            results = null
            failed = e.message ?: e.toString()
        } finally {
            loading = false
        }
    }

    val list = rememberLazyListState()
    ScrollTopOn(Routes.SEARCH, list)
    Page {
        LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
            item("title") { PageTitle("Search") }
            item("box") {
                Row(Modifier.fillMaxWidth().padding(horizontal = layout.pad, vertical = MqSpace.sp2), verticalAlignment = Alignment.CenterVertically) {
                    MqTextField(
                        term, { term = it }, "Search your library",
                        placeholder = "Movies, shows, episodes, people…",
                        imeAction = ImeAction.Search,
                        leading = { Icon(painterResource(R.drawable.ic_search), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(18.dp)) },
                        modifier = Modifier.weight(1f).focusRequester(focus),
                        trailing = {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                if (loading) CircularProgressIndicator(Modifier.size(18.dp).semantics { contentDescription = "Searching" }, color = MqColor.muted, strokeWidth = 2.dp)
                                if (term.isNotEmpty()) MqIconButton(R.drawable.ic_close, "Clear search", { term = ""; runCatching { focus.requestFocus() } })
                            }
                        },
                    )
                }
            }
            if (failed.isNotEmpty() && q.length >= 2) {
                item("err") { ErrorBox("Search didn't work.", failed, { attempt++ }, Modifier.padding(horizontal = layout.pad)) }
            }
            if (results == null && q.length < 2) item("hint") { EmptyState("Search your library", text = "Find movies, shows, episodes and people.", icon = R.drawable.ic_search) }
            val r = results
            if (r != null && r.isEmpty() && !loading) item("none") { EmptyState("No results", text = "Nothing matches “$q”. Check the spelling, or try fewer words.", icon = R.drawable.ic_search) }
            if (r != null) {
                items(GROUPS, key = { it.type }) { g -> CardRow(g.title, r.filter { it.type == g.type }, landscape = g.landscape) }
            }
        }
    }
}

