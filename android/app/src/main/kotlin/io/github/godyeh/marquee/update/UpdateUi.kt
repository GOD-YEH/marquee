package io.github.godyeh.marquee.update

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.ui.Floats
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.glassy
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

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

/** There's a new version, and it takes somebody to say so for it to go in. */
val UpdateState.waits: Boolean get() = this is UpdateState.Ready || this is UpdateState.Available

/** What the note says, kept while it leaves. */
private data class News(val version: String, val ready: Boolean, val busy: Boolean = false)

/**
 * A note at the bottom once a new version is ready to install, or out (on mobile data), like the
 * desktop's update note: Update, or Not Now until the next version. On a phone it's as wide as the tab bar.
 * It keeps [quiet] in Settings, which says the same, and on a TV: there it would lie over the rows for good, out of the
 * arrows' way. The gear has a dot instead.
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
    Floats(news != null, modifier, comes = MqMotion.slow) {
        if (said == null) return@Floats
        val compact = LocalMqLayout.current.compact
        Row(
            Modifier
                .padding(start = MqSpace.sp4, end = MqSpace.sp4, bottom = if (compact) MqSpace.sp2 else MqSpace.sp6)
                .widthIn(max = if (compact) 520.dp else 560.dp)
                .glassy(MqShape.box, thick = true)
                .semantics { liveRegion = LiveRegionMode.Polite }
                // Its buttons sit 4 dp inside it, like every capsule's.
                .padding(start = MqSpace.sp5, end = MqSize.inset, top = MqSize.inset, bottom = MqSize.inset),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1),
        ) {
            Text(
                if (said.ready) "Marquee ${said.version} is ready" else "Marquee ${said.version} is out",
                color = MqColor.text, fontSize = MqType.sm, fontWeight = FontWeight.Medium,
                modifier = Modifier.weight(1f, fill = compact).padding(end = MqSpace.sp2),
            )
            MqButton("Not Now", { notNow = said.version }, small = true)
            MqButton(if (said.ready) "Update" else "Download", { if (said.ready) updater.install() else updater.downloadNow() }, kind = ButtonKind.Primary, small = true, busy = said.busy)
        }
    }
}
