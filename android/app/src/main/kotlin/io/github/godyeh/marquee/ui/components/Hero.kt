package io.github.godyeh.marquee.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableIntState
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import coil3.SingletonImageLoader
import coil3.compose.LocalPlatformContext
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.ui.ArtSpot
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.artSpot
import io.github.godyeh.marquee.ui.rememberArtSpot
import io.github.godyeh.marquee.ui.screens.windowHeight
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.drift
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.abs
import kotlin.math.roundToInt

/** How long each pick stays, and how long the fade from one to the next takes. */
private const val STAY_MS = 9_000
private const val FADE_MS = 900

/** A pick's picture is a little enlarged when it comes, and settles this slowly. */
private const val SETTLE_MS = 11_000
private const val ENLARGED = 1.06f

/** The words of the next pick come once the old ones have gone, line after line. */
private const val WORDS_AFTER_MS = 160
private const val LINE_MS = 600
private const val LINE_GAP_MS = 50
private const val WORDS_MS = WORDS_AFTER_MS + LINE_MS + 3 * LINE_GAP_MS

/** How long a pick may take to load before it's shown without its picture. */
private const val LOAD_MS = 2_500L

/** How far a finger goes sideways to turn to the next one. */
private val SWIPE = 48.dp

/** The part of a wide picture that shows where it doesn't fit: a little above the middle, where faces are. */
val BannerCrop = BiasAlignment(0f, -0.6f)

/** Keeps text on artwork readable where the shade is thin. */
internal fun TextStyle.overArt(blur: Float = 30f, alpha: Float = 0.5f) = copy(shadow = Shadow(Color.Black.copy(alpha = alpha), Offset(0f, 2f), blur))

/** Which pick is showing, and the turning from one to the next. */
@Stable
private class Picks(private val scope: CoroutineScope, private val place: MutableIntState) {
    var items: List<Item> = emptyList()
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

    val at: Int get() = Math.floorMod(place.intValue, items.size)

    fun to(i: Int) {
        turning?.cancel()
        val next = Math.floorMod(i, items.size)
        if (next == at) return
        turning = scope.launch {
            withTimeoutOrNull(LOAD_MS) { load(items[next]) }
            time = 0f
            turned = true
            old = items[at]
            place.intValue = next
        }
    }

    fun settled() {
        old = null
    }
}

/** How high the picks are: most of the screen, and never so high that their buttons are off it. */
@Composable
fun heroHeight(): Dp {
    val layout = LocalMqLayout.current
    val h = windowHeight()
    return if (layout.compact) minOf(h * 0.72f, layout.width * 1.5f).coerceAtLeast(420.dp) else minOf(h * 0.82f, layout.width * 0.56f).coerceAtLeast(minOf(460.dp, h))
}

/** How far up the page's rows start into the picks, where their shade has turned into the page. */
@Composable
fun heroOverlap(): Dp = heroHeight() * if (LocalMqLayout.current.compact) 0.055f else 0.097f

/**
 * The picks at the top of Home (components/Hero.tsx), each for 9 seconds. The lit dot fills up as the
 * time runs, and waits while a finger is on the pick or when it's out of sight. A swipe or a dot turns
 * to another; with reduced motion only those do. [scrolled] is how far the page has gone, in pixels.
 */
