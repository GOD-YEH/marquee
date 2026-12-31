package io.github.godyeh.marquee.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.cardMeta
import io.github.godyeh.marquee.core.cardTitle
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.ui.Held
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.LocalPageFocus
import io.github.godyeh.marquee.ui.LocalPlace
import io.github.godyeh.marquee.ui.artSpot
import io.github.godyeh.marquee.ui.away
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.holds
import io.github.godyeh.marquee.ui.keepsFocus
import io.github.godyeh.marquee.ui.makesRoom
import io.github.godyeh.marquee.ui.passedGoingDown
import io.github.godyeh.marquee.ui.rememberArtSpot
import io.github.godyeh.marquee.ui.rememberPop
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
import io.github.godyeh.marquee.ui.titleKeys

/** Called when a title is opened from the cards inside: Search remembers what was looked for. */
val LocalOnOpen = staticCompositionLocalOf<() -> Unit> { {} }

/** What sits on a title's artwork (§4 Card): that it's watched or how many are left, and how far along it is. */
@Composable
fun ArtMarks(item: Item, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize()) {
        val left = item.userData?.unplayedItemCount ?: 0
        if (item.played || left > 0) {
            val height = 24.dp * textScale()
            val pop = rememberPop(item.id, item.played)
            // Nearly opaque: a blur behind each of these would make long lists stutter.
            Box(
                Modifier.align(Alignment.TopEnd).padding(MqSpace.sp2).graphicsLayer { scaleX = pop.value; scaleY = pop.value }.height(height).widthIn(min = height).clip(MqShape.full).background(MqColor.badge).padding(horizontal = if (item.played) 0.dp else 7.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (item.played) Icon(painterResource(R.drawable.ic_check), contentDescription = null, tint = Color.White, modifier = Modifier.size(14.dp * textScale()))
                else Text(left.toString(), color = Color.White, fontSize = MqType.xs2, fontWeight = FontWeight.Bold, maxLines = 1)
            }
        }
        FootLine((progressPct(item) / 100).toFloat())
    }
}

/** How far along something is, at the foot of its picture: nothing at 0. A light picture gets a little shade behind it. */
@Composable
fun BoxScope.FootLine(fraction: Float) {
    if (fraction <= 0f) return
    Spacer(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(44.dp).background(FootShade))
    ProgressLine(fraction, Modifier.align(Alignment.BottomCenter).padding(10.dp))
}

private val FootShade = Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.55f)))

