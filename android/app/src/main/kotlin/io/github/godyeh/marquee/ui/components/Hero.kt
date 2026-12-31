package io.github.godyeh.marquee.ui.components

import androidx.compose.animation.EnterExitState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import coil3.SingletonImageLoader
import coil3.compose.LocalPlatformContext
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.ui.ArtSpot
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.LocalPage
import io.github.godyeh.marquee.ui.LocalPageFocus
import io.github.godyeh.marquee.ui.LocalScreen
import io.github.godyeh.marquee.ui.MainFocusComes
import io.github.godyeh.marquee.ui.Says
import io.github.godyeh.marquee.ui.Telling
import io.github.godyeh.marquee.ui.artSpot
import io.github.godyeh.marquee.ui.drift
import io.github.godyeh.marquee.ui.fade
import io.github.godyeh.marquee.ui.mainFocus
import io.github.godyeh.marquee.ui.onBanner
import io.github.godyeh.marquee.ui.pagePicture
import io.github.godyeh.marquee.ui.rememberArtSpot
import io.github.godyeh.marquee.ui.screens.bottomInset
import io.github.godyeh.marquee.ui.screens.windowHeight
import io.github.godyeh.marquee.ui.tells
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.kept
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** How long each pick stays, and how long the fade from one to the next takes. */
private const val STAY_MS = 9_000
private const val FADE_MS = 640

/** How often the lit dot fills up a little more: by one of its 32 dp. A screen that's only being looked at should cost little. */
private const val STEP_MS = STAY_MS / 32L

/** A pick's picture is a little enlarged when it comes, and settles into its place. Then it stands still, for the same reason. */
private const val SETTLE_MS = 1_800
private val Settling = CubicBezierEasing(0.2f, 0.6f, 0.2f, 1f)
private const val ENLARGED = 1.06f

/** The words of the next pick come once the old ones have gone, line after line. */
private const val WORDS_AFTER_MS = 120
private const val LINE_MS = 430
private const val LINE_GAP_MS = 35
private const val WORDS_MS = WORDS_AFTER_MS + LINE_MS + 3 * LINE_GAP_MS

/** How long a pick may take to load before it's shown without its picture. */
private const val LOAD_MS = 2_500L

/** How far a finger goes sideways to turn to the next one. */
private val SWIPE = 48.dp

/** How wide a title's name and what it's about are at the most, here and on its page, so their lines break at the same words. */
val WordsWidth = 600.dp

/** How many lines of what it's about there are here. */
internal const val PICK_LINES = 3

/** The part of a wide picture that shows where it doesn't fit: a little above the middle, where faces are. */
val BannerCrop = BiasAlignment(0f, -0.6f)

/**
 * The shade on the picture at the top of Home and of a title's page: from below into the page and, where the
 * words are beside the picture rather than under it, from the lower left. The rest of it keeps its own light.
 * One that begins beside the window's edge ([bannerPlace]) comes out of the page there.
 */
@Composable
fun Modifier.topShade(): Modifier {
    val page = LocalPage.current
    val compact = LocalMqLayout.current.compact
    val tv = LocalMqLayout.current.tv
    val window = LocalMqLayout.current.width
    // One so wide that the picture begins beside its edge is no TV's screen.
    val once = tv && window <= windowHeight() * 2.2f
    return shades(once, page, stretch = true, color = { page.value }) { c ->
        // From across the room the words need more of it behind them, up to where they begin.
        if (tv) drawRect(besideWords(c, size.width))
        if (!once && size.width < window.toPx() - 1f) {
            drawRect(Brush.horizontalGradient(0f to c, 0.05f to c.copy(alpha = 0.95f), 0.18f to c.copy(alpha = 0.55f), 0.32f to c.copy(alpha = 0.16f), 0.42f to c.copy(alpha = 0f)))
        }
        if (compact) {
            drawRect(fade(c, 0.22f to 0f, 0.42f to 0.22f, 0.72f to 0.78f, 0.99f to 1f, 1f to 1f, endY = size.height))
            return@shades
        }
        // An ellipse as wide and as high as the picture, round its lower left corner.
        scale(1f, size.height / size.width, Offset(0f, size.height)) {
            val side = Brush.radialGradient(
                0f to c.copy(alpha = 0.9f), 0.26f to c.copy(alpha = 0.74f), 0.48f to c.copy(alpha = 0.36f), 0.7f to c.copy(alpha = 0f),
                center = Offset(0f, size.height), radius = size.width * 1.05f,
            )
            drawRect(side, Offset(0f, size.height - size.width), Size(size.width, size.width))
        }
        drawRect(fade(c, 0.48f to 0f, 0.68f to 0.32f, 0.88f to 0.82f, 1f to 1f, endY = size.height))
    }
}

