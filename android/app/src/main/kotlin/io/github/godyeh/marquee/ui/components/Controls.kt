package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PlainTooltip
import androidx.compose.material3.Text
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.TooltipDefaults
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.Choices
import io.github.godyeh.marquee.ui.choice
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.glides
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale

/** 2 dp `focus` ring (white over video), 2 dp outside the control, only while it has keyboard / D-pad focus (§7). */
fun Modifier.focusRing(focused: Boolean, shape: Shape, color: Color = MqColor.focus): Modifier = drawWithContent {
    drawContent()
    if (focused) {
        val stroke = 2.dp.toPx()
        val out = 2.dp.toPx() + stroke / 2
        val ringSize = Size(size.width + out * 2, size.height + out * 2)
        // The ring sits 2 dp outside the control, close enough to share its corner centres (§3):
        // each corner grows by the offset, so the gap stays even all the way round.
        val ring = if (shape is CornerBasedShape) {
            RoundedCornerShape(
                topStart = shape.topStart.toPx(size, this) + out,
                topEnd = shape.topEnd.toPx(size, this) + out,
                bottomEnd = shape.bottomEnd.toPx(size, this) + out,
                bottomStart = shape.bottomStart.toPx(size, this) + out,
            )
        } else {
            shape
        }
        val outline = ring.createOutline(ringSize, layoutDirection, this)
        translate(-out, -out) { drawOutline(outline, color, style = Stroke(stroke)) }
    }
}

/** What's pressed gives way at once, and comes back with a little spring (§2.6). Still with reduced motion. */
@Composable
fun pressScale(pressed: Boolean, to: Float = MqMotion.pressScale): Float {
    val reduced = LocalReducedMotion.current
    val s by animateFloatAsState(
        if (pressed && !reduced) to else 1f,
        if (pressed) MqMotion.arriving(MqMotion.press) else MqMotion.spring(),
        label = "press",
    )
    return s
}

/** The ring that turns while something is on its way. */
@Composable
fun MqSpinner(modifier: Modifier = Modifier, size: Dp = 34.dp, dark: Boolean = false) {
    val turn by rememberInfiniteTransition(label = "spinner").animateFloat(0f, 360f, infiniteRepeatable(tween(800, easing = LinearEasing)), label = "turn")
    val width = if (size < 24.dp) 2.dp else 3.dp
    Canvas(modifier.size(size).clearAndSetSemantics {}) {
        val w = width.toPx()
        val at = Offset(w / 2, w / 2)
        val ring = Size(this.size.width - w, this.size.height - w)
        drawArc(if (dark) Color.Black.copy(alpha = 0.15f) else Color.White.copy(alpha = 0.12f), 0f, 360f, false, at, ring, style = Stroke(w))
        drawArc(if (dark) MqColor.onAccent else MqColor.accent, turn - 90f, 90f, false, at, ring, style = Stroke(w, cap = StrokeCap.Round))
    }
}

enum class ButtonKind { Primary, Glass, Link }

/**
 * The one button (§4): primary (white fill, the one main action per view), glass (secondary) or link.
 * 44 high, or 36 when [small]; the touch area is always at least 48 dp.
 */
