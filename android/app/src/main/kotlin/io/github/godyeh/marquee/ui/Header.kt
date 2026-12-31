package io.github.godyeh.marquee.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavBackStackEntry
import androidx.navigation.compose.currentBackStackEntryAsState
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.components.Choice
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqTabs
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.screens.headerTop
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.top
import io.github.godyeh.marquee.update.waits

/**
 * The header (§5, §7), one for all screens: it stays where it is while they change under it. It's no bar,
 * only what's in it. A phone has two round glass buttons, Back and Settings, with the page's name between
 * them once its own heading has gone under. A tablet has Back and the logo, the places in a glass capsule in
 * the middle of the window, and Downloads, Favorites, Search and Settings in another. [HeaderFade] is what
 * keeps it readable. A TV has the tablet's without Back, which is on its remote; [lit] is the place you're in there.
 */
@Composable
fun Header(modifier: Modifier = Modifier, lit: FocusRequester = remember { FocusRequester() }) {
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val entry by nav.controller.currentBackStackEntryAsState()
    val top = entry ?: return
    // Upright too: a phone turned sideways gets the wide header, and that lights the place you're in.
    val libraries = LocalApp.current.views.orEmpty().filter { it.collectionType in SUPPORTED_LIBRARIES }
    val places = remember(libraries) { listOf(Choice(Routes.HOME, "Home")) + libraries.map { Choice(Routes.library(it.id, it.name, it.collectionType), it.name) } }
    // Few people keep videos on a TV: Downloads is there once there are some.
    val tools = if (layout.tv && LocalApp.current.graph.downloads.entries.isEmpty()) TOOLS.filter { it.first != Routes.DOWNLOADS } else TOOLS
    SideEffect {
        nav.along = places.map { it.key as String } + tools.map { it.first }
        nav.places = nav.along.toSet()
    }
    val bar = Modifier.windowInsetsPadding(WindowInsets.top).fillMaxWidth().height(layout.headerH)
    if (layout.compact) Box(modifier.then(bar)) { PhoneHeader(top) }
    else Box(modifier.then(if (layout.tv) Modifier.steps(headerOf(top).solid, lit) else Modifier).then(bar)) { TabletHeader(top, places, tools, lit) }
}

/** A TV's header steps [aside] while a page is further down, unless the focus or a pointer is on it. From the page the focus comes to the place that's [lit]. */
@Composable
private fun Modifier.steps(aside: Boolean, lit: FocusRequester): Modifier {
    val nav = LocalNav.current
    var focused by remember { mutableStateOf(false) }
    val source = remember { MutableInteractionSource() }
    val pointed by source.collectIsHoveredAsState()
    val away = aside && !focused && !pointed
    SideEffect { nav.headerAway = away }
    val gone by animateFloatAsState(if (away) 1f else 0f, if (away) MqMotion.leaving() else MqMotion.arriving(MqMotion.base), label = "header")
    return onFocusChanged { focused = it.hasFocus }
        .focusProperties { onEnter = { if (requestedFocusDirection == FocusDirection.Up) lit.requestFocus() } }.focusGroup()
        .hoverable(source)
        .graphicsLayer {
            alpha = 1f - gone
            translationY = -gone * 16.dp.toPx()
        }
}

/**
 * Under the header the page fades out once it has scrolled there; over artwork at the top of a page a light
 * shade keeps the header readable. Both belong to the page, so the glass shows them too.
 */
@Composable
fun HeaderFade(info: HeaderInfo) {
    val page = LocalPage.current
    val there = !LocalNav.current.headerAway
    val solid by animateFloatAsState(if (info.solid && there) 1f else 0f, MqMotion.fading(MqMotion.base), label = "header fade")
    val shade by animateFloatAsState(if (info.overArt && there) 1f else 0f, MqMotion.fading(MqMotion.base), label = "header shade")
    val height = headerTop() + MqSpace.sp8
    // Measured from its end, so that the header's own words have a calm page behind them whatever the status bar's height.
    fun at(fromEnd: Dp) = 1f - fromEnd / height
    Spacer(
        Modifier.fillMaxWidth().height(height).drawBehind {
            if (shade > 0f && solid < 1f) drawRect(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.42f), Color.Transparent)), alpha = shade)
            if (solid > 0f) drawRect(fade(page.value, 0f to 0.98f, at(52.dp) to 0.95f, at(34.dp) to 0.72f, at(15.dp) to 0.26f, 1f to 0f), alpha = solid)
        },
    )
}

