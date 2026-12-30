package io.github.godyeh.marquee.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.components.MqSpinner
import io.github.godyeh.marquee.ui.screens.headerTop
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace

private val Ring = 16.dp

/**
 * The page is being asked for again (§7): a small ring under the header. It follows the finger that pulls the
 * page, filling up until letting go reloads, then turns until everything is here. It's the same one when the
 * place you're in is chosen once more.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Reloading(pull: PullToRefreshState, on: Boolean, modifier: Modifier = Modifier) {
    val there by remember(pull) { derivedStateOf { pull.distanceFraction > 0.01f } }
    if (!there && !on) return
    Box(
        modifier
            .padding(top = headerTop() + MqSpace.sp2)
            .graphicsLayer {
                val far = pull.distanceFraction.coerceIn(0f, 1f)
                alpha = far
                translationY = -(1f - far) * 24.dp.toPx()
                scaleX = 0.8f + 0.2f * far
                scaleY = scaleX
            }
            .size(32.dp)
            .glassy(MqShape.full)
            .semantics {
                if (on) contentDescription = "Reloading"
                liveRegion = LiveRegionMode.Polite
            },
        contentAlignment = Alignment.Center,
    ) {
        if (on) {
            MqSpinner(size = Ring)
        } else {
            Canvas(Modifier.size(Ring)) {
                val w = 2.dp.toPx()
                val at = Offset(w / 2, w / 2)
                val round = Size(size.width - w, size.height - w)
                val far = pull.distanceFraction.coerceIn(0f, 1f)
                drawArc(Color.White.copy(alpha = 0.14f), 0f, 360f, false, at, round, style = Stroke(w))
                drawArc(MqColor.accent, -90f, 360f * far, false, at, round, style = Stroke(w, cap = StrokeCap.Round))
            }
        }
    }
}
