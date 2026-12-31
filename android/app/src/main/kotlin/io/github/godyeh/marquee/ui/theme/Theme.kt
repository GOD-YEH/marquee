package io.github.godyeh.marquee.ui.theme

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.captionBar
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.BuildConfig
import kotlin.math.roundToInt

/** True when the system asks for less motion (animations off): no transforms, auto-advance or shimmer (§2.6). */
val LocalReducedMotion = staticCompositionLocalOf { false }

/**
 * Layout facts derived from the window, so screens size cards and padding the same way. [side] is what the system or
 * the camera takes at the left or the right, which [pad] already keeps clear of; [tv], a screen across the room, and
 * [over] what it may cut off at the top and the bottom.
 */
data class MqLayout(val width: Dp, val compact: Boolean, val pad: Dp, val posterW: Dp, val landW: Dp, val headerH: Dp, val side: Dp = 0.dp, val over: Dp = 0.dp, val tv: Boolean = false)

val LocalMqLayout = staticCompositionLocalOf { layoutFor(400.dp, 800.dp) }

internal fun layoutFor(width: Dp, height: Dp, side: Dp = 0.dp, tv: Boolean = false): MqLayout {
    // A small phone on its side, or small glasses: a bar at the top and another at the bottom would leave too little between them.
    val low = width >= MqSize.lowMin && height < MqSize.lowMax
    val compact = width < MqSize.compactMax && !low
    val pad = maxOf(MqSpace.pad(width, compact), if (tv) width * MqSize.tvEdge else 0.dp, if (side > 0.dp) side + MqSpace.sp3 else 0.dp)
    return MqLayout(
        width, compact, pad, MqSize.posterW(width, compact, tv), MqSize.landW(width, compact),
        headerH = if (compact) MqSize.phoneHeader else if (tv) MqSize.tvHeader else MqSize.header, side, if (tv) height * MqSize.tvEdge else 0.dp, tv,
    )
}

/** What's at a window's top: the status bar, the title bar it has in a desktop's window, a camera. */
val WindowInsets.Companion.top: WindowInsets
    @Composable get() = statusBars.union(captionBar).union(displayCutout).only(WindowInsetsSides.Top).union(WindowInsets(top = LocalMqLayout.current.over))

/** What's at its bottom: the navigation bar, and a title bar that's down there. */
val WindowInsets.Companion.bottom: WindowInsets
    @Composable get() = navigationBars.union(captionBar).only(WindowInsetsSides.Bottom).union(WindowInsets(bottom = LocalMqLayout.current.over))

/** "this phone", "this tablet" or "this TV", for sentences about what's kept on it. */
@Composable
fun thisDevice(): String = thisDevice(LocalConfiguration.current)

fun thisDevice(c: Configuration): String = when {
    c.isTv -> "this TV"
    // Glasses, a box, a computer.
    c.touchscreen == Configuration.TOUCHSCREEN_NOTOUCH -> "this device"
    c.smallestScreenWidthDp >= 600 -> "this tablet"
    else -> "this phone"
}

val Configuration.isTv: Boolean get() = uiMode and Configuration.UI_MODE_TYPE_MASK == Configuration.UI_MODE_TYPE_TELEVISION

/** A TV or the box at one, also for what isn't on a page. */
val Context.isTv: Boolean get() = resources.configuration.isTv || packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK) || pretendsTv

/** A development build takes any screen for a TV's when it's told to (HANDOVER, Testing tricks). */
private val Context.pretendsTv: Boolean get() = BuildConfig.PRETENDS && Settings.Global.getInt(contentResolver, "marquee_tv", 0) == 1

/**
 * What an activity stands on, for its attachBaseContext. A TV says it's 960 dp wide however large it is, and at 55 or 65
 * inches the sizes of a phone are more than the couch needs, so there everything is [MqSize.tvWidth] to the screen (§2.2).
 */
