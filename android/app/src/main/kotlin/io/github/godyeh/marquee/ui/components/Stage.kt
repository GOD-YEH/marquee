package io.github.godyeh.marquee.ui.components

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEvent
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.PointerInputModifierNode
import androidx.compose.ui.platform.InspectorInfo
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.cardTitle
import io.github.godyeh.marquee.ui.ArtSpot
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.LocalPage
import io.github.godyeh.marquee.ui.LocalPlace
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.Says
import io.github.godyeh.marquee.ui.Telling
import io.github.godyeh.marquee.ui.fades
import io.github.godyeh.marquee.ui.screens.bottomInset
import io.github.godyeh.marquee.ui.screens.pageEnd
import io.github.godyeh.marquee.ui.screens.windowHeight
import io.github.godyeh.marquee.ui.tells
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.withTimeoutOrNull

/*
 * Home on a TV (docs/STANDARDS.md §5). At its top it's the picks, as anywhere. Going down, the rows come up to a line
 * and stay there: the row the focus is in is always in the same place, and over it is what the card with the focus is
 * about, with its picture behind.
 */

/** What the stage is about. It's kept with the page, so it's the same when that's come back to. */
@Stable
class Stage {
    /** The title whose card has the focus; null for something that isn't one. */
    var about by mutableStateOf<Item?>(null)

    /** The one a pointer was on last. Scrolling with a wheel leaves the focus where it was. */
    internal var pointed by mutableStateOf<Item?>(null)

    /** A pointer is on the card of [title]: with the focus in the rows, the one that was reached last counts. */
    fun points(title: Item) {
        pointed = title
        if (down) about = title
    }

    /** The focus is in the rows, and not on the picks. */
    internal var down by mutableStateOf(false)

    /** Whose words are there, and whose picture, which takes a little longer. */
    internal var said by mutableStateOf<Item?>(null)
    internal var shown by mutableStateOf<Item?>(null)
    internal val spots = HashMap<String, ArtSpot>()

    /** How far the shades and the picture have come over the picks. Once both are all there nothing of those can be seen. */
    internal var up: State<Float> = mutableFloatStateOf(0f)
    internal var there: State<Float> = mutableFloatStateOf(0f)
    internal val covers: Boolean get() = up.value == 1f && there.value == 1f

    /** The large picture of the title [id], if that's the one on the stage: it goes along to its page. */
    fun spot(id: String): ArtSpot? = spots[id]?.takeIf { shown?.id == id }
}

/** Null where there's no stage: everywhere but on a TV's Home. */
val LocalStage = compositionLocalOf<Stage?> { null }

/** The focus rests this long on a card before the stage is about it, so going along a row doesn't make it flicker. */
private const val REST_MS = 110L

/** The picture waits a little longer, and is shown when it's here. */
private const val PICTURE_MS = 130L
private const val LOAD_MS = 4_000L
private const val FADE_MS = 320

/** Where the rows come up to: under them there's room for the highest kind. */
@Composable
private fun stageLine(): Dp = (windowHeight() - bottomInset() - posterRowHeight()).coerceAtLeast(windowHeight() * 0.3f)

/**
 * [hero] is Home's top, [height] high; it's told to be quiet while the rows are up. Under it are the [rows], and [start]
 * is where the first one begins; without it there's nothing at the top, and the rows are at their line from the start.
 * [note]: there's something to say about the server over the first row.
 */
