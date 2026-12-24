package io.github.godyeh.marquee.ui

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Act
import io.github.godyeh.marquee.core.Group
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.core.pressed
import io.github.godyeh.marquee.core.stretch
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqChip
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.fadesAtEnds
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale

/*
 * Choosing several in a list (docs/STANDARDS.md §4, "Choosing several"): episodes to download, downloads to
 * remove. What a press, a group and a stretch choose is in core/Downloads.kt; the desktop's counterparts are
 * src/select.ts and src/components/SelectBar.tsx.
 */

/** A second tap this soon after the first was meant for the first: it doesn't say yes to what that asked. */
private const val TWICE_MS = 400

/** What's chosen on a screen, and what changes that. The screen keeps it, and leaving the screen ends it ([rememberSelection]). */
@Stable
class Selection {
    /** Null while nothing is being chosen. */
    var chosen by mutableStateOf<Set<String>?>(null)
        private set
    val on: Boolean get() = chosen != null

    /** What the bar says of it. Only the page knows, but the bar is drawn over the page and not in it. */
    internal var bar by mutableStateOf<(() -> BarInfo)?>(null)

    /** When it was asked whether to remove them (ms, as System.nanoTime counts). */
    internal var asked by mutableStateOf<Long?>(null)

    /** What there is to choose, in order, and the one pressed last. */
    internal var list: List<String> = emptyList()
    private var last: String? = null

    /** With a keyboard or a remote: the bar, the row it was gone to from, the first row once it's begun, and back to what began it. */
    internal val toBar = FocusRequester()
    internal val toRemove = FocusRequester()
    internal val toYes = FocusRequester()
    internal var from: FocusRequester? = null
    internal var toFirst by mutableStateOf(false)
    internal var toStart by mutableStateOf(false)

    /** Starts choosing, with [id] chosen already if there's one. */
    fun begin(id: String? = null) {
        last = id
        asked = null
        toStart = false
        chosen = setOfNotNull(id)
    }

    fun end() {
        chosen = null
    }

    fun press(id: String) {
        last = id
        chosen = chosen?.let { pressed(it, listOf(id)) }
    }

    /** Chooses everything from the one pressed last up to [id]. */
    fun through(id: String) {
        val from = last
        last = id
        chosen = chosen?.let { it + stretch(list, from, id) }
    }

    /** All of [ids], or none of them when they all were. */
    fun group(ids: List<String>) {
        chosen = chosen?.let { pressed(it, ids) }
    }

    /** Back leaves the question first, and then all of it. */
    internal fun back() {
        if (asked != null) asked = null else end()
    }
}

/** What the bar says while several are being chosen. */
class BarInfo(
    /** What's chosen here: "episode". */
    val one: String,
    val chosen: Int,
    /** What goes with those chosen: how large they are, how much is free. */
    val line: String,
    /** They're too large. */
    val warn: Boolean = false,
    /** Which there are goes by the list and not by what's chosen, so none of them moves meanwhile. */
    val actions: List<BarAction>,
) {
    internal val says: String get() = if (chosen > 0) countLabel(chosen, one) else "Select ${one}s"
    internal val remove: BarAction? get() = actions.firstOrNull { it.asks != null }
}

class BarAction(
    val act: Act,
    /** How many of those chosen it's for. */
    val of: Int,
    /** It asks first: what's said under the question ("Frees 4.2 GB"). */
    val asks: String? = null,
    val run: () -> Unit,
)

/** This screen's selection among [ids], which are in the list's order. It ends when the screen is left. */
@Composable
fun rememberSelection(ids: List<String>): Selection {
    val s = viewModel<ScreenStore>().selection
    val nav = LocalNav.current
    val here = LocalScreen.current?.entry?.id
    SideEffect { s.list = ids }
    LaunchedEffect(s, here) { nav.controller.currentBackStackEntryFlow.collect { if (it.id != here) s.end() } }
    return s
}