@Composable
fun Hero(items: List<Item>, height: Dp, scrolled: () -> Float, modifier: Modifier = Modifier) {
    val nav = LocalNav.current
    val compact = LocalMqLayout.current.compact
    val pad = LocalMqLayout.current.pad
    val reduced = LocalReducedMotion.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    val place = rememberSaveable { mutableIntStateOf(0) }
    val picks = remember { Picks(scope, place) }
    picks.items = items
    picks.load = rememberPickLoader()
    val n = items.size
    val now = items[picks.at]
    var touched by remember { mutableStateOf(false) }
    val heightPx = with(density) { height.toPx() }
    val away by remember(heightPx) { derivedStateOf { scrolled() > 0.7f * heightPx } }

    LaunchedEffect(now.id, touched, away, reduced, n) {
        if (n < 2 || reduced || touched || away) return@LaunchedEffect
        drift(picks.time, 1f, ((1f - picks.time) * STAY_MS).roundToInt()) { picks.time = it }
        picks.to(picks.at + 1)
    }
    // Have the next one ready.
    LaunchedEffect(now.id, n) {
        if (n > 1) {
            delay(2_000)
            picks.load(items[(picks.at + 1) % n])
        }
    }
    LaunchedEffect(picks.old) {
        if (picks.old != null) {
            delay(FADE_MS.toLong())
            picks.settled()
        }
    }

    val shown = listOfNotNull(picks.old, now)
    val spot = remember { arrayOfNulls<ArtSpot>(1) }
    val far = with(density) { windowHeight().toPx() } * 0.9f
    Box(
        modifier
            .fillMaxWidth()
            .height(height)
            .clipToBounds()
            .semantics { paneTitle = "Featured"; isTraversalGroup = true }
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
                val s = scrolled()
                if (!reduced) translationY = 0.24f * s
                alpha = 1f - 0.65f * (s / far).coerceIn(0f, 1f)
            },
        ) {
            shown.forEach { x -> key(x.id) { HeroPicture(x, first = !picks.turned, away = away, onSpot = { if (x.id == now.id) spot[0] = it }) } }
        }
        Box(Modifier.matchParentSize().background(if (compact) PhoneShade else WideShade))
        if (!compact) Box(Modifier.matchParentSize().background(SideShade))
        shown.forEach { x ->
            key(x.id) {
                HeroWords(
                    x, on = x.id == now.id, first = !picks.turned, onOpen = { nav.open(x, spot[0]) },
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(start = pad, end = pad, bottom = if (compact) height * 0.1f + (if (n > 1) 40.dp else 0.dp) else height * 0.14f)
                        .widthIn(max = if (compact) Dp.Infinity else 600.dp),
                )
            }
        }
        if (n > 1) {
            Dots(
                picks, reduced,
                if (compact) Modifier.align(Alignment.BottomStart).padding(start = pad - DOT_PAD, bottom = height * 0.1f - 4.dp)
                else Modifier.align(Alignment.BottomEnd).padding(end = pad - DOT_PAD, bottom = height * 0.15f - 4.dp),
            )
        }
    }
}

/** The shade under the words, from below into the page, and on wide screens from the side too. */
private val PhoneShade = Brush.verticalGradient(
    0f to Color.Transparent, 0.32f to MqColor.bg.copy(alpha = 0.1f), 0.66f to MqColor.bg.copy(alpha = 0.72f), 0.98f to MqColor.bg, 1f to MqColor.bg,
)
private val WideShade = Brush.verticalGradient(0.4f to Color.Transparent, 0.7f to MqColor.bg.copy(alpha = 0.6f), 1f to MqColor.bg)
private val SideShade = Brush.horizontalGradient(0f to MqColor.bg.copy(alpha = 0.85f), 0.45f to MqColor.bg.copy(alpha = 0.35f), 0.7f to Color.Transparent)

@Composable
private fun rememberPickLoader(): suspend (Item) -> Unit {
    val jf = LocalJf.current
    val context = LocalPlatformContext.current
    return remember(jf, context) {
        { it ->
            val loader = SingletonImageLoader.get(context)
            coroutineScope { listOfNotNull(jf.backdrop(it), jf.logo(it)).map { art -> async { loader.execute(pictureRequest(context, art.url, whole = true)) } }.awaitAll() }
        }
    }
}

@Composable
private fun HeroPicture(it: Item, first: Boolean, away: Boolean, onSpot: (ArtSpot) -> Unit) {
    val reduced = LocalReducedMotion.current
    val shown = remember { Animatable(if (first) 1f else 0f) }
    LaunchedEffect(Unit) { shown.animateTo(1f, MqMotion.fading(FADE_MS)) }
    var zoom by remember { mutableFloatStateOf(if (reduced) 1f else ENLARGED) }
    LaunchedEffect(away) {
        if (!away) drift(zoom, 1f, ((zoom - 1f) / (ENLARGED - 1f) * SETTLE_MS).roundToInt()) { zoom = it }
    }
    val jf = LocalJf.current
    val art = remember(jf, it) { jf.backdrop(it) }
    val spot = rememberArtSpot(it.id, art, corner = 0.dp, banner = true) { zoom }
    SideEffect { onSpot(spot) }
    Box(Modifier.fillMaxSize().artSpot(spot, LocalNav.current.carries).graphicsLayer { alpha = shown.value; clip = true }) {
        Artwork(
            art, Modifier.fillMaxSize().graphicsLayer { scaleX = zoom; scaleY = zoom },
            shape = null, wide = true, alignment = BannerCrop, whole = true,
        )
    }
}

