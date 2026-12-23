package io.github.godyeh.marquee.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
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
        containerColor = Color.Transparent,
        contentColor = MqColor.text,
        shape = RectangleShape,
        tonalElevation = 0.dp,
        dragHandle = null,
        scrimColor = MqColor.behindSheet,
        contentWindowInsets = { WindowInsets(0) },
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(start = MqSpace.sp2, end = MqSpace.sp2, bottom = MqSpace.sp2)
                .clip(MqShape.lg)
                .background(MqColor.surfaceSolid)
                .border(1.dp, MqColor.line, MqShape.lg)
                .verticalScroll(rememberScrollState())
                .padding(MqSpace.sp1),
        ) {
            if (title != null) {
                Text(
                    title,
                    color = MqColor.muted,
                    fontSize = MqType.sm,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(start = MqSpace.sp4, end = MqSpace.sp4, top = MqSpace.sp3, bottom = MqSpace.sp2).semantics { heading() },
                )
            }
            content(sheet)
        }
    }
}

/** One thing a sheet can do: 50 high, an icon and its name. */
@Composable
fun SheetItem(text: String, @DrawableRes icon: Int, danger: Boolean = false, sub: String? = null, onClick: () -> Unit) {
    Pressable(onClick = onClick, label = null, shape = MqShape.sm, scale = 1f, lit = MqColor.fill2, modifier = Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().height(50.dp).padding(horizontal = MqSpace.sp4),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
        ) {
            Icon(painterResource(icon), contentDescription = null, tint = if (danger) MqColor.danger else MqColor.muted, modifier = Modifier.size(20.dp))
            Text(
                text, color = if (danger) MqColor.danger else MqColor.text, style = MaterialTheme.typography.bodyLarge,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            if (sub != null) Text(sub, color = MqColor.muted, style = MaterialTheme.typography.bodySmall, maxLines = 1)
        }
    }
}

/** The line between groups of a sheet's items. */
@Composable
fun SheetLine() {
    Box(Modifier.fillMaxWidth().padding(horizontal = MqSpace.sp2, vertical = MqSpace.sp1).height(1.dp).background(MqColor.line))
}
