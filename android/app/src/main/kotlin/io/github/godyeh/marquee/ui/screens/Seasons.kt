package io.github.godyeh.marquee.ui.screens

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.formatDate
import io.github.godyeh.marquee.core.formatRuntime
import io.github.godyeh.marquee.core.isDownloadable
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.core.remaining
import io.github.godyeh.marquee.ui.Choices
import io.github.godyeh.marquee.ui.Load
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.arriving
import io.github.godyeh.marquee.ui.artSpot
import io.github.godyeh.marquee.ui.away
import io.github.godyeh.marquee.ui.choice
import io.github.godyeh.marquee.ui.components.ArtMarks
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqTab
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.glides
import io.github.godyeh.marquee.ui.rememberArtSpot
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.rememberSwap
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.thisDevice

/** A show's seasons, the one that's chosen, and its episodes: part of the title page's list. */
@Stable
internal class SeasonsState(
    val seasons: Load<List<Item>>,
    val chosen: String?,
    val choose: (String) -> Unit,
    val load: Load<List<Item>>,
    /** What's on screen: the chosen season's, or while it loads those of the one before it ([stale]). */
    val episodes: List<Item>?,
    val stale: Boolean,
    val come: State<Float>,
    val dim: State<Float>,
)

@Composable
internal fun rememberSeasons(show: Item, first: String?): SeasonsState {
    val app = LocalApp.current
    val jf = LocalJf.current
    val seasons = rememberLoad("seasons", show.id, kept = true) { jf.seasons(show.id).items.distinctBy { it.id } }
    val list = seasons.data.orEmpty()
    var picked by rememberSaveable(show.id) { mutableStateOf(first) }
    // To start with, the first season with something left to watch (Specials only when that's all there is).
    val start = rememberSaveable(list.isEmpty(), seasons.lastTime) {
        val regular = list.filter { it.indexNumber != 0 }
        (regular.firstOrNull { !app.titles.store.current(it).played } ?: regular.firstOrNull() ?: list.firstOrNull())?.id.orEmpty()
    }.ifEmpty { null }
    val chosen = if (list.any { it.id == picked }) picked else start
    // The seasons looked at so far are kept, so going back to one shows it at once.
    val load = rememberLoad("episodes", show.id, chosen, kept = chosen != null) { chosen?.let { jf.episodes(show.id, it).items.distinctBy { e -> e.id } }.orEmpty() }
    val mine = if (chosen != null) load.data else null
    val last = remember { arrayOfNulls<Pair<String?, List<Item>>>(1) }
    if (mine != null) last[0] = chosen to mine
    val stale = mine == null && last[0] != null && load.error == null
    val dim = animateFloatAsState(if (stale) 0.4f else 1f, MqMotion.fading(MqMotion.base), label = "waits")
    val come = rememberSwap(last[0]?.first)
    return SeasonsState(seasons, chosen, { picked = it }, load, mine ?: last[0]?.second?.takeIf { stale }, stale, come, dim)
}