@Composable
internal fun StageHome(stage: Stage, list: LazyListState, height: Dp, start: Dp?, note: Boolean, hero: @Composable (quiet: Boolean) -> Unit, rows: LazyListScope.() -> Unit) {
    val nav = LocalNav.current
    val reduced = LocalReducedMotion.current
    val density = LocalDensity.current
    val line = stageLine()
    val head = rowHeadHeight()
    val top = remember { FocusRequester() }
    val under = remember { FocusRequester() }
    // It's still at its top, or as good as.
    val near = with(density) { 24.dp.toPx() }
    val atTop by remember(list, near) { derivedStateOf { list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset < near } }
    val quiet = stage.down || !atTop || start == null

    LaunchedEffect(stage.down) { if (!stage.down && list.canScrollBackward) if (reduced) list.scrollToItem(0) else list.animateScrollToItem(0) }
    // What comes in over the first row, as the note about the server does, is part of the top. By itself the list would stay with that row.
    val first = remember { mutableStateOf(note) }
    SideEffect {
        if (first.value == note) return@SideEffect
        first.value = note
        if (!stage.down && Snapshot.withoutReadObservation { atTop }) list.requestScrollToItem(0)
    }
    // Without picks there's nothing to go up to: what's shown stays.
    val picks by rememberUpdatedState(start != null)
    LaunchedEffect(nav) { nav.scrollTop.collect { if (it == Routes.HOME && picks) stage.down = false } }
    // However it got to the header: the picks are under that.
    LaunchedEffect(nav) { snapshotFlow { nav.inBars && picks }.drop(1).collect { if (it) stage.down = false } }

    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier.focusRequester(top)
                .onFocusChanged {
                    if (!it.hasFocus) return@onFocusChanged
                    stage.down = false
                    stage.pointed = null
                }
                // The rows go on behind the picks, so by its place nothing of them is under those.
                .onKeyEvent { it.key == Key.DirectionDown && it.type == KeyEventType.KeyDown && under.requestFocus(FocusDirection.Down) }
                .focusGroup()
                // What's covered isn't drawn: it would be the whole screen once more in every frame.
                .drawWithContent { if (!stage.covers) drawContent() },
        ) { hero(quiet) }
        About(stage, quiet, height, line)
        val spec = remember(line, head, density) {
            // Every row stops with its heading at the line.
            val at = with(density) { (line + head).toPx() }
            object : BringIntoViewSpec {
                override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float = offset - at
            }
        }
        CompositionLocalProvider(LocalStage provides stage, LocalBringIntoViewSpec provides spec) {
            LazyColumn(
                state = list,
                // The last row has to come up to the line as well. While the TV's resolution changes the window is low for a moment.
                contentPadding = PaddingValues(top = if (start == null) line else maxOf(start, line + MqSpace.sp16), bottom = (windowHeight() - line - landRowHeight()).coerceAtLeast(0.dp)),
                modifier = Modifier.fillMaxSize()
                    // While the picks are up a pointer reaches their buttons, which are under this.
                    .letsThrough(!quiet)
                    .focusRequester(under)
                    .onFocusChanged { if (it.hasFocus) stage.down = true }
                    // Over the first row are the picks, wherever those are just then.
                    .focusProperties { onExit = { if (requestedFocusDirection == FocusDirection.Up) top.requestFocus() } }
                    .focusGroup(),
                content = rows,
            )
        }
    }
}

/** What's under this can be pressed too, wherever nothing on it takes the press. */
private fun Modifier.letsThrough(on: Boolean): Modifier = this then LetsThrough(on)

private data class LetsThrough(val on: Boolean) : ModifierNodeElement<Opening>() {
    override fun create() = Opening(on)
    override fun update(node: Opening) {
        node.on = on
    }
    override fun InspectorInfo.inspectableProperties() {
        name = "letsThrough"
    }
}

private class Opening(var on: Boolean) : Modifier.Node(), PointerInputModifierNode {
    override fun onPointerEvent(pointerEvent: PointerEvent, pass: PointerEventPass, bounds: IntSize) = Unit
    override fun onCancelPointerInput() = Unit
    override fun sharePointerInputWithSiblings() = on
}

/** A row on its way up past the line goes before it's over the words. Only on a stage. */
@Composable
internal fun Modifier.leavesOver(list: LazyListState, key: Any): Modifier {
    if (LocalStage.current == null) return this
    val line = stageLine()
    return graphicsLayer {
        val at = list.layoutInfo.run { visibleItemsInfo.firstOrNull { it.key == key }?.let { it.offset - viewportStartOffset } } ?: return@graphicsLayer
        val over = line.toPx() - at
        if (over <= 1f) return@graphicsLayer
        compositingStrategy = CompositingStrategy.ModulateAlpha
        alpha = (1f - over / 36.dp.toPx()).coerceIn(0f, 1f)
    }
}