/** Two things that take turns in one place, which is as large as the larger of them, so nothing around them moves. */
@Composable
fun Either(
    second: Boolean,
    modifier: Modifier = Modifier,
    align: Alignment.Horizontal = Alignment.Start,
    /** Both are as wide and as high as the place. */
    fills: Boolean = false,
    one: @Composable () -> Unit,
    other: @Composable () -> Unit,
) {
    // The one that goes is gone before the one that comes can be read. What isn't there isn't placed: it can't be pressed, reached or read out.
    val first = animateFloatAsState(if (second) 0f else 1f, swapping(!second), label = "one")
    val next = animateFloatAsState(if (second) 1f else 0f, swapping(second), label = "other")
    Layout(
        content = {
            Box(propagateMinConstraints = true) { one() }
            Box(propagateMinConstraints = true) { other() }
        },
        modifier = modifier,
    ) { both, space ->
        val placeables = both.map { it.measure(if (fills) space else space.copy(minWidth = 0, minHeight = 0)) }
        val w = maxOf(space.minWidth, placeables.maxOf { it.width })
        val h = maxOf(space.minHeight, placeables.maxOf { it.height })
        layout(w, h) {
            placeables.forEachIndexed { i, p ->
                val there = if (i == 0) first else next
                if (there.value > 0f) p.placeWithLayer(align.align(p.width, w, layoutDirection), (h - p.height) / 2) { alpha = there.value }
            }
        }
    }
}

/** Starts choosing. With a keyboard or a remote that goes to the first one there is to choose, and comes back here in the end. */
@Composable
fun SelectButton(s: Selection, enabled: Boolean = true) {
    val keys = LocalInputModeManager.current
    val here = remember { FocusRequester() }
    LaunchedEffect(s.toStart) {
        if (!s.toStart) return@LaunchedEffect
        here.requestSoon()
        s.toStart = false
    }
    MqButton(
        "Select",
        {
            s.toFirst = keys.inputMode == InputMode.Keyboard
            s.begin()
        },
        Modifier.focusRequester(here), small = true, icon = R.drawable.ic_select, enabled = enabled,
    )
}

/** For what's only just on its way to its place. */
private suspend fun FocusRequester.requestSoon() {
    for (frame in 1..20) {
        withFrameMillis { }
        if (requestFocus()) return
    }
}

/** What a tap chooses several at once with: "Select", and then All, Watched, a show. */
@Composable
fun Groups(groups: List<Group>, s: Selection) {
    val scroll = rememberScrollState()
    LaunchedEffect(s.on) { if (s.on) scroll.scrollTo(0) }
    Row(
        Modifier.fadesAtEnds(scroll).horizontalScroll(scroll),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
    ) {
        Text("Select", color = MqColor.muted, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(end = MqSpace.sp1).clearAndSetSemantics {})
        groups.forEach { g -> MqChip(g.name, s.chosen?.containsAll(g.ids) == true, { s.group(g.ids) }, Modifier.widthIn(max = 240.dp)) }
    }
}

/**
 * On its picture, across from the watched tick, while several are being chosen: a ring, and once it's [chosen] an
 * amber tick. Null when nothing is being chosen.
 */
@Composable
fun BoxScope.PickMark(id: String, chosen: Boolean?) {
    val still = LocalReducedMotion.current
    val there by animateFloatAsState(if (chosen != null) 1f else 0f, if (chosen == null) MqMotion.leaving() else if (still) MqMotion.fading() else MqMotion.lively(), label = "mark")
    val on = rememberLast(chosen) == true
    val pop by rememberPop(id, on)
    if (chosen == null && there <= 0f) return
    Box(
        Modifier
            .align(Alignment.TopStart)
            .padding(MqSpace.sp2)
            .graphicsLayer {
                alpha = there.coerceIn(0f, 1f)
                scaleX = (if (still) 1f else 0.4f + 0.6f * there) * pop
                scaleY = scaleX
            }
            .size(24.dp * textScale())
            .clip(MqShape.full)
            .then(if (on) Modifier.background(MqColor.accent) else Modifier.background(MqColor.bg.copy(alpha = 0.4f)).border(2.dp, Color.White, MqShape.full)),
        contentAlignment = Alignment.Center,
    ) {
        if (on) Icon(painterResource(R.drawable.ic_check), contentDescription = null, tint = MqColor.onAccent, modifier = Modifier.size(14.dp * textScale()))
    }
}

