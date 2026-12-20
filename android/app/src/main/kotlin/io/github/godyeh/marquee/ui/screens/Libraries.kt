package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.SUPPORTED_LIBRARIES
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace

/** Tiles are at least this wide, as many to a row as fit (the web's .tiles grid). */
private val TileMin = 240.dp

/**
 * Libraries (the phone's tab bar): each library the app can browse as the same wide tile as on
 * Home, as many to a row as fit, so one big tile per row on a phone.
 */
@Composable
fun LibrariesScreen() {
    val app = LocalApp.current
    val layout = LocalMqLayout.current
    val libs = app.views.filter { it.collectionType in SUPPORTED_LIBRARIES }
    val list = rememberLazyListState()
    ScrollTopOn(Routes.LIBRARIES, list)
    Page {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val gap = MqSpace.sp4
            val cols = ((maxWidth - layout.pad * 2 + gap) / (TileMin + gap)).toInt().coerceAtLeast(1)
            LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
                item("title") { PageTitle("Libraries") }
                if (libs.isEmpty()) {
                    // The libraries come with the server's first answer (retried until it answers).
                    item("waiting") {
                        if (app.graph.connection.offline) {
                            EmptyState("Can't reach the server", text = "Your libraries show here once it can be reached.", icon = R.drawable.ic_libraries)
                        } else {
                            Row(Modifier.fillMaxWidth().padding(horizontal = layout.pad, vertical = MqSpace.sp2), horizontalArrangement = Arrangement.spacedBy(gap)) {
                                repeat(cols) { SkeletonBox(Modifier.weight(1f).aspectRatio(16f / 9f), MqShape.md) }
                            }
                        }
                    }
                }
                items(libs.chunked(cols), key = { row -> row.first().id }, contentType = { "libraries-row" }) { row ->
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = layout.pad, vertical = MqSpace.sp2),
                        horizontalArrangement = Arrangement.spacedBy(gap),
                    ) {
                        row.forEach { LibraryTile(it, Modifier.weight(1f)) }
                        repeat(cols - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            }
        }
    }
}
