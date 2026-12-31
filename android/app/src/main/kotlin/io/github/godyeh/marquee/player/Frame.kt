package io.github.godyeh.marquee.player

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.coerceAtMost
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.max
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.times
import io.github.godyeh.marquee.ui.theme.MqSize

/** What a notch, or the system's bars in a split screen, take from each side of the window. */
data class Edges(val left: Dp = 0.dp, val top: Dp = 0.dp, val right: Dp = 0.dp, val bottom: Dp = 0.dp)

/**
 * Where the player's controls go in a window of this size (§8), by the web player's rules for a finger
 * (src/overlay/overlay.css): a line at the top, a bar at the bottom, and between them what comes and goes.
 * [text] is how much larger than usual the phone's text size makes the words. On a [tv] the [edges] are all it keeps to.
 */
data class Frame(val width: Dp, val height: Dp, val edges: Edges = Edges(), val text: Float = 1f, val tv: Boolean = false) {
    /** A phone on its side: the sheet stands beside the picture. */
    val short = height <= 480.dp

    /** Held upright the picture leaves room under it, so the sheet goes there, in the bar's place. */
    val upright = !short && (width < 600.dp || height > width)

    /** A phone, either way up: less room around everything. */
    val phone = short || width < 600.dp

    /** From the controls to the window's edges. Upright, a phone has the bar where its pages have the tab bar. */
    val edge = if (tv) 0.dp else if (short) 12.dp else if (phone) 8.dp else (min(width, height) * 0.032f).coerceIn(20.dp, 40.dp)

    /** The top line: Close where the pages have Back, the title, and what's about the screen. */
    private val headSide = if (phone && upright) 16.dp else edge
    val headStart = headSide + edges.left
    val headEnd = headSide + edges.right
    val headTop = (if (phone && upright) 6.dp else edge) + edges.top
    val below = headTop + MqSize.ctlH

    /** There's room in the top line for a note, between the title and the buttons. Under this the title has it all. */
    val roomy = !phone && width >= 1024.dp

    val barWidth = (width - 2 * (edge + max(edges.left, edges.right))).coerceIn(164.dp, 640.dp)
    val barBottom = edge + edges.bottom

    /** How far up from the window's bottom the bar reaches. */
    val barTop = barBottom + BAR

    /** From the bar's end to its outer button. The ring of a TV's focus has to fit in, all the way round. */
    val barSide = if (tv) 10.dp else BAR_SIDE

    /** How large a button looks, how much larger Play is, and the space between two. */
    private val more = if (tv) 8.dp else MORE
    val button = ((barWidth - 2 * barSide - more) / 7).coerceIn(20.dp, if (tv) 40.dp else MqSize.ctlH)
    val play = button + more
    val gap = ((barWidth - 2 * barSide - more - 7 * button) / 6).coerceAtMost((width * 0.012f).coerceIn(0.dp, 12.dp)).coerceAtLeast(0.dp)

    /** In a sliver of a window the icons get smaller with their buttons. */
    val icons = (button / 38.dp).coerceAtMost(1f)

    /** Skip and Up Next: one place, right over the bar, whether or not it shows. */
    val promptEnd = edge + edges.right
    val promptBottom = barTop + if (phone) 8.dp else 16.dp

    /** The sheet stands on the bar and is as wide; held upright it has the bar's place, and on a phone's side it's beside the picture. */
    val sheetWidth = if (short) min(360.dp * min(text, 1.3f), width - 2 * edge - edges.left - edges.right) else barWidth
    val sheetBottom = if (short || upright) barBottom else barTop + 8.dp

    /** There's room in it for two columns side by side. */
    val sheetWide = sheetWidth >= 580.dp * text

    /**
     * The sheet is as tall as what's in it, up to this: upright what the [picture] leaves, over the bar what leaves the
     * top line and two lines of subtitles their room. Beside the picture it can have the whole height.
     */
    fun sheetMost(picture: Dp): Dp {
        val all = height - headTop - barBottom
        return when {
            short -> all
            upright -> min(620.dp, all - MqSize.ctlH - 16.dp - if (up(picture) > 0.dp) picture else height * 0.4f).coerceAtLeast(all * 0.5f)
            else -> min(560.dp, all - BAR - MqSize.ctlH - 16.dp - height * 0.14f)
        }
    }

    /** What the statistics have beside the sheet: nothing in a window under 1280, where they wait until it's closed. */
    val roomBeside = if (width >= 1280.dp && !short && !upright) min(480.dp, (width - sheetWidth) / 2 - headStart - 12.dp) else 0.dp

    /** How far up a [picture] this high goes for the sheet: to right under the top line. */
    fun up(picture: Dp): Dp = if (upright) ((height - picture) / 2 - below - 8.dp).coerceAtLeast(0.dp) else 0.dp

    /** With the sheet open there's no room for the bar on a phone, and none under it held upright. */
    val sheetHidesBar = phone || upright

    companion object {
        /** The bar: a row of buttons, Play the largest of them, and the timeline under it. */
        val BAR = 96.dp
        val BAR_PAD = 4.dp
        val BAR_ROW = 56.dp

        /** A round button at the end of the row follows the bar's corner: 28 less its own radius. */
        val BAR_SIDE = 6.dp
        val MORE = 12.dp

        /** A finger gets the timeline from right under the buttons to the bar's edge, [LINE_LOW] more under the line than over it. */
        val LINE = 42.dp
        val LINE_LOW = 6.dp

        /** The times line up with the icons over them. */
        val LINE_SIDE = 18.dp
    }
}

/** `min` of two numbers that aren't sizes. */
private fun min(a: Float, b: Float) = if (a < b) a else b
