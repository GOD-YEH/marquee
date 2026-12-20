package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.TICKS_PER_SECOND
import io.github.godyeh.marquee.core.downloadLine
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.sortDownloads
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Tab
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.components.Art
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.EmptyState
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.launch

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
    val entries = sortDownloads(downloads.entries)
    var sheetFor by remember { mutableStateOf<String?>(null) }
    // The server may answer now: send it positions from offline watching, fetch missing subtitles.
    LaunchedEffect(app.jf) { app.jf?.let { downloads.sync(it) } }

    Page {
        LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
            item("title") {
                val done = entries.count { it.done }
                val sub = if (entries.isEmpty()) null else listOfNotNull(
                    "Offline".takeIf { app.graph.connection.offline },
                    if (done == 1) "1 title" else "$done titles",
                    "${formatBytes(downloads.usedBytes())} on this phone",
                    "${formatBytes(downloads.freeBytes())} free",
                ).joinToString(" · ")
                PageTitle("Downloads", sub)
            }
            if (entries.any { it.state == DownloadState.WaitingForWifi }) {
                item("wifi") {
                    Text(
                        "Downloads wait for Wi-Fi. You can let them use mobile data in Settings.",
                        color = MqColor.text2,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(horizontal = LocalMqLayout.current.pad, vertical = MqSpace.sp2),
                    )
                }
            }
            if (entries.isEmpty()) {
                item("empty") {
                    EmptyState(
                        "No downloads yet",
                        text = "Download movies and episodes from their pages to watch them without a connection.",
                        icon = R.drawable.ic_download,
                        action = "Browse Libraries",
                        onAction = { nav.tab(Tab.Libraries) },
                    )
                }
            }
            items(entries, key = { it.itemId }, contentType = { "download" }) { e ->
                DownloadRow(e, onMore = { sheetFor = e.itemId })
            }
        }
    }
    sheetFor?.let { id -> downloads.entry(id)?.let { e -> DownloadSheet(e) { sheetFor = null } } ?: run { sheetFor = null } }
}

@Composable
private fun DownloadRow(e: DownloadEntry, onMore: () -> Unit) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val it = e.item
    val title = if (it.type == "Episode") it.seriesName ?: it.name else it.name
    val sub = if (it.type == "Episode") listOf(episodeLabel(it), it.name).filter { s -> s.isNotEmpty() }.joinToString(" · ") else it.productionYear?.toString()
    val runtime = it.runTimeTicks ?: 0L
    val watched = if (e.played) 1f else if (runtime > 0) (e.positionTicks.toFloat() / runtime).coerceIn(0f, 1f) else 0f
    Pressable(
        onClick = { if (e.done) nav.play(it) else onMore() },
        label = listOfNotNull(title, sub, downloadLine(e)).joinToString(", "),
        shape = MqShape.sm,
        onLongClick = onMore,
        longClickLabel = "Actions",
        modifier = Modifier.fillMaxWidth().padding(horizontal = layout.pad),
    ) {
        Row(Modifier.fillMaxWidth().padding(vertical = MqSpace.sp2), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(if (layout.compact) 150.dp else 220.dp).aspectRatio(16f / 9f)) {
                Art(app.graph.downloads.artFile(e)?.let { f -> "file://${f.path}" }, Modifier.fillMaxSize(), fallback = title)
                if (e.done && watched > 0f && !e.played) {
                    Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color.Black.copy(alpha = 0.5f))) {
                        Box(Modifier.fillMaxWidth(watched).height(4.dp).background(MqColor.accent))
                    }
                }
                if (e.done) {
                    Icon(
                        painterResource(if (e.played) R.drawable.ic_check else R.drawable.ic_play), null, tint = MqColor.text,
                        modifier = Modifier.align(Alignment.Center).size(36.dp).clip(MqShape.full).background(Color.Black.copy(alpha = 0.45f)).padding(9.dp),
                    )
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MqSpace.sp1)) {
                Text(title, color = MqColor.text, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (!sub.isNullOrEmpty()) Text(sub, color = MqColor.text2, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    downloadLine(e),
                    color = if (e.state == DownloadState.Failed) MqColor.warn else MqColor.muted,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (e.active) {
                    Spacer(Modifier.height(MqSpace.sp1))
                    Box(Modifier.fillMaxWidth().height(4.dp).clip(MqShape.full).background(MqColor.text.copy(alpha = 0.15f))) {
                        Box(Modifier.fillMaxWidth(e.fraction ?: 0f).height(4.dp).background(MqColor.accent))
                    }
                }
            }
            MqIconButton(R.drawable.ic_more, "More for $title", onMore)
        }
    }
}

