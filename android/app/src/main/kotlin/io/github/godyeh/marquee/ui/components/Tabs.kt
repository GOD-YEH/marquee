package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.Choices
import io.github.godyeh.marquee.ui.choice
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.glassy
import io.github.godyeh.marquee.ui.glides
import io.github.godyeh.marquee.ui.keepsFocus
import io.github.godyeh.marquee.ui.solidGlass
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlin.math.roundToInt

/** One of a row of choices. With an [iconLabel] it has room beside its name for a small [icon] that says something about it, whether that's there or not. */
class Choice(val key: Any, val name: String, @param:DrawableRes val icon: Int? = null, val iconLabel: String? = null)

/**
 * Choices side by side in a glass capsule (§4): the places in a tablet's header, the seasons of a show. The
 * chosen one sits on a lighter pill that glides there. When they don't all fit the row scrolls, fading out
 * where there's more, with the chosen one kept in sight. [onPage] when they're part of the page and scroll
 * with it: then only its colour is behind them. [lit] asks for the focus for the chosen one.
 */
@Composable
fun MqTabs(options: List<Choice>, chosen: Any?, onChoose: (Choice) -> Unit, modifier: Modifier = Modifier, onPage: Boolean = false, lit: FocusRequester? = null) {
    val choices = remember { Choices() }
    val scroll = rememberScrollState()
    val reduced = LocalReducedMotion.current
    val spot = chosen?.let { choices.spots[it] }
    val placed = remember { booleanArrayOf(false) }
    LaunchedEffect(chosen, spot?.left, scroll.viewportSize) {
        if (spot == null) return@LaunchedEffect
        val to = (spot.center.x - scroll.viewportSize / 2f).roundToInt()
        if (placed[0] && !reduced) scroll.animateScrollTo(to, MqMotion.moving()) else scroll.scrollTo(to)
        placed[0] = true
    }
    Box(modifier) {
        Spacer(Modifier.matchParentSize().then(if (onPage) Modifier.solidGlass(MqShape.full, MqColor.glass) else Modifier.glassy(MqShape.full)))
        Row(
            Modifier.padding(MqSize.inset).fadesAtEnds(scroll).horizontalScroll(scroll).glides(choices, chosen).selectableGroup(),
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            options.forEach { o -> TabItem(o, o.key == chosen, { onChoose(o) }, Modifier.choice(choices, o.key).then(if (lit != null && o.key == chosen) Modifier.focusRequester(lit) else Modifier)) }
        }
    }
}

@Composable
private fun TabItem(o: Choice, on: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    val tint by animateColorAsState(if (on || pressed || hovered) MqColor.text else MqColor.text2, MqMotion.fading(), label = "tab")
    Box(
        modifier
            .keepsFocus(o.name)
            .focusRing(focused, MqShape.full, inside = true)
            .height(MqSize.ctlHSm)
            .selectable(selected = on, interactionSource = source, indication = null, role = Role.Tab, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(o.name, color = tint, style = MaterialTheme.typography.labelMedium, maxLines = 1, modifier = Modifier.padding(horizontal = if (o.iconLabel != null) MqSpace.sp5 else MqSpace.sp4))
        if (o.icon != null) Icon(painterResource(o.icon), contentDescription = o.iconLabel, tint = MqColor.accent, modifier = Modifier.align(Alignment.CenterEnd).padding(end = 5.dp).size(12.dp))
    }
}

/** What scrolls sideways fades out where there's more of it. */
fun Modifier.fadesAtEnds(scroll: ScrollState, width: Dp = 28.dp): Modifier =
    graphicsLayer { compositingStrategy = if (scroll.maxValue in 1..<Int.MAX_VALUE) CompositingStrategy.Offscreen else CompositingStrategy.Auto }.drawWithContent {
        drawContent()
        val most = scroll.maxValue
        if (most == 0 || most == Int.MAX_VALUE) return@drawWithContent
        // It comes and goes with the first and last bit of the way.
        val left = minOf(width.toPx(), scroll.value.toFloat()) / size.width
        val right = minOf(width.toPx(), (most - scroll.value).toFloat()) / size.width
        drawRect(
            Brush.horizontalGradient(
                0f to if (left > 0f) Color.Transparent else Color.Black,
                left to Color.Black,
                1f - right to Color.Black,
                1f to if (right > 0f) Color.Transparent else Color.Black,
            ),
            blendMode = BlendMode.DstIn,
        )
    }
