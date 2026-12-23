package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.LocalTabBarSpace
import io.github.godyeh.marquee.ui.ScreenHeader
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

/** Space the header takes at the top: the status bar and the header itself. */
@Composable
fun headerTop(): Dp = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + LocalMqLayout.current.headerH

/** Room at the bottom: the navigation bar, plus the tab bar on a phone. */
@Composable
fun bottomInset(): Dp = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + LocalTabBarSpace.current

/** The height of the app's window, behind the system's bars too. */
@Composable
fun windowHeight(): Dp = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }

/** How far a page scrolls before the header turns to glass, like the desktop's. */
private val SOLID_AFTER = 40.dp

/**
 * Whether the header over [list] should be solid. A page's first item can be tall (the banner, a
 * title's whole top part), so its index alone would leave text running under a see-through header.
 */
@Composable
fun rememberSolidHeader(list: LazyListState): State<Boolean> {
    val far = with(LocalDensity.current) { SOLID_AFTER.toPx() }
    return remember(list, far) { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > far } }
}

/**
 * The header over a page that starts with its [title] as the first item of [list]: solid once the
 * page has scrolled, and with the page's name once the heading has gone under it.
 */
@Composable
fun ListHeader(list: LazyListState, title: String) {
    val solid by rememberSolidHeader(list)
    val top = with(LocalDensity.current) { headerTop().toPx() }
    val named by remember(list, top) {
        derivedStateOf {
            val head = list.layoutInfo.visibleItemsInfo.firstOrNull()?.takeIf { it.index == 0 }
            // Offsets count from where the content starts, which is a little under the header.
            if (head == null) list.firstVisibleItemIndex > 0 else head.offset + head.size - list.layoutInfo.viewportStartOffset < top
        }
    }
    ScreenHeader(solid, title = title, named = named)
}

@Composable
fun GridHeader(grid: LazyGridState, title: String) {
    val density = LocalDensity.current
    val far = with(density) { SOLID_AFTER.toPx() }
    val top = with(density) { headerTop().toPx() }
    val solid by remember(grid, far) { derivedStateOf { grid.firstVisibleItemIndex > 0 || grid.firstVisibleItemScrollOffset > far } }
    val named by remember(grid, top) {
        derivedStateOf {
            val head = grid.layoutInfo.visibleItemsInfo.firstOrNull()?.takeIf { it.index == 0 }
            if (head == null) grid.firstVisibleItemIndex > 0 else head.offset.y + head.size.height - grid.layoutInfo.viewportStartOffset < top
        }
    }
    ScreenHeader(solid, title = title, named = named)
}

/** Standard padding for a list that starts below the header, or [underHeader] at the very top. */
@Composable
fun listPadding(underHeader: Boolean = false): PaddingValues =
    PaddingValues(top = if (underHeader) 0.dp else headerTop() + pageTop(), bottom = bottomInset() + MqSpace.sp12)

/** The gap between the header and a page's heading. */
@Composable
fun pageTop(): Dp = if (LocalMqLayout.current.compact) MqSpace.sp4 else MqSpace.sp8

/** A page's heading (§5): its name, a line under it, and what goes beside it. */
@Composable
fun PageTitle(title: String, sub: String? = null, padded: Boolean = true, action: (@Composable () -> Unit)? = null) {
    val layout = LocalMqLayout.current
    val style = MaterialTheme.typography.displayMedium
    Row(
        Modifier.fillMaxWidth().padding(horizontal = if (padded) layout.pad else 0.dp).padding(bottom = if (layout.compact) MqSpace.sp5 else 28.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = if (layout.compact) style.copy(fontSize = MqType.phoneTitle) else style, color = MqColor.text, modifier = Modifier.semantics { heading() })
            if (sub != null) Text(sub, style = MaterialTheme.typography.bodyMedium, color = MqColor.muted, modifier = Modifier.padding(top = MqSpace.sp1))
        }
        action?.invoke()
    }
}

/** Opening the page you're on scrolls it to the top (§7). */
@Composable
fun ScrollTopOn(target: String, state: LazyListState) {
    val nav = LocalNav.current
    val reduced = LocalReducedMotion.current
    LaunchedEffect(state, reduced) {
        nav.scrollTop.collect { if (it == target) if (reduced) state.scrollToItem(0) else state.animateScrollToItem(0) }
    }
}

@Composable
fun ScrollTopOn(target: String, state: LazyGridState) {
    val nav = LocalNav.current
    val reduced = LocalReducedMotion.current
    LaunchedEffect(state, reduced) {
        nav.scrollTop.collect { if (it == target) if (reduced) state.scrollToItem(0) else state.animateScrollToItem(0) }
    }
}
