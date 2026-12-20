package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace

/** Error box (§4): what failed, the detail, Try Again. Announced like role=alert. */
@Composable
fun ErrorBox(title: String, detail: String?, onRetry: (() -> Unit)?, modifier: Modifier = Modifier) {
    Row(
        modifier
            .fillMaxWidth()
            .padding(vertical = MqSpace.sp4)
            .clip(MqShape.sm)
            .background(MqColor.panel)
            .border(1.dp, MqColor.line, MqShape.sm)
            .padding(horizontal = MqSpace.sp5, vertical = MqSpace.sp4)
            .semantics(mergeDescendants = false) { liveRegion = LiveRegionMode.Assertive },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, color = MqColor.danger, style = MaterialTheme.typography.titleSmall)
            if (!detail.isNullOrBlank()) Text(detail, color = MqColor.muted, style = MaterialTheme.typography.bodyMedium)
        }
        if (onRetry != null) MqButton("Try Again", onRetry, small = true)
    }
}

/**
 * Empty state (§6): the page's icon in a soft round badge, a short title, one sentence saying why
 * or what to do, and the fixing action if there is one. Sections inside a page leave out the icon.
 */
@Composable
fun EmptyState(
    title: String,
    modifier: Modifier = Modifier,
    text: String? = null,
    @DrawableRes icon: Int? = null,
    action: String? = null,
    onAction: (() -> Unit)? = null,
) {
    val layout = LocalMqLayout.current
    Column(
        modifier.fillMaxWidth().padding(horizontal = layout.pad, vertical = if (icon != null) MqSpace.sp12 else MqSpace.sp8),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (icon != null) {
            Box(
                Modifier.size(EmptyBadge).clip(CircleShape).background(Color.White.copy(alpha = 0.06f)).border(0.5.dp, MqColor.hair, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(painterResource(icon), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(28.dp))
            }
            Spacer(Modifier.height(MqSpace.sp5))
        }
        Text(
            title,
            color = MqColor.text,
            style = MaterialTheme.typography.titleMedium,
            textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() },
        )
        if (text != null) {
            Spacer(Modifier.height(MqSpace.sp2))
            Text(text, color = MqColor.muted, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 320.dp))
        }
        if (action != null && onAction != null) {
            Spacer(Modifier.height(MqSpace.sp5))
            MqButton(action, onAction, small = true)
        }
    }
}

/** The round badge behind an empty state's icon. */
private val EmptyBadge = 72.dp

/** A grey shape that gently pulses (still with reduced motion). Hidden from screen readers. */
@Composable
fun SkeletonBox(modifier: Modifier, shape: Shape = MqShape.xs) {
    val reduced = LocalReducedMotion.current
    val alpha = if (reduced) {
        1f
    } else {
        val t = rememberInfiniteTransition(label = "shimmer")
        val a by t.animateFloat(0.55f, 1f, infiniteRepeatable(tween(MqMotion.shimmer / 2, easing = LinearEasing), RepeatMode.Reverse), label = "a")
        a
    }
    Box(modifier.clearAndSetSemantics {}.clip(shape).background(MqColor.bg2.copy(alpha = alpha)))
}

@Composable
fun SkeletonCard(width: Dp, landscape: Boolean) {
    Column(Modifier.width(width).clearAndSetSemantics {}) {
        SkeletonBox(Modifier.fillMaxWidth().aspectRatio(if (landscape) 16f / 9f else 2f / 3f), MqShape.sm)
        Spacer(Modifier.height(MqSpace.sp2))
        SkeletonBox(Modifier.fillMaxWidth(0.8f).height(12.dp))
    }
}

/** Skeleton of a card row: heading plus cards. */
@Composable
fun SkeletonRow(landscape: Boolean = false, count: Int = 5) {
    val layout = LocalMqLayout.current
    Column(Modifier.padding(vertical = MqSpace.sp4).clearAndSetSemantics {}) {
        SkeletonBox(Modifier.padding(horizontal = layout.pad).width(180.dp).height(22.dp))
        Spacer(Modifier.height(MqSpace.sp4))
        Row(Modifier.padding(start = layout.pad), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
            repeat(count) { SkeletonCard(if (landscape) layout.landW else layout.posterW, landscape) }
        }
    }
}

/** Skeleton of a poster grid. */
@Composable
fun SkeletonGrid(rows: Int = 3, padded: Boolean = true) {
    val layout = LocalMqLayout.current
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = if (padded) layout.pad else 0.dp).clearAndSetSemantics {}) {
        val cols = gridColumns(maxWidth, layout.posterW)
        val w = (maxWidth - MqSpace.sp3 * (cols - 1)) / cols
        Column(verticalArrangement = Arrangement.spacedBy(MqSpace.sp5)) {
            repeat(rows) {
                Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) { repeat(cols) { SkeletonCard(w, false) } }
            }
        }
    }
}

fun gridColumns(width: Dp, cardW: Dp): Int = ((width + MqSpace.sp3) / (cardW + MqSpace.sp3)).toInt().coerceAtLeast(2)

/** The header bar height plus the status bar, so content starts below the header (§5). */
val HeaderHeight: Dp = MqSize.header
