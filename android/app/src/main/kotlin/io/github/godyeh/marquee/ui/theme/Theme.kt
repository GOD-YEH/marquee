package io.github.godyeh.marquee.ui.theme

import android.provider.Settings
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em

/** True when the system asks for less motion (animations off): no transforms, auto-advance or shimmer (§2.6). */
val LocalReducedMotion = staticCompositionLocalOf { false }

/** Layout facts derived from the window, so screens size cards and padding the same way. */
data class MqLayout(val width: Dp, val compact: Boolean, val pad: Dp, val posterW: Dp, val landW: Dp)

val LocalMqLayout = staticCompositionLocalOf { MqLayout(400.dp, true, 24.dp, 140.dp, 240.dp) }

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
    surfaceVariant = MqColor.bg2,
    onSurfaceVariant = MqColor.muted,
    surfaceTint = MqColor.bg,
    inverseSurface = MqColor.text,
    inverseOnSurface = MqColor.onAccent,
    error = MqColor.danger,
    onError = MqColor.onAccent,
    errorContainer = MqColor.surfaceSolid,
    onErrorContainer = MqColor.danger,
    outline = MqColor.line,
    outlineVariant = MqColor.line,
    scrim = MqColor.scrim,
    surfaceBright = MqColor.surfaceSolid,
    surfaceDim = MqColor.bg,
    surfaceContainer = MqColor.surfaceSolid,
    surfaceContainerHigh = MqColor.surfaceSolid,
    surfaceContainerHighest = MqColor.surfaceSolid,
    surfaceContainerLow = MqColor.bg2,
    surfaceContainerLowest = MqColor.bg,
)

private fun style(size: TextUnit, weight: Int, lineHeight: Float) =
    TextStyle(fontFamily = FontFamily.Default, fontSize = size, fontWeight = FontWeight(weight), lineHeight = lineHeight.em, color = MqColor.text)

/** Roboto (system) at the §2.2 sizes: 400 body, 600 labels, 650 buttons and titles, 700+ headlines. */
private val MarqueeType = Typography(
    displayLarge = style(MqType.xl4, 800, 1.1f),
    displayMedium = style(MqType.xl3, 700, 1.15f),
    displaySmall = style(MqType.xl2, 700, 1.2f),
    headlineLarge = style(MqType.xl3, 700, 1.15f),
    headlineMedium = style(MqType.xl2, 700, 1.2f),
    headlineSmall = style(MqType.xl, 650, 1.2f),
    titleLarge = style(MqType.xl, 650, 1.2f),
    titleMedium = style(MqType.lg, 650, 1.2f),
    titleSmall = style(MqType.md, 650, 1.2f),
    bodyLarge = style(MqType.md, 400, 1.4f),
    bodyMedium = style(MqType.sm, 400, 1.4f),
    bodySmall = style(MqType.xs, 400, 1.4f),
    labelLarge = style(MqType.md, 650, 1.2f),
    labelMedium = style(MqType.sm, 600, 1.2f),
    labelSmall = style(MqType.xs2, 600, 1.2f),
)

private val MarqueeShapes = Shapes(
    extraSmall = MqShape.xs,
    small = MqShape.sm,
    medium = MqShape.md,
    large = MqShape.lg,
    extraLarge = MqShape.panel,
)

@Composable
fun MarqueeTheme(content: @Composable () -> Unit) {
    val context = LocalContext.current
    val reduced = remember {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    val width = LocalConfiguration.current.screenWidthDp.dp
    val compact = width < MqSize.compactMax
    val pad = MqSpace.pad(width)
    // Phones size cards from the viewport (three posters across), like the web compact layout (§5).
    val layout = MqLayout(
        width = width,
        compact = compact,
        pad = pad,
        posterW = if (compact) ((width - pad * 2 - MqSpace.sp3 * 2) / 3).coerceIn(96.dp, 140.dp) else MqSize.posterW(width),
        landW = if (compact) ((width - pad * 2) * 0.82f).coerceIn(220.dp, 340.dp) else MqSize.landW(width),
    )
    MaterialTheme(colorScheme = MarqueeColors, typography = MarqueeType, shapes = MarqueeShapes) {
        CompositionLocalProvider(LocalReducedMotion provides reduced, LocalMqLayout provides layout, content = content)
    }
}
