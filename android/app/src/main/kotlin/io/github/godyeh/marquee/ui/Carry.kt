package io.github.godyeh.marquee.ui

import androidx.compose.animation.EnterExitState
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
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
import kotlin.math.roundToInt

/*
 * Artwork that goes along (docs/STANDARDS.md §2.6): opening a title, the picture that was tapped grows
 * into the title page's; going back, it shrinks into its card again, under the finger when that's a
 * back gesture. The page's own picture does the travelling, so nothing is laid out twice. A person's
 * photo does the same.
 */

/** The screen being drawn: its entry on the back stack, and how it comes and goes. */
@Stable
class Screen(val entry: NavBackStackEntry, val transition: Transition<EnterExitState>)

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

    /** How much the banner's picture is enlarged at the moment. */
    internal var zoom: () -> Float = { 1f }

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
    internal val zoom = from.zoom()

    /** Whether the title page's picture can be seen, so it can go back the way it came. The page says so. */
    internal var inView: () -> Boolean = { true }

    /** 0 at the card, 1 at its place on the title page. */
    internal var progress: () -> Float = { 1f }
}

/** Every picture that can go along, and the ones that have. One for the whole app ([Navigator.carries]). */
@Stable
class Carries {
    private val spots = HashMap<String, ArtSpot>()
    private val opened = LinkedHashMap<String, Carried>()

    /** The title page whose picture moves in the change of screens that's going on, if any. */
    internal var page: String? = null
        private set

    /** The picture on its way: its card is empty meanwhile. */
    internal var inAir by mutableStateOf<Carried?>(null)

    internal fun add(s: ArtSpot) { spots[s.place] = s }
    internal fun remove(s: ArtSpot) { spots.remove(s.place, s) }
    internal fun spot(c: Carried): ArtSpot? = spots[c.place]

    fun of(page: String): Carried? = opened[page]

    /** [page] was opened from [spot] on [screen]; null when too little of the picture could be seen. */
    internal fun opened(page: String, screen: String?, spot: ArtSpot?, start: Rect?) {
        if (spot == null || screen == null || start == null) return
        opened[page] = Carried(spot, screen, start)
        // Pages closed long ago needn't be remembered.
        while (opened.size > MAX_OPENED) opened.remove(opened.keys.first())
    }

    /** Whether going [from] one screen [to] another takes a picture along. */
    internal fun goesAlong(from: NavBackStackEntry, to: NavBackStackEntry, back: Boolean): Boolean {
        val page = if (back) from else to
        val other = if (back) to else from
        val c = opened[page.id]?.takeIf { it.screen == other.id && (!back || it.inView()) }
        this.page = if (c != null) page.id else null
        return c != null
    }

    private companion object {
        const val MAX_OPENED = 40
    }
}

/** A place artwork can leave from and come back to. */
@Composable
fun rememberArtSpot(id: String, art: Art?, corner: Dp = MqRadius.art, banner: Boolean = false, zoom: () -> Float = { 1f }): ArtSpot {
    val carries = LocalNav.current.carries
    val place = LocalPlace.current
    val spot = remember(place, id) { ArtSpot("$place/$id") }
    spot.art = art
    spot.corner = with(LocalDensity.current) { corner.toPx() }
    spot.banner = banner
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
        // From the moment it's back in place both are the same, so the card can show underneath.
        alpha = if (c != null && c.place == spot.place && c.progress() > 0.02f) 0f else 1f
        val s = scale()
        scaleX = s
        scaleY = s
    }

/** The title page's side of it: how far its picture and its words have come. */
@Stable
class Flight internal constructor(
    private val carries: Carries,
    private val page: String?,
    val carried: Carried?,
    private val going: State<Float>,
    private val covering: State<Float>,
    private val words: State<Float>,
    /** The picture's own corners at its place here. */
    private val rounded: Float,
    private val leaving: () -> Boolean,
) {
    private val on get() = carried != null && carries.page == page

    /** 0 where the picture came from, 1 at its place here. */
    val progress: Float get() = if (on) going.value else 1f

    /** How much of the card's own picture still shows over this page's. */
    val cover: Float get() = if (on) covering.value else 0f

    /** The page's words and lists. */
    val body: Float get() = if (on) words.value else 1f

    /** The picture itself, which only fades when its card isn't there any more, or into the banner it came from. */
    val alpha: Float
        get() = when {
            !on || !leaving() -> 1f
            to() == null -> words.value
            carried!!.banner -> (going.value / 0.3f).coerceAtMost(1f)
            else -> 1f
        }

    val zoom: Float get() = if (on) lerp(carried!!.zoom, 1f, going.value) else 1f
    val corner: Float get() = if (on && to() != null) lerp(carried!!.corner, rounded, going.value) else rounded

    /** Where the card is now; on the way here, at least where it was. */
    internal fun to(): Rect? = carried?.let { c -> carries.spot(c)?.rect() ?: c.start.takeIf { !leaving() } }
}

/** Follows the picture that came along when this page was opened, there and back. [corner] is how round it is here. */
@Composable
fun rememberFlight(corner: Dp = 0.dp): Flight {
    val rounded = with(LocalDensity.current) { corner.toPx() }
    val carries = LocalNav.current.carries
    val screen = LocalScreen.current
    val carried = remember(screen) { screen?.let { carries.of(it.entry.id) } }
    if (screen == null) {
        val one = remember { mutableFloatStateOf(1f) }
        return remember { Flight(carries, null, null, one, one, one, rounded) { false } }
    }
    val t = screen.transition
    val going = t.animateFloat({ MqMotion.moving() }, label = "artwork") { if (it == EnterExitState.Visible) 1f else 0f }
    val cover = t.animateFloat({ MqMotion.fading(MqMotion.base) }, label = "card’s picture") { if (it == EnterExitState.Visible) 0f else 1f }
    val words = t.animateFloat(
        { if (targetState == EnterExitState.Visible) MqMotion.arriving(delay = 100) else MqMotion.fading(MqMotion.press) },
        label = "words",
    ) { if (it == EnterExitState.Visible) 1f else 0f }
    if (carried != null) {
        val moving = t.targetState != EnterExitState.Visible || t.currentState != EnterExitState.Visible
        SideEffect {
            carried.progress = { going.value }
            carries.inAir = if (moving && carries.page == screen.entry.id) carried else carries.inAir.takeIf { it !== carried }
        }
        DisposableEffect(carried) { onDispose { if (carries.inAir === carried) carries.inAir = null } }
    }
    return remember(screen, carried, rounded) { Flight(carries, screen.entry.id, carried, going, cover, words, rounded) { t.targetState == EnterExitState.PostExit } }
}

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
            now.place(lerp(from.left - here.x, 0f, p).roundToInt(), lerp(from.top - here.y, 0f, p).roundToInt())
        }
    }
}.graphicsLayer {
    val r = f.corner
    clip = true
    shape = RoundedCornerShape(r)
    alpha = f.alpha
}
