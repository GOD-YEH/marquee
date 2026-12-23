package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.Arrives
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.SUPPORTED_LIBRARIES
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.LibraryTiles
import io.github.godyeh.marquee.ui.components.SkeletonTiles
import io.github.godyeh.marquee.ui.theme.LocalMqLayout

/** Libraries (the phone's tab bar): the same tiles as on Home. */
@Composable
fun LibrariesScreen() {
    val app = LocalApp.current
    val libs = app.views?.filter { it.collectionType in SUPPORTED_LIBRARIES }
    val error = app.viewsError
    val list = rememberLazyListState()
    ScrollTopOn(Routes.LIBRARIES, list)
    ListHeader(list, "Libraries")
    LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
        item("title") { PageTitle("Libraries") }
        if (libs == null && error != null) {
            item("failed") { Box(Modifier.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load your libraries.", error, app::reloadViews) } }
        } else {
            item("tiles") {
                Arrives(libs != null, waiting = { SkeletonTiles() }) {
                    if (libs.isNullOrEmpty()) EmptyState("No libraries yet", text = "Libraries of movies, shows and other videos on your server show up here.", icon = R.drawable.ic_libraries)
                    else LibraryTiles(libs)
                }
            }
        }
    }
}
