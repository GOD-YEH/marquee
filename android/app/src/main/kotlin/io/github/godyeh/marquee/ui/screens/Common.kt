package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.godyeh.marquee.ui.AppViewModel
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.LocalPageFocus
import io.github.godyeh.marquee.ui.LocalScreen
import io.github.godyeh.marquee.ui.LocalTabBarSpace
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.ScreenHeader
import io.github.godyeh.marquee.ui.ScreenStore
import io.github.godyeh.marquee.ui.Tab
import io.github.godyeh.marquee.ui.selectBarRoom
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.bottom
import io.github.godyeh.marquee.ui.theme.textScale
import io.github.godyeh.marquee.ui.theme.top
import kotlin.math.roundToInt

/** Space the header takes at the top: the status bar and the header itself. */
@Composable
fun headerTop(): Dp = WindowInsets.top.asPaddingValues().calculateTopPadding() + LocalMqLayout.current.headerH

/** Room at the bottom: the navigation bar, plus the tab bar on a phone. */
@Composable
fun bottomInset(): Dp = WindowInsets.bottom.asPaddingValues().calculateBottomPadding() + LocalTabBarSpace.current

/**
 * How a list moves for what a keyboard or a remote comes to: out from under the header and the bar at the bottom, and
 * not only just onto the screen. That's for lists as high as the window; a row moves for its cards as it would anywhere.
 */
@Composable
fun rememberInView(): BringIntoViewSpec {
    val floats = !LocalMqLayout.current.compact && viewModel<ScreenStore>().selection.on
    val top = headerTop() + MqSpace.sp2
    // On a TV some of what comes next is always in sight.
    val bottom = if (LocalMqLayout.current.tv) 100.dp else bottomInset() + if (floats) selectBarRoom() + MqSpace.sp8 else MqSpace.sp3
    val height = LocalWindowInfo.current.containerSize.height
    val density = LocalDensity.current
    return remember(top, bottom, height, density) {
        val (over, under) = with(density) { top.toPx() to bottom.toPx() }
        object : BringIntoViewSpec {
            override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float =
                if (containerSize.roundToInt() != height) super.calculateScrollDistance(offset, size, containerSize)
                else super.calculateScrollDistance(offset - over, size, containerSize - over - under)
        }
    }
}

/** The height of the app's window, behind the system's bars too. */
@Composable
fun windowHeight(): Dp = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }

/** How far a page scrolls before it fades out under the header, like the desktop's. */
private val SOLID_AFTER = 40.dp

/**
 * Whether a phone's page is a tab's own. Its heading is on the header's line, beside Settings, so there's one
 * header and not two.
 */
@Composable
fun onHeaderLine(): Boolean = LocalMqLayout.current.compact && Tab.of(LocalScreen.current?.entry?.destination?.route) != null

/** How high a page's heading is: on a phone's header line it's as high as a small button. */
@Composable
private fun headingHeight(): Dp = (if (LocalMqLayout.current.compact) MqSize.ctlHSm else 40.dp) * textScale()

/**
 * Whether the page has scrolled far enough to run under the header. A page's first item can be tall (the
 * banner, a title's whole top part), so its index alone wouldn't tell.
 */
@Composable
fun rememberSolidHeader(list: LazyListState): State<Boolean> {
    val far = with(LocalDensity.current) { SOLID_AFTER.toPx() }
    return remember(list, far) { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > far } }
}

/** What the header does over a page that starts with its [title]: the page's name is there once its heading has gone under it. */
@Composable
fun ListHeader(list: LazyListState, title: String) = PageHeader(title, list, { list.firstVisibleItemIndex }, { list.firstVisibleItemScrollOffset }) {
    // Offsets count from where the content starts, which is under the header.
    list.layoutInfo.visibleItemsInfo.firstOrNull()?.takeIf { it.index == 0 }?.let { it.offset - list.layoutInfo.viewportStartOffset }
}

@Composable
fun GridHeader(grid: LazyGridState, title: String) = PageHeader(title, grid, { grid.firstVisibleItemIndex }, { grid.firstVisibleItemScrollOffset }) {
    grid.layoutInfo.visibleItemsInfo.firstOrNull()?.takeIf { it.index == 0 }?.let { it.offset.y - grid.layoutInfo.viewportStartOffset }
}

/** [first] is the first item in view and [gone] how much of it has gone; [heading] is where the page's heading is, from the top of the window. */
@Composable
private fun PageHeader(title: String, state: Any, first: () -> Int, gone: () -> Int, heading: () -> Int?) {
    val density = LocalDensity.current
    val high = headingHeight()
    val far = with(density) { SOLID_AFTER.toPx() }
    // A heading on the header's own line is gone once it's nearly off the top.
    val line = with(density) { (headerTop() - (if (onHeaderLine()) high else 0.dp) - high).toPx() }
    val solid by remember(state, far) { derivedStateOf { first() > 0 || gone() > far } }
    val named by remember(state, line) { derivedStateOf { heading()?.let { it < line } ?: (first() > 0) } }
    ScreenHeader(solid, title = title, named = named)
}

