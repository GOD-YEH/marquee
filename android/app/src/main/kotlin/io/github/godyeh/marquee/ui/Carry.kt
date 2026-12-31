package io.github.godyeh.marquee.ui

import androidx.compose.animation.EnterExitState
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.Transition
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import androidx.navigation.NavBackStackEntry
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqRadius
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt

/*
 * Artwork that goes along (docs/STANDARDS.md §2.6): opening a title, the picture that was tapped grows
 * into the title page's; going back, it shrinks into its card again, under the finger when that's a
 * back gesture. The page's own picture does the travelling, so nothing is laid out twice. A person's
 * photo does the same. What one of Home's picks says goes along with its picture (CarryWords.kt), and a
 * page whose picture has been scrolled away goes back whole (CarryPage.kt).
 */

/** The screen being drawn: its entry on the back stack, and how it comes and goes. */
@Stable
class Screen(val entry: NavBackStackEntry, val transition: Transition<EnterExitState>) {
    /** On its way in or out. */
    internal val moving: Boolean get() = transition.currentState != EnterExitState.Visible || transition.targetState != EnterExitState.Visible
    internal val leaving: Boolean get() = transition.targetState == EnterExitState.PostExit
}

val LocalScreen = compositionLocalOf<Screen?> { null }

/** Where on which screen a list of cards is, so that each card can be told from the same title elsewhere. */
val LocalPlace = compositionLocalOf { "" }

/** A picture that can go along to a title page: a card's, an episode's, the banner's. */
@Stable
class ArtSpot internal constructor(internal val place: String) {
    internal var coords: LayoutCoordinates? = null
    internal var art: Art? = null
    internal var corner = 0f
    internal var banner = false

    /** How much of the banner's picture, from below, the page's rows start over. */
    internal var foot = 0f

    /** How much the banner's picture is enlarged at the moment. */
    internal var zoom: () -> Float = { 1f }

    /** What the banner says over its picture, and where ([tells]). */
    internal val says = HashMap<String, LayoutCoordinates>()

    internal fun rect(): Rect? = coords?.takeIf { it.isAttached }?.let { it.findRootCoordinates().localBoundingBoxOf(it, clipBounds = false) }

    /** At least a third of it, more or less, can be seen: enough for the eye to follow it. */
    internal fun inView(): Boolean {
        val all = rect() ?: return false
        val seen = coords?.boundsInRoot() ?: return false
        return all.width > 0f && all.height > 0f && seen.width * seen.height >= 0.3f * all.width * all.height
    }
}

/** What went along when a title page was opened. */
@Stable
class Carried internal constructor(from: ArtSpot, internal val screen: String, internal val start: Rect) {
    internal val place = from.place
    val art: Art? = from.art
    internal val corner = from.corner
    val banner = from.banner
    internal val foot = from.foot
    internal val zoom = from.zoom()

    /** The middle of the card, as a part of the window: the screens move about it. */
    internal val about = from.coords!!.findRootCoordinates().size.let { TransformOrigin(start.center.x / it.width, start.center.y / it.height) }

    /** Where the banner had what it says, and where the page has the same. */
    internal val said: Map<String, Said> = from.says.mapNotNull { (what, at) -> at.said()?.let { what to it } }.toMap()
    internal val says = HashMap<String, LayoutCoordinates>()

    /** Whether most of the title page's picture can be seen, so it can go back the way it came. The page says so. */
    internal var inView: () -> Boolean = { true }

    /** 0 at the card, 1 at its place on the title page. */
    internal var progress: () -> Float = { 1f }

    /** How much of the banner the page's picture covers. */
    internal var covers: () -> Float = { 0f }
}

/** From this near to its card on, what flew covers it exactly. */
internal const val LANDED = 0.004f

/** Every picture that can go along, and the ones that have. One for the whole app ([Navigator.carries]). */
@Stable
class Carries {
    private val spots = HashMap<String, ArtSpot>()
    private val opened = LinkedHashMap<String, Carried>()

    /** The title page whose picture moves in the change of screens that's going on, if any; or all of which does. */
    internal var page: String? = null
        private set
    internal var whole: String? = null
        private set

    /** Whether that picture is the banner's. */
    internal val overBanner: Boolean get() = opened[page]?.banner == true

    /** Whether a back gesture is doing it. Then what moves goes with the finger. */
    internal var held = false
    internal fun <T> travels(): FiniteAnimationSpec<T> = if (held) MqMotion.following() else MqMotion.settling()

    /** Nothing goes along: on a TV one page makes way for the next ([givesWay]). */
    internal var still = false

    /** The change of pages that's going on is between a picture on Home and its title's page, which have it in the same place. */
    internal var stays = false

