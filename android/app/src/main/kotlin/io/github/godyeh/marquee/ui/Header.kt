package io.github.godyeh.marquee.ui

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavBackStackEntry
import androidx.navigation.compose.currentBackStackEntryAsState
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqTab
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

/**
 * The header (§5), one for all screens: it stays where it is while they change under it. Nothing but
 * its buttons at the top of a page, a shade under them over artwork, and glass once the page has
 * scrolled. A phone shows the wordmark on a tab's own screen; past that, Back, and the page's name
 * once its heading has gone under. Tablets show the libraries as tabs, with Favorites, Search and
 * Settings at the right.
 */
@Composable
fun Header(modifier: Modifier = Modifier) {
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val entry by nav.controller.currentBackStackEntryAsState()
    val top = entry ?: return
    val info = viewModel<ScreenStore>(viewModelStoreOwner = top).header
    val glass by animateFloatAsState(if (info.solid) 1f else 0f, MqMotion.fading(MqMotion.base), label = "header glass")
    val shade by animateFloatAsState(if (info.overArt && !info.solid) 1f else 0f, MqMotion.fading(MqMotion.base), label = "header shade")
    Box(modifier.fillMaxWidth()) {
        Box(
            Modifier
                .matchParentSize()
                .drawBehind {
                    if (shade > 0f) {
                        val h = size.height + 40.dp.toPx()
                        drawRect(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.55f), Color.Transparent), endY = h), size = Size(size.width, h), alpha = shade)
                    }
                }
                .glass(RectangleShape, MqColor.headerTint, MqColor.headerTintSolid) { glass }
                .drawBehind { if (glass > 0f) drawRect(MqColor.line, Offset(0f, size.height - 1f), Size(size.width, 1f), alpha = glass) },
        )
        Row(
            Modifier.windowInsetsPadding(WindowInsets.statusBars).fillMaxWidth().height(layout.headerH),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Upright too: a phone turned sideways gets the wide header, and that lights the place you're in.
            val libraries = LocalApp.current.views.orEmpty().filter { it.collectionType in SUPPORTED_LIBRARIES }
            val places = remember(libraries) { libraries.map { it.name to Routes.library(it.id, it.name, it.collectionType) } }
            SideEffect { nav.places = places.mapTo(hashSetOf(Routes.FAVORITES, Routes.SEARCH, Routes.DOWNLOADS, Routes.SETTINGS)) { it.second } }
            if (layout.compact) PhoneHeader(top, info) else TabletHeader(top, places)
        }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.PhoneHeader(entry: NavBackStackEntry, info: HeaderInfo) {
    val nav = LocalNav.current
    val target = Navigator.targetOf(entry)
    val pastTab = Tab.of(target) == null
    Crossfade(pastTab, Modifier.weight(1f), MqMotion.fading(), label = "header start") { past ->
        if (past) {
            Row(Modifier.padding(start = MqSpace.sp1), verticalAlignment = Alignment.CenterVertically) {
                MqIconButton(R.drawable.ic_back, "Back", { nav.back() }, size = MqSize.ctlH, iconSize = 22.dp, restTint = MqColor.text)
                val shown by animateFloatAsState(if (info.named) 1f else 0f, MqMotion.arriving(MqMotion.base), label = "page name")
                // A new page's name isn't there yet, rather than the last one's leaving.
                val title = info.title
                if (title != null) {
                    Text(
                        title,
                        color = MqColor.text,
                        fontSize = MqType.lg,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .padding(start = MqSpace.sp1)
                            .graphicsLayer {
                                alpha = shown
                                translationY = (1f - shown) * 6.dp.toPx()
                            }
                            // The page's own heading says it.
                            .clearAndSetSemantics {},
                    )
                }
            }
        } else {
            Row(Modifier.padding(start = LocalMqLayout.current.pad - MqSpace.sp3)) { Brand { nav.go(Routes.HOME) } }
        }
    }
    MqIconButton(R.drawable.ic_gear, "Settings", { nav.go(Routes.SETTINGS) }, active = target == Routes.SETTINGS, size = MqSize.ctlH)
    Spacer(Modifier.width(MqSpace.sp2))
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.TabletHeader(entry: NavBackStackEntry, places: List<Pair<String, String>>) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val pad = LocalMqLayout.current.pad
    val section = Navigator.sectionOf(entry)
    // Downloads joins the places once something has been downloaded (it also opens from Settings and title pages).
    val hasDownloads = app.graph.downloads.entries.isNotEmpty()

    // Back sits in the page's margin, so nothing moves when it comes and goes.
    Box(Modifier.width(maxOf(pad, 52.dp) - MqSpace.sp2), contentAlignment = Alignment.Center) {
        val canGoBack = nav.controller.previousBackStackEntry != null
        val shown by animateFloatAsState(if (canGoBack) 1f else 0f, MqMotion.fading(), label = "back")
        if (shown > 0f) {
            MqIconButton(R.drawable.ic_back, "Back", { nav.back() }, Modifier.graphicsLayer { alpha = shown }, iconSize = 22.dp)
        }
    }
    Brand { nav.go(Routes.HOME) }
    Spacer(Modifier.width(MqSpace.sp3))
    Box(Modifier.weight(1f).horizontalScroll(rememberScrollState())) {
        val choices = remember { Choices() }
        Row(
            Modifier.glides(choices, section).selectableGroup(),
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1),
        ) {
            MqTab("Home", section == Routes.HOME, { nav.go(Routes.HOME) }, Modifier.choice(choices, Routes.HOME))
            places.forEach { (name, target) -> MqTab(name, section == target, { nav.go(target) }, Modifier.choice(choices, target)) }
            if (hasDownloads) MqTab("Downloads", section == Routes.DOWNLOADS, { nav.go(Routes.DOWNLOADS) }, Modifier.choice(choices, Routes.DOWNLOADS))
        }
    }
    MqIconButton(R.drawable.ic_heart, "Favorites", { nav.go(Routes.FAVORITES) }, active = section == Routes.FAVORITES)
    MqIconButton(R.drawable.ic_search, "Search", { nav.go(Routes.SEARCH) }, active = section == Routes.SEARCH)
    MqIconButton(R.drawable.ic_gear, "Settings", { nav.go(Routes.SETTINGS) }, active = section == Routes.SETTINGS)
    Spacer(Modifier.width(pad - MqSpace.sp3))
}

