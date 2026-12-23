package io.github.godyeh.marquee.ui.screens

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.core.downloadLine
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.inProgress
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.core.sortDownloads
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.Tab
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.FootLine
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqSheet
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.components.SheetItem
import io.github.godyeh.marquee.ui.components.SheetLine
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.thisDevice

/**
 * Downloads (§11, Android): every title saved on this phone, playable without a connection.
 * Still downloading first, then by show and episode, or by name.
 */
@Composable
fun DownloadsScreen() {
    val app = LocalApp.current
    val nav = LocalNav.current
    val downloads = app.graph.downloads
    val list = rememberLazyListState()
    ScrollTopOn(Routes.DOWNLOADS, list)
    ListHeader(list, "Downloads")
    val entries = sortDownloads(downloads.entries)
    var sheetFor by remember { mutableStateOf<String?>(null) }
    // The server may answer now: send it positions from offline watching, fetch missing subtitles.
    LaunchedEffect(app.jf) { app.jf?.let { downloads.sync(it) } }

    LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
        item("title") {
            val sub = if (entries.isEmpty()) null else listOfNotNull(
                "Offline".takeIf { app.graph.connection.offline },
                entries.count { it.done }.takeIf { it > 0 }?.let { countLabel(it, "title") },
                "${formatBytes(downloads.usedBytes())} on ${thisDevice()}",
                "${formatBytes(downloads.freeBytes())} free",
            ).joinToString(" · ")
            PageTitle("Downloads", sub)
        }
        if (entries.any { it.state == DownloadState.WaitingForWifi }) {
            item("wifi") {
                Text(
                    "Downloads wait for Wi-Fi. You can let them use mobile data in Settings.",
                    color = MqColor.text2, style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(horizontal = LocalMqLayout.current.pad).padding(bottom = MqSpace.sp4).animateItem(),
                )
            }
        }
        if (entries.isEmpty() && downloads.loaded) {
            item("empty") {
                Box(Modifier.animateItem()) {
                    EmptyState(
                        "No downloads yet", text = "Download movies and episodes from their pages to watch them without a connection.",
                        icon = R.drawable.ic_download, action = "Browse Libraries", onAction = { nav.tab(Tab.Libraries) },
                    )
                }
            }
        }
        items(entries, key = { it.itemId }, contentType = { "download" }) { e ->
            // One that's done, or gone, makes the others move over.
            DownloadRow(e, Modifier.animateItem(MqMotion.fading(MqMotion.base), MqMotion.moving(), MqMotion.leaving()), onMore = { sheetFor = e.itemId })
        }
    }
    val shown = sheetFor?.let(downloads::entry)
    if (shown != null) DownloadSheet(shown) { sheetFor = null }
}

@Composable
private fun DownloadRow(e: DownloadEntry, modifier: Modifier, onMore: () -> Unit) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val it = e.asLeft
    val title = if (it.type == "Episode") it.seriesName ?: it.name else it.name
    val line = downloadLine(e, app.graph.downloads.perSecond)
    val sub = if (it.type == "Episode") listOf(episodeLabel(it), it.name).filter { s -> s.isNotEmpty() }.joinToString(" · ") else it.productionYear?.toString()
    val watched = (progressPct(it) / 100).toFloat()
    Pressable(
        onClick = { if (e.done) nav.play(it) else onMore() },
        label = listOfNotNull(title, sub, line).joinToString(", "),
        shape = MqShape.box, scale = 1f, lit = MqColor.panel2,
        onLongClick = onMore, longClickLabel = "Actions",
        modifier = modifier.fillMaxWidth().pictureRow(),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(ROW_PAD),
            horizontalArrangement = Arrangement.spacedBy(if (layout.compact) MqSpace.sp3 else MqSpace.sp5), verticalAlignment = Alignment.CenterVertically,
        ) {
            val wide = if (layout.compact) (layout.width * 0.32f).coerceIn(112.dp, 160.dp) else (layout.width * 0.16f).coerceIn(160.dp, 220.dp)
            Box(Modifier.width(wide).aspectRatio(16f / 9f).clearAndSetSemantics {}) {
                val art = remember(e.itemId, e.art) { app.graph.downloads.artFile(e)?.let { f -> Art("file://${f.path}") } }
                // Without artwork the picture stays blank: the title is right beside it.
                Artwork(art, Modifier.fillMaxSize(), wide = true, fallback = "")
                if (e.done) {
                    Box(Modifier.matchParentSize().clip(MqShape.art)) { FootLine(watched) }
                    Box(Modifier.align(Alignment.Center).size(MqSize.ctlHSm).background(PlayFill, MqShape.full), contentAlignment = Alignment.Center) {
                        Icon(painterResource(if (e.played) R.drawable.ic_check else R.drawable.ic_play), contentDescription = null, tint = Color.White, modifier = Modifier.size(if (e.played) 16.dp else 18.dp))
                    }
                }
            }
            Column(Modifier.weight(1f).clearAndSetSemantics {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    title, color = MqColor.text, fontSize = if (layout.compact) MqType.md else MqType.lg, fontWeight = FontWeight.SemiBold, lineHeight = 1.3.em,
                    maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
                if (!sub.isNullOrEmpty()) Text(sub, color = MqColor.text2, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    line, color = if (e.state == DownloadState.Failed) MqColor.warn else MqColor.muted,
                    style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
                if (!e.done && e.state != DownloadState.Failed) DownloadBar(e.fraction)
            }
            MqIconButton(R.drawable.ic_more, "More for $title", onMore)
        }
    }
}