/** A row of a list that several can be chosen in, for a keyboard or a remote: right of it is the bar. [first]: where that starts. */
@Composable
fun Modifier.choosable(s: Selection, first: Boolean): Modifier {
    val here = remember { FocusRequester() }
    if (first) {
        LaunchedEffect(s.toFirst) {
            if (!s.toFirst) return@LaunchedEffect
            s.toFirst = false
            here.requestFocus()
        }
    }
    return focusRequester(here).onFocusChanged { if (it.isFocused) s.from = here }.focusProperties { if (s.on) right = s.toBar }
}

// ---- The bar

/** The bar of what's being chosen, and what it said last while it leaves. */
internal class ShownBar(val s: Selection, val info: BarInfo, val there: Boolean) {
    val asking: Boolean get() = s.asked != null && (info.remove?.of ?: 0) > 0

    fun press(a: BarAction) {
        if (!there) return
        if (a.asks == null) a.run() else s.asked = System.nanoTime() / 1_000_000
    }

    fun yes() {
        if (there && System.nanoTime() / 1_000_000 - (s.asked ?: return) >= TWICE_MS) info.remove?.run?.invoke()
    }
}

@Composable
internal fun rememberBar(s: Selection?): ShownBar? {
    val now = s?.takeIf { it.on }?.bar?.invoke()?.let { ShownBar(s, it, true) }
    // There's nothing left to ask about.
    if (now != null && now.s.asked != null && !now.asking) SideEffect { now.s.asked = null }
    val last = rememberLast(now) ?: return null
    return now ?: ShownBar(last.s, last.info, false)
}

@get:DrawableRes
private val Act.icon: Int
    get() = when (this) {
        Act.Download, Act.Resume -> R.drawable.ic_download
        Act.Pause -> R.drawable.ic_pause
        Act.Remove -> R.drawable.ic_delete
    }

private val BarInfo.question: String get() = "Remove ${countLabel(remove?.of ?: 0, "download")}?"

/** The first thing to do that can be done, which is where a remote gets to; else the cross. */
private val BarInfo.goesTo: BarAction? get() = actions.firstOrNull { it.of > 0 }

/** How a remote gets to an [action], and from the cross (null) to the row it came from. */
private fun Modifier.found(bar: ShownBar, action: BarAction?): Modifier =
    then(if (action === bar.info.goesTo) Modifier.focusRequester(bar.s.toBar) else Modifier)
        .then(if (action != null && action === bar.info.remove) Modifier.focusRequester(bar.s.toRemove) else Modifier)
        .then(if (action == null) Modifier.focusProperties { bar.s.from?.let { left = it } } else Modifier)

/**
 * The bar, for a keyboard or a remote: left and up of it are the rows, at the one it came from, and there's nothing to
 * its right. The question has the focus while it's there, and gives it back. When the bar goes, that's back to what began it.
 */
@Composable
private fun Modifier.reached(bar: ShownBar): Modifier {
    val has = remember { booleanArrayOf(false) }
    LaunchedEffect(bar.there) { if (!bar.there && has[0]) bar.s.toStart = true }
    val keys = LocalInputModeManager.current
    val asked = remember { booleanArrayOf(false) }
    LaunchedEffect(bar.asking) {
        if (asked[0] == bar.asking) return@LaunchedEffect
        asked[0] = bar.asking
        if (bar.there && keys.inputMode == InputMode.Keyboard) (if (bar.asking) bar.s.toYes else bar.s.toRemove).requestSoon()
    }
    return onFocusChanged { if (it.hasFocus || bar.there) has[0] = it.hasFocus }
        .onKeyEvent { it.key == Key.DirectionUp && it.type == KeyEventType.KeyDown && bar.s.from?.requestFocus() == true }
        .focusProperties { onExit = { if (requestedFocusDirection == FocusDirection.Right) cancelFocusChange() } }
        .focusGroup()
}

/**
 * What a phone's tab bar turns into while several are being chosen: how many, and what can be done with them, which
 * look as the tabs do. Whether to remove them is asked in the same place. [room]: how wide the bar is.
 */
