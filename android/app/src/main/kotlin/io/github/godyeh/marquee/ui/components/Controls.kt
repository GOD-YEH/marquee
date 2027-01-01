package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PlainTooltip
import androidx.compose.material3.Text
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.TooltipScope
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.PopupPositionProvider
import io.github.godyeh.marquee.ui.Held
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.glassy
import io.github.godyeh.marquee.ui.holds
import io.github.godyeh.marquee.ui.keepsFocus
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
import io.github.godyeh.marquee.ui.theme.top
import io.github.godyeh.marquee.ui.titleKeys

/*
 * The controls (docs/STANDARDS.md §4). They look 44 or 36 dp high; Compose gives every one of them a touch
 * area of at least 48 dp, shared fairly where two are close.
 */

/**
 * 2 dp `focus` ring, 2 dp outside the control, only while it has keyboard / D-pad focus (§7); 3 dp on a TV.
 * [inside] it for something that sits in a capsule, which would cut it off.
 */
@Composable
fun Modifier.focusRing(focused: Boolean, shape: Shape, color: Color = MqColor.focus, inside: Boolean = false): Modifier =
    focusRing(focused, shape, color, inside, if (LocalMqLayout.current.tv) 3.dp else 2.dp)

private fun Modifier.focusRing(focused: Boolean, shape: Shape, color: Color, inside: Boolean, width: Dp): Modifier = drawWithContent {
    drawContent()
    if (focused) {
        val stroke = width.toPx()
        val out = if (inside) -stroke / 2 else 2.dp.toPx() + stroke / 2
        val ringSize = Size(size.width + out * 2, size.height + out * 2)
        // The ring shares the control's corner centres (§3): each corner changes by as much as the ring is
        // away from it, so the gap stays even all the way round.
        val ring = if (shape is CornerBasedShape) {
            RoundedCornerShape(
                topStart = (shape.topStart.toPx(size, this) + out).coerceAtLeast(0f),
                topEnd = (shape.topEnd.toPx(size, this) + out).coerceAtLeast(0f),
                bottomEnd = (shape.bottomEnd.toPx(size, this) + out).coerceAtLeast(0f),
                bottomStart = (shape.bottomStart.toPx(size, this) + out).coerceAtLeast(0f),
            )
        } else {
            shape
        }
        val outline = ring.createOutline(ringSize, layoutDirection, this)
        translate(-out, -out) { drawOutline(outline, color, style = Stroke(stroke)) }
    }
}

/** How large a control is at rest: on a TV the one with the focus is a little larger. */
@Composable
fun grown(focused: Boolean): Float = if (focused && LocalMqLayout.current.tv) MqMotion.tvScale else 1f

/** Draws it [scale] as large. One that's as wide as what it's in grows 4 dp at either side, not a twentieth of all that. */
private fun GraphicsLayerScope.sized(scale: Float) {
    val s = if (scale > 1f && size.width > 0f) minOf(scale, 1f + 8.dp.toPx() / size.width) else scale
    scaleX = s
    scaleY = s
}

/** What's pressed gives way at once, and comes back with a little spring (§2.6), to [rest]. Still with reduced motion. */
@Composable
fun pressScale(pressed: Boolean, to: Float = MqMotion.pressScale, rest: Float = 1f): Float {
    val reduced = LocalReducedMotion.current
    val s by animateFloatAsState(
        if (reduced) 1f else if (pressed) to else rest,
        if (pressed) MqMotion.arriving(MqMotion.press) else MqMotion.spring(),
        label = "press",
    )
    return s
}

/** The ring that turns while something is on its way: amber, or [dark] on the white button. [ring] is what it turns on. */
@Composable
fun MqSpinner(modifier: Modifier = Modifier, size: Dp = 34.dp, dark: Boolean = false, ring: Color = if (dark) Color.Black.copy(alpha = 0.15f) else Color.White.copy(alpha = 0.14f)) {
    val turn by rememberInfiniteTransition(label = "spinner").animateFloat(0f, 360f, infiniteRepeatable(tween(800, easing = LinearEasing)), label = "turn")
    val width = if (size < 24.dp) 2.dp else 3.dp
    Canvas(modifier.size(size).clearAndSetSemantics {}) {
        val w = width.toPx()
        val at = Offset(w / 2, w / 2)
        val round = Size(this.size.width - w, this.size.height - w)
        drawArc(ring, 0f, 360f, false, at, round, style = Stroke(w))
        drawArc(if (dark) MqColor.onAccent else MqColor.accent, turn - 90f, 90f, false, at, round, style = Stroke(w, cap = StrokeCap.Round))
    }
}

