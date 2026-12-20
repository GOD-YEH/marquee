package io.github.godyeh.marquee.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.TICKS_PER_SECOND
import io.github.godyeh.marquee.core.itemLabel
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.screens.DetailScreen
import io.github.godyeh.marquee.ui.screens.FavoritesScreen
import io.github.godyeh.marquee.ui.screens.HomeScreen
import io.github.godyeh.marquee.ui.screens.LibraryScreen
import io.github.godyeh.marquee.ui.screens.LoginScreen
import io.github.godyeh.marquee.ui.screens.PersonScreen
import io.github.godyeh.marquee.ui.screens.SearchScreen
import io.github.godyeh.marquee.ui.screens.SettingsScreen
import io.github.godyeh.marquee.ui.screens.DownloadsScreen
import io.github.godyeh.marquee.ui.screens.LibrariesScreen
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.update.UpdateNote
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun AppRoot() {
    val app = LocalApp.current
    Box(Modifier.fillMaxSize().background(MqColor.bg)) {
        when {
            app.booting -> Unit // the splash background stays; sign-in or Home follows in a moment
            app.jf == null -> LoginScreen(app.relogin)
            else -> Signed()
        }
        // On a phone, notes and toasts sit above the tab bar.
        val lift = if (!app.booting && app.jf != null && LocalMqLayout.current.compact) TabBarSpace else 0.dp
        if (!app.booting) UpdateNote(Modifier.align(Alignment.BottomCenter).padding(bottom = lift))
        ToastHost(Modifier.align(Alignment.BottomCenter).padding(bottom = lift))
    }
}

