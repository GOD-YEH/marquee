package io.github.godyeh.marquee.ui.theme

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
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
import kotlin.math.PI
import kotlin.math.exp

/*
 * The values everything is made of (docs/STANDARDS.md §2). Same names and numbers as src/shared.css and
 * src/styles.css; 1 CSS px = 1 dp, font sizes in sp. Components read these and nothing else.
 */

object MqColor {
    /** The page. A title's page takes on a little of its artwork's colour (ui/Tone.kt). */
    val bg = Color(0xFF0B0C10)

    /** Groups of rows, notices, what's behind artwork on its way. */
    val panel = Color.White.copy(alpha = 0.055f)

    /** A row being pressed. */
    val panel2 = Color.White.copy(alpha = 0.09f)

    /** Between two rows of a group, never around one. */
    val line = Color.White.copy(alpha = 0.08f)

    /** Things you press: at rest, chosen, and while they're pressed. */
    val fill = Color.White.copy(alpha = 0.08f)
    val fill2 = Color.White.copy(alpha = 0.13f)
    val fill3 = Color.White.copy(alpha = 0.2f)

    /**
     * Glass (§2.4), for whatever stays on screen while the page moves under it: its own colour over the
     * blurred page, [glassThick] with words on it, and [glassSolid] where Android can't blur (before 12).
     */
    val glass = Color(0x9924252C)
    val glassThick = Color(0xD6212229)
    val glassSolid = Color(0xFF26272E)

    /** Over video, which the app doesn't draw itself and so can't blur. */
    val glassOver = Color(0xE01E1F25)

    /** Glass's light from above, and its edge: a hair of light all round, a little more along the top. */
    val glassLight = Brush.verticalGradient(0f to Color.White.copy(alpha = 0.08f), 0.6f to Color.White.copy(alpha = 0.02f), 1f to Color.Transparent)
    val glassEdge = Color.White.copy(alpha = 0.15f)
    val glassTop = Color.White.copy(alpha = 0.07f)

    val text = Color(0xFFF3F3F5)

    /** Running text on dark: overviews, facts. */
    val text2 = Color(0xFFD2D4DA)

    /** What goes with something: a second line, a label. */
    val muted = Color(0xFFA0A3AD)

    /** The least of all; still 4.5:1 on the darkest panels. */
    val dim = Color(0xFF80848F)

    /** Amber says "on": chosen, how far along, the keyboard's focus. White is the one thing to do. */
    val accent = Color(0xFFF6B84B)
    val accent2 = Color(0xFFFF8A3D)
    val accentSoft = accent.copy(alpha = 0.15f)
    val onAccent = Color(0xFF0B0C10)
    val danger = Color(0xFFFF8B8B)
    val warn = Color(0xFFFFB36B)
    val fav = Color(0xFFFF5A6E)
    val focus = accent

    /** The white of the one main button. */
    val primary = Color(0xFFF4F4F6)
    val primaryPressed = Color.White

    /** On artwork: the badge with the tick or how many are left, and how far along something is. */
    val badge = Color(0xD1121318)
    val track = Color.White.copy(alpha = 0.32f)

    /** A hair of light around a picture, so a dark one still ends somewhere. */
    val artEdge = Color.White.copy(alpha = 0.14f)

    /** Dims the page behind a sheet. */
    val behindSheet = Color.Black.copy(alpha = 0.5f)
}

/** Type scale: every size of text in the app comes from here. */
object MqType {
    /** On a TV no words are smaller than this: 23 px of 1080, what Apple asks of a TV's app too. */
    private val tvLeast = 13.5.sp

    /** Set before anything is drawn (`forTv`). */
    internal var tv = false
    val xs2 get() = if (tv) tvLeast else 12.sp
    val xs get() = if (tv) tvLeast else 13.sp
    val sm = 14.sp
    val md = 15.sp
    val lg = 17.sp
    val xl = 20.sp
    val xl2 = 24.sp

    /** A phone's page titles (desktop's `fs-3xl` is too wide there). */
    val phoneTitle = 28.sp
    val xl3 = 34.sp
    val xl4 = 44.sp

    /** A Quick Connect code on a TV, read from the couch while it's typed into a phone. */
    val tvCode = 72.sp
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
    fun pad(screenWidth: Dp, compact: Boolean = screenWidth < MqSize.compactMax): Dp = if (compact) sp5 else (screenWidth * 0.04f).coerceIn(24.dp, 64.dp)
}

object MqSize {
    /** Two control heights: 44, and 36 for what's inside something or beside smaller text. */
    val ctlH = 44.dp
    val ctlHSm = 36.dp

    /** A pill inside its capsule. */
    val inset = 4.dp
    val header = 64.dp
    val phoneHeader = 56.dp

    /** The name and the line under a card's picture, at the usual text size (see [textScale]). */
    val cardMeta = 48.dp

    /** Android raises every touch target to 48 dp (§2.4). */
    val touch = 48.dp

    /** Phone (compact) layout under this width, desktop layout above it (§5). */
    val compactMax = 720.dp

    /** Unless it's this wide and lower than that: then there's no room for a bar at the top and one at the bottom. */
    val lowMin = 560.dp
    val lowMax = 440.dp

    /** How many dp a TV's screen is wide, whatever its size and resolution. The system says 960. */
    const val tvWidth = 1130

    /** A TV may cut off its picture's edges, so nothing to read is nearer to them than this part of the screen. */
    const val tvEdge = 0.05f

    /** A TV's header: it already has the edge over it. */
    val tvHeader = 52.dp