/** The page's colour from the left, behind words on a TV. */
internal fun besideWords(c: Color, width: Float): Brush = Brush.horizontalGradient(0f to c.copy(alpha = 0.8f), 0.3f to c.copy(alpha = 0.62f), 0.62f to c.copy(alpha = 0f), startX = 0f, endX = width)

/**
 * Where the large picture is in a place that's [height] high: all of it, but in a window much wider than any picture
 * at the right, as only a strip of it would show otherwise. The words have the left to themselves there.
 */
@Composable
internal fun Modifier.bannerPlace(within: BoxScope, height: Dp): Modifier {
    val most = height * WIDEST
    return if (LocalMqLayout.current.width <= most) fillMaxSize() else with(within) { align(Alignment.CenterEnd) }.fillMaxHeight().width(most)
}

/** How many times as wide as it's high. */
internal const val WIDEST = 2.9f

/** Which picks are up, which of them is [showing], and the turning from one to the next. */
@Stable
private class Picks(private val scope: CoroutineScope, up: List<Item>, showing: String?) {
    var items by mutableStateOf(up)
        private set
    var at by mutableIntStateOf(up.indexOfFirst { it.id == showing }.coerceAtLeast(0))
        private set
    val now: Item get() = items[at]
    var load: suspend (Item) -> Unit = {}

    /** The one on its way out while the next fades in over it. */
    var old by mutableStateOf<Item?>(null)
        private set

    /** How much of its time the one showing has had. */
    var time by mutableFloatStateOf(0f)

    /** The first one is simply there; the ones after it make an entrance. */
    var turned = false
        private set
    private var turning: Job? = null

    /** The focus is on a button of the one that's showing. */
    var pressing = false

    /** It was, and a reload has taken that one away. */
    var passes by mutableStateOf(false)

    /** Which button of the one that's coming takes the focus over: -1 the first, 1 the last. */
    var takes by mutableIntStateOf(0)

    /** The one that's on its way, until it's here. */
    private var next: Int? = null

    /** Turned with an arrow: the focus stays at the same end, so the next press turns on. */
    fun turn(by: Int) = to((next ?: at) + by, takes = by)

    fun to(i: Int, among: List<Item> = items, takes: Int = 0) {
        turning?.cancel()
        val next = Math.floorMod(i, among.size)
        this.next = null
        if (among[next].id == now.id) return
        this.next = next
        turning = scope.launch {
            withTimeoutOrNull(LOAD_MS) { load(among[next]) }
            this@Picks.next = null
            time = 0f
            turned = true
            old = now
            passes = pressing && among !== items
            this@Picks.takes = if (pressing) takes else 0
            items = among
            at = next
        }
    }

    /** Others have come. The one that's showing makes way, unless it's one of them too. */
    fun change(others: List<Item>) {
        if (others === items) return
        val still = others.indexOfFirst { it.id == now.id }
        if (still < 0) return to(0, others)
        val due = turning?.isActive == true
        items = others
        at = still
        if (due) to(still + 1)
    }

    fun settled() {
        old = null
    }

    /** Leaves the one that's showing where it is, also when the next is being loaded. */
    fun stay() {
        turning?.cancel()
        next = null
    }
}

