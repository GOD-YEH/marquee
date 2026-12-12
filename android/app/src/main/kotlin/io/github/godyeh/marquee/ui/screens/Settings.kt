package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import io.github.godyeh.marquee.BuildConfig
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Routes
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
            item("about") {
                Panel("About") {
                    SetRow("Version", "Marquee ${BuildConfig.VERSION_NAME}")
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
private fun SetRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4)) {
        Text(label, color = MqColor.muted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(0.35f))
        Text(value, color = MqColor.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(0.65f))
    }
}