enum class ButtonKind { Primary, Plain, Link }

/**
 * The one button: white for the one main thing to do on a screen, a soft fill for the rest, or only its
 * words. 44 high, or 36 when [small].
 */
@Composable
fun MqButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    kind: ButtonKind = ButtonKind.Plain,
    small: Boolean = false,
    enabled: Boolean = true,
    @DrawableRes icon: Int? = null,
    /** How far along what it resumes is, 0 to 1: a short bar after its name. */
    progress: Float? = null,
    /** Something about it, quieter: what's left, how many. */
    sub: String? = null,
    height: Dp = if (small || kind == ButtonKind.Link) MqSize.ctlHSm else MqSize.ctlH,
    /** Working on it: a spinner where the label was, at the same width. */
    busy: Boolean = false,
    /** What it said on the screen it comes from, while it's on its way from there: that goes first. */
    before: Before? = null,
    /** Something goes with it. As the primary one it has been asked for: that's the one thing to do now. */
    danger: Boolean = false,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    val lit = pressed || hovered
    val scale = pressScale(pressed, rest = grown(focused))
    val fill by animateColorAsState(
        when (kind) {
            ButtonKind.Primary -> if (danger) MqColor.danger else if (lit) MqColor.primaryPressed else MqColor.primary
            ButtonKind.Plain -> if (lit) MqColor.fill3 else MqColor.fill2
            ButtonKind.Link -> Color.Transparent
        },
        MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "fill",
    )
    val fg = when (kind) {
        ButtonKind.Primary -> MqColor.onAccent
        ButtonKind.Plain -> if (danger) MqColor.danger else MqColor.text
        ButtonKind.Link -> if (lit) MqColor.text else MqColor.muted
    }
    val dim by animateFloatAsState(if (enabled || busy) 1f else 0.5f, MqMotion.fading(), label = "enabled")
    val name = if (small || kind == ButtonKind.Link) MaterialTheme.typography.labelMedium else MaterialTheme.typography.labelLarge
    Box(
        modifier
            .keepsFocus(text)
            .graphicsLayer { sized(scale); alpha = dim }
            .focusRing(focused, MqShape.full)
            .clip(MqShape.full)
            .background(fill)
            // Busy, it does nothing, but whoever got there with a remote is still there.
            .clickable(interactionSource = source, indication = null, enabled = enabled, role = Role.Button) { if (!busy) onClick() }
            .semantics { if (busy) disabled() }
            .height(height)
            .padding(horizontal = if (kind == ButtonKind.Link) 0.dp else if (small) MqSpace.sp4 else MqSpace.sp6),
        contentAlignment = Alignment.Center,
    ) {
        val sign = @Composable { if (icon != null) Icon(painterResource(icon), contentDescription = null, tint = fg, modifier = Modifier.size((if (small) 16.dp else 18.dp) * textScale())) }
        if (before != null) {
            Row(Modifier.graphicsLayer { alpha = before.left().coerceIn(0f, 1f) }.clearAndSetSemantics {}, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                sign()
                Text(before.text, color = fg, style = name, maxLines = 1)
            }
        }
        Row(
            // On its way it may have less room than it needs yet.
            if (before != null) Modifier.wrapContentWidth(unbounded = true).graphicsLayer { alpha = before.there().coerceIn(0f, 1f) } else Modifier.alpha(if (busy) 0f else 1f),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
        ) {
            sign()
            // (Where there's no end to the room, a weight would leave the words none.)
            Text(text, color = fg, style = name, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = if (before != null) Modifier else Modifier.weight(1f, fill = false))
            if (progress != null) {
                Spacer(
                    Modifier.padding(horizontal = 2.dp).size(56.dp, 4.dp).drawBehind {
                        drawRoundRect(fg.copy(alpha = 0.2f), cornerRadius = CornerRadius(size.height / 2))
                        drawRoundRect(fg, size = Size((size.width * progress).coerceAtLeast(size.height), size.height), cornerRadius = CornerRadius(size.height / 2))
                    },
                )
            }
            if (sub != null) Text(sub, color = fg.copy(alpha = 0.62f), fontSize = MqType.xs, fontWeight = FontWeight.Medium, maxLines = 1)
        }
        if (busy) MqSpinner(size = 18.dp, dark = kind == ButtonKind.Primary)
    }
}

