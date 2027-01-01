package io.github.godyeh.marquee.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.view.KeyEvent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.pullToRefresh
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.core.content.ContextCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NamedNavArgument
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.inProgress
import io.github.godyeh.marquee.core.itemLabel
import io.github.godyeh.marquee.core.removedLine
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.ui.components.MqSheet
import io.github.godyeh.marquee.ui.components.SheetItem
import io.github.godyeh.marquee.ui.components.SheetLine
import io.github.godyeh.marquee.ui.screens.DetailScreen
import io.github.godyeh.marquee.ui.screens.DownloadsScreen
import io.github.godyeh.marquee.ui.screens.FavoritesScreen
import io.github.godyeh.marquee.ui.screens.HomeScreen
import io.github.godyeh.marquee.ui.screens.LibrariesScreen
import io.github.godyeh.marquee.ui.screens.LibraryScreen
import io.github.godyeh.marquee.ui.screens.LoginScreen
import io.github.godyeh.marquee.ui.screens.PersonScreen
import io.github.godyeh.marquee.ui.screens.SearchScreen
import io.github.godyeh.marquee.ui.screens.SettingsScreen
import io.github.godyeh.marquee.ui.screens.SkippingScreen
import io.github.godyeh.marquee.ui.screens.rememberInView
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.bottom
import io.github.godyeh.marquee.ui.theme.thisDevice
import io.github.godyeh.marquee.update.UpdateNote
import kotlin.math.roundToInt
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