/** How far along something is: a 4 dp line that fills. */
@Composable
fun ProgressLine(fraction: Float, modifier: Modifier = Modifier, track: Color = MqColor.track, ms: Int = MqMotion.slow) {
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
 * [here] marks the one whose page this is, among the others of its season; [lines] are words of its own there.
 * [onRemove] takes it out of the row it's in, where that can be done.
 */
@Composable
fun ItemCard(
    item: Item,
    modifier: Modifier = Modifier,
    landscape: Boolean = false,
    playOnClick: Boolean = false,
    here: Boolean = false,
    lines: ((Item) -> Pair<String, String>)? = null,
    onRemove: (() -> Unit)? = null,
) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val opened = LocalOnOpen.current
    val now = app.titles.current(item)
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val reduced = LocalReducedMotion.current
    val hovered by source.collectIsHoveredAsState()
    val scale = animateFloatAsState(
        if (reduced) 1f else if (pressed) MqMotion.pressScale else if (hovered || focused) cardScale() else 1f,
        if (pressed) MqMotion.arriving(MqMotion.press) else MqMotion.spring(),
        label = "press",
    )
    val (title, meta) = lines?.invoke(now) ?: (cardTitle(now) to cardMeta(now, landscape))
    val art = remember(item, landscape) { if (landscape) jf.landscape(item) else jf.poster(item) }
    val spot = rememberArtSpot(item.id, art)
    val away by spot.away()
    val marks by animateFloatAsState(if (away) 0f else 1f, MqMotion.fading(), label = "marks")
    val stage = LocalStage.current
    if (stage != null) {
        LaunchedEffect(focused) { if (focused) stage.about = now }
        LaunchedEffect(hovered) { if (hovered) stage.points(now) }
    }
    val open = { nav.open(now, stage?.spot(now.id) ?: spot) }
    val plays = playOnClick && item.isPlayable
    val actions = { nav.showActions(now, remove = onRemove) }
    val press = {
        opened()
        if (plays) nav.play(now) else open()
    }
    val held = remember { Held() }
    Column(
        (if (plays) modifier.onWay { nav.ready(now) } else modifier)
            .keepsFocus(item.id)
            .titleKeys(actions, { if (now.isPlayable) nav.play(now) else open() })
            .holds(held, press, actions)
            .combinedClickable(
                interactionSource = source,
                indication = null,
                role = Role.Button,
                onClickLabel = if (plays) "Play" else "Open",
                onLongClickLabel = "Actions",
                onLongClick = { held.long(actions) },
                onClick = press,
            )
            .semantics(mergeDescendants = true) {
                contentDescription = listOf(title, meta, if (now.played) "Watched" else "").filter { it.isNotEmpty() }.joinToString(", ")
                customActions = listOf(CustomAccessibilityAction("Actions") { actions(); true })
            },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(if (landscape) 16f / 9f else 2f / 3f)
                .artSpot(spot, nav.carries) { scale.value }
                .focusRing(focused || here, MqShape.art),
        ) {
            Artwork(art, Modifier.fillMaxSize(), wide = landscape, fallback = title)
            ArtMarks(now, Modifier.graphicsLayer { alpha = marks })
        }
        // Always two lines high, so cards beside each other end level. On a TV they make way for the picture as it grows.
        val makesWay = if (!layout.tv) Modifier else Modifier.graphicsLayer {
            val more = (scale.value - 1f).coerceAtLeast(0f)
            translationY = more * size.width * (if (landscape) 9f / 16f else 1.5f) / 2 + more / (MqMotion.tvCardScale - 1f) * MqSpace.sp1.toPx()
        }
        Column(makesWay.height(MqSize.cardMeta * textScale()).padding(top = MqSpace.sp2)) {
            Text(title, color = if (here) MqColor.accent else MqColor.text, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (meta.isNotEmpty()) Text(meta, color = MqColor.muted, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** How large a card is under a pointer, or with the focus. */
@Composable
fun cardScale(): Float = if (LocalMqLayout.current.tv) MqMotion.tvCardScale else MqMotion.cardScale

/** The space under a row of cards. */
@Composable
fun rowGap() = LocalMqLayout.current.run { if (compact || tv) MqSpace.sp8 else MqSpace.sp10 }

/**
 * How a row moves for the card a remote comes to: on a TV that one is always at the page's margin, under what's said
 * about it, with what comes next beside it. Elsewhere it only moves as far as it has to.
 */
@Composable
fun RowInView(content: @Composable () -> Unit) {
    val layout = LocalMqLayout.current
    if (!layout.tv) return content()
    val pad = with(LocalDensity.current) { layout.pad.toPx() }
    val spec = remember(pad) {
        object : BringIntoViewSpec {
            override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float = offset - pad
        }
    }
    CompositionLocalProvider(LocalBringIntoViewSpec provides spec, content = content)
}

/**
 * The way into a row with the arrows up and down on a TV: to the card that had the focus last, or else its first one.
 * That's where the row stands, so it doesn't slide sideways under whoever goes down the page.
 */
@Stable
class RowEntry internal constructor(last: String?) {
    internal val to = FocusRequester()
    internal var last by mutableStateOf(last)

    /** Which of [ids] it leads to. */
    internal fun into(ids: List<String>): String? = last?.takeIf { it in ids } ?: ids.firstOrNull()
}

@Composable
internal fun rememberRowEntry(): RowEntry? = if (LocalMqLayout.current.tv) rememberSaveable(saver = Saver({ it.last.orEmpty() }, { RowEntry(it.ifEmpty { null }) })) { RowEntry(null) } else null

/** On the row itself. */
internal fun Modifier.enteredBy(e: RowEntry?): Modifier = if (e == null) this else focusProperties {
    onEnter = { if (requestedFocusDirection == FocusDirection.Up || requestedFocusDirection == FocusDirection.Down) e.to.requestFocus() }
}.focusGroup()

/** On each of its cards; [into] is the one it leads to now. */
internal fun Modifier.entry(e: RowEntry?, id: String, into: String?): Modifier =
    if (e == null) this else onFocusChanged { if (it.hasFocus) e.last = id }.then(if (id == into) Modifier.focusRequester(e.to) else Modifier)

/** The gap between cards that are side by side. */
@Composable
fun cardGap() = LocalMqLayout.current.run { if (compact) MqSpace.sp3 else if (tv) MqSpace.sp5 else MqSpace.sp4 }

/** A heading over a row. One that leads somewhere ([onOpen]) is the way there itself, with a chevron to say so. [action] comes right after it. */
@Composable
fun RowHead(title: String, modifier: Modifier = Modifier, onOpen: (() -> Unit)? = null, action: (@Composable () -> Unit)? = null) {
    val name = @Composable { m: Modifier -> Text(title, style = MaterialTheme.typography.headlineMedium, color = MqColor.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = m.semantics { heading() }) }
    Row(modifier.fillMaxWidth().heightIn(min = 28.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4)) {
        if (onOpen == null) {
            name(Modifier.weight(1f, fill = false))
        } else {
            LinkedName(onOpen, Modifier.weight(1f, fill = false).passedGoingDown(), id = title) { name(it) }
        }
        action?.invoke()
    }
}

/** A [name] that leads somewhere, with a chevron after it: a row's heading, and the show over an episode's name. */
@Composable
fun LinkedName(onOpen: () -> Unit, modifier: Modifier = Modifier, chevron: Dp = 20.dp, id: String? = null, name: @Composable (Modifier) -> Unit) {
    Pressable(onClick = onOpen, label = null, name = id, shape = MqShape.xs, clips = false, modifier = modifier) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            name(Modifier.weight(1f, fill = false))
            Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = MqColor.dim, modifier = Modifier.padding(top = 1.dp).size(chevron * textScale()))
        }
    }
}

/** The end of a row on a TV, as large as its cards: the way to where all of them are. */
@Composable
private fun SeeAll(landscape: Boolean, onOpen: () -> Unit, modifier: Modifier) {
    val stage = LocalStage.current
    Pressable(
        onClick = onOpen, label = "See All", shape = MqShape.art, grows = cardScale(),
        modifier = modifier.aspectRatio(if (landscape) 16f / 9f else 2f / 3f).onFocusChanged { if (it.isFocused) stage?.about = null },
    ) {
        Column(Modifier.fillMaxSize().background(MqColor.fill), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2, Alignment.CenterVertically), horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(painterResource(R.drawable.ic_libraries), contentDescription = null, tint = MqColor.text2, modifier = Modifier.size(24.dp))
            Text("See All", color = MqColor.text2, style = MaterialTheme.typography.titleSmall)
        }
    }
}

