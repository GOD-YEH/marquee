package io.github.godyeh.marquee.ui.components

import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.cardMeta
import io.github.godyeh.marquee.core.cardTitle
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace

/** Artwork with the `bg-2` placeholder, `r-sm` corners. Decorative: the card carries the name. */
@Composable
fun Art(url: String?, modifier: Modifier, contentScale: ContentScale = ContentScale.Crop, fallback: String? = null) {
    Box(modifier.clip(MqShape.sm).background(MqColor.bg2), contentAlignment = Alignment.Center) {
        if (url == null && fallback != null) {
            Text(fallback, color = MqColor.dim, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(MqSpace.sp2))
        }
        if (url != null) AsyncImage(model = url, contentDescription = null, contentScale = contentScale, modifier = Modifier.fillMaxSize())
    }
}

/** Watched tick and progress bar drawn on the art (§4 Card). */
@Composable
fun ArtBadges(item: Item) {
    Box(Modifier.fillMaxSize()) {
        if (item.played) {
            Box(
                Modifier.align(Alignment.TopEnd).padding(MqSpace.sp2).size(22.dp).clip(MqShape.full).background(MqColor.accent),
                contentAlignment = Alignment.Center,
            ) {
                Icon(painterResource(R.drawable.ic_check), contentDescription = null, tint = MqColor.onAccent, modifier = Modifier.size(13.dp))
            }
        }
        val pct = progressPct(item)
        if (!item.played && pct > 0) {
            Box(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(MqSpace.sp2).height(4.dp).clip(MqShape.full).background(MqColor.scrim),
            ) {
                Box(Modifier.fillMaxWidth((pct / 100).toFloat().coerceIn(0.02f, 1f)).height(4.dp).background(MqColor.accent))
            }
        }
    }
}

/**
 * Card (§4): poster 2:3 or landscape 16:9, title and one meta line. Tap opens (or plays, for
 * Continue Watching); long-press opens the actions sheet. The play mark shows while focused.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ItemCard(item: Item, width: Dp, landscape: Boolean = false, playOnClick: Boolean = false, modifier: Modifier = Modifier) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val jf = app.jf ?: return
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val scale = pressScale(pressed)
    val title = cardTitle(item)
    val meta = cardMeta(item)
    val art = if (landscape) jf.landscape(item) else if (item.type == "Person") jf.image(item.id, "Primary", item.imageTags["Primary"], 400) else jf.poster(item)
    val open = { if (playOnClick && item.isPlayable) nav.play(item) else nav.open(item) }
    Column(
        modifier
            .width(width)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .combinedClickable(
                interactionSource = source,
                indication = null,
                role = Role.Button,
                onClickLabel = if (playOnClick) "Play" else "Open",
                onLongClickLabel = "Actions",
                onLongClick = { nav.showActions(item) },
                onClick = open,
            )
            .semantics(mergeDescendants = true) {
                contentDescription = listOf(title, meta, if (item.played) "Watched" else "").filter { it.isNotEmpty() }.joinToString(", ")
                customActions = listOf(CustomAccessibilityAction("Actions") { nav.showActions(item); true })
            },
    ) {
        Box(Modifier.fillMaxWidth().aspectRatio(if (landscape) 16f / 9f else 2f / 3f).focusRing(focused, MqShape.sm)) {
            Art(art, Modifier.fillMaxSize(), fallback = title)
            ArtBadges(item)
            if (focused && item.isPlayable) {
                Box(Modifier.align(Alignment.Center).size(48.dp).clip(MqShape.full).background(MqColor.primaryFill), contentAlignment = Alignment.Center) {
                    Icon(painterResource(R.drawable.ic_play), contentDescription = null, tint = MqColor.onAccent, modifier = Modifier.size(22.dp))
                }
            }
        }
        Spacer(Modifier.height(MqSpace.sp2))
        Text(title, color = MqColor.text, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (meta.isNotEmpty()) Text(meta, color = MqColor.muted, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Row (§4): heading plus a horizontal scroller you swipe on Android. */
@Composable
fun CardRow(
    title: String,
    items: List<Item>,
    landscape: Boolean = false,
    playOnClick: Boolean = false,
    action: (@Composable () -> Unit)? = null,
) {
    if (items.isEmpty()) return
    val layout = LocalMqLayout.current
    val state = rememberLazyListState()
    // A new title at the front (the server's answer replacing the saved one, or something just
    // watched) is shown, rather than the row holding on to the card that used to be first; a row
    // scrolled on purpose stays where it is. Read without watching, so scrolling doesn't recompose.
    val first = items.first().id
    remember(first) {
        Snapshot.withoutReadObservation {
            if (state.firstVisibleItemIndex == 0 && state.firstVisibleItemScrollOffset == 0) state.requestScrollToItem(0)
        }
        first
    }
    Column(Modifier.padding(vertical = MqSpace.sp3)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = layout.pad),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, style = MaterialTheme.typography.headlineMedium, color = MqColor.text, modifier = Modifier.weight(1f).semantics { heading() })
            action?.invoke()
        }
        Spacer(Modifier.height(MqSpace.sp3))
        LazyRow(
            state = state,
            contentPadding = PaddingValues(horizontal = layout.pad),
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
        ) {
            items(items, key = { it.id }, contentType = { "card" }) { ItemCard(it, if (landscape) layout.landW else layout.posterW, landscape, playOnClick) }
        }
    }
}

/** Section heading inside a page (row headings are `fs-2xl`). */
@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.headlineMedium, color = MqColor.text, modifier = modifier.semantics { heading() })
}