fun Context.forTv(): Context {
    val here = resources.configuration
    MqType.tv = here.isTv || pretendsTv
    if (!MqType.tv) return this
    val most = if (BuildConfig.PRETENDS) Settings.Global.getInt(contentResolver, "marquee_width", 0).takeIf { it > 0 } ?: MqSize.tvWidth else MqSize.tvWidth
    // A box with a wider screen than a TV's has smaller sizes already.
    val by = (here.screenWidthDp / most.toFloat()).coerceIn(960f / most, 1f)
    return createConfigurationContext(Configuration().apply {
        uiMode = Configuration.UI_MODE_TYPE_TELEVISION or Configuration.UI_MODE_NIGHT_YES
        densityDpi = (here.densityDpi * by).roundToInt()
        screenWidthDp = (here.screenWidthDp / by).roundToInt()
        screenHeightDp = (here.screenHeightDp / by).roundToInt()
        smallestScreenWidthDp = (here.smallestScreenWidthDp / by).roundToInt()
    })
}

/** The TV's own resolution was changed while the app was open: what [forTv] made of the old one no longer holds. */
fun Activity.tvChanged(): Boolean = resources.configuration.isTv && applicationContext.forTv().resources.configuration.densityDpi != resources.configuration.densityDpi

/** Every Material colour role is set from Marquee tokens; none is left at its default (§11, Android). */
private val MarqueeColors: ColorScheme = darkColorScheme(
    primary = MqColor.accent,
    onPrimary = MqColor.onAccent,
    primaryContainer = MqColor.accent,
    onPrimaryContainer = MqColor.onAccent,
    inversePrimary = MqColor.accent2,
    secondary = MqColor.text,
    onSecondary = MqColor.onAccent,
    secondaryContainer = MqColor.panel2,
    onSecondaryContainer = MqColor.text,
    tertiary = MqColor.accent2,
    onTertiary = MqColor.onAccent,
    tertiaryContainer = MqColor.panel2,
    onTertiaryContainer = MqColor.text,
    background = MqColor.bg,
    onBackground = MqColor.text,
    surface = MqColor.bg,
    onSurface = MqColor.text,
    surfaceVariant = MqColor.glassSolid,
    onSurfaceVariant = MqColor.muted,
    surfaceTint = MqColor.bg,
    inverseSurface = MqColor.text,
    inverseOnSurface = MqColor.onAccent,
    error = MqColor.danger,
    onError = MqColor.onAccent,
    errorContainer = MqColor.glassSolid,
    onErrorContainer = MqColor.danger,
    outline = MqColor.line,
    outlineVariant = MqColor.line,
    scrim = MqColor.behindSheet,
    surfaceBright = MqColor.glassSolid,
    surfaceDim = MqColor.bg,
    surfaceContainer = MqColor.glassSolid,
    surfaceContainerHigh = MqColor.glassSolid,
    surfaceContainerHighest = MqColor.glassSolid,
    surfaceContainerLow = MqColor.glassSolid,
    surfaceContainerLowest = MqColor.bg,
)

private fun style(size: TextUnit, weight: Int, lineHeight: Float, spacing: TextUnit = TextUnit.Unspecified) =
    TextStyle(fontFamily = FontFamily.Default, fontSize = size, fontWeight = FontWeight(weight), lineHeight = lineHeight.em, letterSpacing = spacing, color = MqColor.text)

/** Headings are set a little tighter than running text. */
private val tight = (-0.01).em

/** Lines of about the same length, for a heading or a few words in the middle of something. */
fun TextStyle.even(): TextStyle = copy(lineBreak = LineBreak.Heading)

/** Running text doesn't leave one word alone on its last line. */
private fun TextStyle.running() = copy(lineBreak = LineBreak.Paragraph)

/** The last two words stay on one line: [running] text can still end in a word of its own otherwise. */
fun String.kept(): String {
    val at = trimEnd().lastIndexOf(' ')
    return if (at <= 0 || trimEnd().length - at > 12) this else replaceRange(at, at + 1, "\u00A0")
}

