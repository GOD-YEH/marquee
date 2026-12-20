package io.github.godyeh.marquee.ui.theme

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.godyeh.marquee.core.nestedRadius

/*
 * Marquee design tokens (docs/STANDARDS.md §2). Same names and values as src/styles.css and
 * src/overlay/overlay.css; 1 CSS px = 1 dp, font sizes in sp. Components read these and nothing else.
 */

object MqColor {
    val bg = Color(0xFF0B0C10)
    val bg2 = Color(0xFF13151B)
    val panel = Color.White.copy(alpha = 0.055f)
    val panel2 = Color.White.copy(alpha = 0.09f)
    val line = Color.White.copy(alpha = 0.09f)
    val surfaceSolid = Color(0xFF1B1D24)
    val text = Color(0xFFF3F3F5)
    val text2 = Color(0xFFD6D8DE)
    val text3 = Color(0xFFC0C2C9)
    val muted = Color(0xFFA0A3AD)
    val dim = Color(0xFF80848F)
    val accent = Color(0xFFF6B84B)
    val accent2 = Color(0xFFFF8A3D)
    val onAccent = Color(0xFF0B0C10)
    val danger = Color(0xFFFF8B8B)
    val warn = Color(0xFFFFB36B)
    val fav = Color(0xFFFF5A6E)
    val focus = accent

    /** Primary button fill (§2.1: near-white, not the accent). */
    val primaryFill = Color(0xFFF4F4F6)
    val primaryFillPressed = Color.White

    // The next values are used by desktop's styles.css but aren't in the §2.1 table yet.
    // They're named here so components stay token-only; see the pull request notes.
    /** .btn.glass and its hover. */
    val glass = Color.White.copy(alpha = 0.13f)
    val glassPressed = Color.White.copy(alpha = 0.2f)
    /** .chip resting fill and .nav-tabs button.active. */
    val chip = Color.White.copy(alpha = 0.05f)
    val chipPressed = Color.White.copy(alpha = 0.1f)
    val tabActive = Color.White.copy(alpha = 0.12f)
    /** .toast background. */
    val toast = Color(0xEB1E2028)
    val toastErrorLine = Color(0x73FF6363)
    /** Shade over artwork so text on top stays readable. */
    val scrim = bg.copy(alpha = 0.6f)

    /** The player's glass panels where nothing blurs behind them (overlay.css --tint without blur, --hair). */
    val glassTint = Color(0xDB1C1C20)
    /** The same glass for the tab bar, fuller: over a page, text behind it would read through, and
     *  Android can't blur what's behind (the web's bar blurs instead). */
    val barTint = Color(0xF51C1C20)
    val hair = Color.White.copy(alpha = 0.16f)
    /** The light sheen from the top of a glass panel (overlay.css .g). */
    val glassSheen = Brush.verticalGradient(
        0f to Color.White.copy(alpha = 0.1f),
        0.55f to Color.White.copy(alpha = 0.025f),
        1f to Color.Transparent,
    )
}

object MqType {
    val xs2 = 12.sp
    val xs = 13.sp
    val sm = 14.sp
    val md = 15.sp
    val lg = 17.sp
    val xl = 20.sp
    val xl2 = 24.sp
    val xl3 = 34.sp
    val xl4 = 44.sp

    /** Player overlay scale (§2.2): smaller because it sits over video. */
    object Overlay {
        val cap = 11.5.sp
        val xs = 12.5.sp
        val sm = 13.sp
        val md = 14.sp
        val lg = 16.sp
    }
}

object MqSpace {
    val sp1 = 4.dp
    val sp2 = 8.dp
    val sp3 = 12.dp
    val sp4 = 16.dp
    val sp5 = 20.dp
    val sp6 = 24.dp
    val sp8 = 32.dp
    val sp10 = 40.dp
    val sp12 = 48.dp
    val sp16 = 64.dp

    /** `pad` = clamp(24, 4vw, 64). */
    fun pad(screenWidth: Dp): Dp = (screenWidth * 0.04f).coerceIn(24.dp, 64.dp)
}

object MqSize {
    val ctlH = 44.dp
    val ctlHSm = 36.dp
    val header = 64.dp

    /** Android raises every touch target to 48 dp (§2.4). */
    val touch = 48.dp

    /** `poster-w` = clamp(140, 11.5vw, 200). */
    fun posterW(screenWidth: Dp): Dp = (screenWidth * 0.115f).coerceIn(140.dp, 200.dp)

    /** `land-w` = clamp(240, 19vw, 340). */
    fun landW(screenWidth: Dp): Dp = (screenWidth * 0.19f).coerceIn(240.dp, 340.dp)

    /** Phone (compact) layout under this width, desktop layout above it (§5). */
    val compactMax = 720.dp
}

object MqRadius {
    val xs = 6.dp
    val sm = 10.dp
    val md = 16.dp
    val lg = 20.dp
    val panel = 24.dp
}

object MqShape {
    val full = RoundedCornerShape(percent = 50)
    val xs = RoundedCornerShape(MqRadius.xs)
    val sm = RoundedCornerShape(MqRadius.sm)
    val md = RoundedCornerShape(MqRadius.md)
    val lg = RoundedCornerShape(MqRadius.lg)
    /** Bottom sheets: the overlay corner (24) on the top edge only. */
    val panelTop = RoundedCornerShape(topStart = MqRadius.panel, topEnd = MqRadius.panel)
    val panel = RoundedCornerShape(MqRadius.panel)

    /**
     * Trickplay thumbnail inside the player's scrub preview. Its top corners sit in the preview's
     * `r-sm` corners with `sp-2` between them, so they follow the nesting rule (§3):
     * R 10, no stroke, padding 8, so d 8 and r 5. The bottom corners aren't nested and stay `r-xs`.
     */
    val scrubThumb: RoundedCornerShape by lazy {
        val top = nestedRadius(MqRadius.sm.value, MqSpace.sp2.value, MqRadius.sm.value).dp
        RoundedCornerShape(topStart = top, topEnd = top, bottomEnd = MqRadius.xs, bottomStart = MqRadius.xs)
    }
}

object MqMotion {
    val ease = CubicBezierEasing(0.2f, 0.7f, 0.2f, 1f)
    const val press = 150
    const val hover = 200
    const val fade = 320
    const val pressScale = 0.97f
    const val shimmer = 1600

    /** Player controls hide after this long without input while playing (§8). */
    const val controlsHideMs = 2800L
}
