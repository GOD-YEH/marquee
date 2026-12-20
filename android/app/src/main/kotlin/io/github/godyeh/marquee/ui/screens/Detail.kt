package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.core.isDownloadable
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.downloadLine
import io.github.godyeh.marquee.core.DownloadState
import androidx.compose.ui.graphics.Color
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.MediaSource
import io.github.godyeh.marquee.core.TICKS_PER_SECOND
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatRuntime
import io.github.godyeh.marquee.core.mediaBadges
import io.github.godyeh.marquee.core.pickAudio
import io.github.godyeh.marquee.core.pickSubtitle
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.core.remaining
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.components.Art
import io.github.godyeh.marquee.ui.components.ArtBadges
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.MetaLine
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqSelect
import io.github.godyeh.marquee.ui.components.MqTab
import io.github.godyeh.marquee.ui.components.Pill
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.components.TitleLogo
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.time.OffsetDateTime
import java.util.Date

private val PLAYS_ITSELF = setOf("Movie", "Episode", "Video", "MusicVideo")

@Composable
fun DetailScreen(id: String, seasonId: String?) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val layout = LocalMqLayout.current
    val item = rememberLoad("detail", id, refresh = app.refreshKey) { jf.item(id) }
    val list = rememberLazyListState()
    ScrollTopOn(Routes.detail(id, seasonId), list)
    val solid by rememberSolidHeader(list)
    val it = item.data

    Page(solidHeader = solid) {
        when {
            it == null && item.error != null -> Column(Modifier.fillMaxSize().padding(top = headerTop() + MqSpace.sp6, start = layout.pad, end = layout.pad)) {
                ErrorBox("Couldn't load this title.", item.error, { item.reload() })
            }
            it == null -> SkeletonDetail()
            else -> LazyColumn(state = list, contentPadding = PaddingValues(bottom = bottomInset() + MqSpace.sp12), modifier = Modifier.fillMaxSize()) {
                item("head") { DetailHead(it) { item.reload() } }
                if (it.type == "Series") item("seasons") { Seasons(it, seasonId) }
                if (it.people.any { p -> p.type == "Actor" || p.type == "Director" }) item("cast") { Cast(it) }
                item("similar") { Similar(it) }
            }
        }
    }
}

