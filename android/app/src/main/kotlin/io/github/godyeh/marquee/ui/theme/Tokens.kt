package io.github.godyeh.marquee.ui.theme

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.spring as springSpec
import androidx.compose.animation.core.tween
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

    /** Fills for things you press: fields and chips at rest, glass buttons and the chosen tab, and one step up while pressed. */
    val fill = Color.White.copy(alpha = 0.07f)
    val fill2 = Color.White.copy(alpha = 0.12f)
    val fill3 = Color.White.copy(alpha = 0.2f)

    /** What floats over the page: menus, sheets, toasts, notes. */
    val float = Color(0xF01E2028)
    val surfaceSolid = Color(0xFF1B1D24)
    val text = Color(0xFFF3F3F5)
    val text2 = Color(0xFFD6D8DE)
    val text3 = Color(0xFFC0C2C9)
    val muted = Color(0xFFA0A3AD)
    val dim = Color(0xFF80848F)
    val accent = Color(0xFFF6B84B)
    val accent2 = Color(0xFFFF8A3D)
    val accentSoft = accent.copy(alpha = 0.14f)
    val accentLine = accent.copy(alpha = 0.55f)
    val onAccent = Color(0xFF0B0C10)
    val danger = Color(0xFFFF8B8B)
    val warn = Color(0xFFFFB36B)
    val fav = Color(0xFFFF5A6E)
    val focus = accent

    /** Primary button fill (§2.1: near-white, not the accent). */
    val primaryFill = Color(0xFFF4F4F6)
    val primaryFillPressed = Color.White

    /** An error toast's edge, and an error box's fill and edge. */
    val errorLine = Color(0x73FF6363)
    val errorFill = Color(0x1AFF5050)
    val errorBoxLine = Color(0x4DFF5050)
    /** Dims the page behind a sheet. */
    val behindSheet = Color.Black.copy(alpha = 0.55f)
    /** Shade over artwork so text on top stays readable. */
    val scrim = bg.copy(alpha = 0.6f)

    /** The player's glass panels: nothing can blur behind them there, because video isn't drawn by the app (overlay.css --tint without blur, --hair). */
    val glassTint = Color(0xDB1C1C20)

    /** The tab bar's glass and the header's, over the blurred page, and where Android can't blur (before 12L). */
    val barTint = Color(0xB81C1C20)
    val barTintSolid = Color(0xF51C1C20)
    val headerTint = bg.copy(alpha = 0.78f)
    val headerTintSolid = bg.copy(alpha = 0.96f)
    val hair = Color.White.copy(alpha = 0.16f)
    /** The light sheen from the top of a glass panel (overlay.css .g). */
    val glassSheen = Brush.verticalGradient(
        0f to Color.White.copy(alpha = 0.1f),
        0.55f to Color.White.copy(alpha = 0.025f),
        1f to Color.Transparent,
    )
}

/** Type scale: every size of text in the app comes from here. */
object MqType {
    val xs2 = 12.sp
    val xs = 13.sp
    val sm = 14.sp
    val md = 15.sp
    val lg = 17.sp
    val xl = 20.sp
    val xl2 = 24.sp
    /** A phone's page titles (desktop's `fs-3xl` is too wide there). */
    val phoneTitle = 28.sp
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

    /** A page's side padding: 20 on a phone, else clamp(24, 4vw, 64). */
    fun pad(screenWidth: Dp): Dp = if (screenWidth < MqSize.compactMax) sp5 else (screenWidth * 0.04f).coerceIn(24.dp, 64.dp)
}

object MqSize {
    val ctlH = 44.dp
    val ctlHSm = 36.dp
    val header = 64.dp
    val phoneHeader = 56.dp

    /** The name and the line under a card's picture, at the usual text size (see [textScale]). */
    val cardMeta = 48.dp

    /** Android raises every touch target to 48 dp (§2.4). */
    val touch = 48.dp

    /** Phone (compact) layout under this width, desktop layout above it (§5). */
    val compactMax = 720.dp

    /** `poster-w`: clamp(100, 27vw, 150) on a phone, else clamp(140, 11.5vw, 200). */
    fun posterW(screenWidth: Dp): Dp =
        if (screenWidth < compactMax) (screenWidth * 0.27f).coerceIn(100.dp, 150.dp) else (screenWidth * 0.115f).coerceIn(140.dp, 200.dp)

    /** `land-w`: clamp(220, 72vw, 300) on a phone, else clamp(240, 19vw, 340). */
    fun landW(screenWidth: Dp): Dp =
        if (screenWidth < compactMax) (screenWidth * 0.72f).coerceIn(220.dp, 300.dp) else (screenWidth * 0.19f).coerceIn(240.dp, 340.dp)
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

/**
 * How everything moves (§2.6): the same lengths and curves as src/motion.css. Arriving is quick off
 * the mark and then settles ([easeOut]); leaving is shorter than arriving ([easeIn]); going from
 * place to place uses [easeMove], or [spring] for things you press or choose.
 */
object MqMotion {
    /** A press giving way. */
    const val press = 100

    /** Colour changes, and small things leaving. */
    const val fast = 160

    /** Menus, sheets, notes; the player's controls. */
    const val base = 240

    /** Screens, artwork, one thing turning into another. */
    const val slow = 380

    /** How long the next screen lets the last one go first (it's gone after [press]): words over words are a blur. */
    const val gap = 60

    val easeOut = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)
    val easeIn = CubicBezierEasing(0.5f, 0f, 0.9f, 0.4f)
    val easeMove = CubicBezierEasing(0.3f, 0f, 0.1f, 1f)

    /** Response 0.34 s, 3 % past the mark and back. */
    fun <T> spring(visibilityThreshold: T? = null): FiniteAnimationSpec<T> = springSpec(dampingRatio = 0.745f, stiffness = 341f, visibilityThreshold)

    fun <T> arriving(ms: Int = slow, delay: Int = 0): FiniteAnimationSpec<T> = tween(ms, delay, easeOut)
    fun <T> leaving(ms: Int = fast): FiniteAnimationSpec<T> = tween(ms, 0, easeIn)
    fun <T> moving(ms: Int = slow): FiniteAnimationSpec<T> = tween(ms, 0, easeMove)

    /** Colours and fades that aren't something arriving or leaving. */
    fun <T> fading(ms: Int = fast, delay: Int = 0): FiniteAnimationSpec<T> = tween(ms, delay, LinearEasing)

    const val pressScale = 0.97f
    const val shimmer = 1600

    /** Player controls hide after this long without input while playing (§8). */
    const val controlsHideMs = 2800L
}
