package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PlainTooltip
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.TooltipDefaults
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

/** 2 dp `focus` ring, 2 dp outside the control, only while it has keyboard / D-pad focus (§7). */
fun Modifier.focusRing(focused: Boolean, shape: Shape): Modifier = drawWithContent {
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
        translate(-out, -out) { drawOutline(outline, MqColor.focus, style = Stroke(stroke)) }
    }
}

/** Pressed controls shrink to 0.97 over 150 ms, unless reduced motion is on (§2.6). */
@Composable
fun pressScale(pressed: Boolean): Float {
    val reduced = LocalReducedMotion.current
    val s by animateFloatAsState(
        if (pressed && !reduced) MqMotion.pressScale else 1f,
        tween(MqMotion.press, easing = MqMotion.ease),
        label = "press",
    )
    return s
}

enum class ButtonKind { Primary, Glass, Link }

/**
 * The one button (§4): primary (white fill, the one main action per view), glass (secondary) or link.
 * 44 high, or 36 when [small]; the touch area is always at least 48 dp.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MqButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    kind: ButtonKind = ButtonKind.Glass,
    small: Boolean = false,
    enabled: Boolean = true,
    @DrawableRes icon: Int? = null,
    sub: String? = null,
    /** Ends with a down chevron, for a button that opens a menu (a select), like the desktop's. */
    dropdown: Boolean = false,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    val fill = when (kind) {
        ButtonKind.Primary -> if (pressed) MqColor.primaryFillPressed else MqColor.primaryFill
        ButtonKind.Glass -> if (pressed) MqColor.glassPressed else MqColor.glass
        ButtonKind.Link -> Color.Transparent
    }
    val fg = when (kind) {
        ButtonKind.Primary -> MqColor.onAccent
        ButtonKind.Glass -> MqColor.text
        ButtonKind.Link -> if (pressed) MqColor.text else MqColor.muted
    }
    Box(
        modifier
            .minimumInteractiveComponentSize()
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .alpha(if (enabled) 1f else 0.5f)
            .focusRing(focused, MqShape.full)
            .clip(MqShape.full)
            .background(fill)
            .combinedClickable(interactionSource = source, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
            .height(if (kind == ButtonKind.Link) MqSize.ctlHSm else if (small) MqSize.ctlHSm else MqSize.ctlH)
            .padding(horizontal = if (kind == ButtonKind.Link) 0.dp else if (small) MqSpace.sp4 else MqSpace.sp6),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
            if (icon != null) Icon(painterResource(icon), contentDescription = null, tint = fg, modifier = Modifier.size(18.dp))
            Text(text, color = fg, style = if (small) MaterialTheme.typography.labelMedium else MaterialTheme.typography.labelLarge, maxLines = 1)
            if (sub != null) Text(sub, color = fg.copy(alpha = 0.6f), style = MaterialTheme.typography.bodySmall, maxLines = 1)
            if (dropdown) Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = fg.copy(alpha = 0.6f), modifier = Modifier.size(16.dp).rotate(90f))
        }
    }
}

/**
 * Icon-only controls. [round] is the 44 glass circle beside a title's Play button (`btn round`);
 * otherwise it's the 36 header `icon-btn` (muted, white when active). Always named; long-press shows the name.
 * [on] makes it a toggle that reports its state to accessibility services.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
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
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    val tint = when {
        on == true -> onColor
        active || pressed || round -> MqColor.text
        else -> restTint
    }
    val fill = when {
        round -> if (pressed) MqColor.glassPressed else MqColor.glass
        active || pressed -> MqColor.tabActive
        else -> Color.Transparent
    }
    TooltipBox(
        positionProvider = TooltipDefaults.rememberPlainTooltipPositionProvider(),
        tooltip = { PlainTooltip(containerColor = MqColor.surfaceSolid, contentColor = MqColor.text) { Text(label) } },
        state = rememberTooltipState(),
    ) {
        Box(
            modifier
                .minimumInteractiveComponentSize()
                .graphicsLayer { scaleX = scale; scaleY = scale }
                .focusRing(focused, MqShape.full)
                .size(size)
                .clip(MqShape.full)
                .background(fill)
                .combinedClickable(interactionSource = source, indication = null, role = Role.Button, onClick = onClick)
                .semantics {
                    contentDescription = label
                    if (on != null) stateDescription = if (on) "On" else "Off"
                },
            contentAlignment = Alignment.Center,
        ) {
            Icon(painterResource(icon), contentDescription = null, tint = tint, modifier = Modifier.size(iconSize))
        }
    }
}

/** Toggle chip (§4): capsule, accent fill when on, reports pressed state. */
@Composable
fun MqChip(text: String, on: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    Box(
        modifier
            .minimumInteractiveComponentSize()
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .focusRing(focused, MqShape.full)
            .height(MqSize.ctlH)
            .clip(MqShape.full)
            .background(if (on) MqColor.accent else if (pressed) MqColor.chipPressed else MqColor.chip)
            .border(1.dp, if (on) MqColor.accent else MqColor.line, MqShape.full)
            .toggleable(value = on, interactionSource = source, indication = null, role = Role.Switch, onValueChange = { onClick() })
            .padding(horizontal = MqSpace.sp4),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, color = if (on) MqColor.onAccent else MqColor.text, style = MaterialTheme.typography.labelMedium)
    }
}

