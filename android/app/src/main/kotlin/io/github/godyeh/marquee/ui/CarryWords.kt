package io.github.godyeh.marquee.ui

import androidx.compose.runtime.Stable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import kotlin.math.abs
import kotlin.math.roundToInt

/*
 * What one of Home's picks and its page both say (docs/STANDARDS.md §2.6): the name, each fact, what it's about, Play.
 * Those stay, and go from their place on one to their place on the other. It's the page's own that go; Home's are
 * away meanwhile. One that's set differently there (a fact on another line, a text with other lines) comes and
 * goes instead: on its way it would run through the rest, or through itself.
 */

/** What's said. A fact is [FACT] and which one it is. */
object Says {
    const val NAME = "name"
    const val FACTS = "facts"
    const val FACT = "fact "
    const val ABOUT = "about"
    const val PLAY = "play"
}

/** Something that's said, as it is on one screen: where, how large, and where in what holds it (a fact in its line). */
internal class Said(val at: Offset, val size: IntSize, val inside: Offset) {
    fun isSetLike(other: Said, what: String): Boolean = when {
        what == Says.NAME -> near(size.width, other.size.width) && near(size.height, other.size.height)
        what == Says.ABOUT -> near(size.width, other.size.width)
        what.startsWith(Says.FACT) -> near(inside.y.roundToInt(), other.inside.y.roundToInt())
        else -> true
    }

    private fun near(a: Int, b: Int) = abs(a - b) <= 2
}

internal fun LayoutCoordinates.said(): Said? = if (isAttached) Said(positionInRoot(), size, positionInParent()) else null

/** Who's saying it: one of Home's picks, whose picture is at [spot], or the page it opened, with its [flight]. */
@Stable
class Telling private constructor(internal val carries: Carries?, internal val spot: () -> ArtSpot?, internal val flight: Flight?) {
    constructor(carries: Carries, spot: () -> ArtSpot?) : this(carries, spot, null)
    constructor(flight: Flight) : this(null, { null }, flight)

    /** Whether [what] the pick says is on its way to its page, or back from there. */
    internal fun isAway(what: String): Boolean {
        val spot = spot() ?: return false
        val c = carries?.inAir ?: return false
        if (!c.banner || c.place != spot.place || c.progress() <= LANDED) return false
        val there = spot.says[what]?.said() ?: return false
        return c.says[what]?.said()?.let { there.isSetLike(it, what) } == true
    }
}

/** [what] a pick and its page both say. On the page it's line [n], when it doesn't come along. */
fun Modifier.tells(t: Telling, what: String, n: Int = 0): Modifier {
    val f = t.flight
    return when {
        f == null -> onPlaced { t.spot()?.says?.put(what, it) }.graphicsLayer {
            // The facts come and go one by one; their line only says where they are.
            alpha = if (what != Says.FACTS && t.isAway(what)) 0f else 1f
        }
        f.carried?.banner != true -> follows(f, n)
        else -> onPlaced { f.carried.says[what] = it }.graphicsLayer {
            val from = f.from(what)
            if (from != null) {
                // It's asked for this once before it has a place.
                val here = f.carried.says[what]?.said()?.at ?: from.at
                val left = 1f - f.progress
                translationX = (from.at.x - here.x) * left
                translationY = (from.at.y - here.y) * left
            } else {
                val there = f.line(n)
                alpha = there
                translationY = if (f.comes) (1f - there) * 12.dp.toPx() else 0f
            }
        }
    }
}

/** One of the facts in a line that [tells]: it goes along within that. One that isn't there comes once the rest has made room. */
fun Modifier.tellsFact(t: Telling, which: String): Modifier {
    val f = t.flight ?: return tells(t, Says.FACT + which)
    val c = f.carried?.takeIf { it.banner } ?: return this
    val what = Says.FACT + which
    return onPlaced { c.says[what] = it }.graphicsLayer {
        val from = f.from(what)
        val here = c.says[what]?.said()
        if (from != null && here != null) translationX = (from.inside.x - here.inside.x) * (1f - f.progress)
        else if (f.from(Says.FACTS) != null) alpha = f.last
    }
}

/** Play is one button all the way, as wide and as high as it has to be. */
fun Modifier.tellsPlay(f: Flight, n: Int): Modifier {
    val c = f.carried?.takeIf { it.banner } ?: return follows(f, n)
    return onPlaced { c.says[Says.PLAY] = it }.layout { measurable, constraints ->
        val p = f.progress
        val from = if (p < 1f) f.from(Says.PLAY) else null
        if (from == null) {
            val it = measurable.measure(constraints)
            layout(it.width, it.height) { it.place(0, 0) }
        } else {
            val h = measurable.maxIntrinsicHeight(constraints.maxWidth).coerceIn(constraints.minHeight, constraints.maxHeight)
            val w = if (constraints.hasFixedWidth) constraints.maxWidth else measurable.maxIntrinsicWidth(h).coerceIn(constraints.minWidth, constraints.maxWidth)
            val it = measurable.measure(Constraints.fixed(lerp(from.size.width, w, p), lerp(from.size.height, h, p)))
            layout(w, h) {
                val here = coordinates?.positionInRoot() ?: Offset.Zero
                it.place(lerp(from.at.x - here.x, 0f, p).roundToInt(), lerp(from.at.y - here.y, 0f, p).roundToInt())
            }
        }
    }.graphicsLayer {
        if (f.from(Says.PLAY) != null) return@graphicsLayer
        val there = f.line(n)
        alpha = there
        translationY = if (f.comes) (1f - there) * 12.dp.toPx() else 0f
    }
}