@Composable
fun MqButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    kind: ButtonKind = ButtonKind.Glass,
    small: Boolean = false,
    enabled: Boolean = true,
    @DrawableRes icon: Int? = null,
    /** The icon's and the label's own colour, for a button that's switched on. */
    lit: Color? = null,
    sub: String? = null,
    height: Dp = if (small || kind == ButtonKind.Link) MqSize.ctlHSm else MqSize.ctlH,
    /** Working on it: a spinner where the label was, at the same width. */
    busy: Boolean = false,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    val fill by animateColorAsState(
        when (kind) {
            ButtonKind.Primary -> if (pressed) MqColor.primaryFillPressed else MqColor.primaryFill
            ButtonKind.Glass -> if (pressed) MqColor.fill3 else MqColor.fill2
            ButtonKind.Link -> Color.Transparent
        },
        MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "fill",
    )
    val fg = lit ?: when (kind) {
        ButtonKind.Primary -> MqColor.onAccent
        ButtonKind.Glass -> MqColor.text
        ButtonKind.Link -> if (pressed) MqColor.text else MqColor.muted
    }
    val dim by animateFloatAsState(if (enabled || busy) 1f else 0.5f, MqMotion.fading(), label = "enabled")
    Box(
        modifier
            .minimumInteractiveComponentSize()
            .graphicsLayer { scaleX = scale; scaleY = scale; alpha = dim }
            .focusRing(focused, MqShape.full)
            .clip(MqShape.full)
            .background(fill)
            .clickable(interactionSource = source, indication = null, enabled = enabled && !busy, role = Role.Button, onClick = onClick)
            .height(height)
            .padding(horizontal = if (kind == ButtonKind.Link) 0.dp else if (small) MqSpace.sp4 else MqSpace.sp6),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier.alpha(if (busy) 0f else 1f),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
        ) {
            if (icon != null) Icon(painterResource(icon), contentDescription = null, tint = fg, modifier = Modifier.size((if (small) 16.dp else 18.dp) * textScale()))
            Text(text, color = fg, style = if (small) MaterialTheme.typography.labelMedium else MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (sub != null) Text(sub, color = fg.copy(alpha = 0.6f), style = MaterialTheme.typography.bodySmall, maxLines = 1)
        }
        if (busy) MqSpinner(size = 18.dp, dark = kind == ButtonKind.Primary)
    }
}

/**
 * Icon-only controls. [round] is the 44 glass circle beside a title's Play button (`btn round`);
 * otherwise it's the header's `icon-btn` (muted, white when active). Always named; long-press shows the name.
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
    active: Boolean = false,
    on: Boolean? = null,
    onColor: Color = MqColor.accent,
    size: Dp = if (round) MqSize.ctlH else MqSize.ctlHSm,
    iconSize: Dp = 20.dp,
    /** The icon's colour at rest: muted on pages, white over video (the player's controls). */
    restTint: Color = MqColor.muted,
    /** Drawn over the button, such as the ring that fills while a title downloads. */
    over: (@Composable () -> Unit)? = null,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    val tint by animateColorAsState(
        when {
            on == true -> onColor
            active || pressed || round -> MqColor.text
            else -> restTint
        },
        MqMotion.fading(), label = "tint",
    )
    val fill by animateColorAsState(
        when {
            round -> if (pressed) MqColor.fill3 else MqColor.fill2
            active || pressed -> MqColor.fill2
            else -> MqColor.fill2.copy(alpha = 0f)
        },
        MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "fill",
    )
    val pop = remember { Animatable(1f) }
    val was = remember { booleanArrayOf(on == true) }
    val reduced = LocalReducedMotion.current
    LaunchedEffect(on) {
        if (on == true && !was[0] && !reduced) {
            pop.snapTo(0.4f)
            pop.animateTo(1f, MqMotion.spring())
        }
        was[0] = on == true
    }
    // The tooltip puts a box of its own round the button, so where the button goes has to be said outside it.
    Box(modifier, contentAlignment = Alignment.Center) {
        TooltipBox(
            positionProvider = TooltipDefaults.rememberPlainTooltipPositionProvider(),
            tooltip = { PlainTooltip(containerColor = MqColor.surfaceSolid, contentColor = MqColor.text) { Text(label) } },
            state = rememberTooltipState(),
        ) {
            Box(
                Modifier
                    .minimumInteractiveComponentSize()
                    .graphicsLayer { scaleX = scale; scaleY = scale }
                    .focusRing(focused, MqShape.full)
                    .size(size)
                    .clip(MqShape.full)
                    .background(fill)
                    .clickable(interactionSource = source, indication = null, role = Role.Button, onClick = onClick)
                    .semantics {
                        contentDescription = label
                        if (on != null) stateDescription = if (on) "On" else "Off"
                    },
                contentAlignment = Alignment.Center,
            ) {
                Icon(painterResource(icon), contentDescription = null, tint = tint, modifier = Modifier.size(iconSize).graphicsLayer { scaleX = pop.value; scaleY = pop.value })
                over?.invoke()
            }
        }
    }
}

