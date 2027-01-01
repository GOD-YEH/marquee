package io.github.godyeh.marquee.ui

import android.annotation.SuppressLint
import android.os.SystemClock
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusEventModifierNode
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.FocusRequesterModifierNode
import androidx.compose.ui.focus.FocusState
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.requestFocus
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.node.CompositionLocalConsumerModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.currentValueOf
import androidx.compose.ui.node.requireLayoutCoordinates
import androidx.compose.ui.platform.InspectorInfo
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalWindowInfo

/**
 * Where a page has the focus, for whoever uses a remote, a controller or a keyboard (§7). A page that opens has it on
 * the main thing there is to do, and one that's come back to on what was opened from it. It's in the page's
 * [ScreenStore], so it's there for as long as the page can be gone back to.
 */
@Stable
class PageFocus {
    /** What had it last: its name, and where that is on the page. */
    private var last: String? = null

    /** What has it now, if that's something that can be found again. */
    private var now: Keeper? = null
    private val there = LinkedHashSet<Keeper>()

    /** What each row had in it the last time it was shown. */
    private val rows = HashMap<String, List<String>>()

    /** Something on the page has it. */
    internal var here = false

    /** Nothing here has had it yet. */
    internal val fresh: Boolean get() = last == null

    /** The arrow that's being pressed is the one down. */
    internal var goingDown = false

    /** When an arrow or Back was pressed last, which move the focus on purpose. */
    internal var steeredAt = 0L
        private set

    /** How many things are on the page only until the main thing is there ([MainFocusComes]). */
    internal var coming = 0

    /** What had it last, and until when. */
    private var left: Keeper? = null
    private var leftAt = 0L

    /** Goes up when the main thing goes while it has it, as Home's picks do when others take their place. */
    internal var mainGone by mutableIntStateOf(0)
        private set

    internal fun steered(down: Boolean) {
        goingDown = down
        steeredAt = SystemClock.uptimeMillis()
    }

    /** Goes up when what had it has gone from the page. */
    internal var gone by mutableIntStateOf(0)
        private set

    /** What the page scrolls with. */
    internal var scroll by mutableStateOf<ScrollableState?>(null)

    internal fun came(k: Keeper) {
        there += k
    }

    internal fun went(k: Keeper) {
        there -= k
        // Mostly it has lost the focus by then, a moment ago. If a key took it there's nothing to make up for.
        val had = now === k || k === left && SystemClock.uptimeMillis() - leftAt < AT_ONCE_MS && leftAt - steeredAt > AT_ONCE_MS
        if (now === k) now = null
        if (had) if (k.main) mainGone++ else gone++
    }

    internal fun has(k: Keeper, focused: Boolean) {
        if (focused) {
            now = k
            if (!k.main) last = k.key
        } else {
            if (now === k) now = null
            left = k
            leftAt = SystemClock.uptimeMillis()
        }
    }

    /** Gives it to what had it last, or to the page's main thing. A page that's still loading has neither yet: then the first thing there is, after a while. */
    internal suspend fun comes(page: FocusRequester, chosen: () -> Boolean) {
        val began = SystemClock.uptimeMillis()
        // Since when nothing says any more that the main thing is on its way.
        var ready = began
        while (!here && !chosen()) {
            withFrameNanos { }
            val back = last
            val at = SystemClock.uptimeMillis()
            val waited = at - began
            if (coming > 0) ready = at
            if (back != null && there.any { !it.main && it.key == back && it.take() }) return
            if (back == null || waited > BACK_MS) {
                // Scrolled by hand before: it goes on from there, not from the top.
                if (scroll?.canScrollBackward == true && catchUp()) return
                if (there.any { it.main && it.take() }) return
                if ((at - ready > MAIN_MS || waited > COMING_MS) && page.requestFocus()) return
            }
            if (waited > GIVE_UP_MS) return
        }
    }

    /** What has it can be seen, or at least nothing says otherwise. */
    private fun inSight(): Boolean = now?.let { k -> k.seen(roomy(k)) } != false

    /** The part of the window that's the page's own, between what floats over it. */
    private fun roomy(k: Keeper): Rect = k.window().let { Rect(it.left, it.top + it.height * 0.1f, it.right, it.bottom - it.height * 0.1f) }

    /**
     * Whoever has scrolled the page by hand and then presses an arrow goes on from what they see: it goes to what's
     * nearest to the middle of that. False when what has it is in sight anyway.
     */
    internal fun catchUp(): Boolean {
        if (here && inSight()) return false
        val from = now?.bounds()?.center?.x
        val nearest = there.filter { it !== now && it.seen(roomy(it)) }.minByOrNull { k ->
            val room = roomy(k)
            val at = k.bounds()!!.center
            (at - Offset(from ?: room.left, room.center.y)).getDistanceSquared()
        }
        return nearest?.take() == true
    }

    /** Gives it to [key], if something here has it: that's about to go. False when there's no such thing. */
    internal fun passes(key: String): Boolean = here && there.any { !it.main && it.key == key && it.take() }

    /**
     * The [row] has [cards] in it now. If the one that had the focus last has gone from there, be it just now or while
     * another page was open, the one beside it has it instead.
     */
    internal fun shows(row: String, cards: List<String>) {
        val were = rows.put(row, cards) ?: return
        val at = if (were == cards) -1 else were.indexOfFirst { "$row/$it" == last }
        if (at < 0 || were[at] in cards) return
        val beside = (were.drop(at + 1) + were.take(at).asReversed()).filter { it in cards }
        if (now?.key == last && beside.any { passes("$row/$it") }) return
        beside.firstOrNull()?.let { last = "$row/$it" }
    }