@Composable
private fun SkeletonDetail() {
    val layout = LocalMqLayout.current
    Column(Modifier.fillMaxSize().padding(top = headerTop() + 160.dp, start = layout.pad, end = layout.pad).clearAndSetSemantics {}, verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
        SkeletonBox(Modifier.width(260.dp).height(40.dp))
        SkeletonBox(Modifier.width(200.dp).height(16.dp))
        SkeletonBox(Modifier.fillMaxWidth().height(72.dp))
        SkeletonBox(Modifier.width(160.dp).height(44.dp), MqShape.full)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DetailHead(it: Item, onChanged: () -> Unit) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val scope = rememberCoroutineScope()
    val playsItself = it.type in PLAYS_ITSELF
    val sources = it.mediaSources
    // A downloaded version is the one picked first: it plays from the phone.
    val downloads = app.graph.downloads
    var srcId by rememberSaveable(it.id) {
        mutableStateOf(downloads.entry(it.id)?.sourceId?.takeIf { d -> sources.any { s -> s.id == d } } ?: sources.firstOrNull()?.id)
    }
    val source = sources.firstOrNull { s -> s.id == srcId } ?: sources.firstOrNull()

    // Episodes start with the tracks chosen earlier in the same show.
    val memory = remember(it.seriesId) { if (it.type == "Episode" && it.seriesId != null) app.graph.prefs.tracks(it.seriesId!!) else null }
    val audioList = source?.mediaStreams.orEmpty().filter { s -> s.type == "Audio" }
    val subList = source?.mediaStreams.orEmpty().filter { s -> s.type == "Subtitle" }
    var audio by remember(source?.id) { mutableStateOf(pickAudio(source?.mediaStreams.orEmpty(), memory) ?: source?.defaultAudioStreamIndex ?: audioList.firstOrNull()?.index) }
    var sub by remember(source?.id) { mutableStateOf(pickSubtitle(source?.mediaStreams.orEmpty(), memory) ?: source?.defaultSubtitleStreamIndex ?: -1) }
    var touchedAudio by remember(source?.id) { mutableStateOf(false) }
    var touchedSub by remember(source?.id) { mutableStateOf(false) }

    val nextUp = rememberLoad("detail.nextUp", it.id, it.played) { if (it.type == "Series") jf.nextUp(1, it.id).items.firstOrNull() else null }
    val pct = progressPct(it)
    val hasResume = it.resumeTicks > 30 * TICKS_PER_SECOND
    val request = PlayRequest(it.id, mediaSourceId = source?.id, audioIndex = audio, subtitleIndex = sub, rememberAudio = touchedAudio, rememberSubtitle = touchedSub)

    fun toggle(what: String, block: suspend () -> Unit) {
        scope.launch {
            try {
                block()
                onChanged()
                app.bump()
            } catch (e: Exception) {
                app.notify("Couldn't update $what: ${e.message ?: e}", error = true)
            }
        }
    }

    Box(Modifier.fillMaxWidth()) {
        val bg = jf.backdrop(it, 1920)
        Box(Modifier.fillMaxWidth().height(if (layout.compact) 420.dp else 560.dp)) {
            if (bg != null) AsyncImage(bg, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to MqColor.bg.copy(alpha = 0.3f), 0.6f to MqColor.bg.copy(alpha = 0.55f), 1f to MqColor.bg)))
        }
        Column(
            Modifier.fillMaxWidth().padding(top = headerTop() + if (layout.compact) 180.dp else 260.dp).padding(horizontal = layout.pad).widthIn(max = 820.dp),
            verticalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        ) {
            if (it.type == "Episode" && it.seriesName != null && it.seriesId != null) {
                MqButton(it.seriesName!!, { nav.go(Routes.detail(it.seriesId!!, it.seasonId)) }, kind = ButtonKind.Link)
            }
            TitleLogo(it.name, jf.logo(it).takeIf { _ -> it.type != "Episode" }, MaterialTheme.typography.displayMedium, 360.dp, 130.dp)
            val extra = buildList {
                if (it.type == "Episode") add(episodeLabel(it))
                it.criticRating?.takeIf { r -> r > 0 }?.let { r -> add("${r.toInt()}% critics") }
                val end = it.endDate
                if (it.type == "Series" && it.productionYear != null && end != null) {
                    runCatching { OffsetDateTime.parse(end).year }.getOrNull()?.takeIf { y -> y != it.productionYear }?.let { y -> add("${it.productionYear}–$y") }
                }
            }
            MetaLine(if (extra.any { e -> e.contains('–') }) it.copy(productionYear = null) else it, extra = extra)
            val badges = mediaBadges(source)
            if (badges.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), verticalArrangement = Arrangement.spacedBy(MqSpace.sp1)) { badges.forEach { b -> Pill(b) } }
            it.taglines.firstOrNull()?.let { t -> Text(t, color = MqColor.text2, style = MaterialTheme.typography.titleMedium) }
            it.overview?.let { o -> Text(o, color = MqColor.text2, style = MaterialTheme.typography.bodyLarge) }

            FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3), verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                if (playsItself && hasResume) {
                    MqButton("Resume", { nav.play(it, request) }, kind = ButtonKind.Primary, icon = R.drawable.ic_play, sub = remaining(it))
                    MqButton("Start Over", { nav.play(it, request.copy(fromStart = true)) }, icon = R.drawable.ic_restart)
                } else {
                    val n = nextUp.data
                    val label = if (it.type == "Series" && n != null) "Play ${episodeLabel(n)}" else "Play"
                    MqButton(label, { if (it.type == "Series") nav.play(n ?: it) else nav.play(it, request) }, kind = ButtonKind.Primary, icon = R.drawable.ic_play)
                }
                MqIconButton(
                    R.drawable.ic_check, if (it.played) "Mark unwatched" else "Mark watched",
                    { toggle("watched status") { jf.setPlayed(it.id, !it.played) } },
                    round = true, on = it.played,
                )
                MqIconButton(
                    if (it.isFavorite) R.drawable.ic_heart_filled else R.drawable.ic_heart,
                    if (it.isFavorite) "Remove from Favorites" else "Add to Favorites",
                    { toggle("Favorites") { jf.setFavorite(it.id, !it.isFavorite) } },
                    round = true, on = it.isFavorite, onColor = MqColor.danger,
                )
                if (playsItself && isDownloadable(it)) DownloadButton(it, source?.id)
            }
            downloads.entry(it.id)?.let { e ->
                Text(
                    if (e.done) "Downloaded to this phone · ${formatBytes(e.total)}" else downloadLine(e),
                    color = if (e.state == DownloadState.Failed) MqColor.warn else MqColor.muted,
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            if (playsItself && pct > 0 && pct < 100) {
                Box(Modifier.width(320.dp).height(4.dp).clip(MqShape.full).background(MqColor.text.copy(alpha = 0.2f))) {
                    Box(Modifier.fillMaxWidth((pct / 100).toFloat()).height(4.dp).background(MqColor.accent))
                }
            }
            if (playsItself && source != null) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                    if (sources.size > 1) {
                        MqSelect("Version", sources.map { s -> s.name ?: s.container.orEmpty() }, sources.indexOf(source), { i -> srcId = sources[i].id }, showLabel = true)
                    }
                    if (audioList.isNotEmpty()) {
                        MqSelect(
                            "Audio",
                            audioList.map { a -> a.displayTitle ?: a.language ?: "Track ${a.index}" },
                            audioList.indexOfFirst { a -> a.index == audio }.coerceAtLeast(0),
                            { i -> audio = audioList[i].index; touchedAudio = true },
                            showLabel = true,
                        )
                    }
                    MqSelect(
                        "Subtitles",
                        listOf("Off") + subList.map { s ->
                            (s.displayTitle ?: s.language ?: "Track ${s.index}") +
                                if (s.isExternal == true && !(s.displayTitle ?: "").contains("external", ignoreCase = true)) " (external)" else ""
                        },
                        subList.indexOfFirst { s -> s.index == sub } + 1,
                        { i -> sub = if (i == 0) -1 else subList[i - 1].index; touchedSub = true },
                        showLabel = true,
                    )
                    fileInfo(source).takeIf { f -> f.isNotEmpty() }?.let { f -> Text(f, color = MqColor.muted, style = MaterialTheme.typography.bodySmall) }
                }
            }
            Spacer(Modifier.height(MqSpace.sp4))
        }
    }
}

