package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.Header
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.LocalTabBarSpace
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace

/** Space the header takes at the top: status bar plus the 64 dp bar. */
@Composable
fun headerTop(): Dp = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + MqSize.header

/** Room at the bottom: the navigation bar, plus the tab bar on a phone. */
@Composable
fun bottomInset(): Dp = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + LocalTabBarSpace.current

/**
 * Whether the header over [list] should be solid: once the page has scrolled 40 dp, like the
 * desktop header. A page's first item can be tall (the banner, a title's whole top part), so its
 * index alone would leave text running under a see-through header.
 */
@Composable
fun rememberSolidHeader(list: LazyListState): State<Boolean> {
    val threshold = with(LocalDensity.current) { 40.dp.toPx() }
    return remember(list, threshold) { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > threshold } }
}

/** A page: content scrolls under the translucent header (§5). */
@Composable
fun Page(solidHeader: Boolean = true, content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize()) {
        content()
        Header(solid = solidHeader)
    }
}

/** Standard padding for a list that starts below the header. */
@Composable
fun listPadding(underHeader: Boolean = false): PaddingValues =
    PaddingValues(top = if (underHeader) 0.dp else headerTop() + MqSpace.sp4, bottom = bottomInset() + MqSpace.sp12)

/** Page title (`fs-3xl`) and an optional muted line under it. */
@Composable
fun PageTitle(title: String, sub: String? = null, padded: Boolean = true) {
    val layout = LocalMqLayout.current
    Column(Modifier.fillMaxWidth().padding(horizontal = if (padded) layout.pad else 0.dp, vertical = MqSpace.sp2)) {
        Text(title, style = MaterialTheme.typography.displayMedium, color = MqColor.text, modifier = Modifier.semantics { heading() })
        if (sub != null) Text(sub, style = MaterialTheme.typography.bodyMedium, color = MqColor.muted)
    }
}

/** Opening the page you're on scrolls it to the top (§7). */
@Composable
fun ScrollTopOn(target: String, state: LazyListState) {
    val nav = LocalNav.current
    val reduced = LocalReducedMotion.current
    LaunchedEffect(state) {
        nav.scrollTop.collect { if (it == target) if (reduced) state.scrollToItem(0) else state.animateScrollToItem(0) }
    }
}

@Composable
fun ScrollTopOn(target: String, state: LazyGridState) {
    val nav = LocalNav.current
    val reduced = LocalReducedMotion.current
    LaunchedEffect(state) {
        nav.scrollTop.collect { if (it == target) if (reduced) state.scrollToItem(0) else state.animateScrollToItem(0) }
    }
}
