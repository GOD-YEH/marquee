package io.github.godyeh.marquee.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.core.PublicUser
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape

/** Someone's picture on the server, or their first letter; [busy] while they're being signed in. */
@Composable
fun Avatar(server: String, user: PublicUser, modifier: Modifier = Modifier, size: Dp = 84.dp, busy: Boolean = false) {
    val auth = LocalApp.current.graph.auth
    val px = with(LocalDensity.current) { size.roundToPx() }
    val art = remember(server, user, px) { auth.userImage(server, user, px) }
    Box(modifier.size(size).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        Box(Modifier.fillMaxSize().alpha(if (busy) 0.35f else 1f).clip(MqShape.full), contentAlignment = Alignment.Center) {
            if (art != null) {
                Artwork(art, Modifier.fillMaxSize(), shape = null)
            } else {
                Box(Modifier.fillMaxSize().background(Letter))
                // It goes with the circle, not with the size of the phone's text.
                val letter = with(LocalDensity.current) { (size * 0.4f).toSp() }
                Text(user.name.take(1).uppercase(), color = MqColor.onAccent, fontSize = letter, fontWeight = FontWeight.SemiBold)
            }
        }
        if (busy) MqSpinner()
    }
}

private val Letter = Brush.linearGradient(listOf(MqColor.accent, MqColor.accent2))