    /** What's on its way: its card is empty meanwhile. */
    internal var inAir by mutableStateOf<Carried?>(null)

    internal fun add(s: ArtSpot) { spots[s.place] = s }
    internal fun remove(s: ArtSpot) { spots.remove(s.place, s) }
    internal fun spot(c: Carried): ArtSpot? = spots[c.place]

    fun of(page: String): Carried? = opened[page]

    /** [page] was opened from [spot] on [screen]; null when too little of the picture could be seen. */
    internal fun opened(page: String, screen: String?, spot: ArtSpot?, start: Rect?) {
        if (spot == null || screen == null || start == null || still && !spot.banner) return
        opened[page] = Carried(spot, screen, start)
        // Pages closed long ago needn't be remembered.
        while (opened.size > MAX_OPENED) opened.remove(opened.keys.first())
    }

    /**
     * Whether going [from] one screen [to] another takes something along: the title page's picture, or on the way
     * back all of the page once that has been scrolled away. Home's pick is as large as the page itself, so for
     * that there'd be nothing to see.
     */
    internal fun takesAlong(from: NavBackStackEntry, to: NavBackStackEntry, back: Boolean): Boolean {
        val page = if (back) from else to
        val other = if (back) to else from
        val c = opened[page.id]?.takeIf { it.screen == other.id }
        val picture = c != null && (!back || c.inView())
        this.page = page.id.takeIf { picture }
        whole = page.id.takeIf { c != null && !picture && !c.banner }
        return this.page != null || whole != null
    }

    internal fun takeNothing() {
        page = null
        whole = null
    }

    /** The middle of the card that something goes from or back to. */
    internal fun about(): TransformOrigin = opened[page ?: whole]?.about ?: TransformOrigin.Center

    private companion object {
        const val MAX_OPENED = 40
    }
}

/** A place artwork can leave from and come back to. */
@Composable
fun rememberArtSpot(id: String, art: Art?, corner: Dp = MqRadius.art, banner: Boolean = false, foot: Float = 0f, zoom: () -> Float = { 1f }): ArtSpot {
    val carries = LocalNav.current.carries
    val place = LocalPlace.current
    val spot = remember(place, id) { ArtSpot("$place/$id") }
    spot.art = art
    spot.corner = with(LocalDensity.current) { corner.toPx() }
    spot.banner = banner
    spot.foot = foot
    spot.zoom = zoom
    DisposableEffect(spot) {
        carries.add(spot)
        onDispose { carries.remove(spot) }
    }
    return spot
}

/** True while this spot's picture is away on a title page's journey: what sits on the card waits until it's back. */
@Composable
fun ArtSpot.away(): State<Boolean> {
    val carries = LocalNav.current.carries
    return remember(this) { derivedStateOf { carries.inAir?.place == place } }
}

/** Goes on the frame of the picture itself: [scale] is how far it gives way to a press. */
fun Modifier.artSpot(spot: ArtSpot, carries: Carries, scale: () -> Float = { 1f }): Modifier =
    onPlaced { spot.coords = it }.graphicsLayer {
        val c = carries.inAir
        // From the moment it's back in place both are the same, so the card can show underneath. The banner
        // stays: its picture is covered all the way, and has to be there when it's uncovered (Flight.alpha).
        alpha = if (c != null && c.place == spot.place && !spot.banner && c.progress() > LANDED) 0f else 1f
        val s = scale()
        scaleX = s
        scaleY = s
    }

/** What's on the banner and not on the page: it's away for as long as the page's picture is over it, whose lower edge can be seen through. */
fun Modifier.onBanner(carries: Carries): Modifier = graphicsLayer { alpha = 1f - (carries.inAir?.takeIf { it.banner }?.covers?.invoke() ?: 0f) }