/** Between a row's heading and its cards. On a TV the one with the focus grows into it. */
@Composable
fun underHead(): Dp = if (LocalMqLayout.current.tv) MqSpace.sp5 else MqSpace.sp3

/** How high a row's heading is, with the gap under it. */
@Composable
fun rowHeadHeight(): Dp = 28.dp * textScale() + underHead()

/** How high a row of cards is, from its heading to the words under the pictures. */
@Composable
fun landRowHeight(): Dp = rowHeadHeight() + LocalMqLayout.current.landW * 9 / 16 + MqSize.cardMeta * textScale()

@Composable
fun posterRowHeight(): Dp = rowHeadHeight() + LocalMqLayout.current.posterW * 3 / 2 + MqSize.cardMeta * textScale()

/**
 * Row (§4): heading plus a horizontal scroller. Nothing when there are no titles. [here] is the id of the one whose
 * page this is; [onRemove] takes one out of the row, where that can be done.
 */
@Composable
fun CardRow(
    title: String,
    items: List<Item>,
    modifier: Modifier = Modifier,
    landscape: Boolean = false,
    playOnClick: Boolean = false,
    onOpen: (() -> Unit)? = null,
    here: String? = null,
    lines: ((Item) -> Pair<String, String>)? = null,
    onRemove: ((Item) -> Unit)? = null,
) {
    if (items.isEmpty()) return
    // A server can name a title twice in one list; each card needs a key of its own.
    val cards = remember(items) { items.distinctBy { it.id } }
    val layout = LocalMqLayout.current
    // It starts at the one whose page this is, with a bit of the one before it in view.
    val density = LocalDensity.current
    val state = rememberLazyListState(cards.indexOfFirst { it.id == here }.coerceAtLeast(0), if (here != null) with(density) { -(layout.pad * 2).roundToPx() } else 0)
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
        // On a TV a row is one press up and down, and what its heading leads to is at its end.
        RowHead(title, Modifier.padding(horizontal = layout.pad), onOpen.takeIf { !layout.tv })
        Spacer(Modifier.height(underHead()))
        val place = "${LocalPlace.current}/$title"
        val focus = LocalPageFocus.current
        val entry = rememberRowEntry()
        val into = entry?.into(cards.map { it.id })
        fun remove(at: Int) {
            // With keys, the focus goes on to the card beside it first.
            for (next in listOf(at + 1, at - 1)) if (focus?.passes("$place/${cards.getOrNull(next)?.id}") == true) break
            onRemove?.invoke(cards[at])
        }
        // One that goes by itself, because it has been watched, hands it on as well: here the row still shows the ones before.
        val shown = remember { arrayOf(cards) }
        SideEffect {
            val were = shown[0]
            shown[0] = cards
            val at = if (were === cards || focus == null) -1 else were.indexOfFirst { focus.on("$place/${it.id}") }
            if (at < 0 || cards.any { it.id == were[at].id }) return@SideEffect
            val left = (were.drop(at + 1) + were.take(at).asReversed()).filter { w -> cards.any { it.id == w.id } }
            left.any { focus!!.passes("$place/${it.id}") }
        }
        RowInView { CompositionLocalProvider(LocalPlace provides place) {
            LazyRow(
                state = state,
                modifier = Modifier.enteredBy(entry),
                contentPadding = PaddingValues(horizontal = layout.pad),
                horizontalArrangement = Arrangement.spacedBy(cardGap()),
            ) {
                itemsIndexed(cards, key = { _, it -> it.id }, contentType = { _, _ -> "card" }) { at, it ->
                    ItemCard(
                        it,
                        // One that's added, or gone because it has been watched, makes the others move over.
                        Modifier.makesRoom(this).entry(entry, it.id, into).width(if (landscape) layout.landW else layout.posterW),
                        landscape, playOnClick, here = it.id == here, lines,
                        onRemove = if (onRemove != null) ({ remove(at) }) else null,
                    )
                }
                if (onOpen != null && layout.tv) item("all", contentType = "all") { SeeAll(landscape, onOpen, Modifier.width(if (landscape) layout.landW else layout.posterW)) }
            }
        } }
    }
}