/** What's over the rows: the picture of the card that has the focus or a pointer on it, and what there is to say about it. */
@Composable
private fun About(stage: Stage, on: Boolean, height: Dp, line: Dp) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val nav = LocalNav.current
    val page = LocalPage.current
    val layout = LocalMqLayout.current
    val load = rememberPickLoader()
    val live = stage.down || on && stage.pointed != null
    val about = if (stage.down) stage.about else stage.pointed.takeIf { live }
    LaunchedEffect(about?.id, live) {
        val it = about
        if (it != null) {
            if (stage.said != null) delay(REST_MS)
            stage.said = it
            if (stage.shown?.id == it.id) return@LaunchedEffect
            delay(PICTURE_MS)
            withTimeoutOrNull(LOAD_MS) { load(it) }
            stage.shown = it
        } else if (live) {
            delay(REST_MS)
            stage.said = null
        } else {
            stage.said = null
            delay(FADE_MS.toLong())
            stage.shown = null
            stage.about = null
        }
    }
    val up = animateFloatAsState(if (on) 1f else 0f, MqMotion.fading(MqMotion.slow), label = "rows are up")
    val there = animateFloatAsState(if (on && live && stage.shown != null) 1f else 0f, MqMotion.fading(FADE_MS), label = "picture")
    stage.up = up
    stage.there = there
    Box(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalPlace provides "${LocalPlace.current}/stage") {
            AnimatedContent(
                stage.shown, Modifier.fillMaxWidth().height(height).fades { there.value }, contentKey = { it?.id },
                transitionSpec = { EnterTransition.None.togetherWith(ExitTransition.KeepUntilTransitionsFinished).using(null) }, label = "stage",
            ) { x ->
                if (x == null) return@AnimatedContent
                val wide = remember(jf, x) { jf.backdrop(x) != null }
                DisposableEffect(x.id) { onDispose { stage.spots -= x.id } }
                val comes = transition.animateFloat({ MqMotion.fading(FADE_MS) }, label = "next picture") { if (it == EnterExitState.PreEnter) 0f else 1f }
                // Beside a picture that isn't as wide as the window there's the page. Under one that is it would only be painted for nothing.
                val beside = !wide || layout.width > height * WIDEST
                Box(Modifier.fillMaxSize().fades { comes.value }.drawBehind { if (beside) drawRect(page.value) }) {
                    // One without a wide picture of its own has the colours of the one it has, as on its page.
                    if (wide) HeroPicture(x, first = true, away = true, onSpot = { stage.spots[x.id] = it }, Modifier.bannerPlace(this, height), still = true, foot = 1f - line / height)
                    else jf.landscape(x)?.let { SoftArtwork(it, 48.dp) }
                }
            }
        }
        // The page comes in from below, where the rows are, and a little from the left under the words.
        Spacer(
            Modifier.fillMaxSize().shades(once = true, page, line, up, color = { page.value }, alpha = { up.value }) { c ->
                val at = line.toPx()
                drawRect(besideWords(c, size.width), size = Size(size.width, at + 48.dp.toPx()))
                val from = at - 132.dp.toPx()
                val until = at + 48.dp.toPx()
                drawRect(Brush.verticalGradient(0f to c.copy(alpha = 0f), 0.4f to c.copy(alpha = 0.42f), 0.75f to c.copy(alpha = 0.9f), 1f to c, startY = from, endY = until), Offset(0f, from), Size(size.width, until - from + 1f))
                drawRect(c, Offset(0f, until), Size(size.width, size.height - until))
            },
        )
        AnimatedContent(
            stage.said, Modifier.fillMaxWidth().height((line - MqSpace.sp4).coerceAtLeast(0.dp)).padding(horizontal = layout.pad), contentKey = { it?.id }, contentAlignment = Alignment.BottomStart,
            transitionSpec = { EnterTransition.None.togetherWith(ExitTransition.KeepUntilTransitionsFinished).using(null) },
            label = "words",
        ) { x ->
            if (x == null) return@AnimatedContent
            val it = app.titles.current(x)
            val telling = remember(nav, x.id) { Telling(nav.carries) { stage.spot(x.id) } }
            // They come and go without a layer of their own, which the transition's own fades would draw them into.
            val there = transition.animateFloat({ if (targetState == EnterExitState.Visible) MqMotion.arriving(delay = MqMotion.press) else MqMotion.leaving(MqMotion.press) }, label = "words") { if (it == EnterExitState.Visible) 1f else 0f }
            val going = transition.targetState == EnterExitState.PostExit
            Box(
                Modifier.fillMaxSize().graphicsLayer {
                    compositingStrategy = CompositingStrategy.ModulateAlpha
                    alpha = there.value
                    translationY = if (going) 0f else (1f - there.value) * 10.dp.toPx()
                },
                contentAlignment = Alignment.BottomStart,
            ) {
                Column(Modifier.widthIn(max = minOf(WordsWidth, layout.width * 0.52f))) {
                    TitleLogo(cardTitle(it), remember(jf, x) { jf.logo(x) }, Modifier.tells(telling, Says.NAME))
                    Facts(stageFacts(it), Modifier.tells(telling, Says.FACTS), telling = telling)
                    it.overview?.takeIf { o -> o.isNotBlank() }?.let { o -> PickOverview(o, Modifier.padding(top = MqSpace.sp2).tells(telling, Says.ABOUT)) }
                }
            }
        }
    }
}