/** Behind Play, over a download's picture. */
private val PlayFill = Color(0xB8121318)

/** A row with a picture 10 dp inside it, which reaches as far past the page's margin: its corners are the picture's plus that. */
internal val ROW_PAD = 10.dp

/** Where such a row goes, 4 dp from the next. */
@Composable
internal fun Modifier.pictureRow(): Modifier = padding(horizontal = LocalMqLayout.current.pad - ROW_PAD).padding(bottom = MqSpace.sp1)

/** How far a download is. It goes on smoothly from one report to the next. */
@Composable
private fun DownloadBar(fraction: Float?) {
    val at by animateFloatAsState((fraction ?: 0f).coerceIn(0f, 1f), tween(500, easing = LinearEasing), label = "downloaded")
    Box(
        Modifier
            .padding(top = MqSpace.sp1)
            .widthIn(max = 420.dp)
            .fillMaxWidth()
            .height(4.dp)
            .clip(MqShape.full)
            .background(Color.White.copy(alpha = 0.16f))
            .drawBehind { drawRoundRect(MqColor.accent, size = Size(size.width * at, size.height), cornerRadius = CornerRadius(size.height / 2)) },
    )
}

/** What can be done with one download. */
@Composable
private fun DownloadSheet(e: DownloadEntry, onDismiss: () -> Unit) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val downloads = app.graph.downloads
    val device = thisDevice()
    val it = e.asLeft
    MqSheet(listOfNotNull(it.seriesName, episodeLabel(it).ifEmpty { null }, it.name).joinToString(" · "), onDismiss) { sheet ->
        if (e.done) {
            val resume = it.inProgress
            SheetItem(if (resume) "Resume" else "Play", R.drawable.ic_play) { sheet.close { nav.play(it) } }
            if (resume) SheetItem("Play from Start", R.drawable.ic_restart) { sheet.close { nav.play(it, PlayRequest(it.id, fromStart = true)) } }
        }
        when (e.state) {
            DownloadState.Done -> Unit
            DownloadState.Paused -> SheetItem("Resume Download", R.drawable.ic_download) { sheet.close { downloads.resume(it.id) } }
            DownloadState.Failed -> SheetItem("Try Again", R.drawable.ic_restart) { sheet.close { downloads.resume(it.id) } }
            else -> {
                if (e.state == DownloadState.Retrying) SheetItem("Try Now", R.drawable.ic_restart) { sheet.close { downloads.resume(it.id) } }
                SheetItem("Pause Download", R.drawable.ic_pause) { sheet.close { downloads.pause(it.id) } }
            }
        }
        SheetItem("Open", R.drawable.ic_info) { sheet.close { nav.go(Routes.detail(it.id)) } }
        SheetLine()
        SheetItem(if (e.done || e.state == DownloadState.Failed) "Remove Download" else "Cancel Download", R.drawable.ic_delete, danger = true) {
            sheet.close {
                downloads.remove(it.id)
                app.notify(if (e.done) "Removed ${it.name} from $device" else "Cancelled ${it.name}")
            }
        }
    }
}

/** On Home without the server: what's shown is from last time, and [saved] downloaded titles still play. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OfflineNote(saved: Int, onRetry: () -> Unit) {
    val app = LocalApp.current
    val nav = LocalNav.current
    Column(Modifier.widthIn(max = 640.dp)) {
        Text(
            if (app.graph.connection.offline) "You’re offline" else "Can’t reach your server",
            color = MqColor.text, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() },
        )
        Text(
            "Downloaded titles play as usual, and where you stop is sent to the server when it’s back.",
            color = MqColor.text2, style = MaterialTheme.typography.bodyLarge.copy(lineHeight = 1.5.em), modifier = Modifier.padding(top = MqSpace.sp2, bottom = MqSpace.sp5),
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
            MqButton("Go to Downloads", { nav.go(Routes.DOWNLOADS) }, kind = ButtonKind.Primary, icon = R.drawable.ic_download, sub = countLabel(saved, "title"))
            MqButton("Try Again", onRetry)
        }
    }
}