/** Room under the last thing on a page. */
@Composable
fun pageEnd(): Dp = bottomInset() + if (LocalMqLayout.current.compact) MqSpace.sp8 else MqSpace.sp16

/** Standard padding for a list that starts below the header, or [underHeader] at the very top. */
@Composable
fun listPadding(underHeader: Boolean = false): PaddingValues = PaddingValues(top = if (underHeader) 0.dp else pageStart(), bottom = pageEnd())

/** The same for a grid, whose cards keep to the page's margin. */
@Composable
fun gridPadding(): PaddingValues {
    val pad = LocalMqLayout.current.pad
    return PaddingValues(start = pad, end = pad, top = pageStart(), bottom = pageEnd())
}

/** Where a page's heading is: under the header, or on its line ([onHeaderLine]). */
@Composable
fun pageStart(): Dp {
    val layout = LocalMqLayout.current
    return if (onHeaderLine()) headerTop() - (layout.headerH + MqSize.ctlHSm) / 2 else headerTop() + if (layout.compact) MqSpace.sp3 else MqSpace.sp8
}

/** A page's heading (§5): its name, a line under it, and what goes beside them, or on a phone under them. */
@Composable
fun PageTitle(title: String, sub: String? = null, padded: Boolean = true, action: (@Composable () -> Unit)? = null) {
    val layout = LocalMqLayout.current
    val style = MaterialTheme.typography.displayMedium
    val beside = onHeaderLine()
    val words = @Composable { m: Modifier ->
        Column(m) {
            Box(Modifier.heightIn(min = headingHeight()), contentAlignment = Alignment.CenterStart) {
                Text(
                    title, style = if (layout.compact) style.copy(fontSize = MqType.phoneTitle) else style, color = MqColor.text,
                    // Room for Settings, which is beside it there.
                    modifier = Modifier.padding(end = if (beside) MqSize.ctlH + MqSpace.sp4 else 0.dp).semantics { heading() },
                )
            }
            // The count comes after the page does; its line is there from the start.
            if (sub != null) Text(sub, style = MaterialTheme.typography.bodyMedium, color = MqColor.muted, minLines = 1)
        }
    }
    val all = Modifier.fillMaxWidth().padding(horizontal = if (padded) layout.pad else 0.dp).padding(bottom = if (layout.compact) MqSpace.sp5 else MqSpace.sp6)
    if (layout.compact) {
        Column(all, verticalArrangement = Arrangement.spacedBy(MqSpace.sp4)) { words(Modifier); action?.invoke() }
    } else {
        Row(all, verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4)) { words(Modifier.weight(1f)); action?.invoke() }
    }
}

/** Opening the page you're on scrolls it to the top (§7), and loads it again once there. */
private suspend fun ScrollableState.toTop(target: String, app: AppViewModel, go: suspend () -> Unit) {
    if (canScrollBackward) go() else if (Routes.reloads(target)) app.reloadPage(says = target == Routes.HOME)
}

/** [toTop] when the place [target] is chosen. It's also what a controller's stick and Page Down scroll. */
@Composable
fun ScrollTopOn(target: String, state: LazyListState) {
    val nav = LocalNav.current
    val focus = LocalPageFocus.current
    SideEffect { focus?.scroll = state }
    val app = LocalApp.current
    val reduced = LocalReducedMotion.current
    LaunchedEffect(state, reduced) {
        nav.scrollTop.collect { if (it == target) state.toTop(target, app) { if (reduced) state.scrollToItem(0) else state.animateScrollToItem(0) } }
    }
}

@Composable
fun ScrollTopOn(target: String, state: LazyGridState) {
    val nav = LocalNav.current
    val focus = LocalPageFocus.current
    SideEffect { focus?.scroll = state }
    val app = LocalApp.current
    val reduced = LocalReducedMotion.current
    LaunchedEffect(state, reduced) {
        nav.scrollTop.collect { if (it == target) state.toTop(target, app) { if (reduced) state.scrollToItem(0) else state.animateScrollToItem(0) } }
    }
}

/** Reaches [by] past the margins it's in, on both sides. */
internal fun Modifier.pastMargins(by: Dp): Modifier = layout { it, space ->
    val side = by.roundToPx()
    val wide = space.maxWidth + side * 2
    val whole = it.measure(space.copy(minWidth = wide, maxWidth = wide))
    layout(space.maxWidth, whole.height) { whole.place(-side, 0) }
}
