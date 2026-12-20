package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.components.Art
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.ItemCard
import io.github.godyeh.marquee.ui.components.SkeletonGrid
import io.github.godyeh.marquee.ui.components.gridColumns
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSpace

@Composable
fun PersonScreen(id: String, title: String) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val layout = LocalMqLayout.current
    val person = rememberLoad("person", id) { jf.item(id) }
    val credits = rememberLoad("credits", id, refresh = app.refreshKey) { jf.personCredits(id) }
    val grid = rememberLazyGridState()
    ScrollTopOn(Routes.person(id, title), grid)
    val p = person.data

    Page {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val cols = gridColumns(maxWidth - layout.pad * 2, layout.posterW)
            LazyVerticalGrid(
                columns = GridCells.Fixed(cols),
                state = grid,
                contentPadding = PaddingValues(start = layout.pad, end = layout.pad, top = headerTop() + MqSpace.sp4, bottom = bottomInset() + MqSpace.sp12),
                horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
                verticalArrangement = Arrangement.spacedBy(MqSpace.sp5),
                modifier = Modifier.fillMaxSize(),
            ) {
                item(span = { GridItemSpan(maxLineSpan) }, key = "head") {
                    Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp5)) {
                        Art(p?.let { jf.image(it.id, "Primary", it.imageTags["Primary"], 400) }, Modifier.width(if (layout.compact) 112.dp else 180.dp).aspectRatio(2f / 3f), fallback = title)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                            Text(title, style = MaterialTheme.typography.displayMedium, color = MqColor.text, modifier = Modifier.semantics { heading() })
                            p?.overview?.let { o -> Text(o, style = MaterialTheme.typography.bodyMedium, color = MqColor.text2, maxLines = 8, overflow = TextOverflow.Ellipsis) }
                        }
                    }
                }
                item(span = { GridItemSpan(maxLineSpan) }, key = "section") {
                    Text("In Your Library", style = MaterialTheme.typography.headlineMedium, color = MqColor.text, modifier = Modifier.padding(top = MqSpace.sp4).semantics { heading() })
                }
                if (credits.loading && credits.data == null) item(span = { GridItemSpan(maxLineSpan) }, key = "sk") { SkeletonGrid(2, padded = false) }
                credits.error?.let { e -> item(span = { GridItemSpan(maxLineSpan) }, key = "err") { ErrorBox("Couldn't load $title's titles.", e, { credits.reload() }) } }
                if (credits.data?.isEmpty() == true) item(span = { GridItemSpan(maxLineSpan) }, key = "empty") { EmptyState("Not in your library", text = "None of the movies or shows with $title are in your library.") }
                items(credits.data.orEmpty(), key = { it.id }) { ItemCard(it, layout.posterW, modifier = Modifier.fillMaxWidth()) }
            }
        }
    }
}