/** How high the picks are: what's left of the screen once the first row under them is there whole, within limits. */
@Composable
fun heroHeight(): Dp {
    val layout = LocalMqLayout.current
    val h = windowHeight()
    val left = (h - bottomInset() - landRowHeight() - (if (layout.compact) MqSpace.sp4 else MqSpace.sp6)) / (1f - heroFoot())
    return if (layout.compact) minOf(left, layout.width * 1.5f).coerceAtLeast(minOf(420.dp, h - bottomInset())) else minOf(left, h * 0.84f, layout.width * 0.56f).coerceAtLeast(minOf(460.dp, h))
}

/** How far up the page's rows start into the picks, where their shade has turned into the page. */
@Composable
fun heroOverlap(): Dp = heroHeight() * heroFoot()

/** A TV is low for its width: there the picture goes on behind the first row, so that more of it shows. */
@Composable
private fun heroFoot() = LocalMqLayout.current.run { if (compact) 0.05f else if (tv) 0.24f else 0.09f }

/** How far up in a wide window's picks, [height] high, their buttons and dots are. */
@Composable
private fun wordsFoot(height: Dp): Dp = if (LocalMqLayout.current.tv) height * heroFoot() + MqSpace.sp6 else height * 0.14f

/**
 * The picks at the top of Home (components/Hero.tsx), each for 9 seconds. The lit dot fills up as the
 * time runs, and waits while a finger or a remote's focus is on the pick, or when it's out of sight. A swipe or a dot turns
 * to another, and so do the arrows past the ends of its buttons; with reduced motion only those do. [showing] is the one
 * that's up, by its id, and [onShow] hears when it's another. [scrolled] is how far the page has gone, in pixels. On a TV
 * the picture stays and what's said goes up with the page; while it's [quiet] only the picture is there.
 */
