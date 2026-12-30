package io.github.godyeh.marquee.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.keepsFocus
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

/*
 * Rows that belong together (docs/STANDARDS.md §4), the counterpart of src/components/Group.tsx: a soft panel
 * without an edge, a hairline only between two rows, what a row is about at the left and what you do with it
 * at the right.
 */

/** A group with its [title] over it and, under it, a [note] on what it does. */
@Composable
fun MqGroup(title: String?, modifier: Modifier = Modifier, note: String? = null, content: @Composable () -> Unit) {
    Column(modifier) {
        if (title != null) {
            Text(title, style = MaterialTheme.typography.headlineSmall, color = MqColor.text, modifier = Modifier.padding(bottom = MqSpace.sp3).semantics { heading() })
        }
        Rows(content = content)
        if (note != null) Text(note, color = MqColor.muted, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(start = MqSpace.sp5, end = MqSpace.sp5, top = 10.dp))
    }
}

/** The panel itself: what's in it one under the other, with a hairline between. Something with no height isn't there. */
@Composable
fun Rows(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    var lines by remember { mutableStateOf(emptyList<Int>()) }
    Layout(
        content,
        modifier.fillMaxWidth().clip(MqShape.box).drawWithContent {
            drawRect(MqColor.panel)
            drawContent()
            val side = MqSpace.sp5.toPx()
            for (y in lines) drawRect(MqColor.line, Offset(side, y.toFloat()), Size(size.width - side * 2, 1.dp.toPx()))
        },
    ) { all, space ->
        val placed = all.map { it.measure(space.copy(minHeight = 0)) }
        val between = ArrayList<Int>()
        var y = 0
        for (p in placed) {
            if (p.height > 0 && y > 0) between += y
            y += p.height
        }
        if (between != lines) lines = between
        layout(space.maxWidth, y) {
            var at = 0
            for (p in placed) {
                p.place(0, at)
                at += p.height
            }
        }
    }
}

/** One row: [label] and what goes with it at the left, its [control] at the right. With [onClick] the whole row is pressed. */
@Composable
fun GroupRow(
    label: String,
    modifier: Modifier = Modifier,
    sub: String? = null,
    facts: List<String?>? = null,
    subColor: Color = MqColor.muted,
    height: Dp = 56.dp,
    onClick: (() -> Unit)? = null,
    before: (@Composable () -> Unit)? = null,
    control: (@Composable () -> Unit)? = null,
) {
    val source = remember { MutableInteractionSource() }
    Row(
        modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.keepsFocus(label).rowPress(source).clickable(interactionSource = source, indication = null, role = Role.Button, onClick = onClick) else Modifier)
            .heightIn(min = height)
            .padding(start = MqSpace.sp5, end = MqSpace.sp4, top = if (height < 56.dp) MqSpace.sp2 else 10.dp, bottom = if (height < 56.dp) MqSpace.sp2 else 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
    ) {
        before?.invoke()
        RowWords(label, sub, facts, subColor, Modifier.weight(1f))
        control?.invoke()
    }
}

/** A row that opens a page with more of them. [value] is what's chosen there, or that something there isn't as it was. */
@Composable
fun PageRow(label: String, sub: String? = null, value: String? = null, onClick: () -> Unit) = GroupRow(label, sub = sub, onClick = onClick) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
        if (value != null) Text(value, color = MqColor.muted, fontSize = MqType.md, textAlign = TextAlign.End, modifier = Modifier.widthIn(max = 160.dp))
        Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(18.dp))
    }
}

/** A row that's on or off: the whole row is the switch. */
@Composable
fun MqSwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier, sub: String? = null) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    Row(
        modifier
            .fillMaxWidth()
            .keepsFocus(label)
            .rowPress(source)
            .toggleable(value = checked, interactionSource = source, indication = null, role = Role.Switch, onValueChange = onChange)
            .heightIn(min = 56.dp)
            .padding(start = MqSpace.sp5, end = MqSpace.sp4, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RowWords(label, sub, null, MqColor.muted, Modifier.weight(1f))
        Spacer(Modifier.width(MqSpace.sp4))
        MqSwitch(checked, pressed)
    }
}

@Composable
private fun RowWords(label: String, sub: String?, facts: List<String?>?, subColor: Color, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, color = MqColor.text, fontSize = MqType.md)
        if (sub != null) Text(sub, color = subColor, style = MaterialTheme.typography.bodySmall)
        // Each of them stays whole: a server's address isn't broken off in the middle.
        if (facts != null) Facts(facts.mapIndexed { i, f -> f?.let { Fact("$i", it) } }, color = subColor, size = MaterialTheme.typography.bodySmall.fontSize, weight = FontWeight.Normal)
    }
}

/** A row lights up while it's pressed, a little under a pointer, and shows where the keyboard is. */
@Composable
internal fun Modifier.rowPress(source: MutableInteractionSource): Modifier {
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    return drawBehind { if (pressed) drawRect(MqColor.panel2) else if (hovered) drawRect(MqColor.panel) }.focusRing(focused, MqShape.box, inside = true)
}
