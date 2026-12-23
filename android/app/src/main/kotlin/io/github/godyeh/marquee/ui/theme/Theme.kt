package io.github.godyeh.marquee.ui.theme

import android.content.Context
import android.content.res.Configuration
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.animation.core.FiniteAnimationSpec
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
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em

/** True when the system asks for less motion (animations off): no transforms, auto-advance or shimmer (§2.6). */
val LocalReducedMotion = staticCompositionLocalOf { false }

/** Layout facts derived from the window, so screens size cards and padding the same way. */
data class MqLayout(val width: Dp, val compact: Boolean, val pad: Dp, val posterW: Dp, val landW: Dp, val headerH: Dp)

val LocalMqLayout = staticCompositionLocalOf { layoutFor(400.dp) }

private fun layoutFor(width: Dp): MqLayout {
    val compact = width < MqSize.compactMax
    return MqLayout(
        width, compact, MqSpace.pad(width), MqSize.posterW(width), MqSize.landW(width),
        headerH = if (compact) MqSize.phoneHeader else MqSize.header,
    )
}

/** "this phone" or "this tablet", for sentences about what's kept on it. */
@Composable
fun thisDevice(): String = thisDevice(LocalConfiguration.current)

fun thisDevice(c: Configuration): String = if (c.smallestScreenWidthDp >= 600) "this tablet" else "this phone"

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

/** The phone's own font at the §2.2 sizes and weights: 400 running text, 600 names and buttons, 700 headings, 800 a title in letters. */
private val MarqueeType = Typography(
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
    val width = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.width.toDp() }
    MaterialTheme(colorScheme = MarqueeColors, motionScheme = MarqueeMotion, typography = MarqueeType, shapes = MarqueeShapes) {
        CompositionLocalProvider(
            LocalReducedMotion provides reducedMotion(),
            LocalMqLayout provides remember(width) { layoutFor(width) },
            // Most words are one line: those needn't look for the best place to break.
            LocalTextStyle provides MarqueeType.bodyLarge.copy(lineBreak = LineBreak.Simple),
            content = content,
        )
    }
}
