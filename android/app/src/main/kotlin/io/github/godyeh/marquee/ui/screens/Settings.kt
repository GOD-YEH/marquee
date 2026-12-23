package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.BuildConfig
import io.github.godyeh.marquee.core.SegmentType
import io.github.godyeh.marquee.core.SkipMode
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqSelect
import io.github.godyeh.marquee.ui.components.MqSwitchRow
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.thisDevice
import io.github.godyeh.marquee.update.UpdateState
import io.github.godyeh.marquee.update.updateText

private const val RELEASES = "https://github.com/GOD-YEH/marquee/releases"
private const val LICENSES = "https://github.com/GOD-YEH/marquee/blob/main/notices/THIRD_PARTY_NOTICES.md"

@Composable
fun SettingsScreen() {
    val layout = LocalMqLayout.current
    val list = rememberLazyListState()
    ScrollTopOn(Routes.SETTINGS, list)
    ListHeader(list, "Settings")
    LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
        item("title") { PageTitle("Settings") }
        item("panels") {
            // One column of panels, or two side by side once there's room for both.
            if (layout.width >= 1200.dp) {
                Row(Modifier.padding(horizontal = layout.pad).widthIn(max = 1560.dp), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp5)) {
                    Column(Modifier.weight(1f)) { AccountPanel(); PlayerPanel(); SkippingPanel() }
                    Column(Modifier.weight(1f)) { DownloadsPanel(); AboutPanel() }
                }
            } else {
                Column(Modifier.padding(horizontal = layout.pad).widthIn(max = 760.dp)) { AccountPanel(); PlayerPanel(); SkippingPanel(); DownloadsPanel(); AboutPanel() }
            }
        }
    }
}

@Composable
private fun AccountPanel() {
    val app = LocalApp.current
    val s = LocalJf.current.session
    Panel("Account") {
        SetRow("Server") { Value(listOfNotNull(s.serverName, s.server).joinToString(" · ")) }
        SetRow("Signed in as") { Value(s.userName) }
        SetRow { MqButton("Sign Out", { app.signOut() }) }
    }
}

@Composable
private fun PlayerPanel() {
    val prefs = LocalApp.current.graph.prefs
    var next by remember { mutableStateOf(prefs.autoplayNext) }
    var background by remember { mutableStateOf(prefs.backgroundAudio) }
    Panel("Player") {
        SetRow("Playback") { Value("Videos play in Marquee’s built-in player. When it can’t play a file as it is, your server converts it, which can take a moment to start.") }
        SetRow("Next episode") { MqSwitchRow("Play the next episode when one ends", next, { next = it; prefs.autoplayNext = it }) }
        SetRow("Outside the player") { MqSwitchRow("Keep playing the sound when you leave Marquee", background, { background = it; prefs.backgroundAudio = it }) }
    }
}

@Composable
private fun SkippingPanel() {
    val prefs = LocalApp.current.graph.prefs
    var skip by remember { mutableStateOf(prefs.skip) }
    Panel(
        "Skipping",
        "Intros, recaps, previews, commercials and credits, where your server has marked them. With another episode after this one, skipping the credits plays it.",
    ) {
        SegmentType.entries.forEach { t ->
            SetRow(t.plural) {
                MqSelect(
                    t.plural, SkipMode.entries.map { it.label }, SkipMode.entries.indexOf(skip[t] ?: SkipMode.Button),
                    { i -> prefs.setSkip(t, SkipMode.entries[i]); skip = prefs.skip },
                    if (LocalMqLayout.current.compact) Modifier.fillMaxWidth() else Modifier.width(260.dp),
                )
            }
        }
    }
}