@Composable
private fun Signed() {
    val context = LocalContext.current
    val controller = rememberNavController()
    val nav = remember(controller) { Navigator(context, controller) }
    val compact = LocalMqLayout.current.compact
    CompositionLocalProvider(LocalNav provides nav, LocalTabBarSpace provides if (compact) TabBarSpace else 0.dp) {
      Box(Modifier.fillMaxSize()) {
        val motion = ScreenMotion(LocalDensity.current, LocalReducedMotion.current)
        NavHost(
            controller,
            startDestination = Routes.HOME,
            modifier = Modifier.fillMaxSize(),
            enterTransition = { motion.enter(this, back = false) },
            exitTransition = { motion.exit(this, back = false) },
            popEnterTransition = { motion.enter(this, back = true) },
            popExitTransition = { motion.exit(this, back = true) },
        ) {
            composable(Routes.HOME) { HomeScreen() }
            composable(
                Routes.LIBRARY,
                arguments = listOf(
                    navArgument("id") { type = NavType.StringType },
                    navArgument("title") { type = NavType.StringType; defaultValue = "" },
                    navArgument("type") { type = NavType.StringType; defaultValue = "" },
                ),
            ) { e ->
                val a = e.arguments!!
                LibraryScreen(a.getString("id")!!, a.getString("title").orEmpty(), a.getString("type").orEmpty().ifEmpty { null })
            }
            composable(
                Routes.DETAIL,
                arguments = listOf(
                    navArgument("id") { type = NavType.StringType },
                    navArgument("season") { type = NavType.StringType; defaultValue = "" },
                ),
            ) { e ->
                val a = e.arguments!!
                DetailScreen(a.getString("id")!!, a.getString("season").orEmpty().ifEmpty { null })
            }
            composable(
                Routes.PERSON,
                arguments = listOf(
                    navArgument("id") { type = NavType.StringType },
                    navArgument("title") { type = NavType.StringType; defaultValue = "" },
                ),
            ) { e ->
                val a = e.arguments!!
                PersonScreen(a.getString("id")!!, a.getString("title").orEmpty())
            }
            composable(Routes.SEARCH) { SearchScreen() }
            composable(Routes.FAVORITES) { FavoritesScreen() }
            composable(Routes.SETTINGS) { SettingsScreen() }
            composable(Routes.DOWNLOADS) { DownloadsScreen() }
            composable(Routes.LIBRARIES) { LibrariesScreen() }
        }
        // Phones: the places you switch between, at the bottom (§7).
        if (compact) TabBar(Modifier.align(Alignment.BottomCenter))
      }
        nav.actionsFor?.let { ActionsSheet(it) { nav.actionsFor = null } }
        val app = LocalApp.current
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

/**
 * Toasts (§4): capsule at the bottom centre, info for 3.5 s, errors for 7 s, read out by screen
 * readers. One at a time; a new one replaces the old.
 */
@Composable
private fun ToastHost(modifier: Modifier) {
    val app = LocalApp.current
    val t = app.toast
    LaunchedEffect(t?.id) {
        if (t != null) {
            delay(if (t.error) 7_000 else 3_500)
            app.dismissToast(t.id)
        }
    }
    AnimatedVisibility(
        visible = t != null,
        enter = fadeIn(tween(MqMotion.fade, easing = MqMotion.ease)),
        exit = fadeOut(tween(MqMotion.fade, easing = MqMotion.ease)),
        modifier = modifier.windowInsetsPadding(WindowInsets.navigationBars).padding(MqSpace.sp6),
    ) {
        val shown = remember(t?.id) { t } ?: return@AnimatedVisibility
        Row(
            Modifier
                .widthIn(max = 520.dp)
                .clip(MqShape.full)
                .background(MqColor.toast)
                .border(1.dp, if (shown.error) MqColor.toastErrorLine else MqColor.line, MqShape.full)
                .padding(horizontal = MqSpace.sp5, vertical = MqSpace.sp3)
                .semantics { liveRegion = if (shown.error) LiveRegionMode.Assertive else LiveRegionMode.Polite },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(shown.message, color = MqColor.text, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

/**
 * Actions menu (§4), as a bottom sheet on a phone. Same items in the same order everywhere:
 * Play/Resume · Play from Start · Open · Go to Show · Mark as Watched · Add to Favorites · Download.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ActionsSheet(item: Item, onDismiss: () -> Unit) {
    val app = LocalApp.current
    val nav = LocalNav.current
    val jf = app.jf ?: return
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()

    fun close(then: () -> Unit = {}) {
        scope.launch { state.hide() }.invokeOnCompletion { onDismiss(); then() }
    }

    fun change(what: String, block: suspend () -> Unit) {
        close()
        app.viewModelScopeLaunch {
            try {
                block()
                app.bump()
            } catch (e: Exception) {
                app.notify("Couldn't update $what: ${e.message ?: e}", error = true)
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = state,
        containerColor = MqColor.surfaceSolid,
        shape = MqShape.panelTop,
    ) {
        Column(Modifier.fillMaxWidth().padding(bottom = MqSpace.sp6)) {
            Text(
                itemLabel(item),
                color = MqColor.muted,
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = MqSpace.sp6, vertical = MqSpace.sp2),
            )
            if (item.isPlayable) {
                val resume = item.resumeTicks > 30 * TICKS_PER_SECOND
                SheetItem(if (resume) "Resume" else "Play", R.drawable.ic_play) { close { nav.play(item) } }
                if (resume) SheetItem("Play from Start", R.drawable.ic_restart) { close { nav.play(item, PlayRequest(item.id, fromStart = true)) } }
            }
            SheetItem("Open", R.drawable.ic_chevron_right) { close { nav.open(item) } }
            if (item.type == "Episode" && item.seriesId != null) {
                SheetItem("Go to Show", R.drawable.ic_chevron_right) { close { nav.go(Routes.detail(item.seriesId!!, item.seasonId)) } }
            }
            HorizontalDivider(color = MqColor.line, modifier = Modifier.padding(vertical = MqSpace.sp2))
            if (item.isPlayable || item.type == "BoxSet") {
                val played = item.played
                SheetItem(if (played) "Mark as Unwatched" else "Mark as Watched", R.drawable.ic_check) {
                    change("watched status") { jf.setPlayed(item.id, !played) }
                }
            }
            val fav = item.isFavorite
            SheetItem(if (fav) "Remove from Favorites" else "Add to Favorites", if (fav) R.drawable.ic_heart_filled else R.drawable.ic_heart) {
                change("Favorites") { jf.setFavorite(item.id, !fav) }
            }
            if (item.type in Item.DIRECT_PLAY_TYPES && item.canDownload != false) {
                val downloads = app.graph.downloads
                val saved = downloads.entry(item.id)
                when {
                    saved == null || saved.state == DownloadState.Failed -> SheetItem("Download", R.drawable.ic_download) {
                        close()
                        app.viewModelScopeLaunch {
                            val why = downloads.start(jf, item)
                            app.notify(why ?: "Downloading ${item.name}", error = why != null)
                        }
                    }
                    saved.done -> SheetItem("Remove Download", R.drawable.ic_delete) {
                        close { downloads.remove(item.id); app.notify("Removed ${item.name} from this phone") }
                    }
                    else -> SheetItem("Cancel Download", R.drawable.ic_delete) {
                        close { downloads.remove(item.id); app.notify("Cancelled ${item.name}") }
                    }
                }
            }
        }
    }
}

@Composable
private fun SheetItem(text: String, icon: Int, onClick: () -> Unit) {
    Pressable(onClick = onClick, label = null, shape = MqShape.xs, modifier = Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().height(52.dp).padding(horizontal = MqSpace.sp6),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4),
        ) {
            Icon(painterResource(icon), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(20.dp))
            Text(text, color = MqColor.text, style = MaterialTheme.typography.bodyLarge)
            Spacer(Modifier.weight(1f))
        }
    }
}