@Composable
fun Hero(items: List<Item>, showing: String?, onShow: (String) -> Unit, height: Dp, scrolled: () -> Float, modifier: Modifier = Modifier, quiet: Boolean = false) {
    val nav = LocalNav.current
    val compact = LocalMqLayout.current.compact
    val pad = LocalMqLayout.current.pad
    val layoutWidth = LocalMqLayout.current.width
    val reduced = LocalReducedMotion.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    val picks = remember { Picks(scope, items, showing) }
    picks.load = rememberPickLoader()
    LaunchedEffect(items) { picks.change(items) }
    val n = picks.items.size
    val now = picks.now
    LaunchedEffect(now.id) { onShow(now.id) }
    var touched by remember { mutableStateOf(false) }
    // Its buttons would go from under whoever is on them, also while a video plays over the page.
    var steered by remember { mutableStateOf(false) }
    val front = LocalWindowInfo.current.isWindowFocused
    val heightPx = with(density) { height.toPx() }
    val away by remember(heightPx) { derivedStateOf { scrolled() > 0.7f * heightPx } }
    // A title opened from here comes back to the pick it was on, so that doesn't change while the page goes.
    val leaving = LocalScreen.current?.transition?.targetState == EnterExitState.PostExit

    LaunchedEffect(leaving) { if (leaving) picks.stay() }
    val waits = touched || steered || !front || away || leaving || quiet
    LaunchedEffect(now.id, waits, reduced, n) {
        if (n < 2 || reduced || waits) return@LaunchedEffect
        drift(picks.time, 1f, ((1f - picks.time) * STAY_MS).roundToInt(), every = STEP_MS) { picks.time = it }
        picks.to(picks.at + 1)
    }
    // Have the next one ready.
    LaunchedEffect(now.id, picks.items) {
        if (n > 1) {
            delay(2_000)
            picks.load(picks.items[(picks.at + 1) % n])
        }
    }
    // The keyboard was on a button that goes: it's on the next one's then.
    val focus = LocalPageFocus.current
    LaunchedEffect(picks.passes) {
        if (!picks.passes) return@LaunchedEffect
        withFrameNanos { }
        focus?.toMain()
        picks.passes = false
    }
    val tv = LocalMqLayout.current.tv
    val said by animateFloatAsState(if (quiet) 0f else 1f, if (quiet) MqMotion.leaving() else MqMotion.arriving(), label = "said")
    LaunchedEffect(picks.old) {
        if (picks.old != null) {
            delay(FADE_MS.toLong())
            picks.settled()
        }
    }

    val words = if (!tv) Modifier else Modifier.graphicsLayer {
        alpha = said
        translationY = -scrolled()
    }
    val shown = listOfNotNull(picks.old, now)
    val spots = remember { HashMap<String, ArtSpot>() }
    val far = with(density) { windowHeight().toPx() } * 0.9f
    Box(
        modifier
            .fillMaxWidth()
            .height(height)
            .clipToBounds()
            .semantics { paneTitle = "Featured"; isTraversalGroup = true }
            .onFocusChanged { if (front) steered = it.hasFocus }
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    touched = true
                    try {
                        do { val e = awaitPointerEvent(PointerEventPass.Initial) } while (e.changes.any { it.pressed })
                    } finally {
                        touched = false
                    }
                }
            }
            .pointerInput(n) {
                if (n < 2) return@pointerInput
                var gone = 0f
                detectHorizontalDragGestures(
                    onDragStart = { gone = 0f },
                    onDragEnd = { if (abs(gone) > SWIPE.toPx()) picks.to(picks.at + if (gone < 0) 1 else -1) },
                ) { change, by ->
                    change.consume()
                    gone += by
                }
            },
    ) {
        Box(
            Modifier.matchParentSize().graphicsLayer {
                // Goes a little slower than the page, and dims.
                val s = if (tv) 0f else scrolled()
                if (!reduced) translationY = 0.24f * s
                alpha = 1f - 0.65f * (s / far).coerceIn(0f, 1f)
            },
        ) {
            shown.forEach { x -> key(x.id) { HeroPicture(x, first = !picks.turned, away = away, onSpot = { spots[x.id] = it }, Modifier.bannerPlace(this, height)) } }
        }
        Spacer(Modifier.bannerPlace(this, height).topShade())
        shown.forEach { x ->
            key(x.id) {
                HeroWords(
                    x, on = x.id == now.id, first = !picks.turned, spot = { spots[x.id] }, onFocus = { picks.pressing = it },
                    onTurn = if (n > 1) ({ by -> picks.turn(by) }) else null, takes = picks.takes, onTaken = { picks.takes = 0 },
                    modifier = words
                        .align(Alignment.BottomStart)
                        .padding(start = pad, end = pad, bottom = if (compact) height * 0.09f + (if (n > 1) MqSpace.sp10 else 0.dp) else wordsFoot(height))
                        .widthIn(max = if (compact) Dp.Infinity else minOf(WordsWidth, layoutWidth * 0.5f)),
                )
            }
        }
        if (n > 1) {
            Dots(
                picks, reduced,
                (if (compact) Modifier.align(Alignment.BottomStart).padding(start = pad - DOT_PAD, bottom = height * 0.09f).height(MqSpace.sp8)
                else Modifier.align(Alignment.BottomEnd).padding(end = pad - DOT_PAD, bottom = wordsFoot(height)).height(MqSize.ctlH)).then(words).onBanner(nav.carries),
            )
        }
    }
}

@Composable
internal fun rememberPickLoader(): suspend (Item) -> Unit {
    val jf = LocalJf.current
    val context = LocalPlatformContext.current
    return remember(jf, context) {
        { it ->
            val loader = SingletonImageLoader.get(context)
            coroutineScope { listOfNotNull(jf.backdrop(it), jf.logo(it)).map { art -> async { loader.execute(pictureRequest(context, art.url, whole = true)) } }.awaitAll() }
        }
    }
}

/**
 * [still]: it doesn't move while it's there. On a TV none does: it would be the whole screen again, for every frame.
 * [foot] is how much of it, from below, the page's rows start over.
 */