    /** `poster-w`: clamp(100, 27vw, 150) on a phone, 10.7vw on a TV, else clamp(140, 11.5vw, 200). */
    fun posterW(screenWidth: Dp, compact: Boolean = screenWidth < compactMax, tv: Boolean = false): Dp =
        if (compact) (screenWidth * 0.27f).coerceIn(100.dp, 150.dp) else if (tv) screenWidth * 0.107f else (screenWidth * 0.115f).coerceIn(140.dp, 200.dp)

    /** `land-w`: clamp(220, 72vw, 300) on a phone, else clamp(240, 19vw, 340). */
    fun landW(screenWidth: Dp, compact: Boolean = screenWidth < compactMax): Dp =
        if (compact) (screenWidth * 0.72f).coerceIn(220.dp, 300.dp) else (screenWidth * 0.19f).coerceIn(240.dp, 340.dp)
}

/**
 * Corners (§3). What you press or type in is a capsule, or a circle. What holds something is a rounded
 * rectangle, and its corner is the inner one plus the gap between them: a 36 dp pill 4 dp inside something
 * is 18 + 4 = 22, and artwork 10 dp inside a row is 12 + 10 = 22.
 */
object MqRadius {
    /** Quality marks. */
    val xs = 6.dp

    /** Artwork. */
    val art = 12.dp

    /** Rows, groups, notes. */
    val box = 22.dp

    /** Sheets, the sign-in card, the player's bar. */
    val sheet = 28.dp
}

object MqShape {
    val full = RoundedCornerShape(percent = 50)
    val xs = RoundedCornerShape(MqRadius.xs)
    val art = RoundedCornerShape(MqRadius.art)
    val box = RoundedCornerShape(MqRadius.box)
    val sheet = RoundedCornerShape(MqRadius.sheet)
}

/**
 * How everything moves (§2.6): the same lengths and curves as src/motion.css. Arriving is quick off
 * the mark and then settles ([easeOut]); leaving is shorter than arriving ([easeIn]); going from
 * place to place uses [easeMove], or [spring] for things you press or choose.
 */
object MqMotion {
    /** A press giving way. */
    const val press = 70

    /** Colour changes, and small things leaving. */
    const val fast = 120

    /** Menus, sheets, notes; the player's controls. */
    const val base = 170

    /** One thing turning into another; what turns up after its screen. */
    const val slow = 270

    /** One screen turning into another, and the artwork that goes along. */
    const val screen = 320

    /** How long the next screen lets the last one go first (it's gone after [press]): words over words are a blur. */
    const val gap = 40

    val easeOut = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)
    val easeIn = CubicBezierEasing(0.5f, 0f, 0.9f, 0.4f)
    val easeMove = CubicBezierEasing(0.3f, 0f, 0.1f, 1f)

    /** A spring that never passes its mark, response 0.27 s: most of the way in the first third, then it settles. */
    val easeScreen = Easing { t -> settled(t) / settled(1f) }
    private fun settled(t: Float): Float = (2 * PI.toFloat() / 0.2744f * screen / 1000 * t).let { x -> 1f - (1f + x) * exp(-x) }

    /** Response 0.24 s, 3 % past the mark and back. */
    fun <T> spring(visibilityThreshold: T? = null): FiniteAnimationSpec<T> = springSpec(dampingRatio = 0.745f, stiffness = 669f, visibilityThreshold)

    /** The front edge of what glides to another place: response 0.19 s, never past its mark. */
    fun <T> lead(visibilityThreshold: T? = null): FiniteAnimationSpec<T> = springSpec(dampingRatio = 1f, stiffness = 1145f, visibilityThreshold)

    /** Its back edge, which follows: response 0.29 s, 3 % past the mark and back. */
    fun <T> trail(visibilityThreshold: T? = null): FiniteAnimationSpec<T> = springSpec(dampingRatio = 0.745f, stiffness = 484f, visibilityThreshold)

    /** Small icons, and nothing bigger: response 0.21 s, 16 % past the mark and back. */
    fun <T> lively(visibilityThreshold: T? = null): FiniteAnimationSpec<T> = springSpec(dampingRatio = 0.5f, stiffness = 860f, visibilityThreshold)

    fun <T> arriving(ms: Int = slow, delay: Int = 0): FiniteAnimationSpec<T> = tween(ms, delay, easeOut)
    fun <T> leaving(ms: Int = fast): FiniteAnimationSpec<T> = tween(ms, 0, easeIn)
    fun <T> moving(ms: Int = slow, delay: Int = 0): FiniteAnimationSpec<T> = tween(ms, delay, easeMove)

    /** What fills the screen. */
    fun <T> settling(): FiniteAnimationSpec<T> = tween(screen, 0, easeScreen)

    /** The same under a finger: it keeps pace with that, and what's left when it lets go still ends softly. */
    fun <T> following(): FiniteAnimationSpec<T> = tween(screen, 0) { t -> 1 - (1 - t) * (1 - t) }

    /** Colours and fades that aren't something arriving or leaving. */
    fun <T> fading(ms: Int = fast, delay: Int = 0): FiniteAnimationSpec<T> = tween(ms, delay, LinearEasing)

    const val pressScale = 0.97f

    /** A card under a pointer, or with the focus; across a room it takes more to see which one that is. */
    const val cardScale = 1.04f
    const val tvCardScale = 1.08f

    /** Any other control with the focus, on a TV. */
    const val tvScale = 1.05f
    const val shimmer = 1600

    /** Player controls hide after this long without input while playing (§8). */
    const val controlsHideMs = 2800L
}
