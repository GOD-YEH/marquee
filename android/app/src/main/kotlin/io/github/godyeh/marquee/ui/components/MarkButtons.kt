package io.github.godyeh.marquee.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.theme.MqColor

/** Watched, as everywhere: a tick. [wide] is as wide as its place. */
@Composable
fun WatchedButton(item: Item, modifier: Modifier = Modifier, wide: Boolean = false) {
    val app = LocalApp.current
    val on = item.played
    val of = if (item.type == "Season") "Season " else ""
    MqIconButton(
        R.drawable.ic_check, "Mark ${of}as ${if (on) "Unwatched" else "Watched"}", { app.setPlayed(item, !on) },
        modifier, round = true, wide = wide, on = on, iconSize = 18.dp, written = true, about = item.id,
    )
}

/** On the watchlist: a bookmark, on films and shows. */
@Composable
fun WatchlistButton(item: Item, modifier: Modifier = Modifier, wide: Boolean = false) {
    val app = LocalApp.current
    val on = item.isSaved
    MqIconButton(
        if (on) R.drawable.ic_bookmark_filled else R.drawable.ic_bookmark, if (on) "Remove from Watchlist" else "Add to Watchlist", { app.setSaved(item, !on) },
        modifier, round = true, wide = wide, on = on, iconSize = 19.dp, unrolls = true, about = item.id,
    )
}

/** Favorite, as everywhere: a heart, on titles and on people. */
@Composable
fun FavoriteButton(item: Item, modifier: Modifier = Modifier, wide: Boolean = false) {
    val app = LocalApp.current
    val on = item.isFavorite
    MqIconButton(
        if (on) R.drawable.ic_heart_filled else R.drawable.ic_heart, if (on) "Remove from Favorites" else "Add to Favorites", { app.setFavorite(item, !on) },
        modifier, round = true, wide = wide, on = on, onColor = MqColor.fav,
    )
}
