package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.BuildConfig
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.DownloadSize
import io.github.godyeh.marquee.core.PublicUser
import io.github.godyeh.marquee.core.Quality
import io.github.godyeh.marquee.core.SegmentType
import io.github.godyeh.marquee.core.SkipMode
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.name
import io.github.godyeh.marquee.core.skipSummary
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.components.Avatar
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.GroupRow
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqGroup
import io.github.godyeh.marquee.ui.components.MqSwitchRow
import io.github.godyeh.marquee.ui.components.PageRow
import io.github.godyeh.marquee.ui.components.PickerRow
import io.github.godyeh.marquee.ui.components.rememberVisit
import io.github.godyeh.marquee.ui.mainFocus
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.thisDevice
import io.github.godyeh.marquee.update.UpdateState
import io.github.godyeh.marquee.update.Updater
import io.github.godyeh.marquee.update.updateText
import io.github.godyeh.marquee.update.waits

private const val RELEASES = "https://github.com/GOD-YEH/marquee/releases"
private const val LICENSES = "https://github.com/GOD-YEH/marquee/blob/main/notices/THIRD_PARTY_NOTICES.md"

/** A TV leaves out what isn't about one: a browser, mobile data, and what goes on once Marquee is left. Its downloads are in the header, once there are some. */
@Composable
fun SettingsScreen() = SettingsPage(Routes.SETTINGS, "Settings") {
    val tv = LocalMqLayout.current.tv
    // What the gear's dot was about comes first. Not once the page is open: everything under it would move.
    val updater = LocalApp.current.graph.updater
    val news = remember { tv && updater.state.waits }
    if (news) NewVersion()
    Account(tv)
    Playback(tv)
    StreamingQuality(tv)
    if (!tv) Downloads()
    Controls()
    About(tv, said = news)
}

/** A new version, on a TV: nothing lies over the pages about it there. */
@Composable
private fun NewVersion() = MqGroup(null) {
    val updater = LocalApp.current.graph.updater
    val update = updater.state
    val version = when (update) {
        is UpdateState.Ready -> update.version
        is UpdateState.Available -> update.version
        is UpdateState.Installing -> update.version
        else -> null
    }
    GroupRow(
        if (version != null) "Marquee $version" else "Update",
        sub = if (update is UpdateState.Ready) "Ready to install. When Marquee closes, open it again." else updateText(update),
        subColor = if (update is UpdateState.Error) MqColor.warn else MqColor.muted,
    ) { UpdateButton(updater, Modifier.mainFocus()) }
}

/** What the player does with intros, recaps and the like. */
@Composable
fun SkippingScreen() = SettingsPage(Routes.SKIPPING, "Skipping") {
    val prefs = LocalApp.current.graph.prefs
    var skip by remember { mutableStateOf(prefs.skip) }
    MqGroup(null, note = "Where your server has marked them, or an episode’s chapters are named for them. With another episode after this one, skipping the credits plays it.") {
        SegmentType.entries.forEach { t ->
            PickerRow(
                t.plural, SkipMode.entries.map { it.label }, SkipMode.entries.indexOf(skip[t] ?: SkipMode.Button),
                { i -> prefs.setSkip(t, SkipMode.entries[i]); skip = prefs.skip }, height = 56.dp,
            )
        }
    }
}

/** Groups of rows, one under the other in one column. */
@Composable
private fun SettingsPage(route: String, title: String, groups: @Composable () -> Unit) {
    val pad = LocalMqLayout.current.pad
    val list = rememberLazyListState()
    ScrollTopOn(route, list)
    ListHeader(list, title)
    LazyColumn(state = list, contentPadding = listPadding(), horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxSize()) {
        item("settings") {
            Column(Modifier.padding(horizontal = pad).widthIn(max = 720.dp).fillMaxWidth()) {
                PageTitle(title, padded = false)
                Column(verticalArrangement = Arrangement.spacedBy(MqSpace.sp8)) { groups() }
            }
        }
    }
}

/** Who's signed in, and to which server. */
@Composable
private fun Account(tv: Boolean) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val s = jf.session
    val me = rememberLoad("me", refresh = 0) { jf.me() }.data ?: PublicUser(id = s.userId, name = s.userName)
    MqGroup("Account") {
        GroupRow(s.userName, facts = listOf(s.serverName, s.server), before = { Avatar(s.server, me, size = MqSize.ctlH) }) {
            MqButton("Sign Out", { app.signOut() }, small = true)
        }
        if (!tv) LinkRow("Open Jellyfin in Your Browser", s.server)
    }
}