@Composable
fun AppRoot() {
    val app = LocalApp.current
    Box(Modifier.fillMaxSize().background(MqColor.bg)) {
        if (app.booting) return@Box // the splash screen stays; sign-in or Home follows in a moment
        AnimatedContent(
            app.jf,
            Modifier.fillMaxSize(),
            transitionSpec = { fadeIn(MqMotion.arriving(delay = MqMotion.press)) togetherWith fadeOut(MqMotion.leaving()) },
            label = "signed in",
        ) { jf ->
            // Each side has a page of its own for the glass over it.
            CompositionLocalProvider(LocalBackdrop provides rememberBackdrop()) {
                Box(Modifier.fillMaxSize()) {
                    if (jf == null) LoginScreen(app.relogin) else CompositionLocalProvider(LocalJf provides jf) { Signed() }
                    Notes(signedIn = jf != null)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Signed() {
    val app = LocalApp.current
    val context = LocalContext.current
    val controller = rememberNavController()
    val jf = LocalJf.current
    val nav = remember(controller, jf) { Navigator(context, controller, jf) }
    val compact = LocalMqLayout.current.compact
    val tv = LocalMqLayout.current.tv
    val slide = with(LocalDensity.current) { 28.dp.toPx().roundToInt() }
    val reduced = LocalReducedMotion.current
    val motion = remember(slide, reduced, nav, tv) { ScreenMotion(slide, reduced, nav.carries, tv) }
    nav.carries.still = tv
    val top by controller.currentBackStackEntryAsState()
    val header = top?.let { headerOf(it) }
    val selection = top?.let { viewModel<ScreenStore>(viewModelStoreOwner = it).selection }
    val choosing = selection?.on == true
    // The whole window takes on the page's colour, and goes over to the next page's with it.
    val page = animateColorAsState(header?.tone ?: MqColor.bg, MqMotion.settling(), label = "page")
    val toPage = remember { FocusRequester() }
    val toPlace = remember { FocusRequester() }
    val pull = rememberPullToRefreshState()
    CompositionLocalProvider(LocalNav provides nav, LocalPage provides page, LocalTabBarSpace provides if (compact) TabBarSpace else 0.dp) {
        // What the glass over it shows: the page, and how it fades out under the header and the tab bar.
        val route = top?.destination?.route
        BehindGlass(
            Modifier.fillMaxSize().drawBehind { drawRect(page.value) }
                .pullToRefresh(app.reloading, pull, enabled = Routes.reloads(route) && !choosing) { app.reloadPage(says = route == Routes.HOME) }
                .pulledByHand(),
        ) {
            NavHost(
                controller,
                startDestination = Routes.HOME,
                modifier = Modifier.fillMaxSize().focusRequester(toPage).focusGroup(),
                enterTransition = { motion.enter(this, back = false) },
                exitTransition = { motion.exit(this, back = false) },
                popEnterTransition = { motion.enter(this, back = true) },
                popExitTransition = { motion.exit(this, back = true) },
                predictivePopEnterTransition = { edge -> motion.enterHeld(this, edge) },
                predictivePopExitTransition = { edge -> motion.exitHeld(this, edge) },
            ) {
                screen(Routes.HOME) { HomeScreen() }
                screen(Routes.LIBRARY, listOf(text("id"), text("title", ""), text("type", ""), text("sort", ""))) {
                    LibraryScreen(it.arg("id"), it.arg("title"), it.arg("type").ifEmpty { null }, recent = it.arg("sort") == "recent")
                }
                screen(Routes.DETAIL, listOf(text("id"), text("season", ""))) { DetailScreen(it.arg("id"), it.arg("season").ifEmpty { null }) }
                screen(Routes.PERSON, listOf(text("id"), text("title", ""))) { PersonScreen(it.arg("id"), it.arg("title")) }
                screen(Routes.SEARCH) { SearchScreen() }
                screen(Routes.FAVORITES) { FavoritesScreen() }
                screen(Routes.SETTINGS) { SettingsScreen() }
                screen(Routes.SKIPPING) { SkippingScreen() }
                screen(Routes.DOWNLOADS) { DownloadsScreen() }
                screen(Routes.LIBRARIES) { LibrariesScreen() }
            }
            if (header != null) HeaderFade(header)
            if (compact) TabBarFade(Modifier.align(Alignment.BottomCenter))
        }
        Box(Modifier.fillMaxSize().onFocusChanged { nav.inBars = it.hasFocus }) {
            Reloading(pull, app.reloading, Modifier.align(Alignment.TopCenter))
            Header(Modifier.align(Alignment.TopCenter).leadsTo(toPage, Key.DirectionDown, FocusDirection.Down), toPlace)
            // Phones: the places you switch between, at the bottom (§7).
            if (compact) TabBar(selection, Modifier.align(Alignment.BottomCenter).leadsTo(toPage, Key.DirectionUp, FocusDirection.Up))
            else SelectBar(selection, Modifier.align(Alignment.BottomCenter))
        }
        PageKeys(nav, top)
        // From further down in one of its places, Back on a TV leads up to them first: with a remote that's a long way.
        val focus = top?.let { viewModel<ScreenStore>(viewModelStoreOwner = it).focus }
        val down by remember(focus) { derivedStateOf { focus?.scroll?.canScrollBackward == true } }
        val place = Routes.place(Navigator.targetOf(top))
        BackHandler(tv && down && place in nav.places) {
            app.pages?.up()
            nav.scrollTop.tryEmit(place)
            toPlace.requestFocus()
        }
        // Back ends that first, and doesn't leave the page as well.
        BackHandler(choosing) { selection?.back() }
        DisposableEffect(choosing) {
            app.choosing = choosing
            onDispose { app.choosing = false }
        }
        nav.actions?.let { ActionsSheet(it) { nav.actions = null } }
        LaunchedEffect(controller) {
            controller.currentBackStackEntryFlow.collect { app.inSettings = Routes.inSettings(it.destination.route) }
        }
        LaunchedEffect(app.openDownloads) {
            if (app.openDownloads) {
                app.openDownloads = false
                nav.go(Routes.DOWNLOADS)
            }
        }
        AskForDownloadNotifications()
    }
}

/**
 * The way into the [page] with a keyboard or a remote from what floats over it. The page goes on under that, so by its
 * place nothing of it is below the header or above the tab bar.
 */
private fun Modifier.leadsTo(page: FocusRequester, key: Key, way: FocusDirection) =
    onKeyEvent { it.key == key && it.type == KeyEventType.KeyDown && page.requestFocus(way) }

private fun text(name: String, default: String? = null) = navArgument(name) {
    type = NavType.StringType
    if (default != null) defaultValue = default
}

private fun NavBackStackEntry.arg(name: String): String = arguments?.getString(name).orEmpty()

/** One screen of the app. It can see how it comes and goes ([LocalScreen]), and takes no taps on its way out. */
private fun NavGraphBuilder.screen(route: String, arguments: List<NamedNavArgument> = emptyList(), content: @Composable (NavBackStackEntry) -> Unit) =
    composable(route, arguments) { entry ->
        val screen = remember(entry, transition) { Screen(entry, transition) }
        val focus = viewModel<ScreenStore>().focus
        val nav = LocalNav.current
        val group = remember { FocusRequester() }
        val tv = LocalMqLayout.current.tv
        CompositionLocalProvider(LocalScreen provides screen, LocalPlace provides entry.id, LocalPageFocus provides focus, LocalBringIntoViewSpec provides rememberInView()) {
            // On a TV a place that's chosen is the one that's meant.
            FocusComes(focus, group) { nav.inBars && nav.steered && !tv }
            Box(Modifier.fillMaxSize().then(if (tv) Modifier.givesWay(transition, LocalPage.current, nav.carries) else Modifier.goesWhole(screen)).onFocusChanged { focus.here = it.hasFocus }.focusRequester(group).focusGroup()) {
                content(entry)
                if (transition.targetState == EnterExitState.PostExit) Box(Modifier.matchParentSize().pointerInput(Unit) { swallowTouches() })
            }
        }
    }

/** What the buttons do that aren't about one thing on a page (Keys.kt): to the places beside this one, and up and down the page. */
@Composable
private fun PageKeys(nav: Navigator, top: NavBackStackEntry?) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    val still by rememberUpdatedState(LocalReducedMotion.current)
    val compact by rememberUpdatedState(LocalMqLayout.current.compact)
    val focus = top?.let { viewModel<ScreenStore>(viewModelStoreOwner = it).focus }
    val on by rememberUpdatedState(focus)
    DisposableEffect(nav) {
        app.pages = object : Pages {
            private var turning: Job? = null

            override fun arrow(code: Int): Boolean {
                nav.steered = true
                on?.steered(down = code == KeyEvent.KEYCODE_DPAD_DOWN)
                return !nav.inBars && on?.catchUp() == true
            }

            override fun up() {
                on?.steered(down = false)
            }

            override fun pressed(key: PageKey) {
                when (key) {
                    PageKey.Search -> nav.place(Routes.SEARCH, compact)
                    PageKey.Settings -> nav.go(Routes.SETTINGS)
                    PageKey.Before -> nav.beside(-1, compact)
                    PageKey.After -> nav.beside(1, compact)
                    PageKey.Reload -> if (Routes.reloads(top?.destination?.route)) app.reloadPage(says = top?.destination?.route == Routes.HOME)
                    PageKey.PageUp, PageKey.PageDown -> {
                        turning?.cancel()
                        turning = scope.launch { on?.turn(if (key == PageKey.PageUp) -PAGE else PAGE, still) }
                    }
                    PageKey.Press, PageKey.Back, PageKey.Menu, PageKey.Play -> Unit
                }
            }
        }
        onDispose { app.pages = null }
    }
    // A controller's second stick, for as long as it's held.
    val px = with(LocalDensity.current) { STICK.toPx() }
    LaunchedEffect(app, px) {
        snapshotFlow { app.sticks.y != 0f }.collectLatest { held ->
            var at = withFrameNanos { it }
            while (held) withFrameNanos { now ->
                on?.scroll?.dispatchRawDelta(app.sticks.y * px * (now - at) / 1e9f)
                at = now
            }
        }
    }
}

/** How much of the window's height a page up or down goes. */
private const val PAGE = 0.7f

/** How far the second stick scrolls in a second. */
private val STICK = 1_600.dp

private suspend fun androidx.compose.ui.input.pointer.PointerInputScope.swallowTouches() {
    awaitPointerEventScope {
        while (true) awaitPointerEvent().changes.forEach { it.consume() }
    }
}

/**
 * Android 13+: the first time something downloads, asks to show notifications, so its progress and
 * "Downloaded" show in the shade. Asked once; downloads work either way. What comes by itself shows none, so it doesn't ask.
 */
@Composable
private fun AskForDownloadNotifications() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val app = LocalApp.current
    val context = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    val downloading = app.graph.downloads.entries.any { it.active && !it.auto }
    LaunchedEffect(downloading) {
        val prefs = app.graph.prefs
        if (downloading && !prefs.askedNotifications &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            prefs.askedNotifications = true
            ask.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }
}

/** Short messages and the note about a new version, at the bottom: over the bar that's there, or over the keyboard. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BoxScope.Notes(signedIn: Boolean) {
    val under = when {
        !signedIn || WindowInsets.isImeVisible -> 0.dp
        LocalMqLayout.current.compact -> TabBarSpace
        LocalApp.current.choosing -> selectBarRoom()
        else -> 0.dp
    }
    val lift by animateDpAsState(under, MqMotion.arriving(MqMotion.base), label = "over the bar")
    Column(
        Modifier.align(Alignment.BottomCenter).windowInsetsPadding(WindowInsets.bottom.union(WindowInsets.ime)).padding(bottom = lift),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        ToastHost()
        // Nor while something is being typed: there's little room over the keyboard, and what's typed into is there.
        UpdateNote(quiet = signedIn && LocalApp.current.inSettings || LocalMqLayout.current.tv || WindowInsets.isImeVisible)
    }
}

/**
 * Toasts (§4): a capsule of glass at the bottom centre, info for 3.5 s, errors for 7 s, gone sooner at a tap;
 * read out by screen readers. One at a time; a new one takes the old one's place.
 */
@Composable
private fun ToastHost() {
    val app = LocalApp.current
    val t = app.toast
    LaunchedEffect(t?.id) {
        if (t != null) {
            delay(if (t.error) 7_000 else 3_500)
            app.dismissToast(t.id)
        }
    }
    val said = rememberLast(t) ?: return
    key(said.id) {
        Floats(t != null, from = DpOffset(0.dp, MqSpace.sp4), scale = 0.96f, comes = MqMotion.slow) { ToastCard(said) { app.dismissToast(said.id) } }
    }
}

@Composable
private fun ToastCard(t: Toast, onDismiss: () -> Unit) {
    // As high as a button and a capsule while it's one line, and just as round when it's more.
    val below = if (LocalMqLayout.current.compact) MqSpace.sp3 else MqSpace.sp8
    Row(
        Modifier
            .padding(start = MqSpace.sp4, end = MqSpace.sp4, bottom = below)
            .widthIn(max = 560.dp)
            .heightIn(min = MqSize.ctlH)
            .glassy(MqShape.box, thick = true)
            .clickable(interactionSource = null, indication = null, onClickLabel = "Dismiss", onClick = onDismiss)
            .semantics(mergeDescendants = true) { liveRegion = if (t.error) LiveRegionMode.Assertive else LiveRegionMode.Polite }
            .padding(start = if (t.error) MqSpace.sp4 else MqSpace.sp5, end = MqSpace.sp5, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3),
    ) {
        if (t.error) Icon(painterResource(R.drawable.ic_alert), contentDescription = null, tint = MqColor.danger, modifier = Modifier.size(20.dp))
        Text(t.message, color = MqColor.text, fontSize = MqType.sm, fontWeight = FontWeight.Medium, lineHeight = 1.45.em)
    }
}

/**
 * A title's actions (§4), as a sheet: the same ones in the same order as the desktop's menu
 * (components/ItemMenu.tsx).
 */
@Composable
private fun ActionsSheet(of: Actions, onDismiss: () -> Unit) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val jf = LocalJf.current
    val downloads = app.graph.downloads
    // As things stood when it opened: what the chosen action changes shouldn't rewrite the sheet as it leaves.
    val now = app.titles.current(of.item)
    val it = remember { now }
    val saved = remember { downloads.entry(it.id) }
    val here = thisDevice()
    val canDownload = it.type in Item.DIRECT_PLAY_TYPES && it.canDownload != false
    MqSheet(itemLabel(it), onDismiss) { sheet ->
        if (it.isPlayable) {
            val resume = it.inProgress
            // The sheet goes first. What it takes to play is asked for by then.
            fun play(request: PlayRequest) {
                nav.ready(it, request)
                sheet.close { nav.play(it, request) }
            }
            SheetItem(if (resume) "Resume" else "Play", R.drawable.ic_play) { play(PlayRequest(it.id)) }
            if (resume) SheetItem("Play from Start", R.drawable.ic_restart) { play(PlayRequest(it.id, fromStart = true)) }
        }
        SheetItem("Open", R.drawable.ic_info) { sheet.close { nav.open(it) } }
        if (it.type == "Episode" && it.seriesId != null) {
            SheetItem("Go to Show", R.drawable.ic_show) { sheet.close { nav.go(Routes.detail(it.seriesId!!, it.seasonId)) } }
        }
        if (it.type != "Folder") SheetLine()
        if (it.isPlayable || it.type == "BoxSet") {
            SheetItem(if (it.played) "Mark as Unwatched" else "Mark as Watched", R.drawable.ic_check) { sheet.close { app.setPlayed(it, !it.played) } }
        }
        if (it.canSave) {
            SheetItem(if (it.isSaved) "Remove from Watchlist" else "Add to Watchlist", if (it.isSaved) R.drawable.ic_bookmark_filled else R.drawable.ic_bookmark) {
                sheet.close { app.setSaved(it, !it.isSaved) }
            }
        }
        if (it.type != "Folder") {
            SheetItem(if (it.isFavorite) "Remove from Favorites" else "Add to Favorites", if (it.isFavorite) R.drawable.ic_heart_filled else R.drawable.ic_heart) {
                sheet.close { app.setFavorite(it, !it.isFavorite) }
            }
        }
        if (of.remove != null) SheetItem("Remove from Continue Watching", R.drawable.ic_close) { sheet.close(of.remove) }
        if (saved != null || canDownload) {
            SheetLine()
            if (of.select != null) SheetItem("Select", R.drawable.ic_select) { sheet.close(of.select) }
        }
        if (canDownload && saved == null) {
            SheetItem("Download", R.drawable.ic_download) {
                sheet.close {
                    app.viewModelScopeLaunch {
                        val why = downloads.start(jf, it)
                        app.notify(why ?: "Downloading ${it.name}", error = why != null)
                    }
                }
            }
        }
        if (saved != null) {
            val over = saved.done || saved.state == DownloadState.Failed
            SheetItem(if (over) "Remove Download" else "Cancel Download", R.drawable.ic_delete, danger = true) {
                sheet.close {
                    downloads.remove(listOf(it.id))
                    app.notify(removedLine(listOf(saved), here))
                }
            }
        }
    }
}
