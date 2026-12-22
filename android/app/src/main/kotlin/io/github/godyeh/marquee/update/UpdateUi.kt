package io.github.godyeh.marquee.update

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.ui.FloatShadow
import io.github.godyeh.marquee.ui.arrive
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.leave
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSpace

/** One line for Settings, worded like the desktop's (`src/components/UpdateBanner.tsx`). */
fun updateText(s: UpdateState): String = when (s) {
    is UpdateState.Off -> s.why
    UpdateState.Idle -> "Not checked yet."
    UpdateState.Checking -> "Checking…"
    UpdateState.Latest -> "You have the latest version."
    is UpdateState.Available -> "${s.version} is out (${formatBytes(s.bytes)}). It downloads on Wi-Fi, or now if you choose."
    is UpdateState.Downloading -> "Downloading ${s.version}… ${s.percent}%"
    is UpdateState.Ready -> "${s.version} is ready to install."
    is UpdateState.Installing -> "Installing ${s.version}…"
    is UpdateState.Error -> s.message
}

/** What the note says, kept while it leaves. */
private data class News(val version: String, val ready: Boolean, val busy: Boolean = false)

/**
 * A note at the bottom once a new version is ready to install, or out (on mobile data), like the
 * desktop's update note: Update, or Not Now until the next version. On a phone its buttons are under it.
 * It keeps [quiet] in Settings, which says the same.
 */
@Composable
fun UpdateNote(quiet: Boolean, modifier: Modifier = Modifier) {
    val updater = LocalContext.current.graph.updater
    var notNow by rememberSaveable { mutableStateOf<String?>(null) }
    val news = when (val s = updater.state) {
        is UpdateState.Ready -> News(s.version, ready = true)
        // Until Android asks, or closes the app: a moment on a slow phone.
        is UpdateState.Installing -> News(s.version, ready = true, busy = true)
        is UpdateState.Available -> News(s.version, ready = false)
        else -> null
    }?.takeIf { it.version != notNow && !quiet }
    val said = rememberLast(news)
    AnimatedVisibility(visible = news != null, modifier = modifier, enter = arrive(), exit = leave(), label = "update note") {
        if (said == null) return@AnimatedVisibility
        val compact = LocalMqLayout.current.compact
        // Concentric with the small buttons inside: their radius (18) plus the padding around them (12).
        val shape = RoundedCornerShape(30.dp)
        val text = @Composable { m: Modifier ->
            Text(
                if (said.ready) "Marquee ${said.version} is ready to install." else "Marquee ${said.version} is out.",
                color = MqColor.text, style = MaterialTheme.typography.bodyMedium, modifier = m,
            )
        }
        val buttons = @Composable {
            MqButton(if (said.ready) "Update" else "Download", { if (said.ready) updater.install() else updater.downloadNow() }, kind = ButtonKind.Primary, small = true, busy = said.busy)
            MqButton("Not Now", { notNow = said.version }, kind = ButtonKind.Link, small = true)
        }
        Box(Modifier.padding(start = MqSpace.sp4, end = MqSpace.sp4, bottom = if (compact) 0.dp else MqSpace.sp6).widthIn(max = 560.dp)) {
            FloatShadow(shape)
            val frame = Modifier.clip(shape).background(MqColor.float).border(1.dp, MqColor.line, shape).semantics { liveRegion = LiveRegionMode.Polite }
            if (compact) {
                Column(frame.fillMaxWidth().padding(start = MqSpace.sp5, end = MqSpace.sp5, top = MqSpace.sp4, bottom = 6.dp)) {
                    text(Modifier)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4)) { buttons() }
                }
            } else {
                Row(
                    frame.padding(start = MqSpace.sp5, end = MqSpace.sp5, top = 6.dp, bottom = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
                ) {
                    text(Modifier.weight(1f, fill = false))
                    buttons()
                }
            }
        }
    }
}