/** What a button said before it says something else: how much of that is [left], and how much of the new is [there]; under 0 is none. */
class Before(val text: String, val left: () -> Float, val there: () -> Float)

/**
 * A button that is only an icon, and always has a name: a long press shows it. Bare and 36 dp, [round] and 44
 * on a soft fill (beside a title's Play), or on a circle of [glass] (a phone's Back and Settings).
 * [on] makes it a toggle that reports its state to accessibility services, and whose icon pops when it's switched on.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MqIconButton(
    @DrawableRes icon: Int,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    round: Boolean = false,
    glass: Boolean = false,
    /** As wide as its place: a capsule instead of a circle. */
    wide: Boolean = false,
    /** One of several places, and where you are or not: its highlight is drawn by the row it's in. */
    active: Boolean? = null,
    on: Boolean? = null,
    onColor: Color = MqColor.accent,
    iconSize: Dp = 20.dp,
    /** The icon's colour at rest, when it's bare. */
    restTint: Color = MqColor.text2,
    /** Switched on, its sign is written from left to right (a tick) instead of popping up. */
    written: Boolean = false,
    /** Switched on, its sign unrolls downward (a bookmark) instead of popping up. */
    unrolls: Boolean = false,
    /** What it's on or off for. When that changes nothing was switched, so the sign keeps still. */
    about: Any? = null,
    /** Drawn instead of the [icon], in its colour and size: one with a part that moves by itself. */
    sign: (@Composable (Color, Modifier) -> Unit)? = null,
    /** Drawn over the button, such as the ring that fills while a title downloads. */
    over: (@Composable () -> Unit)? = null,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    val lit = pressed || hovered && active == null
    val scale = pressScale(pressed, if (round || glass) MqMotion.pressScale else 0.9f, rest = grown(focused))
    val tint by animateColorAsState(
        when {
            on == true -> onColor
            active == true || pressed || hovered || round || glass -> MqColor.text
            else -> restTint
        },
        MqMotion.fading(), label = "tint",
    )
    val fill by animateColorAsState(
        when {
            round -> if (lit) MqColor.fill3 else MqColor.fill2
            lit -> MqColor.fill2
            else -> MqColor.fill2.copy(alpha = 0f)
        },
        MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "fill",
    )
    val was = remember(about) { booleanArrayOf(on == true) }
    val reduced = LocalReducedMotion.current
    // Switched just now, it starts from less in the very same frame. On it springs up; off it only gives way for a moment.
    val turned = remember(on, about) { (on != null && on != was[0] && !reduced).also { was[0] = on == true } }
    val pop = remember(on, about) { Animatable(if (!turned || on == true && written) 1f else if (on == true) 0.4f else 0.8f) }
    val stroke = remember(on, about) { Animatable(if (turned && on == true && written) 0f else 1f) }
    LaunchedEffect(pop) { pop.animateTo(1f, MqMotion.lively()) }
    LaunchedEffect(stroke) { stroke.animateTo(1f, MqMotion.moving(MqMotion.base)) }
    val size = if (round || glass) MqSize.ctlH else MqSize.ctlHSm
    // The tooltip puts a box of its own round the button, so where the button goes has to be said outside it.
    Box(modifier.keepsFocus(label), contentAlignment = Alignment.Center) {
        TooltipBox(
            positionProvider = rememberTipPlace(),
            tooltip = { NameTip(label) },
            state = rememberTooltipState(),
        ) {
            Box(
                Modifier
                    .graphicsLayer { scaleX = scale; scaleY = scale }
                    .focusRing(focused, MqShape.full)
                    .then(if (wide) Modifier.fillMaxWidth().height(size) else Modifier.size(size))
                    .then(if (glass) Modifier.glassy(MqShape.full) else Modifier.clip(MqShape.full))
                    .background(fill)
                    .clickable(interactionSource = source, indication = null, role = Role.Button, onClick = onClick)
                    .semantics {
                        contentDescription = label
                        if (on != null) stateDescription = if (on) "On" else "Off"
                    },
                contentAlignment = Alignment.Center,
            ) {
                val moves = Modifier.size(iconSize).graphicsLayer {
                    scaleX = if (unrolls && on == true) 1f else pop.value
                    scaleY = pop.value
                    if (unrolls && on == true) transformOrigin = TransformOrigin(0.5f, 0.16f)
                }
                    .drawWithContent { clipRect(right = this.size.width * stroke.value) { this@drawWithContent.drawContent() } }
                if (sign != null) sign(tint, moves) else Icon(painterResource(icon), contentDescription = null, tint = tint, modifier = moves)
                over?.invoke()
            }
        }
    }
}

