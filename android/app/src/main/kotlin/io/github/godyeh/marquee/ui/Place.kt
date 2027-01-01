package io.github.godyeh.marquee.ui

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.lifecycle.viewmodel.compose.viewModel

/** Where a row of a page was when another page was opened from it. */
class RowPlace(val key: Any, val index: Int, val offset: Int)

/** How far down the screen the middle of what was opened was ([Navigator.go]). */
internal const val OPENED_AT = "openedAt"

/**
 * Coming back to a page, the row that something was opened from is where it was, also when another row has come or gone
 * above it meanwhile: the first title was put on the watchlist. By itself a list only knows how many rows down it was.
 * [rows] are the keys of all that's in it, in order.
 */
@Composable
internal fun KeepsPlace(list: LazyListState, rows: List<Any>) {
    val page = LocalScreen.current?.entry?.savedStateHandle ?: return
    val store: ScreenStore = viewModel()
    // Before it's drawn for the first time.
    remember(list) {
        val was = store.place
        val now = if (was == null) -1 else rows.indexOf(was.key)
        if (was != null && now >= 0 && now != was.index) list.requestScrollToItem(now, -was.offset)
        list
    }
    DisposableEffect(list) {
        onDispose {
            val y = page.remove<Float>(OPENED_AT)
            val (top, seen) = list.layoutInfo.run { viewportStartOffset to visibleItemsInfo }
            val from = seen.firstOrNull { y != null && y >= it.offset - top && y < it.offset - top + it.size } ?: seen.firstOrNull()
            store.place = from?.let { RowPlace(it.key, it.index, it.offset) }
        }
    }
}