@Composable
private fun Playback(tv: Boolean) {
    val nav = LocalNav.current
    val prefs = LocalApp.current.graph.prefs
    var next by remember { mutableStateOf(prefs.autoplayNext) }
    var background by remember { mutableStateOf(prefs.backgroundAudio) }
    MqGroup("Playback", note = "Videos play in Marquee’s built-in player. When it can’t play a file as it is, your server converts it, which can take a moment to start.") {
        MqSwitchRow("Play the Next Episode", next, { next = it; prefs.autoplayNext = it }, sub = "When one ends, after a short countdown")
        PageRow("Skipping", "Intros, credits and more", skipSummary(prefs.skip)) { nav.go(Routes.SKIPPING) }
        if (!tv) MqSwitchRow("Keep the Sound Playing", background, { background = it; prefs.backgroundAudio = it }, sub = "When you leave Marquee during a video")
    }
}

/** What videos start with (core/Quality.kt); in the player it's chosen for that time. */
@Composable
private fun StreamingQuality(tv: Boolean) {
    val prefs = LocalApp.current.graph.prefs
    MqGroup("Streaming Quality", note = "Auto plays the original, or something smaller when your connection can’t keep up. Your server converts it as you watch.") {
        for ((label, metered) in if (tv) listOf("Quality" to false) else listOf("On Wi-Fi" to false, "On Mobile Data" to true)) {
            var chosen by remember { mutableStateOf(prefs.quality(metered)) }
            PickerRow(label, Quality.all.map { it.name }, Quality.all.indexOf(chosen), { i -> Quality.all[i].let { chosen = it; prefs.setQuality(metered, it) } }, height = 56.dp)
        }
    }
}

@Composable
private fun Downloads() {
    val app = LocalApp.current
    val nav = LocalNav.current
    val prefs = app.graph.prefs
    val downloads = app.graph.downloads
    val done = downloads.entries.count { it.done }
    var mobile by remember { mutableStateOf(prefs.downloadOnMobileData) }
    var size by remember { mutableStateOf(prefs.downloadSize) }
    MqGroup("Downloads", note = "Smaller copies are made by your server as they come down, so they take longer.") {
        PickerRow("Download Quality", DownloadSize.entries.map { it.label }, size.ordinal, { i -> DownloadSize.entries[i].let { size = it; prefs.downloadSize = it } }, height = 56.dp)
        MqSwitchRow("Download on Mobile Data", mobile, { mobile = it; prefs.downloadOnMobileData = it; downloads.resume() }, sub = "When it’s off, downloads wait for Wi-Fi")
        val free = "${formatBytes(downloads.freeBytes())} free"
        GroupRow("On ${thisDevice()}", sub = if (done == 0) "Nothing yet · $free" else listOf(countLabel(done, "title"), formatBytes(downloads.usedBytes()), free).joinToString(" · ")) {
            MqButton("Open Downloads", { nav.go(Routes.DOWNLOADS) }, small = true)
        }
    }
}

/** Which version this is, whether there's a newer one unless that's [said] already, and where to read more. */
@Composable
private fun About(tv: Boolean, said: Boolean) {
    val updater = LocalApp.current.graph.updater
    val update = updater.state
    MqGroup("About") {
        if (said) GroupRow("Marquee ${BuildConfig.VERSION_NAME}")
        else GroupRow("Marquee ${BuildConfig.VERSION_NAME}", sub = updateText(update), subColor = if (update is UpdateState.Error) MqColor.warn else MqColor.muted) { UpdateButton(updater) }
        if (updater.slow) {
            GroupRow("Make Marquee Smoother", sub = "Installs this version once more, so your TV can prepare it. When Marquee closes, open it again.") {
                MqButton("Prepare", { updater.prepare() }, small = true, busy = updater.preparing)
            }
        }
        if (tv) {
            GroupRow("Release Notes and Open-Source Licenses", sub = "github.com/GOD-YEH/marquee")
        } else {
            LinkRow("Release Notes", RELEASES)
            LinkRow("Open-Source Licenses", LICENSES)
        }
    }
}

/** What there is to do about a newer version now. It's the same button all the time, so it keeps the focus. */
@Composable
private fun UpdateButton(updater: Updater, modifier: Modifier = Modifier) {
    val update = updater.state
    if (update is UpdateState.Off) return
    val says = when (update) {
        is UpdateState.Ready -> "Install ${update.version}"
        is UpdateState.Installing -> "Install ${update.version}"
        is UpdateState.Available -> "Download ${update.version}"
        else -> "Check for Updates"
    }
    MqButton(
        says,
        {
            when (update) {
                is UpdateState.Ready -> updater.install()
                is UpdateState.Available -> updater.downloadNow()
                else -> updater.checkNow()
            }
        },
        modifier,
        kind = if (update.waits || update is UpdateState.Installing) ButtonKind.Primary else ButtonKind.Plain, small = true,
        busy = update is UpdateState.Installing || update is UpdateState.Checking || update is UpdateState.Downloading,
    )
}

/** A row that opens a page in the browser. */
@Composable
private fun LinkRow(label: String, url: String) {
    val visit = rememberVisit()
    GroupRow(label, onClick = { visit(url) }) {
        Icon(painterResource(R.drawable.ic_out), contentDescription = "Opens in your browser", tint = MqColor.muted, modifier = Modifier.size(18.dp))
    }
}