/** Over a button's middle, or under it where there's no room; never past the window's edge. */
@Composable
internal fun rememberTipPlace(): PopupPositionProvider {
    val density = LocalDensity.current
    val gap = with(density) { 6.dp.roundToPx() }
    val top = WindowInsets.top.getTop(density) + gap
    return remember(gap, top) {
        object : PopupPositionProvider {
            override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
                val x = anchorBounds.center.x - popupContentSize.width / 2
                val over = anchorBounds.top - gap - popupContentSize.height
                return IntOffset(x.coerceIn(gap, maxOf(gap, windowSize.width - gap - popupContentSize.width)), if (over >= top) over else anchorBounds.bottom + gap)
            }
        }
    }
}

/** A button's name, which a long press on it shows, a pointer that rests on it, or a remote that goes there. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TooltipScope.NameTip(name: String) {
    PlainTooltip(containerColor = MqColor.glassSolid, contentColor = MqColor.text, shape = MqShape.full) {
        Text(name, fontSize = MqType.xs, modifier = Modifier.padding(horizontal = MqSpace.sp1))
    }
}

/** How far a download is, round its button: it goes on smoothly from one report to the next. */
@Composable
fun DownloadRing(fraction: Float?) {
    val at by animateFloatAsState((fraction ?: 0f).coerceIn(0.02f, 1f), tween(500, easing = LinearEasing), label = "downloaded")
    Canvas(Modifier.size(MqSize.ctlH).clearAndSetSemantics {}) {
        val stroke = 2.5.dp.toPx()
        drawArc(
            MqColor.accent, -90f, 360f * at, useCenter = false, topLeft = Offset(stroke / 2, stroke / 2), size = Size(size.width - stroke, size.height - stroke),
            style = Stroke(stroke, cap = StrokeCap.Round),
        )
    }
}