/** The title page's side of it: how far its picture and its words have come. */
@Stable
class Flight internal constructor(
    private val carries: Carries,
    private val screen: Screen?,
    val carried: Carried?,
    private val going: State<Float>,
    private val covering: State<Float>,
    private val words: State<Float>,
    private val lines: List<State<Float>>,
    private val over: State<Float>,
    private val turning: State<Float>,
    private val lasting: State<Float>,
    /** The picture's own corners at its place here. */
    private val rounded: Float,
) {
    private val on get() = carried != null && carries.page == screen?.entry?.id
    private val leaving get() = screen?.leaving == true

    /** Over one of Home's picks, whose words go along, and on the way at the moment. To be asked while composing. */
    val withWords: Boolean get() = carried?.banner == true && screen?.moving == true

    /** 0 where the picture came from, 1 at its place here. */
    val progress: Float get() = if (on) going.value else 1f

    /** How much of the card's own picture still shows over this page's. */
    val cover: Float get() = if (on) covering.value else 0f

    /** How much of the page's line [n] is there, counted from the top: they follow the picture one after another, and go together. */
    fun line(n: Int): Float = if (on) lines[n.coerceAtMost(LINES - 1)].value else 1f

    /** How much is there of the words that are only here. */
    val own: Float get() = if (on) words.value else 1f

    /** How far something that a pick says in fewer words has turned into what it says here. */
    val turned: Float get() = if (on) turning.value else 1f

    /** How much is there of what has to wait here until a pick's words have gone by. */
    val last: Float get() = if (on) lasting.value else 1f

    /** Lines only rise on their way in. */
    internal val comes: Boolean get() = on && !leaving

    /** The picture itself, which only fades when its card isn't there any more, or over the banner, for what it covers there. */
    val alpha: Float
        get() = when {
            !on -> 1f
            leaving && to() == null -> own
            carried!!.banner -> over.value
            else -> 1f
        }

    val zoom: Float
        get() {
            if (!on) return 1f
            // The banner has gone on settling since.
            val there = carries.spot(carried!!)?.takeIf { carried.banner && leaving }?.zoom?.invoke() ?: carried.zoom
            return lerp(there, 1f, going.value)
        }
    val corner: Float get() = if (on && to() != null) lerp(carried!!.corner, rounded, going.value) else rounded

    /** How much of its height it leaves off from below for the rows that start on the banner: all they need for as long as they can be seen. */
    internal val foot: Float get() = if (on) carried!!.foot * (2 * (1f - going.value)).coerceAtMost(1f) else 0f

    /** Where the card is now; on the way here, at least where it was. */
    internal fun to(): Rect? = carried?.let { c -> carries.spot(c)?.rect() ?: c.start.takeIf { !leaving } }

    internal fun comesAlong(what: String): Boolean = from(what) != null

    /** Where the pick has [what] it says, if it goes along: it does when it's set the same way here. */
    internal fun from(what: String): Said? {
        if (!on || !carried!!.banner) return null
        val there = (if (leaving) carries.spot(carried)?.says?.get(what)?.said() else carried.said[what]) ?: return null
        // These two always do, so they can say so before they have a place.
        if (what == Says.PLAY || what == Says.FACTS) return there
        val here = carried.says[what]?.said() ?: return null
        return there.takeIf { it.isSetLike(here, what) }
    }
}

/** On its way to a pick's page its picture is over Home's own after this long; and it's this long until the end when it uncovers that again. */
internal const val OVER_BANNER_MS = MqMotion.gap
private const val UNCOVERS_MS = MqMotion.fast

/** Follows the picture that came along when this page was opened, there and back. [corner] is how round it is here. */
@Composable
fun rememberFlight(corner: Dp = 0.dp): Flight {
    val rounded = with(LocalDensity.current) { corner.toPx() }
    val carries = LocalNav.current.carries
    val screen = LocalScreen.current
    val carried = remember(screen) { screen?.takeIf { !carries.still }?.let { carries.of(it.entry.id) } }
    if (screen == null || carried == null) {
        val one = remember { mutableFloatStateOf(1f) }
        return remember { Flight(carries, null, null, one, one, one, emptyList(), one, one, one, rounded) }
    }
    val t = screen.transition
    val pick = carried.banner
    val going = t.animateFloat({ carries.travels() }, label = "artwork") { if (it == EnterExitState.Visible) 1f else 0f }
    // One changes into the other while they're small: soon on the way here, late on the way back.
    val cover = t.animateFloat(
        { if (targetState == EnterExitState.Visible) MqMotion.fading() else MqMotion.fading(MqMotion.base, delay = MqMotion.screen * 2 / 5) },
        label = "card’s picture",
    ) { if (it == EnterExitState.Visible) 0f else 1f }
    val words = t.animateFloat(
        { if (targetState == EnterExitState.Visible) MqMotion.arriving(delay = MqMotion.press) else MqMotion.fading(MqMotion.press) },
        label = "words",
    ) { if (it == EnterExitState.Visible) 1f else 0f }
    val lines = List(LINES) { n ->
        t.animateFloat(
            // The first waits until a poster's own title has nearly gone. A pick has nothing in the way.
            { if (targetState == EnterExitState.Visible) MqMotion.arriving(delay = (if (pick) MqMotion.press else MqMotion.fast) + n * LINE_GAP_MS) else MqMotion.fading(MqMotion.press) },
            label = "line $n",
        ) { if (it == EnterExitState.Visible) 1f else 0f }
    }
    val over = t.animateFloat(
        { if (targetState == EnterExitState.Visible) MqMotion.fading(OVER_BANNER_MS) else MqMotion.fading(UNCOVERS_MS, delay = MqMotion.screen - UNCOVERS_MS) },
        label = "over the banner",
    ) { if (it == EnterExitState.Visible) 1f else 0f }
    val turning = t.animateFloat({ MqMotion.fading(MqMotion.base) }, label = "longer words") { if (it == EnterExitState.Visible) 1f else 0f }
    val lasting = t.animateFloat(
        { if (targetState == EnterExitState.Visible) MqMotion.fading(delay = MqMotion.slow) else MqMotion.fading(MqMotion.press) },
        label = "last words",
    ) { if (it == EnterExitState.Visible) 1f else 0f }
    val moving = screen.moving
    SideEffect {
        val here = screen.entry.id
        carried.progress = { going.value }
        carried.covers = { over.value }
        carries.inAir = if (moving && (carries.page == here || carries.whole == here)) carried else carries.inAir.takeIf { it !== carried }
    }
    DisposableEffect(carried) {
        onDispose {
            carried.says.clear()
            if (carries.inAir === carried) carries.inAir = null
        }
    }
    return remember(screen, carried, rounded) { Flight(carries, screen, carried, going, cover, words, lines, over, turning, lasting, rounded) }
}

