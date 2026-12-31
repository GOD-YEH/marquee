package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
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
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.glassy
import io.github.godyeh.marquee.ui.screens.windowHeight
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.even
import io.github.godyeh.marquee.ui.theme.textScale

/** A part of a page that couldn't be loaded (§4), where it would have been: what, why, and Try Again. Announced like role=alert. [floating] over a list rather than in it. */
@Composable
fun ErrorBox(title: String, detail: String?, onRetry: (() -> Unit)?, modifier: Modifier = Modifier, floating: Boolean = false) {
    val frame = modifier
        .padding(vertical = MqSpace.sp4)
        .widthIn(max = 760.dp)
        .fillMaxWidth()
        .then(if (floating) Modifier.glassy(MqShape.box, thick = true) else Modifier.clip(MqShape.box).background(MqColor.panel))
        .semantics(mergeDescendants = false) { liveRegion = LiveRegionMode.Assertive }
    val words = @Composable { m: Modifier ->
        Row(m, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4)) {
            Icon(painterResource(R.drawable.ic_alert), contentDescription = null, tint = MqColor.danger, modifier = Modifier.size(20.dp * textScale()))
            Column(Modifier.weight(1f)) {
                Text(title, color = MqColor.text, fontSize = MqType.md, fontWeight = FontWeight.SemiBold)
                if (!detail.isNullOrBlank()) Text(detail, color = MqColor.muted, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
    val retry = @Composable { m: Modifier -> if (onRetry != null) MqButton("Try Again", onRetry, m, small = true) }
    if (LocalMqLayout.current.compact) {
        Column(frame.padding(MqSpace.sp4), verticalArrangement = Arrangement.spacedBy(MqSpace.sp3)) { words(Modifier); retry(Modifier.align(Alignment.End)) }
    } else {
        Row(
            frame.padding(start = MqSpace.sp5, top = MqSpace.sp3, end = MqSpace.sp3, bottom = MqSpace.sp3),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
        ) { words(Modifier.weight(1f)); retry(Modifier) }
    }
}

/**
 * A page with nothing on it (§6): its icon in a soft circle, a short title, one sentence saying why or what
 * to do, and the button that does it if there is one. [bad] when it's something that went wrong. Sections
 * inside a page leave out the icon.
 */
@Composable
fun EmptyState(
    title: String,
    modifier: Modifier = Modifier,
    text: String? = null,
    @DrawableRes icon: Int? = null,
    action: String? = null,
    onAction: (() -> Unit)? = null,
    bad: Boolean = false,
) {
    Column(
        modifier
            .fillMaxWidth()
            // About the middle of the page, whatever's over it.
            .then(if (icon != null) Modifier.heightIn(min = minOf(420.dp, windowHeight() * 0.6f)) else Modifier)
            .padding(horizontal = MqSpace.sp4, vertical = if (icon != null) MqSpace.sp8 else MqSpace.sp10)
            .then(if (bad) Modifier.semantics { liveRegion = LiveRegionMode.Assertive } else Modifier),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (icon != null) {
            Box(Modifier.size(72.dp).clip(MqShape.full).background(MqColor.fill), contentAlignment = Alignment.Center) {
                Icon(painterResource(icon), contentDescription = null, tint = if (bad) MqColor.danger else MqColor.text2, modifier = Modifier.size(28.dp))
            }
            Spacer(Modifier.height(MqSpace.sp5))
        }
        Text(title, color = MqColor.text, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
        if (text != null) {
            Spacer(Modifier.height(MqSpace.sp2))
            Text(text, color = MqColor.muted, style = MaterialTheme.typography.bodyLarge.even(), textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 380.dp))
        }
        if (action != null && onAction != null) {
            Spacer(Modifier.height(MqSpace.sp6))
            MqButton(action, onAction)
        }
    }
}

/** A whole page that couldn't be loaded. */
@Composable
fun FailedPage(title: String, detail: String?, onRetry: () -> Unit, modifier: Modifier = Modifier) =
    EmptyState(title, modifier, text = detail, icon = R.drawable.ic_alert, action = "Try Again", onAction = onRetry, bad = true)

/** Where the light that passes over every grey shape is, 0 to 1. It goes by the clock, so they're all in step. */
@Composable
private fun rememberShimmer(): State<Float> {
    val at = remember { mutableFloatStateOf(0f) }
    LaunchedEffect(Unit) {
        while (true) withFrameMillis { at.floatValue = (it % MqMotion.shimmer) / MqMotion.shimmer.toFloat() }
    }
    return at
}

/** A grey shape where something will be, with a soft light passing over it (still with reduced motion, and on a TV, which has the page to load just then). Hidden from screen readers. */
@Composable
fun SkeletonBox(modifier: Modifier, shape: Shape = MqShape.xs) {
    // Something that's here in a moment needs no placeholder: they come in only after a short wait.
    val shown = remember { Animatable(0f) }
    LaunchedEffect(Unit) { shown.animateTo(1f, MqMotion.fading(MqMotion.base, delay = 120)) }
    val base = modifier.clearAndSetSemantics {}.graphicsLayer { alpha = shown.value }.clip(shape)
    if (LocalReducedMotion.current || LocalMqLayout.current.tv) {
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

private val SkeletonDark = Color.White.copy(alpha = 0.045f)
private val SkeletonLight = Color.White.copy(alpha = 0.09f)

@Composable
fun SkeletonCard(modifier: Modifier = Modifier, landscape: Boolean = false) {
    Column(modifier.clearAndSetSemantics {}) {
        SkeletonBox(Modifier.fillMaxWidth().aspectRatio(if (landscape) 16f / 9f else 2f / 3f), MqShape.art)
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
        if (title != null) RowHead(title, Modifier.padding(horizontal = layout.pad)) else SkeletonBox(Modifier.padding(horizontal = layout.pad, vertical = 4.dp).width(180.dp).height(20.dp))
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
fun gridRowGap() = if (LocalMqLayout.current.compact) MqSpace.sp4 else MqSpace.sp6

fun gridColumns(width: Dp, cardW: Dp, gap: Dp): Int = ((width + gap) / (cardW + gap)).toInt().coerceAtLeast(2)