@Composable
internal fun PhoneBar(bar: ShownBar, room: Dp) {
    val info = bar.info
    val wide = rememberWidths()
    val names = info.actions.map { wide("${it.act.name} 8", MqType.xs2, FontWeight.SemiBold) }
    // Together they're never much more than half of the bar: their names are made smaller then, as the tabs' are.
    val k = minOf(1f, (room * 0.56f - MqSpace.sp2 * names.size) / names.fold(0.dp) { sum, w -> sum + w })
    val size = MqType.xs2 * k
    val item = { name: Dp -> maxOf(ITEM_MIN, name + MqSpace.sp2) }
    Either(
        bar.asking, Modifier.fillMaxSize().reached(bar).semantics { paneTitle = "Selected ${info.one}s" }, fills = true,
        one = {
            Row(Modifier.padding(MqSpace.sp1), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(MqSize.touch), contentAlignment = Alignment.Center) {
                    MqIconButton(R.drawable.ic_close, "Stop Selecting", { bar.s.end() }, Modifier.found(bar, null))
                }
                BarWords(info.says, info.line, info.warn, Modifier.weight(1f).padding(horizontal = MqSpace.sp1), shrinks = true)
                info.actions.forEachIndexed { i, a ->
                    BarItem(
                        a.act.icon, a.act.label(a.of, info.chosen), size, if (a.act == Act.Remove) MqColor.danger else MqColor.text,
                        // As wide as with a number, so that what's beside it stays where it is.
                        Modifier.width(item(names[i] * k)).found(bar, a), enabled = a.of > 0,
                    ) { clickable(it, null, enabled = a.of > 0, role = Role.Button) { bar.press(a) } }
                }
            }
        },
        other = {
            Row(Modifier.padding(start = MqSpace.sp5, top = MqSpace.sp1, end = MqSpace.sp1, bottom = MqSpace.sp1), verticalAlignment = Alignment.CenterVertically) {
                BarWords(info.question, info.remove?.asks.orEmpty(), false, Modifier.weight(1f).padding(end = MqSpace.sp1), shrinks = true)
                BarItem(
                    R.drawable.ic_close, "Cancel", size, MqColor.text, Modifier.width(item(wide("Cancel", size, FontWeight.SemiBold)) + MqSpace.sp1),
                ) { clickable(it, null, role = Role.Button) { bar.s.asked = null } }
                BarItem(
                    R.drawable.ic_delete, "Remove", size, MqColor.onAccent,
                    Modifier.width(item(wide("Remove", size, FontWeight.SemiBold)) + MqSpace.sp4).background(MqColor.danger, MqShape.full).focusRequester(bar.s.toYes),
                ) { clickable(it, null, role = Role.Button) { bar.yes() } }
            }
        },
    )
}

private val ITEM_MIN = 60.dp

/** The same on a tablet: it floats at the bottom of the window, as on a computer. */
@Composable
fun SelectBar(choosing: Selection?, modifier: Modifier = Modifier) {
    val bar = rememberBar(choosing)
    val high = selectBarHeight()
    Floats(bar?.there == true, modifier, from = DpOffset(0.dp, MqSpace.sp4), scale = 0.96f, comes = MqMotion.slow) {
        if (bar == null) return@Floats
        val info = bar.info
        val place = Modifier.windowInsetsPadding(WindowInsets.navigationBars).padding(bottom = MqSpace.sp6).height(high)
        if (high == TabBarHeight) {
            val width = minOf(LocalMqLayout.current.width - MqSpace.sp4 * 2, 560.dp)
            Box(place.width(width).glassy(MqShape.full, thick = true)) { PhoneBar(bar, width) }
            return@Floats
        }
        Row(
            place
                .glassy(MqShape.full, thick = true)
                .reached(bar)
                .semantics { paneTitle = "Selected ${info.one}s" }
                .padding(6.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
        ) {
            Box(Modifier.size(MqSize.ctlH), contentAlignment = Alignment.Center) {
                MqIconButton(R.drawable.ic_close, "Stop Selecting", { bar.s.end() }, Modifier.found(bar, null))
            }
            val words = Modifier.widthIn(min = 172.dp * textScale()).padding(end = MqSpace.sp3)
            Either(
                bar.asking, Modifier.width(IntrinsicSize.Max), fills = true,
                one = {
                    BarRow {
                        BarWords(info.says, info.line, info.warn, words.weight(1f))
                        info.actions.forEach { a ->
                            BarButton(
                                a.act.label(a.of, info.chosen), "${a.act.name} 88", a.act.icon, { bar.press(a) },
                                Modifier.found(bar, a),
                                kind = if (a.act == Act.Download) ButtonKind.Primary else ButtonKind.Plain, danger = a.act == Act.Remove, enabled = a.of > 0,
                            )
                        }
                    }
                },
                other = {
                    BarRow {
                        BarWords(info.question, info.remove?.asks.orEmpty(), false, words.weight(1f))
                        BarButton("Cancel", "Cancel", null, { bar.s.asked = null })
                        BarButton("Remove", "Remove", R.drawable.ic_delete, { bar.yes() }, Modifier.focusRequester(bar.s.toYes), kind = ButtonKind.Primary, danger = true)
                    }
                },
            )
        }
    }
}

/** With large text there's no room for all of it on one line. Then it's like a phone's, and as high. */
@Composable
private fun selectBarHeight(): Dp = textScale().let { if (it > 1.3f || LocalMqLayout.current.width < 700.dp * it) TabBarHeight else 56.dp }

/** What a note over a tablet's bar goes up by ([SelectBar] with the gaps around it, less the note's own). */
@Composable
fun selectBarRoom(): Dp = MqSpace.sp6 + selectBarHeight() + MqSpace.sp3 - MqSpace.sp8

@Composable
private fun BarRow(content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) =
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), content = content)