/** What the header knows about the screen of [entry]. */
@Composable
fun headerOf(entry: NavBackStackEntry): HeaderInfo = viewModel<ScreenStore>(viewModelStoreOwner = entry).header

/** For two things that take turns in one place. */
internal fun swapping(comes: Boolean) = if (comes) MqMotion.fading<Float>(MqMotion.base, MqMotion.gap) else MqMotion.fading(MqMotion.press)

@Composable
private fun PhoneHeader(entry: NavBackStackEntry) {
    val nav = LocalNav.current
    val info = headerOf(entry)
    val target = Navigator.targetOf(entry)
    val pastTab = Tab.of(target) == null
    Row(Modifier.fillMaxSize().padding(horizontal = maxOf(MqSpace.sp4, LocalMqLayout.current.pad - MqSpace.sp1)), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            // The tab bar names a tab's own page, and so does its heading. Only Home, which has none, shows the logo.
            // They share the corner: the one that goes is gone before the other can be read.
            val brand by animateFloatAsState(if (target == Routes.HOME) 1f else 0f, swapping(target == Routes.HOME), label = "logo")
            if (brand > 0f) Brand(Modifier.fades { brand }) { nav.go(Routes.HOME) }
            val back by animateFloatAsState(if (pastTab) 1f else 0f, swapping(pastTab), label = "back")
            if (back > 0f) MqIconButton(R.drawable.ic_back, "Back", { nav.back() }, Modifier.fades { back }, glass = true, iconSize = 22.dp)
            // The name of the page before goes, and then this one's comes, if it's one that shows its name already.
            AnimatedContent(
                PageName(info.takeIf { target != Routes.HOME }, if (pastTab) MqSize.ctlH + MqSpace.sp4 else MqSpace.sp1), contentAlignment = Alignment.CenterStart, contentKey = { it.of },
                transitionSpec = { fadeIn(MqMotion.fading(MqMotion.base, MqMotion.gap)).togetherWith(fadeOut(MqMotion.fading(MqMotion.press))).using(null) }, label = "page before",
            ) { it.Show() }
        }
        // In Settings itself the gear has nothing left to do.
        val gear by animateFloatAsState(if (Routes.inSettings(target)) 0f else 1f, MqMotion.fading(), label = "gear")
        if (gear > 0f) MqIconButton(R.drawable.ic_gear, "Settings", { nav.go(Routes.SETTINGS) }, Modifier.fades { gear }, glass = true)
    }
}

/** The name of the page that [of] is about, once its own heading has gone under the header; [start] is where it begins. */
private data class PageName(val of: HeaderInfo?, val start: Dp) {
    @Composable
    fun Show() {
        val shown by animateFloatAsState(if (of?.named == true) 1f else 0f, MqMotion.arriving(MqMotion.base), label = "page name")
        val title = of?.title ?: return
        Text(
            title,
            color = MqColor.text,
            fontSize = MqType.lg,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier
                .padding(start = start, end = MqSpace.sp3)
                .graphicsLayer {
                    alpha = shown
                    translationY = (1f - shown) * 6.dp.toPx()
                }
                // The page's own heading says it.
                .clearAndSetSemantics {},
        )
    }
}

/** What goes for the whole app, at the right of a tablet's header. */
private val TOOLS = listOf(
    Triple(Routes.DOWNLOADS, "Downloads", R.drawable.ic_download),
    Triple(Routes.FAVORITES, "Favorites", R.drawable.ic_heart),
    Triple(Routes.SEARCH, "Search", R.drawable.ic_search),
    Triple(Routes.SETTINGS, "Settings", R.drawable.ic_gear),
)