/** A small capsule that's on or off, amber when it's on; or, with [on] null, one that does something. */
@Composable
fun MqChip(text: String, on: Boolean?, onClick: () -> Unit, modifier: Modifier = Modifier, @DrawableRes icon: Int? = null) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    val scale = pressScale(pressed, rest = grown(focused))
    val fill by animateColorAsState(if (on == true) MqColor.accentSoft else if (pressed || hovered) MqColor.fill3 else MqColor.fill2, MqMotion.fading(), label = "fill")
    val fg by animateColorAsState(if (on == true) MqColor.accent else MqColor.text, MqMotion.fading(), label = "text")
    Row(
        modifier
            .keepsFocus(text)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .focusRing(focused, MqShape.full)
            .height(MqSize.ctlHSm)
            .clip(MqShape.full)
            .background(fill)
            .then(
                if (on != null) Modifier.toggleable(value = on, interactionSource = source, indication = null, role = Role.Switch, onValueChange = { onClick() })
                else Modifier.clickable(interactionSource = source, indication = null, role = Role.Button, onClick = onClick),
            )
            .padding(horizontal = MqSpace.sp4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
    ) {
        if (icon != null) Icon(painterResource(icon), contentDescription = null, tint = if (on == true) fg else MqColor.muted, modifier = Modifier.size(16.dp * textScale()))
        Text(text, color = fg, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** What a field looks like: a 44 high capsule without an edge, and an amber ring round it while it's typed in. */
@Composable
private fun Modifier.field(focused: Boolean): Modifier {
    val lit by animateFloatAsState(if (focused) 1f else 0f, MqMotion.fading(), label = "focus")
    val back by animateColorAsState(if (focused) Color.White.copy(alpha = 0.1f) else MqColor.fill, MqMotion.fading(), label = "fill")
    return drawWithContent {
        drawContent()
        if (lit > 0f) {
            val w = 2.dp.toPx()
            drawRoundRect(
                MqColor.focus, Offset(-w / 2, -w / 2), Size(size.width + w, size.height + w),
                CornerRadius((size.height + w) / 2), alpha = lit, style = Stroke(w),
            )
        }
    }
        .height(MqSize.ctlH)
        .clip(MqShape.full)
        .background(back)
}

/** Text field: 44 high, 20 dp in at the sides, an amber ring while it's typed in. */
@Composable
fun MqTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    placeholder: String = label,
    password: Boolean = false,
    /** Shows a [password] in letters. */
    revealed: Boolean = false,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Next,
    /** What the keyboard's action key does. Without one it does the usual: Next moves to the next field, Done closes the keyboard. */
    onIme: (() -> Unit)? = null,
    enabled: Boolean = true,
    /** What a password manager can fill in here. */
    autofill: ContentType? = null,
    /** Shown before the text, such as Search's magnifier. */
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    /** Given one, it takes the focus without opening the keyboard: OK or a click does that, and then this is true until the focus leaves. */
    typing: MutableState<Boolean>? = null,
) {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    val here = remember { FocusRequester() }
    if (typing != null) LaunchedEffect(source, typing) { source.interactions.collect { if (it is PressInteraction.Press) typing.value = true } }
    // The cursor starts after what's there already, and goes there when that's changed from outside (a recent search).
    var typed by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
    val field = if (typed.text == value) typed else TextFieldValue(value, TextRange(value.length))
    SideEffect { typed = field }
    BasicTextField(
        value = field,
        onValueChange = { next ->
            typed = next
            if (next.text != value) onValueChange(next.text)
        },
        enabled = enabled,
        readOnly = typing?.value == false,
        singleLine = true,
        interactionSource = source,
        textStyle = LocalTextStyle.current.merge(color = MqColor.text, fontSize = MqType.md),
        cursorBrush = SolidColor(MqColor.accent),
        visualTransformation = if (password && !revealed) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else keyboardType, imeAction = imeAction, autoCorrectEnabled = false),
        keyboardActions = if (onIme != null) KeyboardActions(onAny = { onIme() }) else KeyboardActions.Default,
        modifier = modifier
            .alpha(if (enabled) 1f else 0.5f)
            .then(if (typing != null) Modifier.typedInOnOk(typing, here).focusRequester(here) else Modifier)
            .semantics {
                contentDescription = label
                if (autofill != null) contentType = autofill
            },
        decorationBox = { inner ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .field(focused)
                    .padding(start = if (leading != null) MqSpace.sp4 else MqSpace.sp5, end = if (trailing != null) MqSize.inset else MqSpace.sp5),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (leading != null) {
                    leading()
                    Spacer(Modifier.width(MqSpace.sp3))
                }
                Box(Modifier.weight(1f)) {
                    if (value.isEmpty()) Text(placeholder, color = MqColor.dim, fontSize = MqType.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    inner()
                }
                trailing?.invoke()
            }
        },
    )
}

/** For a field that can't be typed in before OK is pressed on it ([MqTextField]'s typing). */
private fun Modifier.typedInOnOk(typing: MutableState<Boolean>, here: FocusRequester) = this
    .onFocusChanged { if (!it.hasFocus) typing.value = false }
    .onPreviewKeyEvent { e ->
        val ok = !typing.value && (e.key == Key.DirectionCenter || e.key == Key.Enter || e.key == Key.NumPadEnter)
        if (ok && e.type == KeyEventType.KeyDown) typing.value = true
        ok
    }
    // How a screen reader presses it.
    .semantics {
        onClick {
            typing.value = true
            here.requestFocus()
        }
    }

/** A switch, amber when it's on. The row it's in is what's tapped ([MqSwitchRow]). */
@Composable
fun MqSwitch(checked: Boolean, pressed: Boolean, modifier: Modifier = Modifier) {
    val track by animateColorAsState(if (checked) MqColor.accent else MqColor.fill3, MqMotion.fading(), label = "track")
    // Pressed, the knob leans the way it's about to go. Its front edge goes first and its back edge follows, as a highlight's do.
    val lean = if (pressed) 3f else 0f
    val still = LocalReducedMotion.current
    val start by animateFloatAsState(if (checked) 21f - lean else 3f, if (still) snap() else if (checked) MqMotion.trail() else MqMotion.lead(), label = "knob's start")
    val end by animateFloatAsState(if (checked) 41f else 23f + lean, if (still) snap() else if (checked) MqMotion.lead() else MqMotion.trail(), label = "knob's end")
    Canvas(modifier.size(44.dp, 26.dp)) {
        drawRoundRect(track, cornerRadius = CornerRadius(size.height / 2))
        val inset = 3.dp.toPx()
        drawRoundRect(Color.White, Offset(start.dp.toPx(), inset), Size((end - start).dp.toPx(), size.height - inset * 2), CornerRadius(size.height / 2 - inset))
    }
}

/** Where the focus is drawn: around a thing, or inside of its edge, for one that reaches the edge of what holds it. */
enum class Ring { Around, Inside }

/**
 * Anything tappable that isn't one of the controls above (tiles, rows): press scale, focus ring, a
 * name for screen readers, and long-press for the actions menu where one exists (§4, §7).
 */
@Composable
fun Pressable(
    onClick: () -> Unit,
    label: String?,
    modifier: Modifier = Modifier,
    shape: Shape = MqShape.full,
    onLongClick: (() -> Unit)? = null,
    longClickLabel: String? = null,
    /** How far it gives way; 1 for something as wide as the screen, which lights up instead. */
    scale: Float = MqMotion.pressScale,
    /** How large it is while a pointer or the focus is on it. */
    grows: Float = 1f,
    lit: Color = Color.Transparent,
    /** Whether what's in it is cut off at its [shape]. */
    clips: Boolean = true,
    /** One of several to choose from: whether it's chosen. It keeps a soft panel behind it then. */
    checked: Boolean? = null,
    enabled: Boolean = true,
    /** What it's found again by when its page is come back to. */
    name: String? = label,
    onPlay: (() -> Unit)? = null,
    /** Where the ring is that says it has the focus. Null when something in it has one of its own, by the same [source]. */
    ring: Ring? = Ring.Around,
    source: MutableInteractionSource = remember { MutableInteractionSource() },
    content: @Composable () -> Unit,
) {
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    val s = pressScale(pressed, scale, rest = if (hovered || focused) grows else 1f)
    val light by animateFloatAsState(if (pressed) 1f else if (hovered) 0.6f else 0f, MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "lit")
    val stays by animateFloatAsState(if (checked == true) 1f else 0f, MqMotion.fading(), label = "chosen")
    val held = remember { Held() }
    Box(
        modifier
            .keepsFocus(name)
            .then(if (onLongClick != null || onPlay != null) Modifier.titleKeys(onLongClick, onPlay) else Modifier)
            .then(if (onLongClick != null) Modifier.holds(held, onClick, onLongClick) else Modifier)
            .graphicsLayer { scaleX = s; scaleY = s }
            .then(if (ring != null) Modifier.focusRing(focused, shape, inside = ring == Ring.Inside) else Modifier)
            .then(if (clips) Modifier.clip(shape) else Modifier)
            .drawWithContent {
                if (stays > 0f) drawRect(MqColor.panel, alpha = stays)
                if (light > 0f && lit != Color.Transparent) drawRect(lit, alpha = light)
                drawContent()
            }
            .combinedClickable(
                interactionSource = source,
                indication = null,
                enabled = enabled,
                role = if (checked != null) Role.Checkbox else Role.Button,
                onClick = onClick,
                onLongClick = onLongClick?.let { menu -> { held.long(menu) } },
                onLongClickLabel = longClickLabel,
            )
            .then(
                if (label == null && checked == null) Modifier
                else Modifier.semantics {
                    if (label != null) contentDescription = label
                    if (checked != null) toggleableState = ToggleableState(checked)
                },
            ),
    ) { content() }
}