/** The Marquee wordmark; tapping it goes Home. */
@Composable
fun Brand(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    val mark = @Composable {
        Row(
            Modifier.height(MqSize.touch).padding(horizontal = MqSpace.sp2).clearAndSetSemantics {},
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(12.dp).drawBehind { lamp() })
            Spacer(Modifier.width(MqSpace.sp2))
            Text("Marquee", color = MqColor.text, fontSize = MqType.xl, fontWeight = FontWeight.Bold, letterSpacing = (-0.02).em)
        }
    }
    if (onClick == null) Box(modifier.semantics { heading() }) { mark() } else Pressable(onClick = onClick, label = "Marquee, go to Home", modifier = modifier) { mark() }
}

/** The lit bulb of the logo, with its glow. */
private fun androidx.compose.ui.graphics.drawscope.DrawScope.lamp() {
    val c = center
    val r = size.minDimension / 2
    drawCircle(Brush.radialGradient(listOf(MqColor.accent.copy(alpha = 0.5f), Color.Transparent), c, r * 2.6f), r * 2.6f, c)
    val light = Offset(c.x - r * 0.3f, c.y - r * 0.3f)
    drawCircle(Brush.radialGradient(0f to Color(0xFFFFF3D1), 0.45f to MqColor.accent, 1f to MqColor.accent2, center = light, radius = r * 1.5f), r, c)
}
