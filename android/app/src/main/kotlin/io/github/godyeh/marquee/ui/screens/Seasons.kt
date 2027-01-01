package io.github.godyeh.marquee.ui.screens

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Act
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.Pickable
import io.github.godyeh.marquee.core.bytesOf
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.formatDate
import io.github.godyeh.marquee.core.formatRuntime
import io.github.godyeh.marquee.core.isDownloadable
import io.github.godyeh.marquee.core.remaining
import io.github.godyeh.marquee.core.removedLine
import io.github.godyeh.marquee.core.roomFor
import io.github.godyeh.marquee.core.seasonGroups
import io.github.godyeh.marquee.ui.AppViewModel
import io.github.godyeh.marquee.ui.BarAction
import io.github.godyeh.marquee.ui.BarInfo
import io.github.godyeh.marquee.ui.Either
import io.github.godyeh.marquee.ui.Groups
import io.github.godyeh.marquee.ui.Load
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.PickMark
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.SelectButton
import io.github.godyeh.marquee.ui.Selection
import io.github.godyeh.marquee.ui.arriving
import io.github.godyeh.marquee.ui.artSpot
import io.github.godyeh.marquee.ui.away
import io.github.godyeh.marquee.ui.choosable
import io.github.godyeh.marquee.ui.components.ArtMarks
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.Choice
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqTabs
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.components.WatchedButton
import io.github.godyeh.marquee.ui.passedGoingDown
import io.github.godyeh.marquee.ui.rememberArtSpot
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.rememberSelection
import io.github.godyeh.marquee.ui.rememberSwap
import io.github.godyeh.marquee.ui.swaps
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqRadius
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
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
    /** Those of [episodes] that can be chosen, and what's chosen of them and of the other seasons. */
    val able: List<Item>,
    val selection: Selection,
)

/** One that can be downloaded, or is here or on its way already. */
private fun canChoose(ep: Item, saved: DownloadEntry?): Boolean = saved != null || isDownloadable(ep)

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
    val episodes = mine ?: last[0]?.second?.takeIf { stale }
    val downloads = app.graph.downloads
    val able = episodes.orEmpty().filter { canChoose(it, downloads.entry(it.id)) }
    val selection = rememberSelection(able.map { it.id })
    // What's chosen can be from any of the seasons looked at, and starts in their order.
    val seen = remember(show.id) { HashMap<String, List<Item>>() }
    if (chosen != null && mine != null) seen[chosen] = mine
    val device = thisDevice()
    SideEffect { selection.bar = { seasonBar(app, jf, selection, show.id, list.flatMap { seen[it.id].orEmpty() }, device) } }
    return SeasonsState(seasons, chosen, { picked = it }, load, episodes, stale, come, dim, able, selection)
}

/** What these come to, as large as downloads may be. */
private fun sizeOf(episodes: List<Item>, app: AppViewModel): Long = app.graph.prefs.downloadSize.let { size -> episodes.sumOf { ep -> ep.mediaSources.firstOrNull()?.let { bytesOf(it, size) } ?: 0L } }

/** What can be done with the episodes chosen; [episodes] are all those there were to choose from. */
private fun seasonBar(app: AppViewModel, jf: Jellyfin, s: Selection, show: String, episodes: List<Item>, device: String): BarInfo {
    val downloads = app.graph.downloads
    val picks = episodes.filter { it.id in s.chosen.orEmpty() }
    val missing = picks.filter { Act.Download.on(downloads.entry(it.id)?.state) }
    val saved = picks.mapNotNull { downloads.entry(it.id) }
    val size = sizeOf(missing, app)
    val here = saved.sumOf { it.here }
    val free = downloads.freeBytes()
    val actions = ArrayList<BarAction>()
    actions += BarAction(Act.Download, missing.size) {
        app.download(jf, missing)
        s.end()
    }
    // Whether it's there goes by the whole show, so the bar stays as it is from season to season.
    if (downloads.entries.any { it.item.seriesId == show }) {
        actions += BarAction(Act.Remove, saved.size, asks = if (here > 0) "Frees ${formatBytes(here)}" else "") {
            downloads.remove(saved.map { it.itemId })
            s.end()
            app.notify(removedLine(saved, device))
        }
    }
    return BarInfo(
        "episode", picks.size,
        line = if (picks.isNotEmpty() && missing.isEmpty()) (if (here > 0) "${formatBytes(here)} on $device" else "")
        else listOfNotNull(size.takeIf { it > 0 }?.let(::formatBytes), "${formatBytes(free)} free").joinToString(" · "),
        warn = size > roomFor(free, downloads.entries), actions = actions,
    )
}