/** Measures how wide a word is. */
@Composable
private fun rememberWidths(): (String, TextUnit, FontWeight) -> Dp {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val style = LocalTextStyle.current.copy(fontFeatureSettings = "tnum")
    return remember(measurer, density, style) {
        { text, size, weight -> with(density) { measurer.measure(text, style.copy(fontSize = size, fontWeight = weight), softWrap = false, maxLines = 1).size.width.toDp() } }
    }
}

/** A button in a tablet's bar: as wide as with the [longest] words it can have, so what's beside it stays where it is. */
@Composable
private fun BarButton(
    text: String, longest: String, @DrawableRes icon: Int?, onClick: () -> Unit, modifier: Modifier = Modifier,
    kind: ButtonKind = ButtonKind.Plain, danger: Boolean = false, enabled: Boolean = true,
) {
    val words = rememberWidths()(longest, MaterialTheme.typography.labelMedium.fontSize, FontWeight.SemiBold)
    val sign = if (icon == null) 0.dp else 16.dp * textScale() + MqSpace.sp2
    MqButton(text, onClick, modifier.widthIn(min = words + sign + MqSpace.sp4 * 2), kind = kind, small = true, enabled = enabled, icon = icon, height = MqSize.ctlH, danger = danger)
}

/** How many there are, and what goes with them. Read out as it changes. */
@Composable
private fun BarWords(first: String, second: String, warn: Boolean, modifier: Modifier, shrinks: Boolean = false) {
    val under = if (warn) MqColor.warn else MqColor.muted
    val spoken = modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }
    if (!shrinks) {
        Column(spoken) {
            Line(first, MqType.sm, MqColor.text, FontWeight.SemiBold)
            if (second.isNotEmpty()) Line(second, MqType.xs, under, FontWeight.Medium)
        }
        return
    }
    // On a phone they're made smaller where there's no room for them, however large its own text is. The second is never larger than the first.
    val wide = rememberWidths()
    BoxWithConstraints(spoken) {
        val least = with(LocalDensity.current) { 9.dp.toSp() }
        val fitting = { text: String, size: TextUnit, weight: FontWeight -> generateSequence(size) { it * 0.97f }.first { it <= least || wide(text, it, weight) <= maxWidth } }
        // Alone it goes on two lines before it gets smaller.
        val size = fitting(if (second.isEmpty()) first.split(' ').maxBy { it.length } else first, MqType.sm, FontWeight.SemiBold)
        Column {
            Line(first, size, MqColor.text, FontWeight.SemiBold, lines = if (second.isEmpty()) 2 else 1)
            if (second.isNotEmpty()) Line(second, fitting(second, MqType.xs * (size.value / MqType.sm.value), FontWeight.Medium), under, FontWeight.Medium)
        }
    }
}

@Composable
private fun Line(text: String, size: TextUnit, color: Color, weight: FontWeight, lines: Int = 1) = Text(
    text, color = color, fontSize = size, fontWeight = weight, maxLines = lines, softWrap = lines > 1, overflow = TextOverflow.Ellipsis,
    style = LocalTextStyle.current.copy(fontFeatureSettings = "tnum"),
)
