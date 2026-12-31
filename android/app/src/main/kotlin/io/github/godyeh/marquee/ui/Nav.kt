package io.github.godyeh.marquee.ui

import android.app.ActivityOptions
import android.content.Context
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavHostController
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.player.PlayerActivity
import io.github.godyeh.marquee.player.previewOf
import io.github.godyeh.marquee.ui.theme.MqColor
import kotlinx.coroutines.flow.MutableSharedFlow

/** Library types the app can browse (same set as desktop's Nav). */
val SUPPORTED_LIBRARIES = setOf("movies", "tvshows", "boxsets", "homevideos", "musicvideos", "mixed", null)

object Routes {
    const val HOME = "home"
    const val LIBRARY = "library/{id}?title={title}&type={type}&sort={sort}"
    const val DETAIL = "detail/{id}?season={season}"
    const val PERSON = "person/{id}?title={title}"
    const val SEARCH = "search"
    const val FAVORITES = "favorites"
    const val SETTINGS = "settings"
    const val SKIPPING = "settings/skipping"
    const val DOWNLOADS = "downloads"
    const val LIBRARIES = "libraries"

    /** [recent]: opened from what's new in it, so it's in that order this time. */
    fun library(id: String, title: String, type: String?, recent: Boolean = false) = "library/$id?title=${Uri.encode(title)}&type=${type.orEmpty()}" + if (recent) RECENT else ""
    private const val RECENT = "&sort=recent"

    /** Whether [route] is Settings, or a page of it. */
    fun inSettings(route: String?) = route == SETTINGS || route == SKIPPING

    /** Whether what's on [route] comes from the server and can be asked for again. */
    fun reloads(route: String?) = !inSettings(route) && route != DOWNLOADS

    /** The place [target] is: a library is the same one in any order. */
    fun place(target: String) = target.removeSuffix(RECENT)
    fun detail(id: String, season: String? = null) = "detail/$id?season=${season.orEmpty()}"
    fun person(id: String, title: String) = "person/$id?title=${Uri.encode(title)}"
}

/** What the header needs to know about the screen under it ([ScreenHeader]). Kept with the screen. */
@Stable
class HeaderInfo {
    /** The page has scrolled, so its text runs under the header. */
    var solid by mutableStateOf(false)

    /** Artwork is under the header: its buttons need a shade to stay readable. */
    var overArt by mutableStateOf(false)

    /** The page's name, and whether its own heading has gone under the header. */
    var title by mutableStateOf<String?>(null)
    var named by mutableStateOf(false)

    /** The page's colour: a title's page takes on a little of its artwork's ([pageColor]). */
    var tone by mutableStateOf(MqColor.bg)
}

/**
 * What the actions sheet is open for. In a list that several can be chosen in, [select] starts that with it;
 * in a row that things can be taken out of, [remove] does that.
 */
class Actions(val item: Item, val select: (() -> Unit)?, val remove: (() -> Unit)?)

/**
 * Stack navigation (§7): opening a screen pushes, Back pops (system back gesture), and opening
 * the screen you're already on scrolls it to the top instead of stacking a duplicate. The phone's
 * tab bar switches with [tab]: a place opens over Home, so Back from it returns Home.
 */
@Stable
class Navigator(private val context: Context, val controller: NavHostController, private val jf: Jellyfin?) {
    /** Screens listen for this to scroll to the top. */
    val scrollTop = MutableSharedFlow<String>(extraBufferCapacity = 1)

    /** The actions sheet, while it's open. */
    var actions by mutableStateOf<Actions?>(null)

    /** The large pictures on the pages that are there: the player takes over the one it opens with. */
    internal val pictures = LinkedHashSet<PagePicture>()

    /** Artwork that goes along to title pages. */
    val carries = Carries()

    /** The places a wide window's header offers. They light up there while you're in one, or in something opened from it. */
    internal var places: Set<String> = emptySet()

    /** The same with what's beside them, from left to right. */
    internal var along: List<String> = emptyList()

    fun currentTarget(): String = targetOf(controller.currentBackStackEntry)

    /** The tab the screen on top belongs to; the tab bar lights it. */
    fun currentTab(): Tab = Tab.of(controller.currentBackStackEntry)

    /** Opens [target] over the screen you're on. [from] is the picture that was tapped, to take along. */
    fun go(target: String, from: ArtSpot? = null) {
        if (currentTarget() == target || Routes.place(currentTarget()) == target) {
            scrollTop.tryEmit(target)
            return
        }
        if (target == Routes.HOME) {
            controller.popBackStack(Routes.HOME, inclusive = false)
            return
        }
        // A tab's own screen starts that tab; anything else stays in the tab it was opened from. The
        // same goes for the tablet header's places.
        val here = controller.currentBackStackEntry
        val tab = Tab.of(target) ?: currentTab()
        val section = Routes.place(target).takeIf { it in places } ?: sectionOf(here)
        val start = from?.takeIf { it.inView() }?.rect()
        controller.navigate(target)
        val page = controller.currentBackStackEntry ?: return
        page.savedStateHandle["target"] = target
        page.savedStateHandle[Tab.KEY] = tab.route
        page.savedStateHandle[SECTION] = section
        carries.opened(page.id, here?.id, from, start)
    }