/** How far a download is, round its button (`dl-ring`): it goes on smoothly from one report to the next. */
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

/** Chip (§4): a capsule that's on or off (filled when on), or, with [on] null, one that does something. */
@Composable
fun MqChip(text: String, on: Boolean?, onClick: () -> Unit, modifier: Modifier = Modifier, @DrawableRes icon: Int? = null) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    val fill by animateColorAsState(if (on == true) MqColor.accent else if (pressed) MqColor.fill2 else MqColor.fill, MqMotion.fading(), label = "fill")
    val edge by animateColorAsState(if (on == true) MqColor.accent else MqColor.line, MqMotion.fading(), label = "edge")
    val fg by animateColorAsState(if (on == true) MqColor.onAccent else if (pressed) MqColor.text else MqColor.muted, MqMotion.fading(), label = "text")
    Row(
        modifier
            .minimumInteractiveComponentSize()
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .focusRing(focused, MqShape.full)
            .height(MqSize.ctlH)
            .clip(MqShape.full)
            .background(fill)
            .border(1.dp, edge, MqShape.full)
            .then(
                if (on != null) Modifier.toggleable(value = on, interactionSource = source, indication = null, role = Role.Switch, onValueChange = { onClick() })
                else Modifier.clickable(interactionSource = source, indication = null, role = Role.Button, onClick = onClick),
            )
            .padding(horizontal = MqSpace.sp4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
    ) {
        if (icon != null) Icon(painterResource(icon), contentDescription = null, tint = fg, modifier = Modifier.size(16.dp * textScale()))
        Text(text, color = fg, style = MaterialTheme.typography.labelMedium.copy(fontSize = MqType.md), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** One tab of a row whose highlight glides ([glides]): a 36 high capsule, muted until it's chosen. */
@Composable
fun MqTab(
    text: String,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    /** A small icon after the name, such as the tick on a watched season. */
    @DrawableRes trailing: Int? = null,
    /** What [trailing] means, for screen readers. */
    trailingLabel: String? = null,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val tint by animateColorAsState(if (active || pressed) MqColor.text else MqColor.muted, MqMotion.fading(), label = "tab")
    Row(
        modifier
            .focusRing(focused, MqShape.full)
            .height(MqSize.ctlHSm)
            .clip(MqShape.full)
            .selectable(selected = active, interactionSource = source, indication = null, role = Role.Tab, onClick = onClick)
            .padding(horizontal = MqSpace.sp4),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, color = tint, style = MaterialTheme.typography.labelMedium, maxLines = 1)
        if (trailing != null) {
            Spacer(Modifier.width(6.dp))
            Icon(painterResource(trailing), contentDescription = trailingLabel, tint = MqColor.accent, modifier = Modifier.size(12.dp))
        }
    }
}

/** A choice between a few options, all of them in view (Button / Automatic / Off): the highlight glides to the chosen one. */
@Composable
fun MqSegmented(label: String, options: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    val choices = remember { Choices() }
    Row(
        modifier
            .fillMaxWidth()
            .height(MqSize.ctlH)
            .clip(MqShape.full)
            .background(MqColor.fill)
            .border(1.dp, MqColor.line, MqShape.full)
            .padding(MqSpace.sp1)
            .glides(choices, selected, MqColor.fill3)
            .selectableGroup()
            .semantics { contentDescription = label },
    ) {
        options.forEachIndexed { i, o ->
            val source = remember { MutableInteractionSource() }
            val focused by source.collectIsFocusedAsState()
            val tint by animateColorAsState(if (i == selected) MqColor.text else MqColor.muted, MqMotion.fading(), label = "option")
            Box(
                Modifier
                    .weight(1f)
                    .height(MqSize.ctlHSm)
                    .choice(choices, i)
                    .focusRing(focused, MqShape.full)
                    .clip(MqShape.full)
                    .selectable(selected = i == selected, interactionSource = source, indication = null, role = Role.RadioButton) { onSelect(i) },
                contentAlignment = Alignment.Center,
            ) {
                Text(o, color = tint, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** What every field looks like: a 44 high capsule, with an accent edge and halo while it's typed in. */
@Composable
private fun Modifier.field(focused: Boolean, fill: Color = MqColor.fill): Modifier {
    val lit by animateFloatAsState(if (focused) 1f else 0f, MqMotion.fading(), label = "focus")
    val edge by animateColorAsState(if (focused) MqColor.accentLine else MqColor.line, MqMotion.fading(), label = "edge")
    val back by animateColorAsState(if (focused) MqColor.fill.copy(alpha = 0.1f) else fill, MqMotion.fading(), label = "fill")
    return drawWithContent {
        if (lit > 0f) {
            val out = 3.dp.toPx()
            drawRoundRect(
                MqColor.accentSoft, Offset(-out / 2, -out / 2), Size(size.width + out, size.height + out),
                CornerRadius((size.height + out) / 2), alpha = lit, style = Stroke(out),
            )
        }
        drawContent()
    }
        .height(MqSize.ctlH)
        .clip(MqShape.full)
        .background(back)
        .border(1.dp, edge, MqShape.full)
}

/** Text field (§4): 44 high capsule, 20 dp side padding, accent ring while focused. */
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
) {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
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
        singleLine = true,
        interactionSource = source,
        textStyle = TextStyle(color = MqColor.text, fontSize = MqType.md),
        cursorBrush = SolidColor(MqColor.accent),
        visualTransformation = if (password && !revealed) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else keyboardType, imeAction = imeAction, autoCorrectEnabled = false),
        keyboardActions = if (onIme != null) KeyboardActions(onAny = { onIme() }) else KeyboardActions.Default,
        modifier = modifier
            .alpha(if (enabled) 1f else 0.5f)
            .semantics {
                contentDescription = label
                if (autofill != null) contentType = autofill
            },
        decorationBox = { inner ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .field(focused)
                    .padding(start = if (leading != null) MqSpace.sp4 else MqSpace.sp5, end = if (trailing != null) MqSpace.sp1 else MqSpace.sp5),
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

/**
 * Select (§4): a field showing the current choice, which opens a menu under it. With [showLabel],
 * [label] sits above it, for choices that don't name themselves ("English - SRT" could be audio or
 * subtitles).
 */
@Composable
fun MqSelect(
    label: String,
    options: List<String>,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    /** Where the label shows; screen readers always get it. */
    labelAt: LabelAt = LabelAt.Nowhere,
    /** Over artwork the field is darker, so its text stays readable. */
    overArt: Boolean = false,
) {
    var open by remember { mutableStateOf(false) }
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    val pressed by source.collectIsHeldAsState()
    val now = options.getOrElse(selected) { label }
    val inside = if (labelAt == LabelAt.Inside) 88.dp * textScale() else 0.dp
    Column(modifier, verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
        if (labelAt == LabelAt.Above) {
            // Screen readers get the label with the choice, from the field.
            Text(
                label, color = MqColor.muted, fontSize = MqType.xs2, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(start = MqSpace.sp1).clearAndSetSemantics {},
            )
        }
        Box {
            Row(
                Modifier
                    .fillMaxWidth()
                    .field(focused || open, if (pressed) MqColor.fill2 else if (overArt) SelectOverArt else MqColor.fill)
                    .clickable(interactionSource = source, indication = null, role = Role.DropdownList) { open = true }
                    .semantics(mergeDescendants = true) { contentDescription = "$label: $now" }
                    .padding(start = MqSpace.sp5, end = MqSpace.sp4),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // The same width for each, so what's chosen lines up from one to the next.
                if (inside > 0.dp) Text(label, color = MqColor.muted, fontSize = MqType.sm, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.width(inside))
                Text(now, color = MqColor.text, fontSize = if (overArt) MqType.sm else MqType.md, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(MqSpace.sp2))
                val turn by animateFloatAsState(if (open) 270f else 90f, MqMotion.spring(), label = "chevron")
                Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(16.dp).rotate(turn))
            }
            // The choices come up under the one that's chosen.
            MqMenu(open, onDismiss = { open = false }, start = if (inside > 0.dp) inside + MqSpace.sp2 else 0.dp) {
                options.forEachIndexed { i, o ->
                    MqMenuItem(o, onClick = { open = false; if (i != selected) onSelect(i) }, checked = i == selected)
                }
            }
        }
    }
}

enum class LabelAt { Nowhere, Above, Inside }

private val SelectOverArt = Color(0x9914161C)

/** Menu (§4): `surface-solid`, `r-md`. Items are 48 dp touch targets. */
@Composable
fun MqMenu(expanded: Boolean, onDismiss: () -> Unit, start: Dp = 0.dp, content: @Composable () -> Unit) {
    DropdownMenu(
        expanded = expanded,
        onDismissRequest = onDismiss,
        offset = DpOffset(start, MqSpace.sp1),
        shape = MqShape.md,
        containerColor = MqColor.surfaceSolid,
        border = androidx.compose.foundation.BorderStroke(1.dp, MqColor.line),
    ) { content() }
}

@Composable
fun MqMenuItem(text: String, onClick: () -> Unit, @DrawableRes icon: Int? = null, checked: Boolean = false) {
    DropdownMenuItem(
        text = { Text(text, color = MqColor.text, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        onClick = onClick,
        leadingIcon = icon?.let { { Icon(painterResource(it), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(18.dp)) } },
        trailingIcon = if (checked) {
            { Icon(painterResource(R.drawable.ic_checkmark), contentDescription = "Selected", tint = MqColor.accent, modifier = Modifier.size(18.dp)) }
        } else null,
    )
}

/** Switch (§4): for settings that apply immediately; the whole row is the target. */
@Composable
fun MqSwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier, hint: String? = null) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = MqSize.touch)
            .focusRing(focused, MqShape.xs)
            .toggleable(value = checked, interactionSource = source, indication = null, role = Role.Switch, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val on by animateFloatAsState(if (checked) 1f else 0f, MqMotion.spring(), label = "switch")
        val track by animateColorAsState(if (checked) MqColor.accent else Color.White.copy(alpha = 0.18f), MqMotion.fading(), label = "track")
        // The knob leans the way it's about to go.
        val wide by animateFloatAsState(if (pressed) 21f else 18f, MqMotion.arriving(MqMotion.fast), label = "knob")
        Canvas(Modifier.size(42.dp, 24.dp)) {
            drawRoundRect(track, cornerRadius = CornerRadius(size.height / 2))
            val w = wide.dp.toPx()
            val inset = 3.dp.toPx()
            val x = lerp(inset, size.width - inset - w, on)
            drawRoundRect(Color.White, Offset(x, inset), Size(w, size.height - inset * 2), CornerRadius(size.height / 2 - inset))
        }
        Spacer(Modifier.width(MqSpace.sp3))
        Column(Modifier.weight(1f)) {
            Text(label, color = MqColor.text, style = MaterialTheme.typography.bodyLarge)
            if (hint != null) Text(hint, color = MqColor.muted, style = MaterialTheme.typography.bodySmall)
        }
    }
}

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
    lit: Color = Color.Transparent,
    content: @Composable () -> Unit,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val s = pressScale(pressed, scale)
    val light by animateFloatAsState(if (pressed) 1f else 0f, MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "lit")
    Box(
        modifier
            .graphicsLayer { scaleX = s; scaleY = s }
            .focusRing(focused, shape)
            .clip(shape)
            .drawWithContent {
                if (light > 0f && lit != Color.Transparent) drawRect(lit, alpha = light)
                drawContent()
            }
            .combinedClickable(
                interactionSource = source,
                indication = null,
                role = Role.Button,
                onClick = onClick,
                onLongClick = onLongClick,
                onLongClickLabel = longClickLabel,
            )
            .then(if (label != null) Modifier.semantics { contentDescription = label } else Modifier),
    ) { content() }
}
