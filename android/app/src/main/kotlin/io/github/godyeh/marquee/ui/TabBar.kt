package io.github.godyeh.marquee.ui

import androidx.compose.ui.unit.IntOffset
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.animateColorAsState
import androidx.annotation.DrawableRes
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selectableGroup
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavBackStackEntry
import androidx.navigation.compose.currentBackStackEntryAsState
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.components.focusRing
import io.github.godyeh.marquee.ui.components.pressScale
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace

/** The places on a phone's tab bar, in order (§7). Settings stays at the top right. */
enum class Tab(val route: String, val label: String, @param:DrawableRes val icon: Int) {
    Home(Routes.HOME, "Home", R.drawable.ic_home),
    Libraries(Routes.LIBRARIES, "Libraries", R.drawable.ic_libraries),
    Search(Routes.SEARCH, "Search", R.drawable.ic_search),
    Favorites(Routes.FAVORITES, "Favorites", R.drawable.ic_heart),
    Downloads(Routes.DOWNLOADS, "Downloads", R.drawable.ic_download),
    ;

    companion object {
        fun of(route: String?): Tab? = entries.firstOrNull { it.route == route }

        /**
         * The tab a screen belongs to, which [Navigator] stores on it when it opens: the nearest
         * tab screen at or under it, or Home.
         */
        fun of(entry: NavBackStackEntry?): Tab = of(entry?.savedStateHandle?.get<String>(KEY)) ?: Home

        const val KEY = "tab"
    }
}

/** The tab bar's height, without the gap under it. */
val TabBarHeight = 64.dp

/** Room a phone's lists leave at the bottom so their end clears the tab bar (0 where there's no bar). */
val LocalTabBarSpace = staticCompositionLocalOf { 0.dp }

/** The bar's height plus the gaps around it, for [LocalTabBarSpace]. */
val TabBarSpace: Dp = TabBarHeight + MqSpace.sp2 * 2

/**
 * The tab bar (§7): on a phone, the places you switch between sit at the bottom, in reach of a
 * thumb. A floating glass pill, the same glass as the player's dock, with each place's icon and
 * name; the one you're in is white on a lighter pill, which slides over to the tab you choose.
 * That pill sits 4 dp inside the bar, so the two are concentric (§3): the bar's ends are 32 dp
 * round, the highlight's 32 − 4 = 28 dp, half its height. Tapping the tab you're in goes back to
 * its first screen, or to the top once there. The bar steps aside while the keyboard is open.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TabBar(modifier: Modifier = Modifier) {
    if (WindowInsets.isImeVisible) return
    val nav = LocalNav.current
    val entry by nav.controller.currentBackStackEntryAsState()
    val current = Tab.of(entry)
    val reduced = LocalReducedMotion.current
    BoxWithConstraints(
        modifier
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(horizontal = MqSpace.sp4, vertical = MqSpace.sp2)
            .widthIn(max = 520.dp)
            .fillMaxWidth()
            .height(TabBarHeight)
            .clip(MqShape.full)
            .background(MqColor.barTint)
            .background(MqColor.glassSheen)
            .border(0.5.dp, MqColor.hair, MqShape.full)
            .padding(MqSpace.sp1),
    ) {
        val gap = MqSpace.sp1
        val n = Tab.entries.size
        val itemW = (maxWidth - gap * (n - 1)) / n
        // One highlight for the bar, gliding to the chosen tab (none of the glide with reduced motion).
        val x by animateDpAsState(
            (itemW + gap) * Tab.entries.indexOf(current),
            if (reduced) snap() else tween(MqMotion.fade, easing = MqMotion.ease),
            label = "tab highlight",
        )
        // Read while placing, not while composing, so the glide doesn't recompose the bar each frame.
        Box(Modifier.offset { IntOffset(x.roundToPx(), 0) }.width(itemW).fillMaxHeight().clip(MqShape.full).background(MqColor.tabActive))
        Row(Modifier.fillMaxSize().semantics { selectableGroup() }, horizontalArrangement = Arrangement.spacedBy(gap)) {
            Tab.entries.forEach { t ->
                TabItem(t, selected = t == current, onClick = { nav.tab(t) }, modifier = Modifier.weight(1f))
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun TabItem(tab: Tab, selected: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    val tint by animateColorAsState(if (selected) MqColor.text else MqColor.muted, tween(MqMotion.hover, easing = MqMotion.ease), label = "tab tint")
    Box(
        modifier
            .fillMaxHeight()
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .focusRing(focused, MqShape.full)
            .clip(MqShape.full)
            .selectable(selected = selected, interactionSource = source, indication = null, role = Role.Tab, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(painterResource(tab.icon), contentDescription = null, tint = tint, modifier = Modifier.size(22.dp))
            Spacer(Modifier.height(2.dp))
            Text(
                tab.label,
                color = tint,
                fontSize = 11.sp,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = 1,
            )
        }
    }
}