@Composable
private fun TabletHeader(entry: NavBackStackEntry, places: List<Choice>, tools: List<Triple<String, String, Int>>, lit: FocusRequester) {
    val nav = LocalNav.current
    val pad = LocalMqLayout.current.pad
    val tv = LocalMqLayout.current.tv
    val section = Navigator.sectionOf(entry)
    // Back sits in the page's margin, so the logo lines up with what's under it, and stays there when Back comes and goes.
    val margin = if (tv) pad - MqSpace.sp1 else maxOf(MqSpace.sp1, pad - MqSize.ctlHSm - MqSpace.sp2)
    Layout(
        content = {
            if (tv) Brand() else Row(verticalAlignment = Alignment.CenterVertically) {
                val shown by animateFloatAsState(if (nav.controller.previousBackStackEntry != null) 1f else 0f, MqMotion.fading(), label = "back")
                Box(Modifier.width(MqSize.ctlHSm + MqSpace.sp1)) {
                    if (shown > 0f) MqIconButton(R.drawable.ic_back, "Back", { nav.back() }, Modifier.fades { shown }, iconSize = 22.dp)
                }
                Brand { nav.go(Routes.HOME) }
            }
            MqTabs(places, section, { nav.go(it.key as String) }, lit = lit)
            Box {
                Spacer(Modifier.matchParentSize().glassy(MqShape.full))
                val choices = remember { Choices() }
                Row(Modifier.padding(MqSize.inset).glides(choices, section), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                    tools.forEach { (route, label, icon) ->
                        MqIconButton(
                            icon, label, { nav.go(route) }, Modifier.choice(choices, route).then(if (section == route) Modifier.focusRequester(lit) else Modifier), active = section == route,
                            over = if (tv && route == Routes.SETTINGS) ({ NewDot() }) else null,
                        )
                    }
                }
            }
        },
        modifier = Modifier.fillMaxSize(),
    ) { (start, middle, end), space ->
        val free = Constraints(maxHeight = space.maxHeight)
        val gap = MqSpace.sp4.roundToPx()
        val left = start.measure(free)
        val right = end.measure(free)
        val from = margin.roundToPx() + left.width + gap
        val to = space.maxWidth - pad.roundToPx() - right.width - gap
        val centre = middle.measure(free.copy(maxWidth = (to - from).coerceAtLeast(0)))
        layout(space.maxWidth, space.maxHeight) {
            fun mid(h: Int) = (space.maxHeight - h) / 2
            left.place(margin.roundToPx(), mid(left.height))
            // In the middle of the window, as long as there's room for that.
            centre.place(((space.maxWidth - centre.width) / 2).coerceIn(from, maxOf(from, to - centre.width)), mid(centre.height))
            right.place(space.maxWidth - pad.roundToPx() - right.width, mid(right.height))
        }
    }
}

/** On the gear, at its shoulder: a new version waits in Settings. */
@Composable
private fun NewDot() {
    val there by animateFloatAsState(if (LocalApp.current.graph.updater.state.waits) 1f else 0f, MqMotion.arriving(MqMotion.base), label = "new version")
    if (there == 0f) return
    Spacer(
        Modifier.offset(9.dp, (-9).dp).size(8.dp)
            .graphicsLayer { alpha = there; scaleX = 0.4f + 0.6f * there; scaleY = scaleX }
            .background(MqColor.accent, MqShape.full)
            .semantics { contentDescription = "A new version is ready" },
    )
}

/** The Marquee wordmark; tapping it goes Home. */
@Composable
fun Brand(modifier: Modifier = Modifier, large: Boolean = false, onClick: (() -> Unit)? = null) {
    val mark = @Composable {
        Row(
            Modifier.height(MqSize.ctlH).padding(if (large) PaddingValues() else PaddingValues(start = MqSpace.sp1, end = MqSpace.sp2)).clearAndSetSemantics {},
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Spacer(Modifier.size(12.dp).drawBehind { lamp() })
            Spacer(Modifier.width(MqSpace.sp2))
            Text("Marquee", color = MqColor.text, fontSize = if (large) MqType.xl2 else MqType.xl, fontWeight = FontWeight.Bold, letterSpacing = (-0.02).em)
        }
    }
    if (onClick == null) Box(modifier.semantics { heading() }) { mark() } else Pressable(onClick = onClick, label = "Marquee, go to Home", modifier = modifier, clips = false) { mark() }
}

/** The lit bulb of the logo, with its glow. */
private fun androidx.compose.ui.graphics.drawscope.DrawScope.lamp() {
    val c = center
    val r = size.minDimension / 2
    drawCircle(Brush.radialGradient(listOf(MqColor.accent.copy(alpha = 0.5f), Color.Transparent), c, r * 2.6f), r * 2.6f, c)
    val light = Offset(c.x - r * 0.3f, c.y - r * 0.3f)
    drawCircle(Brush.radialGradient(0f to Color(0xFFFFF3D1), 0.45f to MqColor.accent, 1f to MqColor.accent2, center = light, radius = r * 1.5f), r, c)
}
