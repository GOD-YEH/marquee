package io.github.godyeh.marquee.update

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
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
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqSpace
import java.util.Locale

/** One line for Settings, worded like the desktop's (`src/components/UpdateBanner.tsx`). */
fun updateText(s: UpdateState): String = when (s) {
    is UpdateState.Off -> s.why
    UpdateState.Idle -> "Not checked yet."
    UpdateState.Checking -> "Checking…"
    UpdateState.Latest -> "You have the latest version."
    is UpdateState.Available -> "${s.version} is out (${megabytes(s.bytes)}). It downloads on Wi-Fi, or now if you choose."
    is UpdateState.Downloading -> "Downloading ${s.version}… ${s.percent}%"
    is UpdateState.Ready -> "${s.version} is ready to install."
    is UpdateState.Installing -> "Installing ${s.version}…"
    is UpdateState.Error -> s.message
}

private fun megabytes(bytes: Long) = String.format(Locale.US, "%.0f MB", bytes / 1_000_000.0)

/**
 * A note at the bottom once a new version is ready to install, or out (on mobile data), like the
 * desktop's update note: Update, or Not now until the next version.
 */
@Composable
fun UpdateNote(modifier: Modifier = Modifier) {
    val updater = LocalContext.current.graph.updater
    val s = updater.state
    var notNow by rememberSaveable { mutableStateOf<String?>(null) }
    val version = (s as? UpdateState.Ready)?.version ?: (s as? UpdateState.Available)?.version
    AnimatedVisibility(
        visible = version != null && version != notNow,
        enter = fadeIn(tween(MqMotion.fade, easing = MqMotion.ease)) + slideInVertically(tween(MqMotion.fade, easing = MqMotion.ease)) { it / 4 },
        exit = fadeOut(tween(MqMotion.fade, easing = MqMotion.ease)),
        modifier = modifier.windowInsetsPadding(WindowInsets.navigationBars).padding(MqSpace.sp4),
    ) {
        val ready = s is UpdateState.Ready
        // Concentric with the small button inside: its radius (18) plus the padding around it (12).
        val shape = RoundedCornerShape(30.dp)
        Row(
            Modifier
                .widthIn(max = 520.dp)
                .shadow(24.dp, shape)
                .clip(shape)
                .background(MqColor.toast)
                .border(1.dp, MqColor.line, shape)
                .padding(start = MqSpace.sp5, end = MqSpace.sp3, top = MqSpace.sp3, bottom = MqSpace.sp3)
                .semantics { liveRegion = LiveRegionMode.Polite },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        ) {
            Text(
                if (ready) "Marquee $version is ready to install." else "Marquee $version is out.",
                color = MqColor.text,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f, fill = false),
            )
            MqButton(if (ready) "Update" else "Download", { if (ready) updater.install() else updater.downloadNow() }, kind = ButtonKind.Primary, small = true)
            MqButton("Not now", { notNow = version }, kind = ButtonKind.Link, small = true)
        }
    }
}