@Composable
private fun DownloadsPanel() {
    val app = LocalApp.current
    val nav = LocalNav.current
    val prefs = app.graph.prefs
    val downloads = app.graph.downloads
    val done = downloads.entries.count { it.done }
    var mobile by remember { mutableStateOf(prefs.downloadOnMobileData) }
    Panel("Downloads") {
        SetRow("Mobile data") {
            MqSwitchRow("Download on mobile data", mobile, { mobile = it; prefs.downloadOnMobileData = it; downloads.resume() }, hint = "When it’s off, downloads wait for Wi-Fi.")
        }
        SetRow("On ${thisDevice()}") {
            val free = "${formatBytes(downloads.freeBytes())} free"
            Value(if (done == 0) "Nothing yet · $free" else listOf(countLabel(done, "title"), formatBytes(downloads.usedBytes()), free).joinToString(" · "))
        }
        SetRow { MqButton("Open Downloads", { nav.go(Routes.DOWNLOADS) }) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AboutPanel() {
    val updater = LocalApp.current.graph.updater
    val update = updater.state
    val links = LocalUriHandler.current
    Panel("About") {
        SetRow("Version") { Value("Marquee ${BuildConfig.VERSION_NAME} for Android") }
        SetRow("Updates") { Value(updateText(update), warn = update is UpdateState.Error) }
        SetRow {
            // Wraps on a narrow phone instead of pushing the second button off the panel.
            FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                when (update) {
                    is UpdateState.Ready -> MqButton("Install ${update.version}", { updater.install() }, kind = ButtonKind.Primary)
                    is UpdateState.Available -> MqButton("Download ${update.version}", { updater.downloadNow() }, kind = ButtonKind.Primary)
                    is UpdateState.Off -> Unit
                    else -> MqButton(
                        "Check for Updates", { updater.checkNow() },
                        enabled = update !is UpdateState.Downloading && update !is UpdateState.Installing, busy = update is UpdateState.Checking,
                    )
                }
                MqButton("Release Notes", { links.openUri(RELEASES) })
                MqButton("Open-Source Licenses", { links.openUri(LICENSES) })
            }
        }
    }
}

/** A settings panel: its name, what it's about where that needs saying, and rows with a line above each. */
@Composable
private fun Panel(title: String, intro: String? = null, content: @Composable () -> Unit) {
    val compact = LocalMqLayout.current.compact
    Column(
        Modifier
            .padding(bottom = if (compact) MqSpace.sp4 else MqSpace.sp5)
            .fillMaxWidth()
            .clip(MqShape.md)
            .background(MqColor.panel)
            .border(1.dp, MqColor.line, MqShape.md)
            .padding(horizontal = if (compact) MqSpace.sp4 else MqSpace.sp6)
            .padding(bottom = MqSpace.sp2),
    ) {
        Text(
            title, style = MaterialTheme.typography.titleMedium, color = MqColor.text,
            modifier = Modifier.padding(top = MqSpace.sp5, bottom = MqSpace.sp3).semantics { heading() },
        )
        if (intro != null) {
            Text(intro, style = MaterialTheme.typography.bodySmall.copy(lineHeight = 1.5.em), color = MqColor.muted, modifier = Modifier.padding(bottom = MqSpace.sp4))
        }
        content()
    }
}

/** A row: a muted label, then the value or control. Side by side in every panel; on a phone the label goes above. */
@Composable
private fun SetRow(label: String? = null, content: @Composable () -> Unit) {
    val name = @Composable { m: Modifier -> if (label != null) Text(label, color = MqColor.muted, style = MaterialTheme.typography.bodyLarge, modifier = m) }
    Box(Modifier.fillMaxWidth().height(1.dp).background(MqColor.line))
    if (LocalMqLayout.current.compact) {
        Column(Modifier.fillMaxWidth().padding(vertical = MqSpace.sp3), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
            name(Modifier)
            content()
        }
    } else {
        Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(vertical = MqSpace.sp2), verticalAlignment = Alignment.CenterVertically) {
            if (label != null) name(Modifier.width(180.dp)) else Spacer(Modifier.width(180.dp))
            Spacer(Modifier.width(MqSpace.sp4))
            Box(Modifier.weight(1f)) { content() }
        }
    }
}

@Composable
private fun Value(text: String, warn: Boolean = false) = Text(text, color = if (warn) MqColor.warn else MqColor.text, style = MaterialTheme.typography.bodyLarge)