@Composable
internal fun HeroPicture(
    it: Item, first: Boolean, away: Boolean, onSpot: (ArtSpot) -> Unit, modifier: Modifier,
    still: Boolean = LocalMqLayout.current.tv, foot: Float = heroFoot(),
) {
    val reduced = LocalReducedMotion.current || still
    val shown = remember { Animatable(if (first) 1f else 0f) }
    LaunchedEffect(Unit) { if (!first) shown.animateTo(1f, MqMotion.fading(FADE_MS)) }
    var zoom by remember { mutableFloatStateOf(if (reduced) 1f else ENLARGED) }
    LaunchedEffect(away) {
        if (!away && zoom > 1f) animate(zoom, 1f, animationSpec = tween(SETTLE_MS, easing = Settling)) { v, _ -> zoom = v }
    }
    val jf = LocalJf.current
    val art = remember(jf, it) { jf.backdrop(it) }
    val spot = rememberArtSpot(it.id, art, corner = 0.dp, banner = true, foot = foot) { zoom }
    SideEffect { onSpot(spot) }
    // It has usually been loaded by now. Then it's the picture alone, which can fade without a layer of its own.
    val seen = rememberSeen(art)
    Box(modifier.artSpot(spot, LocalNav.current.carries).graphicsLayer {
        alpha = shown.value
        clip = true
        if (seen != null) compositingStrategy = CompositingStrategy.ModulateAlpha
    }) {
        val all = Modifier.fillMaxSize().graphicsLayer { scaleX = zoom; scaleY = zoom }.pagePicture(art?.url)
        if (seen != null) Image(seen, contentDescription = null, all, BannerCrop, ContentScale.Crop)
        else Artwork(art, all, shape = null, wide = true, alignment = BannerCrop, whole = true)
    }
}

@Composable
private fun HeroWords(
    it: Item, on: Boolean, first: Boolean, spot: () -> ArtSpot?, onFocus: (Boolean) -> Unit, onTurn: ((Int) -> Unit)?, takes: Int, onTaken: () -> Unit, modifier: Modifier,
) {
    val nav = LocalNav.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    // Its name stays clear of the header on a low screen.
    val lines = if (heroHeight() - heroOverlap() < 400.dp) PICK_LINES - 1 else PICK_LINES
    val clock = remember { Animatable(if (first) WORDS_MS.toFloat() else 0f) }
    LaunchedEffect(Unit) { clock.animateTo(WORDS_MS.toFloat(), tween(WORDS_MS, easing = LinearEasing)) }
    val here by animateFloatAsState(if (on) 1f else 0f, MqMotion.leaving(), label = "words")
    fun Modifier.line(i: Int) = graphicsLayer {
        val p = MqMotion.easeOut.transform(((clock.value - WORDS_AFTER_MS - i * LINE_GAP_MS) / LINE_MS).coerceIn(0f, 1f))
        alpha = p
        translationY = (1f - p) * 12.dp.toPx()
    }
    val ends = remember { listOf(FocusRequester(), FocusRequester()) }
    LaunchedEffect(on, takes) {
        if (!on || takes == 0) return@LaunchedEffect
        withFrameNanos { }
        ends[if (takes < 0) 0 else 1].requestFocus()
        onTaken()
    }
    // Its page says the same, so all but More Info goes along there.
    val telling = remember(nav, it.id) { Telling(nav.carries, spot) }
    Column(modifier.graphicsLayer { alpha = here }.then(if (on) Modifier else Modifier.clearAndSetSemantics {})) {
        TitleLogo(it.name, remember(jf, it) { jf.logo(it) }, Modifier.line(0).tells(telling, Says.NAME))
        Facts(bannerFacts(it), Modifier.line(1).tells(telling, Says.FACTS), telling = telling)
        it.overview?.let { o -> PickOverview(o, Modifier.padding(top = MqSpace.sp3).line(2).tells(telling, Says.ABOUT), lines) }
        Row(
            Modifier.padding(top = if (layout.compact) MqSpace.sp5 else MqSpace.sp6).line(3).onFocusChanged { if (on) onFocus(it.hasFocus) }.focusProperties { canFocus = on },
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        ) {
            MqButton("Play", { nav.play(it) }, (if (on) Modifier.mainFocus() else Modifier).focusRequester(ends[0]).turns(Key.DirectionLeft, -1, onTurn).tells(telling, Says.PLAY).onWay { nav.ready(it) }, kind = ButtonKind.Primary, icon = R.drawable.ic_play)
            MqButton("More Info", { nav.open(it, spot()) }, Modifier.focusRequester(ends[1]).turns(Key.DirectionRight, 1, onTurn).onBanner(nav.carries))
        }
    }
}

