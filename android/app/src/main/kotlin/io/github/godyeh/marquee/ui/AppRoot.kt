package io.github.godyeh.marquee.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.navigation.NamedNavArgument
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.inProgress
import io.github.godyeh.marquee.core.itemLabel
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
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.thisDevice
import io.github.godyeh.marquee.update.UpdateNote
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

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
            if (jf == null) LoginScreen(app.relogin) else CompositionLocalProvider(LocalJf provides jf) { Signed() }
        }
        Notes(signedIn = app.jf != null)
    }
}

@Composable
private fun Signed() {
    val app = LocalApp.current
    val context = LocalContext.current
    val controller = rememberNavController()
    val jf = LocalJf.current
    val nav = remember(controller, jf) { Navigator(context, controller, jf) }
    val compact = LocalMqLayout.current.compact
    val backdrop = rememberBackdrop()
    val slide = with(LocalDensity.current) { 28.dp.toPx().roundToInt() }
    val reduced = LocalReducedMotion.current
    val motion = remember(slide, reduced, nav) { ScreenMotion(slide, reduced, nav.carries) }
    CompositionLocalProvider(LocalNav provides nav, LocalBackdrop provides backdrop, LocalTabBarSpace provides if (compact) TabBarSpace else 0.dp) {
        Box(Modifier.fillMaxSize()) {
            NavHost(
                controller,
                startDestination = Routes.HOME,
                modifier = Modifier.fillMaxSize().behindGlass(backdrop),
                enterTransition = { motion.enter(this, back = false) },
                exitTransition = { motion.exit(this, back = false) },
                popEnterTransition = { motion.enter(this, back = true) },
                popExitTransition = { motion.exit(this, back = true) },
                predictivePopEnterTransition = { edge -> motion.enterHeld(this, edge) },
                predictivePopExitTransition = { edge -> motion.exitHeld(this, edge) },
            ) {
                screen(Routes.HOME) { HomeScreen() }
                screen(Routes.LIBRARY, listOf(text("id"), text("title", ""), text("type", ""))) {
                    LibraryScreen(it.arg("id"), it.arg("title"), it.arg("type").ifEmpty { null })
                }
                screen(Routes.DETAIL, listOf(text("id"), text("season", ""))) { DetailScreen(it.arg("id"), it.arg("season").ifEmpty { null }) }
                screen(Routes.PERSON, listOf(text("id"), text("title", ""))) { PersonScreen(it.arg("id"), it.arg("title")) }
                screen(Routes.SEARCH) { SearchScreen() }
                screen(Routes.FAVORITES) { FavoritesScreen() }
                screen(Routes.SETTINGS) { SettingsScreen() }
                screen(Routes.DOWNLOADS) { DownloadsScreen() }
                screen(Routes.LIBRARIES) { LibrariesScreen() }
            }
            Header(Modifier.align(Alignment.TopCenter))
            // Phones: the places you switch between, at the bottom (§7).
            if (compact) TabBar(Modifier.align(Alignment.BottomCenter))
        }
        nav.actionsFor?.let { ActionsSheet(it) { nav.actionsFor = null } }
        LaunchedEffect(controller) {
            controller.currentBackStackEntryFlow.collect { app.inSettings = it.destination.route == Routes.SETTINGS }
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

private fun text(name: String, default: String? = null) = navArgument(name) {
    type = NavType.StringType
    if (default != null) defaultValue = default
}

private fun NavBackStackEntry.arg(name: String): String = arguments?.getString(name).orEmpty()

/** One screen of the app. It can see how it comes and goes ([LocalScreen]), and takes no taps on its way out. */
private fun NavGraphBuilder.screen(route: String, arguments: List<NamedNavArgument> = emptyList(), content: @Composable (NavBackStackEntry) -> Unit) =
    composable(route, arguments) { entry ->
        val screen = remember(entry, transition) { Screen(entry, transition) }
        CompositionLocalProvider(LocalScreen provides screen, LocalPlace provides entry.id) {
            Box(Modifier.fillMaxSize()) {
                content(entry)
                if (transition.targetState == EnterExitState.PostExit) Box(Modifier.matchParentSize().pointerInput(Unit) { swallowTouches() })
            }
        }
    }

private suspend fun androidx.compose.ui.input.pointer.PointerInputScope.swallowTouches() {
    awaitPointerEventScope {
        while (true) awaitPointerEvent().changes.forEach { it.consume() }
    }
}

/**
 * Android 13+: the first time something downloads, asks to show notifications, so its progress and
 * "Downloaded" show in the shade. Asked once; downloads work either way.
 */
@Composable
private fun AskForDownloadNotifications() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val app = LocalApp.current
    val context = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    val downloading = app.graph.downloads.entries.any { it.active }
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

/** Short messages and the note about a new version, at the bottom: over a phone's tab bar, or over the keyboard. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BoxScope.Notes(signedIn: Boolean) {
    val compact = LocalMqLayout.current.compact
    val overBar = signedIn && compact && !WindowInsets.isImeVisible
    val lift by animateDpAsState(if (overBar) TabBarSpace else 0.dp, MqMotion.arriving(MqMotion.base), label = "over the tab bar")
    Column(
        Modifier.align(Alignment.BottomCenter).windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime)).padding(bottom = lift),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        ToastHost()
        UpdateNote(quiet = signedIn && LocalApp.current.inSettings)
    }
}

/**
 * Toasts (§4): a capsule at the bottom centre, info for 3.5 s, errors for 7 s, gone sooner at a tap;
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
    val rise = arrive(MqSpace.sp4)
    val come = if (LocalReducedMotion.current) rise else rise + scaleIn(MqMotion.arriving(), initialScale = 0.96f)
    val go = leave()
    AnimatedContent(
        t,
        contentKey = { it?.id },
        contentAlignment = Alignment.BottomCenter,
        transitionSpec = { (come togetherWith go).using(SizeTransform(clip = false) { _, _ -> snap() }) },
        label = "toast",
    ) { shown -> if (shown == null) Spacer(Modifier) else ToastCard(shown) { app.dismissToast(shown.id) } }
}

@Composable
private fun ToastCard(t: Toast, onDismiss: () -> Unit) {
    // A capsule while it's one line, and still round when it's more.
    val shape = RoundedCornerShape(22.dp)
    val below = if (LocalMqLayout.current.compact) MqSpace.sp3 else MqSpace.sp6
    Box(Modifier.padding(start = MqSpace.sp4, end = MqSpace.sp4, bottom = below).widthIn(max = 560.dp)) {
        FloatShadow(shape)
        Text(
            t.message,
            color = MqColor.text,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier
                .clip(shape)
                .background(MqColor.float)
                .border(1.dp, if (t.error) MqColor.errorLine else MqColor.line, shape)
                .clickable(interactionSource = null, indication = null, onClickLabel = "Dismiss", onClick = onDismiss)
                .semantics { liveRegion = if (t.error) LiveRegionMode.Assertive else LiveRegionMode.Polite }
                .padding(horizontal = MqSpace.sp5, vertical = 11.dp),
        )
    }
}

/**
 * A title's actions (§4), as a sheet: the same ones in the same order as the desktop's menu
 * (components/ItemMenu.tsx).
 */
@Composable
private fun ActionsSheet(item: Item, onDismiss: () -> Unit) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val jf = LocalJf.current
    val downloads = app.graph.downloads
    // As things stood when it opened: what the chosen action changes shouldn't rewrite the sheet as it leaves.
    val now = app.titles.current(item)
    val it = remember { now }
    val saved = remember { downloads.entry(item.id) }
    val here = thisDevice()
    val canDownload = it.type in Item.DIRECT_PLAY_TYPES && it.canDownload != false
    MqSheet(itemLabel(it), onDismiss) { sheet ->
        if (it.isPlayable) {
            val resume = it.inProgress
            SheetItem(if (resume) "Resume" else "Play", R.drawable.ic_play) { sheet.close { nav.play(it) } }
            if (resume) SheetItem("Play from Start", R.drawable.ic_restart) { sheet.close { nav.play(it, PlayRequest(it.id, fromStart = true)) } }
        }
        SheetItem("Open", R.drawable.ic_info) { sheet.close { nav.open(it) } }
        if (it.type == "Episode" && it.seriesId != null) {
            SheetItem("Go to Show", R.drawable.ic_show) { sheet.close { nav.go(Routes.detail(it.seriesId!!, it.seasonId)) } }
        }
        if (it.type != "Folder") SheetLine()
        if (it.isPlayable || it.type == "BoxSet") {
            SheetItem(if (it.played) "Mark as Unwatched" else "Mark as Watched", R.drawable.ic_check) { sheet.close { app.setPlayed(it, !it.played) } }
        }
        if (it.type != "Folder") {
            SheetItem(if (it.isFavorite) "Remove from Favorites" else "Add to Favorites", if (it.isFavorite) R.drawable.ic_heart_filled else R.drawable.ic_heart) {
                sheet.close { app.setFavorite(it, !it.isFavorite) }
            }
        }
        if (saved != null || canDownload) SheetLine()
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
                    downloads.remove(it.id)
                    app.notify(if (saved.done) "Removed ${it.name} from $here" else "Cancelled ${it.name}")
                }
            }
        }
    }
}
