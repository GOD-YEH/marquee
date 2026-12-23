package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

/** Error box (§4): what failed, why, Try Again. Announced like role=alert. [floating] over a list rather than in it. */
@Composable
fun ErrorBox(title: String, detail: String?, onRetry: (() -> Unit)?, modifier: Modifier = Modifier, floating: Boolean = false) {
    val frame = modifier
        .fillMaxWidth()
        .padding(vertical = MqSpace.sp4)
        .clip(MqShape.md)
        .then(if (floating) Modifier.background(MqColor.surfaceSolid) else Modifier)
        .background(MqColor.errorFill)
        .border(1.dp, MqColor.errorBoxLine, MqShape.md)
        .padding(horizontal = MqSpace.sp5, vertical = MqSpace.sp4)
        .semantics(mergeDescendants = false) { liveRegion = LiveRegionMode.Assertive }
    val words = @Composable { m: Modifier ->
        Column(m) {
            Text(title, color = MqColor.text, style = MaterialTheme.typography.titleSmall)
            if (!detail.isNullOrBlank()) Text(detail, color = MqColor.text3, style = MaterialTheme.typography.bodyMedium)
        }
    }
    val retry = @Composable { if (onRetry != null) MqButton("Try Again", onRetry, small = true) }
    if (LocalMqLayout.current.compact) {
        Column(frame, verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) { words(Modifier); retry() }
    } else {
        Row(frame, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4)) { words(Modifier.weight(1f)); retry() }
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
    Column(
        modifier.fillMaxWidth().padding(horizontal = MqSpace.sp4, vertical = if (icon != null) MqSpace.sp16 else MqSpace.sp10),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (icon != null) {
            Box(
                Modifier.size(EmptyBadge).clip(CircleShape).background(MqColor.fill).border(0.5.dp, MqColor.hair, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(painterResource(icon), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(28.dp))
            }
            Spacer(Modifier.height(MqSpace.sp5))
        }
        Text(
            title,
            color = MqColor.text,
            fontSize = MqType.lg,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() },
        )
        if (text != null) {
            Spacer(Modifier.height(MqSpace.sp2))
            Text(text, color = MqColor.muted, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 320.dp))
        }
        if (action != null && onAction != null) {
            Spacer(Modifier.height(MqSpace.sp5))
            MqButton(action, onAction)
        }
    }
}

/** The round badge behind an empty state's icon. */
private val EmptyBadge = 72.dp

/** Where the light that passes over every grey shape is, 0 to 1. It goes by the clock, so they're all in step. */
@Composable
private fun rememberShimmer(): State<Float> {
    val at = remember { mutableFloatStateOf(0f) }
    LaunchedEffect(Unit) {
        while (true) withFrameMillis { at.floatValue = (it % MqMotion.shimmer) / MqMotion.shimmer.toFloat() }
    }
    return at
}

/** A grey shape where something will be, with a soft light passing over it (still with reduced motion). Hidden from screen readers. */
@Composable
fun SkeletonBox(modifier: Modifier, shape: Shape = MqShape.xs) {
    // Something that's here in a moment needs no placeholder: they come in only after a short wait.
    val shown = remember { Animatable(0f) }
    LaunchedEffect(Unit) { shown.animateTo(1f, MqMotion.fading(MqMotion.base, delay = 120)) }
    val base = modifier.clearAndSetSemantics {}.graphicsLayer { alpha = shown.value }.clip(shape)
    if (LocalReducedMotion.current) {
        Box(base.background(SkeletonDark))
        return
    }
    val at = rememberShimmer()
    val screen = LocalWindowInfo.current.containerSize.width.toFloat()
    val left = remember { floatArrayOf(0f) }
    Box(
        base.onPlaced { left[0] = it.positionInRoot().x }.drawBehind {
            // One light for the whole screen: it comes in from the left and leaves at the right.
            val x = -screen + 2.4f * screen * at.value - left[0]
            drawRect(Brush.horizontalGradient(0f to SkeletonDark, 0.5f to SkeletonLight, 1f to SkeletonDark, startX = x, endX = x + 0.8f * screen))
        },
    )
}

private val SkeletonDark = Color.White.copy(alpha = 0.04f)
private val SkeletonLight = Color.White.copy(alpha = 0.09f)

@Composable
fun SkeletonCard(modifier: Modifier = Modifier, landscape: Boolean = false) {
    Column(modifier.clearAndSetSemantics {}) {
        SkeletonBox(Modifier.fillMaxWidth().aspectRatio(if (landscape) 16f / 9f else 2f / 3f), MqShape.sm)
        Column(Modifier.height(48.dp).padding(top = MqSpace.sp3), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
            SkeletonBox(Modifier.fillMaxWidth(0.8f).height(12.dp))
            SkeletonBox(Modifier.fillMaxWidth(0.45f).height(10.dp))
        }
    }
}

/** Skeleton of a card row: its [title] when that's known already, and cards. */
@Composable
fun SkeletonRow(title: String? = null, landscape: Boolean = false, count: Int = if (LocalMqLayout.current.compact) 4 else 8) {
    val layout = LocalMqLayout.current
    Column(Modifier.padding(bottom = rowGap()).clearAndSetSemantics {}) {
        if (title != null) RowHead(title, Modifier.padding(horizontal = layout.pad)) else SkeletonBox(Modifier.padding(horizontal = layout.pad).width(180.dp).height(24.dp))
        Spacer(Modifier.height(MqSpace.sp3))
        LazyRow(contentPadding = PaddingValues(horizontal = layout.pad), horizontalArrangement = Arrangement.spacedBy(cardGap()), userScrollEnabled = false) {
            items(count) { SkeletonCard(Modifier.width(if (landscape) layout.landW else layout.posterW), landscape) }
        }
    }
}

/** Skeleton of a poster grid. */
@Composable
fun SkeletonGrid(modifier: Modifier = Modifier, rows: Int = 4) {
    val layout = LocalMqLayout.current
    BoxWithConstraints(modifier.fillMaxWidth().clearAndSetSemantics {}) {
        val cols = gridColumns(maxWidth, layout.posterW, gridGap())
        Column(verticalArrangement = Arrangement.spacedBy(gridRowGap())) {
            repeat(rows) {
                Row(horizontalArrangement = Arrangement.spacedBy(gridGap())) { repeat(cols) { SkeletonCard(Modifier.weight(1f)) } }
            }
        }
    }
}

/** The gaps in a grid of posters: across, and between its rows. */
@Composable
fun gridGap() = if (LocalMqLayout.current.compact) MqSpace.sp3 else MqSpace.sp5

@Composable
fun gridRowGap() = if (LocalMqLayout.current.compact) MqSpace.sp4 else 28.dp

fun gridColumns(width: Dp, cardW: Dp, gap: Dp): Int = ((width + gap) / (cardW + gap)).toInt().coerceAtLeast(2)