internal fun LazyListScope.seasons(s: SeasonsState) {
    val list = s.seasons.data
    val failed = s.seasons.error
    if (list == null) {
        item("seasons") {
            if (failed != null) Box(Modifier.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load the seasons.", failed, s.seasons::reload) }
            else SkeletonSeasons()
        }
        return
    }
    if (s.chosen == null) {
        item("seasons") { EmptyState("No episodes yet", text = "Episodes added to this show on the server show up here.") }
        return
    }
    item("seasons") { SeasonTabs(list, s.chosen, s.choose) }
    val episodes = s.episodes
    if (episodes == null) {
        item("episodes") {
            val e = s.load.error
            if (e != null) Box(Modifier.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load the episodes.", e, s.load::reload) }
            else Column(Modifier.padding(horizontal = LocalMqLayout.current.pad)) { SkeletonEpisodes() }
        }
    } else {
        if (episodes.isEmpty()) item("no episodes") { EmptyState("No episodes yet", text = "Episodes added to this season on the server show up here.") }
        item("season download") { Box(Modifier.arriving(s.come).graphicsLayer { alpha = s.dim.value }) { SeasonDownload(episodes) } }
        items(episodes, key = { "ep-" + it.id }, contentType = { "episode" }) { ep ->
            Box(Modifier.arriving(s.come).graphicsLayer { alpha = s.dim.value }) { EpisodeRow(ep) }
        }
    }
    item("after seasons") { Spacer(Modifier.height(if (LocalMqLayout.current.compact) MqSpace.sp8 else 44.dp)) }
}

/** The seasons side by side: the highlight glides to the chosen one, which is kept in sight. */
@Composable
private fun SeasonTabs(seasons: List<Item>, chosen: String, choose: (String) -> Unit) {
    val app = LocalApp.current
    val layout = LocalMqLayout.current
    val reduced = LocalReducedMotion.current
    val scroll = rememberScrollState()
    val choices = remember { Choices() }
    var width by remember { mutableIntStateOf(0) }
    val spot = choices.spots[chosen]
    val placed = remember { booleanArrayOf(false) }
    LaunchedEffect(chosen, spot, width) {
        if (spot == null || width == 0) return@LaunchedEffect
        val to = (spot.center.x - width / 2f).toInt().coerceAtLeast(0)
        if (placed[0] && !reduced) scroll.animateScrollTo(to, MqMotion.moving()) else scroll.scrollTo(to)
        placed[0] = true
    }
    Row(
        Modifier
            .fillMaxWidth()
            .onSizeChanged { width = it.width }
            .horizontalScroll(scroll)
            .padding(horizontal = layout.pad - MqSpace.sp4)
            .glides(choices, chosen)
            .selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1),
    ) {
        seasons.forEach { s ->
            val now = app.titles.current(s)
            MqTab(s.name, s.id == chosen, { choose(s.id) }, Modifier.choice(choices, s.id), trailing = if (now.played) R.drawable.ic_check else null, trailingLabel = "Watched")
        }
    }
    Spacer(Modifier.height(if (layout.compact) MqSpace.sp3 else MqSpace.sp5))
}

/** "Download Season" for the episodes not on the phone yet; once they all are, says so. */
@Composable
private fun SeasonDownload(episodes: List<Item>) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val downloads = app.graph.downloads
    val can = remember(episodes) { episodes.filter(::isDownloadable) }
    if (can.isEmpty()) return
    val missing = can.filter { e -> downloads.entry(e.id).let { d -> d == null || d.state == DownloadState.Failed } }
    val going = can.count { e -> downloads.entry(e.id)?.active == true }
    val paused = can.count { e -> downloads.entry(e.id)?.state == DownloadState.Paused }
    var starting by remember { mutableStateOf(false) }
    val episodesLabel = { n: Int -> if (n == 1) "1 episode" else "$n episodes" }
    Box(Modifier.padding(horizontal = LocalMqLayout.current.pad).padding(bottom = MqSpace.sp1)) {
        if (missing.isEmpty()) {
            Text(
                when {
                    going > 0 -> "Downloading ${episodesLabel(going)}"
                    paused > 0 -> "${episodesLabel(paused)} paused"
                    else -> "This season is on ${thisDevice()}"
                },
                color = MqColor.muted, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = MqSpace.sp2),
            )
            return@Box
        }
        MqButton(
            "Download Season",
            {
                starting = true
                app.viewModelScopeLaunch {
                    var started = 0
                    var why: String? = null
                    for (e in missing) {
                        val r = downloads.start(jf, e)
                        if (r == null) started++ else if (why == null) why = r
                    }
                    starting = false
                    if (why != null) app.notify(if (started > 0) "Downloading ${episodesLabel(started)}. $why" else why, error = true)
                    else app.notify("Downloading ${episodesLabel(started)}")
                }
            },
            small = true, icon = R.drawable.ic_download, busy = starting,
            sub = listOfNotNull(episodesLabel(missing.size), missing.sumOf { e -> e.mediaSources.firstOrNull()?.size ?: 0L }.takeIf { b -> b > 0 }?.let(::formatBytes)).joinToString(" · "),
        )
    }
}

/** What an episode's line says about its download: "Downloaded", "Downloading 40%". */
private fun savedLine(e: DownloadEntry?): String? = when {
    e == null || e.state == DownloadState.Failed -> null
    e.done -> "Downloaded"
    e.state == DownloadState.Downloading -> e.fraction?.let { f -> "Downloading ${(f * 100).toInt()}%" } ?: "Downloading"
    e.state == DownloadState.Paused -> "Download paused"
    else -> "Waiting to download"
}

/** The row reaches 12 dp past its artwork on every side, so the picture's left corners are half the row's (§3). */
private val RowShape = RoundedCornerShape(22.dp)
private val EpisodeArt = RoundedCornerShape(topStart = 11.dp, topEnd = 10.dp, bottomEnd = 10.dp, bottomStart = 11.dp)

