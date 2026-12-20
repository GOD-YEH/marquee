package io.github.godyeh.marquee.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.SUPPORTED_LIBRARIES
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.MetaLine
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.components.TitleLogo
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay

private val MEDIA_LIBS = setOf("movies", "tvshows", "homevideos", "musicvideos", "mixed", null)

@Composable
fun HomeScreen() {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val refresh = app.refreshKey
    val libs = app.views.filter { it.collectionType in MEDIA_LIBS }

    val resume = rememberLoad("home.resume", refresh = refresh) { jf.resume().items }
    val nextUp = rememberLoad("home.nextUp", refresh = refresh) { jf.nextUp().items }
    val latest = rememberLoad("home.latest", libs.size, refresh = refresh) {
        coroutineScope {
            libs.map { v -> async { v to runCatching { jf.latest(v.id, 20) }.getOrDefault(emptyList()) } }.awaitAll()
        }
    }
    val hero = rememberLoad("home.hero") {
        jf.items(
            mapOf(
                "recursive" to true, "includeItemTypes" to "Movie,Series", "sortBy" to "Random", "limit" to 6,
                "imageTypes" to "Backdrop", "isPlayed" to false, "hasOverview" to true,
            ),
        ).items
    }

    // Continue Watching and Next Up together, one entry per show.
    val continueItems = remember(resume.data, nextUp.data) {
        val seen = HashSet<String>()
        (resume.data.orEmpty() + nextUp.data.orEmpty()).filter { seen.add(it.seriesId ?: it.id) }
    }
    val loading = resume.loading && nextUp.loading && latest.loading && resume.data == null

    val list = rememberLazyListState()
    ScrollTopOn(Routes.HOME, list)
    val solid by rememberSolidHeader(list)

    Page(solidHeader = solid) {
        LazyColumn(state = list, contentPadding = PaddingValues(bottom = bottomInset() + MqSpace.sp12), modifier = Modifier.fillMaxSize()) {
            // Content types let a row scrolling in reuse the composition of one that scrolled out.
            item("hero", contentType = "hero") { Hero(hero.data.orEmpty(), loading = hero.loading) }
            if (app.graph.connection.offline && resume.error == null) item("offline") { OfflineNote(Modifier.padding(horizontal = layout.pad, vertical = MqSpace.sp3)) }
            if (loading) {
                item("sk1", contentType = "skeleton") { SkeletonRow(landscape = true) }
                item("sk2", contentType = "skeleton") { SkeletonRow() }
            }
            resume.error?.let { e ->
                item("err") {
                    Column(Modifier.padding(horizontal = layout.pad), verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                        ErrorBox(
                            "Couldn't load your library.", e,
                            {
                                resume.reload(); nextUp.reload(); latest.reload()
                                if (hero.data.isNullOrEmpty()) hero.reload()
                            },
                        )
                        // Without a connection, what's on the phone still plays.
                        GoToDownloads()
                    }
                }
            }
            item("continue", contentType = "landscape-row") { CardRow("Continue Watching", continueItems, landscape = true, playOnClick = true) }
            latest.data?.let { rows ->
                items(rows, key = { "latest-" + it.first.id }, contentType = { "poster-row" }) { (v, items) ->
                    CardRow("Recently Added in ${v.name}", items) {
                        MqButton("See All", { nav.go(Routes.library(v.id, v.name, v.collectionType)) }, kind = ButtonKind.Link)
                    }
                }
            }
            if (libs.isNotEmpty()) item("tiles", contentType = "tiles") { LibraryTiles(app.views.filter { it.collectionType in SUPPORTED_LIBRARIES }) }
        }
    }
}

/** Libraries row: wide tiles with the library's art and name. */
@Composable
private fun LibraryTiles(libs: List<Item>) {
    val layout = LocalMqLayout.current
    Column(Modifier.padding(vertical = MqSpace.sp3)) {
        Text("Libraries", style = MaterialTheme.typography.headlineMedium, color = MqColor.text, modifier = Modifier.padding(horizontal = layout.pad).semantics { heading() })
        Spacer(Modifier.height(MqSpace.sp3))
        LazyRow(contentPadding = PaddingValues(horizontal = layout.pad), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
            items(libs, key = { it.id }) { v -> LibraryTile(v, Modifier.width(layout.landW)) }
        }
    }
}