/** Actions for one download, in the actions menu's bottom sheet (§4). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DownloadSheet(e: DownloadEntry, onDismiss: () -> Unit) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val downloads = app.graph.downloads
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val it = e.item

    fun close(then: () -> Unit = {}) {
        scope.launch { state.hide() }.invokeOnCompletion { onDismiss(); then() }
    }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = state, containerColor = MqColor.surfaceSolid, shape = MqShape.panelTop) {
        Column(Modifier.fillMaxWidth().padding(bottom = MqSpace.sp6)) {
            Text(
                listOfNotNull(it.seriesName, episodeLabel(it).ifEmpty { null }, it.name).joinToString(" · "),
                color = MqColor.muted, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = MqSpace.sp6, vertical = MqSpace.sp2),
            )
            if (e.done) {
                val resume = !e.played && e.positionTicks > 30 * TICKS_PER_SECOND
                DownloadSheetItem(if (resume) "Resume" else "Play", R.drawable.ic_play) { close { nav.play(it) } }
                if (resume) DownloadSheetItem("Play from Start", R.drawable.ic_restart) { close { nav.play(it, PlayRequest(it.id, fromStart = true)) } }
            }
            if (e.state == DownloadState.Failed) {
                DownloadSheetItem("Try Again", R.drawable.ic_download) {
                    close {
                        val jf = app.jf ?: return@close
                        app.viewModelScopeLaunch { downloads.start(jf, it, e.sourceId)?.let { msg -> app.notify(msg, error = true) } }
                    }
                }
            }
            DownloadSheetItem("Open", R.drawable.ic_chevron_right) { close { nav.go(Routes.detail(it.id)) } }
            HorizontalDivider(color = MqColor.line, modifier = Modifier.padding(vertical = MqSpace.sp2))
            DownloadSheetItem(if (e.done || e.state == DownloadState.Failed) "Remove Download" else "Cancel Download", R.drawable.ic_delete, danger = true) {
                close {
                    downloads.remove(it.id)
                    app.notify(if (e.done) "Removed ${it.name} from this phone" else "Cancelled ${it.name}")
                }
            }
        }
    }
}

@Composable
private fun DownloadSheetItem(text: String, icon: Int, danger: Boolean = false, onClick: () -> Unit) {
    Pressable(onClick = onClick, label = null, shape = MqShape.xs, modifier = Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().height(52.dp).padding(horizontal = MqSpace.sp6),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
        ) {
            Icon(painterResource(icon), contentDescription = null, tint = if (danger) MqColor.danger else MqColor.muted, modifier = Modifier.size(20.dp))
            Text(text, color = if (danger) MqColor.danger else MqColor.text, style = MaterialTheme.typography.bodyLarge)
            Spacer(Modifier.weight(1f))
        }
    }
}

/** Home while the server can't be reached: what's shown is from last time, and downloads still play. */
@Composable
fun OfflineNote(modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
        Text("You're offline", color = MqColor.text, style = MaterialTheme.typography.titleMedium)
        Text(
            "Marquee is showing what it saw last time. Downloaded titles play as usual, and where you stop is sent to the server when you're back online.",
            color = MqColor.text2, style = MaterialTheme.typography.bodyMedium,
        )
        GoToDownloads()
    }
}

/** For Home without a connection: what's on the phone is still there. */
@Composable
fun GoToDownloads(modifier: Modifier = Modifier) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val n = app.graph.downloads.entries.count { it.done }
    if (n == 0) return
    MqButton(
        "Go to Downloads", { nav.go(Routes.DOWNLOADS) }, modifier,
        kind = ButtonKind.Primary, icon = R.drawable.ic_download,
        sub = if (n == 1) "1 title" else "$n titles",
    )
}