/** The phone's own font at the §2.2 sizes and weights: 400 running text, 600 names and buttons, 700 headings, 800 a title in letters. */
private val MarqueeType by lazy {
    Typography(
        displayLarge = style(MqType.xl4, 800, 1.05f, (-0.02).em).even(),
        displayMedium = style(MqType.xl3, 700, 1.2f, tight).even(),
        displaySmall = style(MqType.xl2, 700, 1.2f, tight).even(),
        headlineLarge = style(MqType.xl3, 700, 1.2f, tight).even(),
        headlineMedium = style(MqType.xl, 700, 1.3f, tight).even(),
        headlineSmall = style(MqType.lg, 700, 1.3f, tight).even(),
        titleLarge = style(MqType.lg, 600, 1.3f),
        titleMedium = style(MqType.md, 600, 1.3f),
        titleSmall = style(MqType.sm, 600, 1.43f),
        bodyLarge = style(MqType.md, 400, 1.4f).running(),
        bodyMedium = style(MqType.sm, 400, 1.4f).running(),
        bodySmall = style(MqType.xs, 400, 1.4f).running(),
        labelLarge = style(MqType.md, 600, 1.2f),
        labelMedium = style(MqType.sm, 600, 1.2f),
        labelSmall = style(MqType.xs2, 600, 1.2f),
    )
}

/**
 * How much larger than usual the phone's text size makes small text; 1 or more. For what has to grow with
 * the words: the room under a card, and marks that sit in a line of text.
 */
@Composable
fun textScale(): Float = with(LocalDensity.current) { maxOf(1f, MqType.sm.toPx() / (MqType.sm.value * density)) }

private val MarqueeShapes = Shapes(
    extraSmall = MqShape.xs,
    small = MqShape.art,
    medium = MqShape.box,
    large = MqShape.box,
    extraLarge = MqShape.sheet,
)

/** Material's own parts (sheets, menus, switches) move like the rest (§2.6). */
private object MarqueeMotion : MotionScheme {
    override fun <T> defaultSpatialSpec(): FiniteAnimationSpec<T> = MqMotion.arriving()
    override fun <T> fastSpatialSpec(): FiniteAnimationSpec<T> = MqMotion.spring()
    override fun <T> slowSpatialSpec(): FiniteAnimationSpec<T> = MqMotion.arriving()
    override fun <T> defaultEffectsSpec(): FiniteAnimationSpec<T> = MqMotion.fading(MqMotion.base)
    override fun <T> fastEffectsSpec(): FiniteAnimationSpec<T> = MqMotion.fading()
    override fun <T> slowEffectsSpec(): FiniteAnimationSpec<T> = MqMotion.fading(MqMotion.slow)
}

private fun animationsOff(context: Context) =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

/** The system's "Remove animations", followed while the app is open. */
@Composable
private fun reducedMotion(): Boolean {
    val context = LocalContext.current.applicationContext
    var off by remember { mutableStateOf(animationsOff(context)) }
    DisposableEffect(context) {
        val watch = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                off = animationsOff(context)
            }
        }
        context.contentResolver.registerContentObserver(Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE), false, watch)
        onDispose { context.contentResolver.unregisterContentObserver(watch) }
    }
    return off
}

@Composable
fun MarqueeTheme(content: @Composable () -> Unit) {
    val density = LocalDensity.current
    val (width, height) = with(density) { LocalWindowInfo.current.containerSize.let { it.width.toDp() to it.height.toDp() } }
    val tv = LocalConfiguration.current.isTv
    val sides = WindowInsets.navigationBars.union(WindowInsets.displayCutout).union(WindowInsets.captionBar)
    val side = with(density) { maxOf(sides.getLeft(density, LayoutDirection.Ltr), sides.getRight(density, LayoutDirection.Ltr)).toDp() }
    MaterialTheme(colorScheme = MarqueeColors, motionScheme = MarqueeMotion, typography = MarqueeType, shapes = MarqueeShapes) {
        CompositionLocalProvider(
            LocalReducedMotion provides reducedMotion(),
            LocalMqLayout provides remember(width, height, side, tv) { layoutFor(width, height, side, tv) },
            // Most words are one line: those needn't look for the best place to break.
            LocalTextStyle provides MarqueeType.bodyLarge.copy(lineBreak = LineBreak.Simple),
            content = content,
        )
    }
}