/**
 * Download (§11, Android): starts it; while it downloads, a ring shows how far it is; once it's on
 * the phone, it's lit. Either of those opens Downloads.
 */
@Composable
private fun DownloadButton(it: Item, sourceId: String?) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    val e = app.graph.downloads.entry(it.id)
    when {
        e == null || e.state == DownloadState.Failed -> MqIconButton(
            R.drawable.ic_download, "Download",
            {
                scope.launch {
                    val why = app.graph.downloads.start(jf, it, sourceId)
                    app.notify(why ?: "Downloading ${it.name}", error = why != null)
                }
            },
            round = true,
        )
        e.done -> MqIconButton(R.drawable.ic_downloaded, "Downloaded, open Downloads", { nav.go(Routes.DOWNLOADS) }, round = true, on = true)
        else -> Box(contentAlignment = Alignment.Center) {
            MqIconButton(R.drawable.ic_download, "${downloadLine(e)}, open Downloads", { nav.go(Routes.DOWNLOADS) }, round = true, on = true)
            val f = e.fraction
            if (f != null) CircularProgressIndicator(
                progress = { f }, color = MqColor.accent, trackColor = Color.Transparent, strokeWidth = 2.dp,
                modifier = Modifier.size(MqSize.ctlH).clearAndSetSemantics {},
            ) else CircularProgressIndicator(color = MqColor.accent, strokeWidth = 2.dp, modifier = Modifier.size(MqSize.ctlH).clearAndSetSemantics {})
        }
    }
}

