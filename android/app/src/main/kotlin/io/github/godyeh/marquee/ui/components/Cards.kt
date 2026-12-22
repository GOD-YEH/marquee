package io.github.godyeh.marquee.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.cardMeta
import io.github.godyeh.marquee.core.cardTitle
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.LocalPlace
import io.github.godyeh.marquee.ui.artSpot
import io.github.godyeh.marquee.ui.away
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.rememberArtSpot
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale

/** Called when a title is opened from the cards inside: Search remembers what was looked for. */
val LocalOnOpen = staticCompositionLocalOf<() -> Unit> { {} }

/** What sits on a title's artwork (§4 Card): the watched tick or how many are left, and how far along it is. */
@Composable
fun ArtMarks(item: Item, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize()) {
        val left = item.userData?.unplayedItemCount ?: 0
        if (item.played) {
            Box(
                Modifier.align(Alignment.TopEnd).padding(MqSpace.sp2).size(24.dp).clip(MqShape.full).background(MqColor.accent),
                contentAlignment = Alignment.Center,
            ) {
                Icon(painterResource(R.drawable.ic_check), contentDescription = null, tint = MqColor.onAccent, modifier = Modifier.size(14.dp))
            }
        } else if (left > 0) {
            Box(
                Modifier.align(Alignment.TopEnd).padding(MqSpace.sp2).height(24.dp * textScale()).widthIn(min = 24.dp * textScale()).clip(MqShape.full).background(CountFill).padding(horizontal = MqSpace.sp2),
                contentAlignment = Alignment.Center,
            ) {
                Text(left.toString(), color = Color.White, fontSize = MqType.xs2, fontWeight = FontWeight.ExtraBold, maxLines = 1)
            }
        }
        val pct = progressPct(item)
        if (!item.played && pct > 0 && pct < 100) ProgressLine((pct / 100).toFloat(), Modifier.align(Alignment.BottomCenter).padding(10.dp))
    }
}

/** Nearly opaque: a blur behind each of these would make long lists stutter. */
private val CountFill = Color(0xE00F1014)

/** How far along something is: a 4 dp line that fills. */
@Composable
fun ProgressLine(fraction: Float, modifier: Modifier = Modifier, track: Color = Color.White.copy(alpha = 0.25f), ms: Int = MqMotion.slow) {
    val at by animateFloatAsState(fraction.coerceIn(0f, 1f), MqMotion.arriving(ms), label = "progress")
    Box(
        modifier.fillMaxWidth().height(4.dp).clip(MqShape.full).background(track).drawBehind {
            drawRoundRect(MqColor.accent, Offset.Zero, Size(size.width * at.coerceAtLeast(0.02f), size.height), CornerRadius(size.height / 2))
        },
    )
}

/**
 * Card (§4): poster 2:3 or landscape 16:9, title and one meta line. Tap opens (or plays, for
 * Continue Watching), long-press opens the actions sheet. Its picture goes along to the title's page.
 */
@Composable
fun ItemCard(item: Item, modifier: Modifier = Modifier, landscape: Boolean = false, playOnClick: Boolean = false) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val jf = LocalJf.current
    val opened = LocalOnOpen.current
    val now = app.titles.current(item)
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val reduced = LocalReducedMotion.current
    val scale = animateFloatAsState(
        if (pressed && !reduced) MqMotion.pressScale else 1f,
        if (pressed) MqMotion.arriving(MqMotion.press) else MqMotion.spring(),
        label = "press",
    )
    val title = cardTitle(now)
    val meta = cardMeta(now, landscape)
    val art = remember(item, landscape) { if (landscape) jf.landscape(item) else jf.poster(item) }
    val spot = rememberArtSpot(item.id, art)
    val away by spot.away()
    val marks by animateFloatAsState(if (away) 0f else 1f, MqMotion.fading(), label = "marks")
    Column(
        modifier
            .combinedClickable(
                interactionSource = source,
                indication = null,
                role = Role.Button,
                onClickLabel = if (playOnClick) "Play" else "Open",
                onLongClickLabel = "Actions",
                onLongClick = { nav.showActions(now) },
                onClick = {
                    opened()
                    if (playOnClick && item.isPlayable) nav.play(now) else nav.open(now, spot)
                },
            )
            .semantics(mergeDescendants = true) {
                contentDescription = listOf(title, meta, if (now.played) "Watched" else "").filter { it.isNotEmpty() }.joinToString(", ")
                customActions = listOf(CustomAccessibilityAction("Actions") { nav.showActions(now); true })
            },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(if (landscape) 16f / 9f else 2f / 3f)
                .artSpot(spot, nav.carries) { scale.value }
                .focusRing(focused, MqShape.sm),
        ) {
            Artwork(art, Modifier.fillMaxSize(), wide = landscape, fallback = title)
            ArtMarks(now, Modifier.graphicsLayer { alpha = marks })
            if (focused && item.isPlayable) {
                Box(Modifier.align(Alignment.Center).size(52.dp).clip(MqShape.full).background(MqColor.primaryFill), contentAlignment = Alignment.Center) {
                    Icon(painterResource(R.drawable.ic_play), contentDescription = null, tint = MqColor.onAccent, modifier = Modifier.size(22.dp))
                }
            }
        }
        // Always two lines high, so cards beside each other end level.
        Column(Modifier.height(MqSize.cardMeta * textScale()).padding(start = 2.dp, end = 2.dp, top = MqSpace.sp2)) {
            Text(title, color = MqColor.text, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (meta.isNotEmpty()) Text(meta, color = MqColor.muted, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Space around a row of cards: 24 under it on a phone, 36 on a tablet. */
@Composable
fun rowGap() = if (LocalMqLayout.current.compact) MqSpace.sp6 else 36.dp

/** The gap between cards that are side by side. */
@Composable
fun cardGap() = if (LocalMqLayout.current.compact) MqSpace.sp3 else MqSpace.sp4

/** A heading over a row, and what can be done with all of it. */
@Composable
fun RowHead(title: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.headlineMedium, color = MqColor.text, modifier = Modifier.weight(1f).semantics { heading() })
        action?.invoke()
    }
}

/** Row (§4): heading plus a horizontal scroller. Nothing when there are no titles. */
@Composable
fun CardRow(
    title: String,
    items: List<Item>,
    modifier: Modifier = Modifier,
    landscape: Boolean = false,
    playOnClick: Boolean = false,
    action: (@Composable () -> Unit)? = null,
) {
    if (items.isEmpty()) return
    // A server can name a title twice in one list; each card needs a key of its own.
    val cards = remember(items) { items.distinctBy { it.id } }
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
    Column(modifier.padding(bottom = rowGap())) {
        RowHead(title, Modifier.padding(horizontal = layout.pad), action)
        Spacer(Modifier.height(MqSpace.sp3))
        CompositionLocalProvider(LocalPlace provides "${LocalPlace.current}/$title") {
            LazyRow(
                state = state,
                contentPadding = PaddingValues(horizontal = layout.pad),
                horizontalArrangement = Arrangement.spacedBy(cardGap()),
            ) {
                items(cards, key = { it.id }, contentType = { "card" }) {
                    ItemCard(
                        it,
                        // One that's added, or gone because it has been watched, makes the others move over.
                        Modifier.animateItem(MqMotion.fading(MqMotion.base), MqMotion.moving(), MqMotion.fading()).width(if (landscape) layout.landW else layout.posterW),
                        landscape, playOnClick,
                    )
                }
            }
        }
    }
}
