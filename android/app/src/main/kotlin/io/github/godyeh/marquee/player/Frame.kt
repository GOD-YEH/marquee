package io.github.godyeh.marquee.player

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.max
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.times

/** What a notch, or the system's bars in a split screen, take from each side of the window. */
data class Edges(val left: Dp = 0.dp, val top: Dp = 0.dp, val right: Dp = 0.dp, val bottom: Dp = 0.dp)

/**
 * Where the player's controls go in a window of this size (§8): the web player's rules for a finger
 * (src/overlay/overlay.css, "Other sizes"), with Android's 48 dp to touch wherever there's room.
 * [text] is how much larger than usual the phone's text size makes the words.
 */
data class Frame(val width: Dp, val height: Dp, val edges: Edges = Edges(), val text: Float = 1f) {
    private val room = max(width - 32.dp - edges.left - edges.right, 160.dp)

    /** A phone on its side: the controls keep low, and the sheet stands beside the picture. */
    val short = height <= 480.dp

    /** Too narrow for the buttons in one row: the play keys get a row of their own, with the others under them. */
    val twoRows = room < if (short) 570.dp else 618.dp

    /** How large a button looks. */
    val button = if (short) 40.dp else 44.dp

    val dockWidth = when {
        twoRows -> min(room, 560.dp)
        short -> min(room, 680.dp)
        else -> min(room, (width * 0.6f).coerceIn(650.dp, 720.dp))
    }

    /** The space from the dock's side to the times beside the timeline. */
    val side = if (twoRows) 16.dp else 20.dp

    /** How wide a button is to a finger. */
    val cell = if (twoRows) 48.dp else ((dockWidth - 2 * side - 50.dp) / 12).coerceIn(40.dp, 48.dp)

    val playRow = button + if (twoRows) 16.dp else 14.dp
    val toolRow = if (twoRows) button + 4.dp else 0.dp

    /** 8 above the buttons, 2 between them and the timeline's 20, and the rest under it. */
    val dockHeight = 8.dp + playRow + toolRow + 22.dp + under
    val dockBottom = max(if (short) 14.dp else (height * 0.08f).coerceIn(44.dp, 96.dp), edges.bottom)

    /** The space under the timeline. */
    private val under get() = if (twoRows) 12.dp else 14.dp

    /** The timeline takes a finger this far above and below its own 20. */
    val timelineTouch = 44.dp
    val timelineBottom = under - (timelineTouch - 20.dp) / 2

    /** How far up from the window's bottom the controls reach. */
    val dockTop = dockBottom + dockHeight

    val sheetWidth = min(344.dp * minOf(text, 1.4f), dockWidth)

    /** Skip and Up Next: one place, whether or not the controls show. */
    val promptEnd = edges.right + if (twoRows) 16.dp else 28.dp
    val promptBottom = dockTop + 16.dp
}