private fun fileInfo(s: MediaSource): String {
    val size = s.size ?: return ""
    val gb = if (size > 1e10) "%.0f GB".format(size / 1e9) else "%.1f GB".format(size / 1e9)
    val mbps = s.bitrate?.let { "%.1f Mbps".format(it / 1e6) }
    return listOfNotNull(s.container?.uppercase(), gb, mbps).joinToString(" · ")
}

@Composable
private fun Seasons(series: Item, initialSeason: String?) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val layout = LocalMqLayout.current
    val seasons = rememberLoad("seasons", series.id, refresh = app.refreshKey) { jf.seasons(series.id).items }
    var sel by rememberSaveable(series.id) { mutableStateOf(initialSeason) }
    val list = seasons.data.orEmpty()
    LaunchedEffect(list, sel) {
        if (sel != null || list.isEmpty()) return@LaunchedEffect
        // Default to the first season with unwatched episodes (skip Specials).
        val regular = list.filter { s -> s.indexNumber != 0 }
        sel = (regular.firstOrNull { s -> !s.played } ?: regular.firstOrNull() ?: list.first()).id
    }
    if (list.isEmpty()) return
    val eps = rememberLoad("episodes", series.id, sel, refresh = app.refreshKey) { sel?.let { s -> jf.episodes(series.id, s).items } ?: emptyList() }

    Column(Modifier.padding(vertical = MqSpace.sp4)) {
        LazyRow(contentPadding = PaddingValues(horizontal = layout.pad), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1)) {
            items(list, key = { s -> s.id }) { s ->
                MqTab(s.name, s.id == sel, { sel = s.id }, trailing = if (s.played) R.drawable.ic_check else null, trailingLabel = "Watched")
            }
        }
        Spacer(Modifier.height(MqSpace.sp3))
        Column(Modifier.padding(horizontal = layout.pad), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
            eps.data?.let { list -> SeasonDownload(list) }
            if (eps.loading && eps.data == null) repeat(3) { SkeletonBox(Modifier.fillMaxWidth().height(96.dp), MqShape.sm) }
            eps.error?.let { e -> ErrorBox("Couldn't load the episodes.", e, { eps.reload() }) }
            if (eps.data?.isEmpty() == true) EmptyState("No episodes yet", text = "Episodes added to this season on the server show up here.")
            eps.data?.forEach { ep -> EpisodeRow(ep) }
        }
    }
}