/** The lines that follow a picture: a head's five or so, and then all that's under it ([REST]). */
private const val LINES = 7
internal const val REST = LINES - 1
private const val LINE_GAP_MS = 25

/** One of the page's lines, [n] from the top: it rises into place after the picture and the lines over it. */
fun Modifier.follows(f: Flight, n: Int): Modifier = if (f.carried == null) this else graphicsLayer {
    val there = f.line(n)
    alpha = there
    translationY = if (f.comes) (1f - there) * 12.dp.toPx() else 0f
}

/**
 * How far beside the straight way a picture is at [p] of it: what's carried goes on a slight arc, up first and
 * then across, and back down the same way. [x] and [y] are how far it goes, [most] the furthest it strays (src/transition.ts).
 */
internal fun bend(x: Float, y: Float, p: Float, most: Float): Offset {
    val far = hypot(x, y)
    if (far < 1f) return Offset.Zero
    // Square to the way, on its upper side; the closer to straight up or down, the less there is of it.
    val k = 4 * p * (1 - p) * minOf(far * BEND, most) / far * (if (x < 0) -1 else 1) * minOf(1f, abs(x / far) * 2)
    return Offset(k * y, -k * x)
}

private const val BEND = 0.09f
internal val BEND_MOST = 44.dp

/** Lays the title page's picture out between its card and its place here. Its parent gives it that place's size. */
fun Modifier.flies(f: Flight): Modifier = if (f.carried == null) this else layout { measurable, constraints ->
    val w = constraints.maxWidth
    val h = constraints.maxHeight
    val p = f.progress
    val from = if (p < 1f) f.to() else null
    if (from == null) {
        val all = measurable.measure(Constraints.fixed(w, h))
        layout(w, h) { all.place(0, 0) }
    } else {
        val now = measurable.measure(Constraints.fixed(lerp(from.width, w.toFloat(), p).roundToInt(), lerp(from.height, h.toFloat(), p).roundToInt()))
        layout(w, h) {
            val here = coordinates?.positionInRoot() ?: Offset.Zero
            val aside = bend(here.x + w / 2f - from.center.x, here.y + h / 2f - from.center.y, p, BEND_MOST.toPx())
            now.place((lerp(from.left - here.x, 0f, p) + aside.x).roundToInt(), (lerp(from.top - here.y, 0f, p) + aside.y).roundToInt())
        }
    }
}.graphicsLayer {
    clip = true
    shape = RoundedCornerShape(f.corner)
    alpha = f.alpha
    if (f.foot > 0f) compositingStrategy = CompositingStrategy.Offscreen
}.drawWithContent {
    drawContent()
    val end = size.height * (1f - f.foot)
    if (end < size.height) drawRect(Brush.verticalGradient(listOf(Color.Black, Color.Transparent), end - minOf(FOOT_FADES.toPx(), size.height - end), end), blendMode = BlendMode.DstIn)
}

/** Over how much it ends there. */
private val FOOT_FADES = 96.dp

/** The card's own picture in the middle of the frame it grows out of, as high as that: blown up to fill it, it would only be a blur. */
fun Modifier.stands(f: Flight): Modifier = layout { measurable, constraints ->
    val h = constraints.maxHeight
    val w = f.carried?.start?.let { (h * it.width / it.height).roundToInt() } ?: constraints.maxWidth
    val it = measurable.measure(Constraints.fixed(w, h))
    layout(constraints.maxWidth, h) { it.place((constraints.maxWidth - w) / 2, 0) }
}