    fun back() {
        controller.popBackStack()
    }

    /** Something in the header or the tab bar has the focus. */
    internal var inBars by mutableStateOf(false)

    /** A TV's header makes room once the page has gone down, and is back at its top or when it gets the focus. */
    internal var headerAway by mutableStateOf(false)

    /** An arrow has been pressed: until then the focus is only where the system puts it when the app starts. */
    internal var steered = false

    /** Goes to one of the places there are to switch between: on a phone ([tabs]) they're the tab bar's. */
    fun place(target: String, tabs: Boolean) {
        val t = Tab.of(target)
        if (tabs && t != null) tab(t) else go(target)
    }

    /** Goes to the place [by] further along in the header, or on a phone in the tab bar; round at the ends. */
    fun beside(by: Int, tabs: Boolean) {
        val all = if (tabs) Tab.entries.map { it.route } else along
        val at = all.indexOf(if (tabs) currentTab().route else sectionOf(controller.currentBackStackEntry))
        if (all.isNotEmpty()) place(all[Math.floorMod(at + by, all.size)], tabs)
    }

    /**
     * Switches to [t]. The tab you're already in goes back to its first screen, or scrolls that
     * to the top once there.
     */
    fun tab(t: Tab) {
        if (currentTab() == t) {
            if (controller.currentDestination?.route == t.route) scrollTop.tryEmit(t.route)
            else controller.popBackStack(t.route, inclusive = false)
            return
        }
        controller.popBackStack(Routes.HOME, inclusive = false)
        if (t == Tab.Home) return
        controller.navigate(t.route)
        controller.currentBackStackEntry?.savedStateHandle?.apply {
            set("target", t.route)
            set(Tab.KEY, t.route)
            set(SECTION, t.route)
        }
    }

    /** Where a card goes when opened (same rules as desktop's useOpen). [from] is its picture. */
    fun open(it: Item, from: ArtSpot? = null) {
        when {
            it.isFolderLike -> go(Routes.library(it.id, it.name, it.collectionType))
            it.type == "BoxSet" -> go(Routes.library(it.id, it.name, "boxset-items"))
            it.type == "Person" -> go(Routes.person(it.id, it.name), from)
            it.type == "Season" && it.seriesId != null -> go(Routes.detail(it.seriesId!!, it.id), from)
            else -> go(Routes.detail(it.id), from)
        }
    }

    /** [it] is about to be played: what the server has to say about it first is asked for now (§8). */
    fun ready(it: Item, request: PlayRequest = PlayRequest(it.id)) {
        jf?.let { jf -> context.graph.ready.prepare(jf, request.copy(itemId = it.id)) }
    }

    fun play(it: Item, request: PlayRequest = PlayRequest(it.id)) {
        // The player fades in over the app instead of the system's "another app opens" animation
        // (it runs in its own task, for picture-in-picture).
        val options = ActivityOptions.makeCustomAnimation(context, R.anim.player_open, R.anim.stay)
        ready(it, request)
        // What this screen knows about the title shows in the player at once.
        val preview = previewOf(jf, context.graph.downloads, it, request.fromStart).let { p -> p.copy(onPage = pictures.lastOrNull { x -> x.url == p.backdrop }?.where()) }
        context.startActivity(PlayerActivity.intent(context, request.copy(itemId = it.id, preview = preview)), options.toBundle())
    }

    fun showActions(it: Item, select: (() -> Unit)? = null, remove: (() -> Unit)? = null) {
        actions = Actions(it, select, remove)
    }

    companion object {
        private const val SECTION = "section"

        fun targetOf(entry: NavBackStackEntry?): String = entry?.savedStateHandle?.get<String>("target") ?: Routes.HOME

        /** The header's place a screen was reached from. */
        fun sectionOf(entry: NavBackStackEntry?): String = entry?.savedStateHandle?.get<String>(SECTION) ?: Routes.HOME
    }
}

val LocalNav = staticCompositionLocalOf<Navigator> { error("No Navigator") }

/**
 * Tells the header about the screen this is called on: whether to be [solid], whether artwork is under
 * it ([overArt]), and the page's [title] with whether its own heading has gone under it ([named]). [tone]
 * is the page's colour.
 */
@Composable
fun ScreenHeader(solid: Boolean, overArt: Boolean = false, title: String? = null, named: Boolean = false, tone: Color = MqColor.bg) {
    val info = viewModel<ScreenStore>().header
    SideEffect {
        info.solid = solid
        info.overArt = overArt
        info.title = title
        info.named = named
        info.tone = tone
    }
}