/** "Download Season" for the episodes not on the phone yet; once they all are, says so. */
@Composable
private fun SeasonDownload(episodes: List<Item>) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val downloads = app.graph.downloads
    val scope = rememberCoroutineScope()
    val can = episodes.filter { e -> e.type == "Episode" && e.canDownload != false && e.mediaSources.any { s -> s.isRemote != true } }
    if (can.isEmpty()) return
    val missing = can.filter { e -> downloads.entry(e.id).let { d -> d == null || d.state == DownloadState.Failed } }
    val going = can.count { e -> downloads.entry(e.id)?.active == true }
    var starting by remember { mutableStateOf(false) }
    when {
        missing.isNotEmpty() -> MqButton(
            "Download Season",
            {
                starting = true
                scope.launch {
                    var started = 0
                    var why: String? = null
                    for (e in missing) {
                        val r = downloads.start(jf, e)
                        if (r == null) started++ else if (why == null) why = r
                    }
                    starting = false
                    when {
                        why != null -> app.notify(if (started > 0) "Downloading $started episodes. $why" else why, error = true)
                        else -> app.notify(if (started == 1) "Downloading 1 episode" else "Downloading $started episodes")
                    }
                }
            },
            kind = ButtonKind.Glass, small = true, icon = R.drawable.ic_download, enabled = !starting,
            sub = listOfNotNull(
                if (missing.size == 1) "1 episode" else "${missing.size} episodes",
                missing.sumOf { e -> e.mediaSources.firstOrNull()?.size ?: 0L }.takeIf { b -> b > 0 }?.let { b -> formatBytes(b) },
            ).joinToString(" · "),
        )
        going > 0 -> Text(if (going == 1) "Downloading 1 episode" else "Downloading $going episodes", color = MqColor.muted, style = MaterialTheme.typography.bodySmall)
        else -> Text("This season is on your phone", color = MqColor.muted, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun EpisodeRow(ep: Item) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val pct = progressPct(ep)
    val date = ep.premiereDate?.let { d -> runCatching { DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date.from(OffsetDateTime.parse(d).toInstant())) }.getOrNull() }
    val saved = app.graph.downloads.entry(ep.id)
    val savedText = saved?.let { d ->
        when {
            d.done -> "Downloaded"
            d.state == DownloadState.Downloading -> d.fraction?.let { f -> "Downloading ${(f * 100).toInt()}%" } ?: "Downloading"
            d.state == DownloadState.Failed -> null
            else -> "Waiting to download"
        }
    }
    val line = listOfNotNull(formatRuntime(ep.runTimeTicks).ifEmpty { null }, date, if (pct > 0 && pct < 100) remaining(ep) else null, savedText).joinToString(" · ")
    Pressable(
        onClick = { nav.go(Routes.detail(ep.id)) },
        label = "${episodeLabel(ep)}, ${ep.name}",
        shape = MqShape.sm,
        onLongClick = { nav.showActions(ep) },
        longClickLabel = "Actions",
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(Modifier.fillMaxWidth().padding(vertical = MqSpace.sp2), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
            Box(Modifier.width(if (layout.compact) 150.dp else 220.dp).aspectRatio(16f / 9f)) {
                Art(jf.image(ep.id, "Primary", ep.imageTags["Primary"], 480), Modifier.fillMaxSize(), fallback = episodeLabel(ep))
                ArtBadges(ep)
                MqIconButton(R.drawable.ic_play, "Play ${ep.name}", { nav.play(ep) }, Modifier.align(Alignment.Center), round = true)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MqSpace.sp1)) {
                Text(
                    listOfNotNull(ep.indexNumber?.toString(), ep.name).joinToString("  "),
                    color = MqColor.text, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
                if (line.isNotEmpty()) Text(line, color = MqColor.muted, style = MaterialTheme.typography.bodySmall)
                ep.overview?.let { o -> Text(o, color = MqColor.text3, style = MaterialTheme.typography.bodySmall, maxLines = 3, overflow = TextOverflow.Ellipsis) }
            }
        }
    }
}

@Composable
private fun Cast(item: Item) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val people = item.people.filter { p -> p.type == "Actor" || p.type == "Director" }.take(24)
    Column(Modifier.padding(vertical = MqSpace.sp3)) {
        Text("Cast & Crew", style = MaterialTheme.typography.headlineMedium, color = MqColor.text, modifier = Modifier.padding(horizontal = layout.pad).semantics { heading() })
        Spacer(Modifier.height(MqSpace.sp3))
        LazyRow(contentPadding = PaddingValues(horizontal = layout.pad), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
            items(people, key = { p -> p.id + (p.role ?: "") + p.type }) { p ->
                val role = if (p.type == "Director") "Director" else p.role.orEmpty()
                Pressable(
                    onClick = { nav.go(Routes.person(p.id, p.name)) },
                    label = listOf(p.name, role).filter { s -> s.isNotEmpty() }.joinToString(", "),
                    shape = MqShape.sm,
                    modifier = Modifier.width(104.dp),
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        val initials = p.name.split(' ').filter { w -> w.isNotEmpty() }.joinToString("") { w -> w.take(1) }.take(2)
                        Box(Modifier.size(88.dp).clip(MqShape.full).border(1.dp, MqColor.line, MqShape.full)) {
                            Art(jf.personImage(p), Modifier.fillMaxSize(), fallback = initials)
                        }
                        Spacer(Modifier.height(MqSpace.sp2))
                        Text(p.name, color = MqColor.text, style = MaterialTheme.typography.labelMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        if (role.isNotEmpty()) Text(role, color = MqColor.muted, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

@Composable
private fun Similar(item: Item) {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val sim = rememberLoad("similar", item.id) { if (item.type == "Movie" || item.type == "Series") jf.similar(item.id).items else emptyList() }
    CardRow("More Like This", sim.data.orEmpty())
}