@Composable
private fun EpisodeRow(episode: Item) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val ep = app.titles.current(episode)
    val pct = progressPct(ep)
    val line = listOfNotNull(
        formatRuntime(ep.runTimeTicks), formatDate(ep.premiereDate), if (pct > 0 && pct < 100) remaining(ep) else null, savedLine(app.graph.downloads.entry(ep.id)),
    ).filter { it.isNotEmpty() }.joinToString(" · ")
    val art = remember(jf, episode) { jf.primary(episode, 640) }
    val spot = rememberArtSpot(ep.id, art, corner = 10.dp)
    val away by spot.away()
    val marks by animateFloatAsState(if (away) 0f else 1f, MqMotion.fading(), label = "marks")
    val overview = @Composable { m: Modifier ->
        ep.overview?.takeIf { it.isNotBlank() }?.let { o ->
            Text(o, color = MqColor.text3, style = MaterialTheme.typography.bodyMedium.copy(lineHeight = 1.5.em), maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = m.widthIn(max = 820.dp))
        }
    }
    val picture = @Composable { m: Modifier ->
        Box(m.aspectRatio(16f / 9f).artSpot(spot, nav.carries)) {
            Artwork(art, Modifier.fillMaxSize(), shape = EpisodeArt, wide = true, fallback = episodeLabel(ep))
            ArtMarks(ep, Modifier.graphicsLayer { alpha = marks })
        }
    }
    val words = @Composable { m: Modifier ->
        Column(m) {
            Text(
                buildAnnotatedString {
                    ep.indexNumber?.let { n -> withStyle(SpanStyle(color = MqColor.muted)) { append("$n\u2002") } }
                    append(ep.name)
                },
                color = MqColor.text, fontSize = if (layout.compact) MqType.md else MqType.lg, fontWeight = FontWeight(650), lineHeight = 1.35.em, maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
            if (line.isNotEmpty()) Text(line, color = MqColor.muted, fontSize = MqType.xs, lineHeight = 1.4.em, modifier = Modifier.padding(top = MqSpace.sp1))
        }
    }
    Pressable(
        onClick = { nav.go(Routes.detail(ep.id), spot) },
        label = listOfNotNull("${episodeLabel(ep)}, ${ep.name}", line.ifEmpty { null }, if (ep.played) "Watched" else null).joinToString(", "),
        shape = RowShape, scale = 1f, lit = MqColor.panel2,
        onLongClick = { nav.showActions(ep) }, longClickLabel = "Actions",
        modifier = Modifier.fillMaxWidth().padding(horizontal = layout.pad - MqSpace.sp3).padding(bottom = MqSpace.sp2),
    ) {
        if (layout.compact) {
            Column(Modifier.fillMaxWidth().padding(MqSpace.sp3).clearAndSetSemantics {}) {
                Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    picture(Modifier.width((layout.width * 0.38f).coerceIn(128.dp, 200.dp)))
                    words(Modifier.weight(1f))
                }
                overview(Modifier.padding(top = MqSpace.sp3))
            }
        } else {
            Row(Modifier.fillMaxWidth().padding(MqSpace.sp3).clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp6)) {
                picture(Modifier.width((layout.width * 0.2f).coerceIn(200.dp, 300.dp)))
                Column(Modifier.weight(1f).padding(top = MqSpace.sp1)) {
                    words(Modifier)
                    overview(Modifier.padding(top = MqSpace.sp2))
                }
            }
        }
    }
}

@Composable
private fun SkeletonSeasons() {
    val pad = LocalMqLayout.current.pad
    Column(Modifier.padding(horizontal = pad).padding(bottom = MqSpace.sp8).clearAndSetSemantics {}) {
        Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2)) { repeat(2) { SkeletonBox(Modifier.width(96.dp).height(36.dp), MqShape.full) } }
        Spacer(Modifier.height(MqSpace.sp3))
        SkeletonEpisodes()
    }
}

@Composable
private fun SkeletonEpisodes() {
    val layout = LocalMqLayout.current
    repeat(4) {
        Row(Modifier.fillMaxWidth().padding(vertical = MqSpace.sp3).clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(if (layout.compact) MqSpace.sp4 else MqSpace.sp6), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            SkeletonBox(Modifier.width(if (layout.compact) (layout.width * 0.38f).coerceIn(128.dp, 200.dp) else (layout.width * 0.2f).coerceIn(200.dp, 300.dp)).aspectRatio(16f / 9f), MqShape.sm)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                SkeletonBox(Modifier.fillMaxWidth(0.6f).height(14.dp))
                SkeletonBox(Modifier.fillMaxWidth(0.4f).height(12.dp))
            }
        }
        Spacer(Modifier.height(MqSpace.sp2))
    }
}
