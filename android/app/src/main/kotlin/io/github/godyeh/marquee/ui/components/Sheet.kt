package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Stable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.LocalPageFocus
import io.github.godyeh.marquee.ui.SheetControls
import io.github.godyeh.marquee.ui.solidGlass
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
import kotlinx.coroutines.launch

/** An open sheet: [close] slides it away, then does what was chosen. */
@Stable
class SheetScope internal constructor(private val closing: (() -> Unit) -> Unit) {
    fun close(then: () -> Unit = {}) = closing(then)
}

/**
 * A sheet (§4): what a menu is on a touch screen. It floats at the bottom, 8 dp from the edges, over
 * a dimmed page; [title] says what it's for. A swipe down, a tap beside it or Back closes it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MqSheet(title: String?, onDismiss: () -> Unit, content: @Composable ColumnScope.(SheetScope) -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val sheet = remember(state) {
        SheetScope { then ->
            scope.launch { state.hide() }.invokeOnCompletion {
                onDismiss()
                then()
            }
        }
    }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = state,
        sheetMaxWidth = 520.dp,
        containerColor = Color.Transparent,
        contentColor = MqColor.text,
        shape = RectangleShape,
        tonalElevation = 0.dp,
        dragHandle = null,
        scrimColor = MqColor.behindSheet,
        contentWindowInsets = { WindowInsets(0) },
    ) {
        SheetControls()
        Column(
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(start = MqSpace.sp2, end = MqSpace.sp2, top = MqSpace.sp6, bottom = MqSpace.sp2)
                .solidGlass(MqShape.sheet, high = true)
                .verticalScroll(rememberScrollState())
                .padding(MqSize.inset),
        ) {
            if (title != null) {
                Text(
                    title,
                    color = MqColor.muted,
                    fontSize = MqType.sm,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(start = MqSpace.sp5, end = MqSpace.sp5, top = 14.dp, bottom = MqSpace.sp2).semantics { heading() },
                )
            }
            CompositionLocalProvider(LocalPageFocus provides null) { content(sheet) }
        }
    }
}

/** An item's corners: the sheet's, less the 4 dp between them. */
private val SheetItemShape = RoundedCornerShape(24.dp)

/** One thing a sheet can do: 48 high, an icon and its name. [icon] is null where there's none, but its place stays. */
@Composable
fun SheetItem(text: String, @DrawableRes icon: Int?, danger: Boolean = false, sub: String? = null, onClick: () -> Unit) =
    MenuRow(text, icon, if (danger) MqColor.danger else MqColor.muted, if (danger) MqColor.danger else MqColor.text, SheetItemShape, false, sub, onClick = onClick)

/** One of a sheet's choices. The tick has its place on every line, so the words line up. */
@Composable
fun SheetChoice(text: String, chosen: Boolean, sub: String? = null, onClick: () -> Unit) =
    MenuRow(text, if (chosen) R.drawable.ic_check else null, MqColor.accent, MqColor.text, SheetItemShape, chosen, sub, Modifier.semantics { selected = chosen }, onClick)

/** A line of a menu or a sheet. */
@Composable
internal fun MenuRow(
    text: String,
    @DrawableRes icon: Int?,
    iconColor: Color,
    color: Color,
    shape: RoundedCornerShape,
    strong: Boolean,
    sub: String?,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Pressable(onClick = onClick, label = null, shape = shape, scale = 1f, lit = MqColor.fill2, ring = Ring.Inside, modifier = modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = MqSpace.sp4, end = MqSpace.sp5, top = MqSpace.sp1, bottom = MqSpace.sp1),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
        ) {
            val size = Modifier.size(20.dp * textScale())
            if (icon != null) Icon(painterResource(icon), contentDescription = null, tint = iconColor, modifier = size) else Spacer(size)
            Text(
                text, color = color, fontSize = MqType.md, fontWeight = if (strong) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            if (sub != null) Text(sub, color = MqColor.muted, fontSize = MqType.xs, maxLines = 1)
        }
    }
}

/** The line between groups of a sheet's items. */
@Composable
fun SheetLine() {
    Box(Modifier.fillMaxWidth().padding(horizontal = MqSpace.sp3, vertical = MqSpace.sp1).height(1.dp).background(MqColor.line))
}