/** Header tab (36 high capsule, muted; active gets a light fill). */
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
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    Box(
        modifier
            .minimumInteractiveComponentSize()
            .focusRing(focused, MqShape.full)
            .height(MqSize.ctlHSm)
            .clip(MqShape.full)
            .background(if (active) MqColor.tabActive else Color.Transparent)
            .selectable(selected = active, interactionSource = source, indication = null, role = Role.Tab, onClick = onClick)
            .padding(horizontal = MqSpace.sp4),
        contentAlignment = Alignment.Center,
    ) {
        val tint = if (active || pressed) MqColor.text else MqColor.muted
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(text, color = tint, style = MaterialTheme.typography.labelMedium, maxLines = 1)
            if (trailing != null) {
                Spacer(Modifier.width(6.dp))
                Icon(painterResource(trailing), contentDescription = trailingLabel, tint = tint, modifier = Modifier.size(12.dp))
            }
        }
    }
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
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Next,
    /** What the keyboard's action key does. Without one it does the usual: Next moves to the next field, Done closes the keyboard. */
    onIme: (() -> Unit)? = null,
    enabled: Boolean = true,
    /** Shown before the text, such as Search's magnifier. */
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = enabled,
        singleLine = true,
        interactionSource = source,
        textStyle = TextStyle(color = MqColor.text, fontSize = MqType.md),
        cursorBrush = SolidColor(MqColor.accent),
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else keyboardType, imeAction = imeAction, autoCorrectEnabled = false),
        keyboardActions = if (onIme != null) KeyboardActions(onAny = { onIme() }) else KeyboardActions.Default,
        modifier = modifier
            .alpha(if (enabled) 1f else 0.5f)
            .focusRing(focused, MqShape.full)
            .semantics { contentDescription = label },
        decorationBox = { inner ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .height(MqSize.ctlH)
                    .clip(MqShape.full)
                    .background(if (focused) MqColor.panel2 else MqColor.panel)
                    .border(1.dp, MqColor.line, MqShape.full)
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
 * Select (§4): a capsule showing the current choice; opens a `surface-solid` menu. With
 * [showLabel], [label] sits above it in small capitals, for choices that don't name themselves
 * ("English - SRT" could be audio or subtitles).
 */
@Composable
fun MqSelect(label: String, options: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier, showLabel: Boolean = false) {
    var open by remember { mutableStateOf(false) }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
        // Screen readers get the label with the choice, from the button.
        if (showLabel) Text(label.uppercase(), color = MqColor.muted, style = MaterialTheme.typography.labelSmall, modifier = Modifier.clearAndSetSemantics {})
        Box {
            MqButton(
                text = options.getOrElse(selected) { label },
                onClick = { open = true },
                kind = ButtonKind.Glass,
                dropdown = true,
                modifier = Modifier.semantics { contentDescription = "$label: ${options.getOrElse(selected) { "" }}" },
            )
            MqMenu(open, onDismiss = { open = false }) {
                options.forEachIndexed { i, o ->
                    MqMenuItem(o, onClick = { open = false; onSelect(i) }, checked = i == selected)
                }
            }
        }
    }
}

/** Menu (§4): `surface-solid`, `r-md`. Items are 48 dp touch targets. */
@Composable
fun MqMenu(expanded: Boolean, onDismiss: () -> Unit, content: @Composable () -> Unit) {
    DropdownMenu(
        expanded = expanded,
        onDismissRequest = onDismiss,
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
fun MqSwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier) {
    val source = remember { MutableInteractionSource() }
    Row(
        modifier
            .fillMaxWidth()
            .toggleable(value = checked, interactionSource = source, indication = null, role = Role.Switch, onValueChange = onChange)
            .padding(vertical = MqSpace.sp1),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, color = MqColor.text2, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(MqSpace.sp3))
        Switch(
            checked = checked,
            onCheckedChange = null,
            colors = SwitchDefaults.colors(
                checkedThumbColor = MqColor.onAccent,
                checkedTrackColor = MqColor.accent,
                checkedBorderColor = MqColor.accent,
                uncheckedThumbColor = MqColor.muted,
                uncheckedTrackColor = MqColor.panel2,
                uncheckedBorderColor = MqColor.line,
            ),
        )
    }
}

/**
 * Anything tappable that isn't one of the controls above (cards, tiles, rows): press scale, focus
 * ring, a name for screen readers, and long-press for the actions menu where one exists (§4, §7).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Pressable(
    onClick: () -> Unit,
    label: String?,
    modifier: Modifier = Modifier,
    shape: Shape = MqShape.full,
    onLongClick: (() -> Unit)? = null,
    longClickLabel: String? = null,
    content: @Composable () -> Unit,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    Box(
        modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .focusRing(focused, shape)
            .clip(shape)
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
