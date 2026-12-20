package io.github.godyeh.marquee.ui

import android.app.ActivityOptions
import android.content.Context
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import androidx.navigation.compose.currentBackStackEntryAsState
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.player.PlayerActivity
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqMenu
import io.github.godyeh.marquee.ui.components.MqMenuItem
import io.github.godyeh.marquee.ui.components.MqTab
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import kotlinx.coroutines.flow.MutableSharedFlow

/** Library types the app can browse (same set as desktop's Nav). */
val SUPPORTED_LIBRARIES = setOf("movies", "tvshows", "boxsets", "homevideos", "musicvideos", "mixed", null)

object Routes {
    const val HOME = "home"
    const val LIBRARY = "library/{id}?title={title}&type={type}"
    const val DETAIL = "detail/{id}?season={season}"
    const val PERSON = "person/{id}?title={title}"
    const val SEARCH = "search"
    const val FAVORITES = "favorites"
    const val SETTINGS = "settings"
    const val DOWNLOADS = "downloads"
    const val LIBRARIES = "libraries"

    fun library(id: String, title: String, type: String?) = "library/$id?title=${Uri.encode(title)}&type=${type.orEmpty()}"
    fun detail(id: String, season: String? = null) = "detail/$id?season=${season.orEmpty()}"
    fun person(id: String, title: String) = "person/$id?title=${Uri.encode(title)}"
}

/**
 * Stack navigation (§7): opening a screen pushes, Back pops (system back gesture), and opening
 * the screen you're already on scrolls it to the top instead of stacking a duplicate. The phone's
 * tab bar switches with [tab]: a place opens over Home, so Back from it returns Home.
 */
class Navigator(private val context: Context, val controller: NavHostController) {
    /** Screens listen for this to scroll to the top. */
    val scrollTop = MutableSharedFlow<String>(extraBufferCapacity = 1)

    /** Item whose actions sheet is open. */
    var actionsFor by mutableStateOf<Item?>(null)

    fun currentTarget(): String =
        controller.currentBackStackEntry?.savedStateHandle?.get<String>("target") ?: Routes.HOME

    /** The tab the screen on top belongs to; the tab bar lights it. */
    fun currentTab(): Tab = Tab.of(controller.currentBackStackEntry)

    fun go(target: String) {
        if (currentTarget() == target) {
            scrollTop.tryEmit(target)
            return
        }
        if (target == Routes.HOME) {
            controller.popBackStack(Routes.HOME, inclusive = false)
            return
        }
        // A tab's own screen starts that tab; anything else stays in the tab it was opened from.
        val tab = Tab.of(target) ?: currentTab()
        controller.navigate(target)
        controller.currentBackStackEntry?.savedStateHandle?.apply {
            set("target", target)
            set(Tab.KEY, tab.route)
        }
    }

    fun back() {
        controller.popBackStack()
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
        }
    }

    fun canGoBack(): Boolean = controller.previousBackStackEntry != null

    /** Where a card goes when opened (same rules as desktop's useOpen). */
    fun open(it: Item) {
        when {
            it.isFolderLike -> go(Routes.library(it.id, it.name, it.collectionType))
            it.type == "BoxSet" -> go(Routes.library(it.id, it.name, "boxset-items"))
            it.type == "Person" -> go(Routes.person(it.id, it.name))
            it.type == "Season" && it.seriesId != null -> go(Routes.detail(it.seriesId!!, it.id))
            else -> go(Routes.detail(it.id))
        }
    }

    fun play(it: Item, request: PlayRequest = PlayRequest(it.id)) {
        // The player grows in over the app instead of the system's "another app opens" animation
        // (it runs in its own task, for picture-in-picture).
        val options = ActivityOptions.makeCustomAnimation(context, R.anim.player_open, R.anim.stay)
        context.startActivity(PlayerActivity.intent(context, request.copy(itemId = it.id)), options.toBundle())
    }

    fun showActions(it: Item) {
        actionsFor = it
    }
}

val LocalNav = staticCompositionLocalOf<Navigator> { error("No Navigator") }

/**
 * Header (§5): 64 high, translucent over content, under the status bar. The back button keeps its
 * slot even when hidden so nothing shifts. Tablets show the libraries as tabs, with Favorites,
 * Search and Settings at the right; phones keep only Settings here, the rest is on the tab bar.
 */
@Composable
fun Header(solid: Boolean) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val entry by nav.controller.currentBackStackEntryAsState()
    val target = entry?.savedStateHandle?.get<String>("target") ?: Routes.HOME
    val canGoBack = entry != null && nav.controller.previousBackStackEntry != null
    val libs = app.views.filter { it.collectionType in SUPPORTED_LIBRARIES }
    // Downloads joins the places once something has been downloaded (it also opens from Settings and title pages).
    val hasDownloads = app.graph.downloads.entries.isNotEmpty()

    Column(
        Modifier
            .fillMaxWidth()
            // Over a banner it fades out downwards, like the desktop header, instead of ending in a hard edge.
            .background(if (solid) SolidColor(MqColor.bg.copy(alpha = 0.92f)) else Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.6f), Color.Transparent)))
            .windowInsetsPadding(WindowInsets.statusBars),
    ) {
        Row(
            Modifier.fillMaxWidth().height(MqSize.header).padding(horizontal = MqSpace.sp2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(MqSize.touch), contentAlignment = Alignment.Center) {
                if (canGoBack) MqIconButton(R.drawable.ic_back, "Back", { nav.back() }, iconSize = 22.dp)
            }
            MqBrandButton { nav.go(Routes.HOME) }
            if (!layout.compact) {
                Row(
                    Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1),
                ) {
                    MqTab("Home", target == Routes.HOME, { nav.go(Routes.HOME) })
                    libs.forEach { v ->
                        val t = Routes.library(v.id, v.name, v.collectionType)
                        MqTab(v.name, target == t, { nav.go(t) })
                    }
                    if (hasDownloads) MqTab("Downloads", target == Routes.DOWNLOADS, { nav.go(Routes.DOWNLOADS) })
                }
                MqIconButton(R.drawable.ic_heart, "Favorites", { nav.go(Routes.FAVORITES) }, active = target == Routes.FAVORITES)
                MqIconButton(R.drawable.ic_search, "Search", { nav.go(Routes.SEARCH) }, active = target == Routes.SEARCH)
            } else {
                Spacer(Modifier.weight(1f))
            }
            MqIconButton(R.drawable.ic_gear, "Settings", { nav.go(Routes.SETTINGS) }, active = target == Routes.SETTINGS)
        }
    }
}

/** "● Marquee" wordmark; tapping it goes Home. */
@Composable
fun MqBrandButton(onClick: () -> Unit) {
    Pressable(onClick = onClick, label = "Marquee, go to Home") {
        Row(
            Modifier.height(MqSize.touch).padding(horizontal = MqSpace.sp2).clearAndSetSemantics {},
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(10.dp).clip(MqShape.full).background(MqColor.accent))
            Spacer(Modifier.width(MqSpace.sp2))
            Text("Marquee", color = MqColor.text, fontSize = MqType.lg, fontWeight = FontWeight.Bold)
        }
    }
}
