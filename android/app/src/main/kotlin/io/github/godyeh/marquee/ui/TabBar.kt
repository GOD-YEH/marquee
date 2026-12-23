package io.github.godyeh.marquee.ui

import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.navigation.NavBackStackEntry
import androidx.navigation.compose.currentBackStackEntryAsState
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.components.focusRing
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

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
 * thumb. A floating capsule of glass with each place's icon and name; the one you're in is white on a
 * lighter pill 4 dp inside it, which glides over to the tab you choose. Tapping the tab you're in goes
 * back to its first screen, or to the top once there. The page fades out behind the bar ([TabBarFade]),
 * and the bar steps aside while the keyboard is open.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TabBar(modifier: Modifier = Modifier) {
    val nav = LocalNav.current
    val entry by nav.controller.currentBackStackEntryAsState()
    val current = Tab.of(entry)
    val reduced = LocalReducedMotion.current
    val enter = fadeIn(MqMotion.arriving(MqMotion.base))
    val exit = fadeOut(MqMotion.leaving())
    AnimatedVisibility(
        !WindowInsets.isImeVisible,
        modifier,
        enter = if (reduced) enter else enter + slideInVertically(MqMotion.arriving()) { it / 2 },
        exit = if (reduced) exit else exit + slideOutVertically(MqMotion.leaving()) { it / 2 },
        label = "tab bar",
    ) {
        BoxWithConstraints(
            Modifier
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(horizontal = MqSpace.sp4, vertical = MqSpace.sp2)
                .widthIn(max = 520.dp)
                .fillMaxWidth()
                .height(TabBarHeight),
        ) {
            Spacer(Modifier.matchParentSize().glassy(MqShape.full))
            val choices = remember { Choices() }
            val gaps = MqSpace.sp1 * (Tab.entries.size - 1)
            // The names sit where the capsule's ends curve in, so they keep a little off its sides.
            val size = nameSize((maxWidth - MqSpace.sp1 * 2 - gaps) / Tab.entries.size - 10.dp)
            Row(
                Modifier.fillMaxSize().padding(MqSpace.sp1).glides(choices, current).selectableGroup(),
                horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1),
            ) {
                Tab.entries.forEach { t ->
                    TabItem(t, size, selected = t == current, onClick = { nav.tab(t) }, modifier = Modifier.weight(1f).choice(choices, t))
                }
            }
        }
    }
}

/** The page fades out behind the tab bar, so nothing shows through under it or beside it. Part of the page, so the bar's glass shows it too. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TabBarFade(modifier: Modifier = Modifier) {
    val page = LocalPage.current
    val shown by animateFloatAsState(if (WindowInsets.isImeVisible) 0f else 1f, MqMotion.fading(MqMotion.base), label = "tab bar fade")
    val under = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    Spacer(
        modifier.fillMaxWidth().height(under + TabBarSpace + MqSpace.sp6).drawBehind {
            if (shown > 0f) drawRect(fade(page.value, 0f to 0f, 0.16f to 0.26f, 0.42f to 0.76f, 0.7f to 1f, 1f to 1f), alpha = shown)
        },
    )
}

/**
 * One text size for all the names, at which the longest fits its place: smaller than usual on a narrow
 * phone, or when the phone's own text size is large.
 */
@Composable
private fun nameSize(room: Dp): TextUnit {
    val measurer = rememberTextMeasurer(cacheSize = 0)
    val density = LocalDensity.current
    val style = LocalTextStyle.current.copy(fontSize = MqType.xs2, fontWeight = FontWeight.SemiBold)
    return remember(room, density, style) {
        val longest = Tab.entries.maxOf { measurer.measure(it.label, style, maxLines = 1).size.width }
        MqType.xs2 * minOf(1f, with(density) { room.toPx() } / longest)
    }
}

@Composable
private fun TabItem(tab: Tab, size: TextUnit, selected: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val reduced = LocalReducedMotion.current
    val small by animateFloatAsState(
        if (pressed && !reduced) 0.88f else 1f,
        if (pressed) MqMotion.arriving(MqMotion.press) else MqMotion.spring(),
        label = "tab press",
    )
    val tint by animateColorAsState(if (selected) MqColor.text else MqColor.muted, MqMotion.fading(), label = "tab tint")
    Column(
        modifier
            .fillMaxHeight()
            .focusRing(focused, MqShape.full)
            .selectable(selected = selected, interactionSource = source, indication = null, role = Role.Tab, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(
            painterResource(tab.icon), contentDescription = null, tint = tint,
            modifier = Modifier.size(22.dp).graphicsLayer { scaleX = small; scaleY = small },
        )
        Spacer(Modifier.height(2.dp))
        Text(
            tab.label,
            color = tint,
            fontSize = size,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