/** [rest]: how what's under the page's head comes in with it. */
internal fun LazyListScope.seasons(s: SeasonsState, quiet: Boolean, rest: Modifier) {
    val list = s.seasons.data
    val failed = s.seasons.error
    if (list == null) {
        item("seasons") {
            if (failed == null) Box(rest) { SkeletonSeasons() }
            else if (!quiet) Box(rest.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load the seasons", failed, s.seasons::reload) }
        }
        return
    }
    if (s.chosen == null) {
        item("seasons") { Box(rest) { EmptyState("No episodes yet", text = "Episodes added to this show on the server show up here.") } }
        return
    }
    val episodes = s.episodes
    item("seasons") { Box(rest) { SeasonHead(list, s.chosen, s.choose, side = if (episodes != null && s.able.isNotEmpty() && !LocalMqLayout.current.tv) ({ SeasonSide(episodes, s) }) else null) } }
    if (episodes == null) {
        item("episodes") {
            val e = s.load.error
            if (e == null) Column(rest.padding(horizontal = LocalMqLayout.current.pad)) { SkeletonEpisodes() }
            else if (!quiet) Box(rest.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load the episodes", e, s.load::reload) }
        }
    } else {
        if (episodes.isEmpty()) item("no episodes") { Box(rest) { EmptyState("No episodes yet", text = "Episodes added to this season on the server show up here.") } }
        items(episodes, key = { "ep-" + it.id }, contentType = { "episode" }) { ep ->
            Box(rest.swaps(this).arriving(s.come, rise = 8.dp).graphicsLayer { alpha = s.dim.value }) { EpisodeRow(ep, s) }
        }
    }
    item("after seasons") { Spacer(Modifier.height(if (LocalMqLayout.current.compact) MqSpace.sp10 else MqSpace.sp12)) }
}

/** What the episodes are under: the seasons to choose from, or the only one's name, and the chosen one's tick. [side] is beside them, on a phone under them. */
@Composable
private fun SeasonHead(seasons: List<Item>, chosen: String, choose: (String) -> Unit, side: (@Composable () -> Unit)?) {
    val app = LocalApp.current
    val layout = LocalMqLayout.current
    val names = @Composable { m: Modifier ->
        if (seasons.size > 1) {
            MqTabs(seasons.map { s -> Choice(s.id, s.name, R.drawable.ic_check.takeIf { app.titles.current(s).played }, "Watched") }, chosen, { choose(it.key as String) }, m, onPage = true)
        } else {
            Text(seasons[0].name, style = MaterialTheme.typography.headlineMedium, color = MqColor.text, modifier = m.semantics { heading() })
        }
    }
    val top = @Composable { m: Modifier ->
        Row(m, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
            names(Modifier.weight(1f, fill = false))
            // With one season there's nothing to choose on the way to its episodes.
            seasons.firstOrNull { it.id == chosen }?.let { WatchedButton(app.titles.current(it), if (seasons.size == 1) Modifier.passedGoingDown() else Modifier) }
        }
    }
    val all = Modifier.fillMaxWidth().padding(horizontal = layout.pad).padding(bottom = MqSpace.sp4)
    if (layout.compact) {
        Column(all, verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) { top(Modifier); side?.invoke() }
    } else {
        Row(all, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4)) {
            top(Modifier.weight(1f))
            side?.invoke()
        }
    }
}

/** What goes for all of a season; or, while some are being chosen, what chooses several of them at once. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SeasonSide(episodes: List<Item>, s: SeasonsState) {
    val app = LocalApp.current
    val downloads = app.graph.downloads
    // While another season is on its way it stays where it is, dimmed like the episodes it's about.
    Either(
        s.selection.on, Modifier.heightIn(min = MqSize.ctlHSm).graphicsLayer { alpha = s.dim.value }, align = if (LocalMqLayout.current.compact) Alignment.Start else Alignment.End,
        one = {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2), itemVerticalAlignment = Alignment.CenterVertically) {
                SeasonDownload(episodes, s)
                if (s.able.size > 1) SelectButton(s.selection, enabled = !s.stale)
            }
        },
        other = { Groups(seasonGroups(s.able.map { ep -> Pickable(ep.id, app.titles.store.current(ep).played, downloads.entry(ep.id)?.state) }), s.selection) },
    )
}

/** "Download Season" for the episodes not on the phone yet; once they all are, says so. */
@Composable
private fun SeasonDownload(episodes: List<Item>, s: SeasonsState) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val downloads = app.graph.downloads
    val can = remember(episodes) { episodes.filter(::isDownloadable) }
    if (can.isEmpty()) return
    val missing = can.filter { e -> downloads.entry(e.id).let { d -> d == null || d.state == DownloadState.Failed } }
    val going = can.count { e -> downloads.entry(e.id)?.active == true }
    val paused = can.count { e -> downloads.entry(e.id)?.state == DownloadState.Paused }
    var starting by remember { mutableStateOf(false) }
    if (missing.isEmpty()) {
        Text(
            when {
                going > 0 -> "Downloading ${countLabel(going, "episode")}"
                paused > 0 -> "${countLabel(paused, "episode")} paused"
                else -> "This season is on ${thisDevice()}"
            },
            color = MqColor.muted, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(end = MqSpace.sp2),
        )
        return
    }
    val size = sizeOf(missing, app).takeIf { it > 0 }?.let(::formatBytes)
    MqButton(
        "Download Season",
        {
            starting = true
            app.download(jf, missing) { starting = false }
        },
        small = true, icon = R.drawable.ic_download, enabled = !s.stale, busy = starting,
        // On a phone there's room for how large they are beside Select, on a narrow one not even that.
        sub = if (!layout.compact) listOfNotNull(countLabel(missing.size, "episode"), size).joinToString(" · ") else size?.takeIf { layout.width >= 385.dp * textScale() },
    )
}