@Composable
private fun HeroWords(it: Item, on: Boolean, first: Boolean, onOpen: () -> Unit, modifier: Modifier) {
    val nav = LocalNav.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val clock = remember { Animatable(if (first) WORDS_MS.toFloat() else 0f) }
    LaunchedEffect(Unit) { clock.animateTo(WORDS_MS.toFloat(), tween(WORDS_MS, easing = LinearEasing)) }
    val here by animateFloatAsState(if (on) 1f else 0f, MqMotion.leaving(), label = "words")
    fun Modifier.line(i: Int) = graphicsLayer {
        val p = MqMotion.easeOut.transform(((clock.value - WORDS_AFTER_MS - i * LINE_GAP_MS) / LINE_MS).coerceIn(0f, 1f))
        alpha = p
        translationY = (1f - p) * 12.dp.toPx()
    }
    Column(modifier.graphicsLayer { alpha = here }.then(if (on) Modifier else Modifier.clearAndSetSemantics {})) {
        val h = windowHeight()
        TitleLogo(
            it.name, remember(jf, it) { jf.logo(it) }, heroTitle(),
            maxWidth = if (layout.compact) layout.width * 0.7f else minOf(460.dp, layout.width * 0.4f),
            maxHeight = if (layout.compact) 120.dp else minOf(160.dp, h * 0.2f),
            modifier = Modifier.line(0),
        )
        Spacer(Modifier.height(if (layout.compact) MqSpace.sp3 else MqSpace.sp4))
        MetaLine(it, Modifier.line(1))
        it.overview?.let { o ->
            Text(
                o, color = MqColor.text2, style = MaterialTheme.typography.bodyLarge.copy(lineHeight = 1.55.em).overArt(12f, 0.6f),
                maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = MqSpace.sp3).line(2),
            )
        }
        Row(Modifier.padding(top = if (layout.compact) 18.dp else 22.dp).line(3), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
            MqButton("Play", { nav.play(it) }, kind = ButtonKind.Primary, icon = R.drawable.ic_play)
            MqButton("More Info", onOpen)
        }
    }
}

@Composable
private fun heroTitle(): TextStyle {
    val layout = LocalMqLayout.current
    val size = if (layout.compact) MqType.xl3 else (layout.width.value * 0.046f).coerceIn(36f, 64f).sp
    return MaterialTheme.typography.displayLarge.copy(fontSize = size, lineHeight = 1.05.em, fontWeight = FontWeight.ExtraBold).overArt()
}

private val DOT_PAD = 6.dp

/** One dot for each pick; the lit one is wider, and fills as its time runs. */
@Composable
private fun Dots(picks: Picks, reduced: Boolean, modifier: Modifier) {
    Row(modifier.selectableGroup()) {
        picks.items.forEachIndexed { i, x ->
            val on = i == picks.at
            val width by animateDpAsState(if (on) 32.dp else 8.dp, MqMotion.spring(), label = "dot")
            val source = remember { MutableInteractionSource() }
            val focused by source.collectIsFocusedAsState()
            Box(
                Modifier
                    .height(40.dp)
                    .focusRing(focused, MqShape.full)
                    .clip(MqShape.full)
                    .selectable(on, interactionSource = source, indication = null, role = Role.Tab) { picks.to(i) }
                    .semantics { contentDescription = "Show ${x.name}" }
                    .padding(horizontal = DOT_PAD),
                contentAlignment = Alignment.Center,
            ) {
                Canvas(Modifier.width(width).height(8.dp)) {
                    val round = CornerRadius(size.height / 2)
                    drawRoundRect(Color.White.copy(alpha = 0.35f), cornerRadius = round)
                    if (on) {
                        val filled = if (reduced) 1f else picks.time
                        drawRoundRect(Color.White, size = Size((size.width * filled).coerceAtLeast(size.height), size.height), cornerRadius = round)
                    }
                }
            }
        }
    }
}

/** The room the picks will take, while they're on their way. */
@Composable
fun SkeletonHero(height: Dp) {
    val layout = LocalMqLayout.current
    Box(Modifier.fillMaxWidth().height(height).clearAndSetSemantics {}) {
        Column(
            Modifier.align(Alignment.BottomStart).padding(horizontal = layout.pad).padding(bottom = height * 0.14f).widthIn(max = 600.dp),
            verticalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        ) {
            SkeletonBox(Modifier.fillMaxWidth(0.7f).height(44.dp))
            SkeletonBox(Modifier.width(260.dp).height(12.dp))
            SkeletonBox(Modifier.padding(top = MqSpace.sp2).fillMaxWidth(0.9f).height(12.dp))
            SkeletonBox(Modifier.fillMaxWidth(0.7f).height(12.dp))
            Row(Modifier.padding(top = MqSpace.sp4), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                repeat(2) { SkeletonBox(Modifier.size(width = 130.dp, height = 44.dp), MqShape.full) }
            }
        }
    }
}
