package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.keepsFocus
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale

/*
 * One of several (docs/STANDARDS.md §4), the counterpart of src/components/Picker.tsx: it says what's chosen,
 * and opens the choices with a tick at that one, in a sheet on a phone and in a menu under it on a tablet.
 */

/** A small capsule: after an [icon] or, when [named], a word for what it's about, what's chosen. */
@Composable
fun MqPicker(
    label: String,
    options: List<String>,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    @DrawableRes icon: Int? = null,
    named: Boolean = false,
    maxWidth: Dp = 320.dp,
) {
    var open by remember { mutableStateOf(false) }
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    val pressed by source.collectIsHeldAsState()
    val scale = pressScale(pressed, rest = grown(focused))
    val hovered by source.collectIsHoveredAsState()
    val fill by animateColorAsState(if (pressed || hovered || open) MqColor.fill3 else MqColor.fill2, MqMotion.fading(), label = "fill")
    val now = options.getOrElse(selected) { "" }
    Box(modifier.widthIn(max = maxWidth)) {
        Row(
            Modifier
                .keepsFocus(label)
                .graphicsLayer { scaleX = scale; scaleY = scale }
                .focusRing(focused, MqShape.full)
                .height(MqSize.ctlHSm)
                .clip(MqShape.full)
                .background(fill)
                .clickable(interactionSource = source, indication = null, role = Role.DropdownList) { open = true }
                .semantics(mergeDescendants = true) { contentDescription = "$label: $now" }
                .padding(start = MqSpace.sp4, end = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
        ) {
            if (icon != null) Icon(painterResource(icon), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(16.dp * textScale()))
            if (named) Text(label, color = MqColor.muted, fontSize = MqType.sm, fontWeight = FontWeight.Medium, maxLines = 1, modifier = Modifier.clearAndSetSemantics {})
            Text(
                now, color = MqColor.text, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).clearAndSetSemantics {},
            )
            Arrows()
        }
        Choosing(open, label, options, selected, onSelect) { open = false }
    }
}

/** The same as a row of a group ([Rows]): what it's about at the left, what's chosen at the right. */
@Composable
fun PickerRow(label: String, options: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier, height: Dp = 48.dp) {
    var open by remember { mutableStateOf(false) }
    val source = remember { MutableInteractionSource() }
    val now = options.getOrElse(selected) { "" }
    Box(modifier) {
        Row(
            Modifier
                .fillMaxWidth()
                .keepsFocus(label)
                .rowPress(source)
                .clickable(interactionSource = source, indication = null, role = Role.DropdownList) { open = true }
                .semantics(mergeDescendants = true) { contentDescription = "$label: $now" }
                .heightIn(min = height)
                .padding(start = MqSpace.sp5, end = MqSpace.sp4, top = MqSpace.sp2, bottom = MqSpace.sp2),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2),
        ) {
            Text(label, color = MqColor.text, fontSize = MqType.md, maxLines = 1, modifier = Modifier.clearAndSetSemantics {})
            Text(
                now, color = MqColor.muted, fontSize = MqType.md, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.End,
                modifier = Modifier.weight(1f).clearAndSetSemantics {},
            )
            Arrows()
        }
        // From the right, where the choice is.
        Box(Modifier.align(Alignment.BottomEnd)) { Choosing(open, label, options, selected, onSelect) { open = false } }
    }
}

/** A row that only says something, as the ones round it do: a [value] at the right, or null while it's on its way. */
@Composable
fun ValueRow(label: String, value: String?, height: Dp = 48.dp) {
    Row(
        // In line with the arrows of the rows that can be opened.
        Modifier.fillMaxWidth().heightIn(min = height).padding(horizontal = MqSpace.sp5, vertical = MqSpace.sp2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
    ) {
        Text(label, color = MqColor.text, fontSize = MqType.md, maxLines = 1)
        if (value != null) Text(value, color = MqColor.muted, fontSize = MqType.md, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
        else {
            Spacer(Modifier.weight(1f))
            SkeletonBox(Modifier.width(120.dp).height(12.dp))
        }
    }
}

/** The arrows that say there's more to choose from. */
@Composable
private fun Arrows() = Icon(painterResource(R.drawable.ic_chevrons), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(16.dp * textScale()))

@Composable
private fun Choosing(open: Boolean, label: String, options: List<String>, selected: Int, onSelect: (Int) -> Unit, onClose: () -> Unit) {
    if (LocalMqLayout.current.compact) {
        if (!open) return
        // As it was when it opened: what's chosen shouldn't move the tick while the sheet leaves.
        val was = remember { selected }
        MqSheet(label, onClose) { sheet ->
            options.forEachIndexed { i, o ->
                val here = remember { BringIntoViewRequester() }
                Box(Modifier.bringIntoViewRequester(here)) { SheetChoice(o, i == was) { sheet.close { if (i != selected) onSelect(i) } } }
                if (i == was) LaunchedEffect(Unit) { here.bringIntoView() }
            }
        }
        return
    }
    MqDropdown(open, onClose) {
        options.forEachIndexed { i, o ->
            MenuRow(
                o, if (i == selected) R.drawable.ic_check else null, MqColor.accent, MqColor.text, MenuItemShape, i == selected, null,
                Modifier.padding(horizontal = MqSize.inset).semantics { role = Role.RadioButton; this.selected = i == selected },
            ) { onClose(); if (i != selected) onSelect(i) }
        }
    }
}

/** A menu under what opens it, on a tablet. */
@Composable
internal fun MqDropdown(open: Boolean, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) = DropdownMenu(
    expanded = open,
    onDismissRequest = onClose,
    offset = DpOffset(0.dp, 6.dp),
    shape = MqShape.box,
    containerColor = MqColor.glassSolid,
    tonalElevation = 0.dp,
    shadowElevation = 16.dp,
    border = BorderStroke(0.5.dp, MqColor.glassEdge),
    modifier = Modifier.widthIn(min = 220.dp, max = 420.dp),
    content = content,
)

/** A menu's corners, less the 4 dp between them. */
internal val MenuItemShape = RoundedCornerShape(18.dp)
