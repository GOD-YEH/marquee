package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalUriHandler
import io.github.godyeh.marquee.BuildConfig
import io.github.godyeh.marquee.update.UpdateState
import io.github.godyeh.marquee.update.updateText
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqSwitchRow
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace

@Composable
fun SettingsScreen() {
    val app = LocalApp.current
    val jf = app.jf ?: return
    val layout = LocalMqLayout.current
    val prefs = app.graph.prefs
    var background by remember { mutableStateOf(prefs.backgroundAudio) }
    var mobileData by remember { mutableStateOf(prefs.downloadOnMobileData) }
    val s = jf.session
    val list = rememberLazyListState()
    ScrollTopOn(Routes.SETTINGS, list)

    Page {
        LazyColumn(state = list, contentPadding = listPadding(), modifier = Modifier.fillMaxSize()) {
            item("title") { PageTitle("Settings") }
            item("account") {
                Panel("Account") {
                    SetRow("Server", listOfNotNull(s.serverName, s.server).joinToString(" · "))
                    SetRow("Signed in as", s.userName)
                    MqButton("Sign Out", { app.signOut() })
                }
            }
            item("player") {
                Panel("Player") {
                    MqSwitchRow("Keep playing audio when you leave the player", background, { background = it; prefs.backgroundAudio = it })
                }
            }
            item("downloads") {
                val nav = LocalNav.current
                val downloads = app.graph.downloads
                val done = downloads.entries.count { it.done }
                Panel("Downloads") {
                    MqSwitchRow("Download on mobile data", mobileData, { mobileData = it; prefs.downloadOnMobileData = it; downloads.resume() })
                    Text(
                        "Off: downloads wait for Wi-Fi.",
                        color = MqColor.muted, style = MaterialTheme.typography.bodySmall,
                    )
                    SetRow(
                        "On this phone",
                        listOf(
                            if (done == 1) "1 title" else "$done titles",
                            formatBytes(downloads.usedBytes()),
                            "${formatBytes(downloads.freeBytes())} free",
                        ).joinToString(" · "),
                    )
                    MqButton("Open Downloads", { nav.go(Routes.DOWNLOADS) })
                }
            }
            item("about") {
                val updater = app.graph.updater
                val update = updater.state
                val links = LocalUriHandler.current
                Panel("About") {
                    SetRow("Version", "Marquee ${BuildConfig.VERSION_NAME}")
                    SetRow("Updates", updateText(update), warn = update is UpdateState.Error)
                    // Wraps on a narrow phone instead of pushing the second button off the panel.
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3), verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                        when (update) {
                            is UpdateState.Ready -> MqButton("Install ${update.version}", { updater.install() }, kind = ButtonKind.Primary)
                            is UpdateState.Available -> MqButton("Download ${update.version}", { updater.downloadNow() }, kind = ButtonKind.Primary)
                            is UpdateState.Off -> Unit
                            else -> MqButton(
                                "Check for Updates",
                                { updater.checkNow() },
                                enabled = update !is UpdateState.Checking && update !is UpdateState.Downloading && update !is UpdateState.Installing,
                            )
                        }
                        MqButton("Release Notes", { links.openUri("https://github.com/GOD-YEH/marquee/releases") })
                    }
                }
            }
        }
    }
}

@Composable
private fun Panel(title: String, content: @Composable () -> Unit) {
    val layout = LocalMqLayout.current
    Column(
        Modifier
            .padding(horizontal = layout.pad, vertical = MqSpace.sp3)
            .widthIn(max = 720.dp)
            .fillMaxWidth()
            .clip(MqShape.md)
            .background(MqColor.panel)
            .border(1.dp, MqColor.line, MqShape.md)
            .padding(MqSpace.sp6),
        verticalArrangement = Arrangement.spacedBy(MqSpace.sp3),
    ) {
        Text(title, style = MaterialTheme.typography.titleLarge, color = MqColor.text, modifier = Modifier.semantics { heading() })
        content()
    }
}

/** A label column and a value column, the same widths in every panel. */
@Composable
private fun SetRow(label: String, value: String, warn: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4)) {
        Text(label, color = MqColor.muted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(0.35f))
        Text(value, color = if (warn) MqColor.warn else MqColor.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(0.65f))
    }
}