    /** Gives it to the main thing there is to do now. */
    internal fun toMain(): Boolean = there.any { it.main && it.take() }

    /** Goes [pages] of them on, and what has the focus goes along. */
    internal suspend fun turn(pages: Float, still: Boolean) {
        val list = scroll ?: return
        val high = there.firstOrNull()?.window()?.height ?: return
        if (still) list.scrollBy(high * pages) else list.animateScrollBy(high * pages)
        withFrameNanos { }
        catchUp()
    }

    private companion object {
        /** How long what was opened may take to be there again. */
        const val BACK_MS = 900L

        /** How long the main thing may take. */
        const val MAIN_MS = 1_200L

        /** And how long when it's known to be on its way: going from a row back up to it would only be restless. */
        const val COMING_MS = 5_000L
        const val AT_ONCE_MS = 100L
        const val GIVE_UP_MS = 12_000L
    }
}

/** The page something is on. Null in the header, in a sheet and in the player, which see to the focus themselves. */
val LocalPageFocus = compositionLocalOf<PageFocus?> { null }

/**
 * The focus comes to the [page] that's opened or come back to, once its [group] has something to give it to. Not while
 * fingers are used, nor under a sheet: the first arrow pressed in one tells the page below about keys as well.
 */
@Composable
internal fun FocusComes(page: PageFocus, group: FocusRequester, chosenInBars: () -> Boolean) {
    val keys = LocalInputModeManager.current.inputMode == InputMode.Keyboard
    val leaving = LocalScreen.current?.leaving == true
    val front = LocalWindowInfo.current.isWindowFocused
    LaunchedEffect(keys, leaving, front) {
        // Chosen in the header or the tab bar, it stays there: the next place may be the one that's meant.
        if (keys && !leaving && front) page.comes(group) { page.fresh && chosenInBars() }
    }
    LaunchedEffect(page.mainGone) {
        if (page.mainGone == 0 || !keys || leaving) return@LaunchedEffect
        val before = page.steeredAt
        page.comes(group) { page.steeredAt != before }
    }
    // What had it isn't there any more, and the system gives it to whatever comes first, up in the header.
    LaunchedEffect(page.gone) {
        if (page.gone == 0 || !keys || leaving) return@LaunchedEffect
        val before = page.steeredAt
        repeat(2) { withFrameNanos { } }
        if (page.here || page.steeredAt != before) return@LaunchedEffect
        // At the top of the page it's what the page opens with.
        if (page.scroll?.canScrollBackward == true || !page.toMain()) page.catchUp()
    }
}

/** Belongs to what's on a page while its main thing is loading: the focus waits for that then, even if there's something else already. */
@Composable
internal fun MainFocusComes() {
    val page = LocalPageFocus.current ?: return
    DisposableEffect(page) {
        page.coming++
        onDispose { page.coming-- }
    }
}

/** The arrows go past this on the way down the page, straight to what's under it. On the way up it's in between. */
@Composable
fun Modifier.passedGoingDown(): Modifier {
    val page = LocalPageFocus.current
    return focusProperties { canFocus = page?.goingDown != true }
}

/** What can have the focus on a page and be found again: [name] is what it's called there. */
fun Modifier.keepsFocus(name: String?): Modifier = if (name == null) this else this then KeeperElement(name, main = false)

/** The main thing there is to do on a page: where the focus is when it opens. */
fun Modifier.mainFocus(): Modifier = this then KeeperElement("", main = true)

private data class KeeperElement(val name: String, val main: Boolean) : ModifierNodeElement<Keeper>() {
    override fun create() = Keeper(name, main)
    override fun update(node: Keeper) = node.rename(name)
    override fun InspectorInfo.inspectableProperties() {
        this.name = "keepsFocus"
    }
}

internal class Keeper(private var name: String, val main: Boolean) : Modifier.Node(), FocusEventModifierNode, FocusRequesterModifierNode, CompositionLocalConsumerModifierNode {
    private var page: PageFocus? = null
    var key = ""
        private set
    private var focused = false

    // Which page it's on doesn't change while it's there.
    @SuppressLint("SuspiciousCompositionLocalModifierRead")
    override fun onAttach() {
        page = currentValueOf(LocalPageFocus)
        key = "${currentValueOf(LocalPlace)}/$name"
        page?.came(this)
    }

    override fun onDetach() {
        page?.went(this)
        page = null
        focused = false
    }

    fun rename(to: String) {
        if (to == name) return
        name = to
        if (isAttached) key = "${currentValueOf(LocalPlace)}/$name"
    }

    override fun onFocusEvent(focusState: FocusState) {
        if (focusState.isFocused == focused) return
        focused = focusState.isFocused
        page?.has(this, focused)
    }

    fun take(): Boolean = isAttached && requestFocus()

    private fun coords(): LayoutCoordinates? = if (isAttached) requireLayoutCoordinates().takeIf { it.isAttached } else null

    fun bounds(): Rect? = coords()?.let { it.findRootCoordinates().localBoundingBoxOf(it, clipBounds = false) }

    fun window(): Rect = coords()?.findRootCoordinates()?.size?.let { Rect(0f, 0f, it.width.toFloat(), it.height.toFloat()) } ?: Rect.Zero

    /** Half of it, or more, is in [room]. */
    fun seen(room: Rect): Boolean {
        val all = bounds() ?: return false
        val part = coords()!!.boundsInRoot().intersect(room)
        return part.width > 0f && part.height > 0f && part.width * part.height >= 0.5f * minOf(all.width * all.height, room.width * room.height)
    }
}