/** Where the buttons end, the arrow [key] goes on to the pick beside this one. */
private fun Modifier.turns(key: Key, by: Int, onTurn: ((Int) -> Unit)?): Modifier = if (onTurn == null) this else onKeyEvent {
    if (it.key != key) return@onKeyEvent false
    if (it.type == KeyEventType.KeyDown && it.nativeKeyEvent.repeatCount == 0) onTurn(by)
    true
}

/** What a pick is about, as wide as there's room for: its page has it as wide. */
@Composable
internal fun PickOverview(text: String, modifier: Modifier = Modifier, lines: Int = PICK_LINES) {
    Text(
        text.kept(), color = MqColor.text2, style = MaterialTheme.typography.bodyLarge.copy(lineHeight = 1.55.em),
        maxLines = lines, overflow = TextOverflow.Ellipsis, modifier = modifier.fillMaxWidth(),
    )
}

private val DOT_PAD = 4.dp

/** One dot for each pick; the lit one is wider, and fills as its time runs. */
@Composable
private fun Dots(picks: Picks, reduced: Boolean, modifier: Modifier) = RealTargets {
    Row(modifier.selectableGroup()) {
        picks.items.forEachIndexed { i, x ->
            val on = i == picks.at
            val width by animateDpAsState(if (on) 32.dp else 8.dp, MqMotion.spring(), label = "dot")
            Box(
                Modifier
                    .fillMaxHeight()
                    // The arrows turn to the next one by themselves.
                    .focusProperties { canFocus = false }
                    .clip(MqShape.full)
                    .selectable(on, interactionSource = null, indication = null, role = Role.Tab) { picks.to(i) }
                    .semantics { contentDescription = "Show ${x.name}" }
                    .padding(horizontal = DOT_PAD),
                contentAlignment = Alignment.Center,
            ) {
                Canvas(Modifier.width(width).height(8.dp)) {
                    val round = CornerRadius(size.height / 2)
                    drawRoundRect(Color.White.copy(alpha = 0.4f), cornerRadius = round)
                    if (on) {
                        val filled = if (reduced) 1f else picks.time
                        drawRoundRect(Color.White, size = Size((size.width * filled).coerceAtLeast(size.height), size.height), cornerRadius = round)
                    }
                }
            }
        }
    }
}

/**
 * Small targets in a row, as wide as they look. Android makes each 48 dp wide and lets the next one cut it off, so a
 * screen reader would name the one beside the finger.
 */
@Composable
private fun RealTargets(content: @Composable () -> Unit) {
    val usual = LocalViewConfiguration.current
    val real = remember(usual) { object : ViewConfiguration by usual { override val minimumTouchTargetSize = DpSize.Zero } }
    CompositionLocalProvider(LocalViewConfiguration provides real, content = content)
}

/** The room the picks will take, while they're on their way. */
@Composable
fun SkeletonHero(height: Dp) {
    val layout = LocalMqLayout.current
    MainFocusComes()
    Box(Modifier.fillMaxWidth().height(height).clearAndSetSemantics {}) {
        Column(
            Modifier.align(Alignment.BottomStart).padding(horizontal = layout.pad)
                .padding(bottom = if (layout.compact) height * 0.09f + MqSpace.sp10 else wordsFoot(height))
                .widthIn(max = if (layout.compact) Dp.Infinity else minOf(WordsWidth, layout.width * 0.5f)),
            verticalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        ) {
            SkeletonBox(Modifier.widthIn(max = 420.dp).fillMaxWidth(0.7f).height(44.dp))
            SkeletonBox(Modifier.width(260.dp).height(12.dp))
            SkeletonBox(Modifier.padding(top = MqSpace.sp2).fillMaxWidth(0.9f).height(12.dp))
            SkeletonBox(Modifier.fillMaxWidth(0.7f).height(12.dp))
            Row(Modifier.padding(top = MqSpace.sp2), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                repeat(2) { SkeletonBox(Modifier.size(width = 120.dp, height = 44.dp), MqShape.full) }
            }
        }
    }
}