/** A library as a wide tile: its art, darkened at the bottom under its name. Opens the library. */
@Composable
fun LibraryTile(v: Item, modifier: Modifier = Modifier) {
    val jf = LocalApp.current.jf ?: return
    val nav = LocalNav.current
    Pressable(
        onClick = { nav.go(Routes.library(v.id, v.name, v.collectionType)) },
        label = v.name,
        shape = MqShape.md,
        modifier = modifier.aspectRatio(16f / 9f),
    ) {
        Box(Modifier.fillMaxSize().background(MqColor.bg2)) {
            AsyncImage(jf.image(v.id, "Primary", v.imageTags["Primary"], 600), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(MqColor.bg.copy(alpha = 0f), MqColor.bg.copy(alpha = 0.75f)))))
            Text(v.name, color = MqColor.text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.align(Alignment.BottomStart).padding(MqSpace.sp3))
        }
    }
}

/**
 * Spotlight at the top of Home (§3): rotates every 9 s, pauses while you touch it, never moves on its
 * own with reduced motion. Play (primary) and More Info (glass).
 */
@Composable
private fun Hero(items: List<Item>, loading: Boolean) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val reduced = LocalReducedMotion.current
    var i by rememberSaveable { mutableIntStateOf(0) }
    val heroH = if (layout.compact) 520.dp else 600.dp

    if (items.isEmpty()) {
        // Loading: a placeholder in its shape. Failed, or nothing to feature: only room for the header
        // (like desktop's .hero-empty), so the rows move up instead of a grey box staying forever.
        if (loading) SkeletonBox(Modifier.fillMaxWidth().height(heroH), MqShape.xs)
        else Spacer(Modifier.height(headerTop() + MqSpace.sp4))
        return
    }
    LaunchedEffect(items.size, reduced) {
        if (items.size < 2 || reduced) return@LaunchedEffect
        while (true) {
            delay(9_000)
            i = (i + 1) % items.size
        }
    }
    val it = items[i % items.size]
    Box(Modifier.fillMaxWidth().heightIn(min = heroH).semantics { paneTitle = "Featured" }) {
        Crossfade(it, animationSpec = tween(if (reduced) 0 else 800, easing = MqMotion.ease), label = "hero", modifier = Modifier.matchParentSize()) { x ->
            AsyncImage(jf.backdrop(x, 1920), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(0f to MqColor.bg.copy(alpha = 0.35f), 0.45f to MqColor.bg.copy(alpha = 0.2f), 1f to MqColor.bg),
            ),
        )
        Column(
            Modifier.align(Alignment.BottomStart).padding(horizontal = layout.pad).padding(top = headerTop() + MqSpace.sp6, bottom = MqSpace.sp8).widthIn(max = 640.dp),
            verticalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        ) {
            TitleLogo(it.name, jf.logo(it), MaterialTheme.typography.displayLarge, 320.dp, 120.dp)
            MetaLine(it)
            it.overview?.let { o ->
                Text(o, color = MqColor.text2, style = MaterialTheme.typography.bodyLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                MqButton("Play", { nav.play(it) }, kind = ButtonKind.Primary, icon = R.drawable.ic_play)
                MqButton("More Info", { nav.open(it) })
            }
            if (items.size > 1) {
                Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1), verticalAlignment = Alignment.CenterVertically) {
                    items.forEachIndexed { idx, x ->
                        val on = idx == i % items.size
                        Pressable(
                            onClick = { i = idx },
                            label = "Show ${x.name}",
                            modifier = Modifier.size(28.dp).semantics { selected = on },
                        ) {
                            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                Box(Modifier.size(width = if (on) 18.dp else 8.dp, height = 8.dp).clip(MqShape.full).background(if (on) MqColor.text else MqColor.text.copy(alpha = 0.35f)))
                            }
                        }
                    }
                }
            }
        }
    }
}