/** What an episode's line says about its download: "Downloaded", "Downloading 40%". */
private fun savedLine(e: DownloadEntry?): String? = when {
    e == null || e.state == DownloadState.Failed -> null
    e.done -> "Downloaded"
    e.state == DownloadState.Downloading -> e.fraction?.let { f -> "Downloading ${(f * 100).toInt()}%" } ?: "Downloading"
    e.state == DownloadState.Paused -> "Download paused"
    else -> "Waiting to download"
}

/** How wide an episode's picture is. */
@Composable
private fun episodeArtWidth(): Dp = LocalMqLayout.current.run { if (compact) (width * 0.38f).coerceIn(128.dp, 200.dp) else (width * 0.19f).coerceIn(200.dp, 280.dp) }

@Composable
private fun EpisodeRow(episode: Item, s: SeasonsState) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val ep = app.titles.current(episode)
    val line = listOfNotNull(
        formatRuntime(ep.runTimeTicks), formatDate(ep.premiereDate), remaining(ep), savedLine(app.graph.downloads.entry(ep.id)),
    ).filter { it.isNotEmpty() }.joinToString(" · ")
    val art = remember(jf, episode) { jf.primary(episode, 640) }
    val spot = rememberArtSpot(ep.id, art, corner = MqRadius.art)
    val picks = s.selection
    val can = canChoose(ep, app.graph.downloads.entry(ep.id))
    val chosen = picks.chosen?.contains(ep.id)
    val away by spot.away()
    val marks by animateFloatAsState(if (away) 0f else 1f, MqMotion.fading(), label = "marks")
    val overview = @Composable { m: Modifier ->
        ep.overview?.takeIf { it.isNotBlank() }?.let { o ->
            Text(o, color = MqColor.text2, style = MaterialTheme.typography.bodyMedium.copy(lineHeight = 1.5.em), maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = m.widthIn(max = 760.dp))
        }
    }
    val picture = @Composable { m: Modifier ->
        Box(m.aspectRatio(16f / 9f).artSpot(spot, nav.carries)) {
            Artwork(art, Modifier.fillMaxSize(), wide = true, fallback = episodeLabel(ep))
            ArtMarks(ep, Modifier.graphicsLayer { alpha = marks })
            if (can) PickMark(ep.id, chosen)
        }
    }
    val words = @Composable { m: Modifier ->
        Column(m) {
            Text(
                buildAnnotatedString {
                    ep.indexNumber?.let { n -> withStyle(SpanStyle(color = MqColor.muted, fontFeatureSettings = "tnum")) { append("$n\u2002") } }
                    append(ep.name)
                },
                color = MqColor.text, fontSize = if (layout.compact) MqType.md else MqType.lg, fontWeight = FontWeight.SemiBold, lineHeight = 1.3.em, maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
            if (line.isNotEmpty()) Text(line, color = MqColor.muted, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 2.dp))
        }
    }
    val dim by animateFloatAsState(if (picks.on && !can) 0.4f else 1f, MqMotion.fading(), label = "can't be chosen")
    Pressable(
        // On a TV it plays: its line says what its page would, and that's in its menu.
        onClick = { if (picks.on) picks.press(ep.id) else if (layout.tv && ep.isPlayable) nav.play(ep) else nav.go(Routes.detail(ep.id), spot) },
        label = listOfNotNull("${episodeLabel(ep)}, ${ep.name}", line.ifEmpty { null }, if (ep.played) "Watched" else null).joinToString(", "),
        shape = MqShape.box, scale = 1f, lit = MqColor.panel2,
        onLongClick = { if (picks.on) picks.through(ep.id) else nav.showActions(ep, select = if (can && !layout.tv) ({ picks.begin(ep.id) }) else null) },
        longClickLabel = if (picks.on) "Select up to here" else "Actions",
        checked = chosen, enabled = !picks.on || can, name = ep.id, onPlay = { nav.play(ep) }.takeIf { !picks.on },
        modifier = Modifier.fillMaxWidth().pictureRow().choosable(picks, first = ep.id == s.able.firstOrNull()?.id).graphicsLayer { alpha = dim },
    ) {
        if (layout.compact) {
            Column(Modifier.fillMaxWidth().padding(ROW_PAD).clearAndSetSemantics {}) {
                Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4), verticalAlignment = Alignment.CenterVertically) {
                    picture(Modifier.width(episodeArtWidth()))
                    words(Modifier.weight(1f))
                }
                overview(Modifier.padding(top = 10.dp))
            }
        } else {
            Row(Modifier.fillMaxWidth().padding(ROW_PAD).clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp5), verticalAlignment = Alignment.CenterVertically) {
                picture(Modifier.width(episodeArtWidth()))
                Column(Modifier.weight(1f)) {
                    words(Modifier)
                    overview(Modifier.padding(top = MqSpace.sp2))
                }
            }
        }
    }
}

@Composable
private fun SkeletonSeasons() {
    Column(Modifier.padding(horizontal = LocalMqLayout.current.pad).padding(bottom = MqSpace.sp8).clearAndSetSemantics {}) {
        SkeletonBox(Modifier.padding(bottom = MqSpace.sp4).width(240.dp).height(MqSize.ctlH), MqShape.full)
        SkeletonEpisodes()
    }
}

@Composable
private fun SkeletonEpisodes() {
    val compact = LocalMqLayout.current.compact
    repeat(4) {
        Row(
            Modifier.fillMaxWidth().padding(top = ROW_PAD, bottom = ROW_PAD + MqSpace.sp1).clearAndSetSemantics {},
            horizontalArrangement = Arrangement.spacedBy(if (compact) MqSpace.sp4 else MqSpace.sp5), verticalAlignment = Alignment.CenterVertically,
        ) {
            SkeletonBox(Modifier.width(episodeArtWidth()).aspectRatio(16f / 9f), MqShape.art)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                SkeletonBox(Modifier.fillMaxWidth(0.6f).height(14.dp))
                SkeletonBox(Modifier.fillMaxWidth(0.4f).height(12.dp))
            }
        }
    }
}
