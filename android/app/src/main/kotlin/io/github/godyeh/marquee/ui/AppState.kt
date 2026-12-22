package io.github.godyeh.marquee.ui

import android.app.Application
import android.os.SystemClock
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.godyeh.marquee.MarqueeApp
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.Session
import io.github.godyeh.marquee.core.Titles
import io.github.godyeh.marquee.core.UserData
import io.github.godyeh.marquee.core.fromLastTime
import io.github.godyeh.marquee.core.fromServer
import io.github.godyeh.marquee.player.PlaybackBus
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** Who to sign back in after the server ended the session (§6: server and user already filled in). */
data class Relogin(val server: String, val serverName: String?, val userName: String)

data class Toast(val id: Long, val message: String, val error: Boolean)

/**
 * How each title stands (watched, favorite, how far along), as something screens can watch: marking a
 * title on one screen shows on every other at once, and only what shows that title is drawn again.
 */
class TitleStates {
    private val cells = ConcurrentHashMap<String, MutableState<UserData?>>()
    val store = Titles { id, data -> cells[id]?.value = data }

    /** [item] as it stands now. */
    @Composable
    fun current(item: Item): Item {
        val cell = remember(this, item.id) {
            cells.getOrPut(item.id) { mutableStateOf(null) }.also { if (it.value == null) it.value = store.data(item.id) }
        }
        val data = cell.value
        return if (data == null || data == item.userData) item else remember(item, data) { item.copy(userData = data) }
    }
}

/** App-wide state: the session, the libraries, toasts, and the refresh counter screens watch. */
class AppViewModel(app: Application) : AndroidViewModel(app) {
    val graph = (app as MarqueeApp).graph

    /** Until the saved sign-in has been read, which takes a moment; the splash screen stays that long. */
    var booting by mutableStateOf(true)
        private set
    var jf by mutableStateOf<Jellyfin?>(null)
        private set
    var titles by mutableStateOf(TitleStates())
        private set

    /** The libraries, null until they're known; [viewsError] says why they can't be. */
    var views by mutableStateOf<List<Item>?>(null)
        private set
    var viewsError by mutableStateOf<String?>(null)
        private set
    var relogin by mutableStateOf<Relogin?>(null)
        private set

    /** Goes up after playback ends and after something is marked watched or a favorite; screens refresh in place. */
    var refreshKey by mutableIntStateOf(0)
        private set

    var toast by mutableStateOf<Toast?>(null)
        private set

    /** The last search of this session, to pick up from. */
    var searched = ""

    /** Set by the downloads notification: the signed-in app opens its Downloads screen. */
    var openDownloads by mutableStateOf(false)
    private var toastId = 0L
    private var viewsJob: Job? = null
    private val shown = MutableStateFlow(false)
    private var leftAt = 0L

    /** When the server last came back, and how long it's given if it goes again soon after. */
    private var backAt = -AGAIN_MS
    private var againIn = 0L

    init {
        viewModelScope.launch {
            // The app opens straight away with the saved sign-in: a server that's slow or away doesn't
            // hold it up, and one that has ended the session answers 401, which leads to signing in.
            val saved = withContext(Dispatchers.IO) { graph.sessions.load() }
            if (saved != null) start(saved)
            booting = false
        }
        viewModelScope.launch {
            PlaybackBus.ended.collect { played ->
                val client = jf ?: return@collect
                launch {
                    runCatching { titles.store.refresh(client, played) }
                    learnDownloads(played.mapNotNull(graph.downloads::entry))
                }
                refreshKey++
            }
        }
        viewModelScope.launch {
            snapshotFlow { graph.connection.offline }.collect { gone ->
                val client = jf
                when {
                    client == null -> Unit
                    // Downloads that wait for the server needn't wait any longer.
                    !gone -> graph.downloads.resume()
                    // Asked again until it answers, so everything comes back by itself. One that drops out
                    // again and again is given longer each time.
                    viewsJob?.isActive != true -> {
                        againIn = if (SystemClock.elapsedRealtime() - backAt < AGAIN_MS) (againIn * 2).coerceIn(5_000L, AGAIN_MS) else 0
                        loadViews(client, stale = true, after = againIn)
                    }
                }
            }
        }
        // The phone has a network again: no need to wait.
        viewModelScope.launch {
            graph.connection.back.collect { jf?.let { loadViews(it, stale = true) } }
        }
    }

    /** Marquee is on screen, or no longer. After a while away, what it shows is asked for again. */
    fun shown(on: Boolean) {
        if (on == shown.value) return
        if (on) {
            graph.downloads.resume()
            if (leftAt > 0 && SystemClock.elapsedRealtime() - leftAt > STALE_MS) reload()
        } else {
            leftAt = SystemClock.elapsedRealtime()
        }
        shown.value = on
    }

    private fun start(session: Session) {
        lateinit var client: Jellyfin
        titles = TitleStates()
        client = graph.jellyfin(session, titles.store) { expire(client) }
        jf = client
        graph.downloads.signedIn(client)
        viewModelScope.launch {
            graph.downloads.ready()
            if (jf === client) learnDownloads(graph.downloads.entries)
        }
        views = null
        loadViews(client)
    }

    /**
     * Where downloads were left shows everywhere, not only in Downloads: without a connection in place
     * of what the server said last time, and what it hasn't heard of yet until it has.
     */
    private fun learnDownloads(entries: List<DownloadEntry>) {
        val (ours, told) = entries.partition { it.unsynced }
        titles.store.learn(told.map { it.asLeft }, Titles.ON_THIS_DEVICE)
        titles.store.learn(ours.map { it.asLeft }, titles.store.now())
    }

    /**
     * Libraries drive the header and Home: last time's first, then the server's. While it can't be
     * reached it's asked again after 5 s, doubling to 60 s (§6), and as soon as another request gets
     * through. [stale]: what's on screen is from before, and is asked for again once the server answers.
     */
    private fun loadViews(client: Jellyfin, stale: Boolean = false, after: Long = 0) {
        viewsJob?.cancel()
        viewsError = null
        viewsJob = viewModelScope.launch {
            if (views == null) views = runCatching { fromLastTime { client.views().items } }.getOrNull()
            delay(after)
            var missed = stale
            var wait = 5_000L
            while (jf === client) {
                shown.first { it }
                try {
                    views = fromServer { client.views().items }
                    viewsError = null
                    if (missed) backAt = SystemClock.elapsedRealtime()
                    // Places from downloads watched without a connection go to the server first, so
                    // Continue Watching shows them.
                    if (graph.downloads.sync(client) || missed) refreshKey++
                    return@launch
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    missed = true
                    if (views == null) viewsError = e.message ?: WENT_WRONG
                    if (graph.connection.offline) withTimeoutOrNull(wait) { snapshotFlow { graph.connection.offline }.first { !it } }
                    else delay(wait)
                    wait = (wait * 2).coerceAtMost(60_000L)
                }
            }
        }
    }

    /** Try Again: everything on screen is asked for once more. */
    fun reload() {
        reloadViews()
        refreshKey++
    }

    /** Try Again, where the libraries couldn't be loaded. */
    fun reloadViews() {
        jf?.let(::loadViews)
    }

    fun signedIn(session: Session) {
        viewModelScope.launch(Dispatchers.IO) { graph.sessions.save(session) }
        relogin = null
        toast = null
        start(session)
    }

    fun signOut() {
        val client = jf ?: return
        graph.appScope.launch { client.logout() }
        leave()
        graph.clearOfflineCache()
        graph.prefs.clearSearches()
        relogin = null
    }

    /** The server rejected the token: back to sign-in with the server and user filled in. */
    private fun expire(client: Jellyfin) {
        if (jf !== client) return // someone else has signed in since
        leave()
        val s = client.session
        relogin = Relogin(s.server, s.serverName, s.userName)
    }

    private fun leave() {
        viewsJob?.cancel()
        graph.sessions.clear()
        graph.downloads.signedOut()
        jf = null
        toast = null
        searched = ""
    }

    /** Work that should outlive the screen that started it (e.g. a download started from a sheet). */
    fun viewModelScopeLaunch(block: suspend () -> Unit) {
        viewModelScope.launch { block() }
    }

    /** Marks [item] watched or not. It shows at once everywhere, and is taken back if the server says no. */
    fun setPlayed(item: Item, on: Boolean) = change("watched status") { titles.store.setPlayed(it, item, on) }

    fun setFavorite(item: Item, on: Boolean) = change("Favorites") { titles.store.setFavorite(it, item, on) }

    private fun change(what: String, block: suspend (Jellyfin) -> Unit) {
        val client = jf ?: return
        viewModelScope.launch {
            try {
                block(client)
                refreshKey++
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("Couldn’t update $what. ${e.message ?: ""}".trim(), error = true)
            }
        }
    }

    fun notify(message: String, error: Boolean = false) {
        toast = Toast(++toastId, message, error)
    }

    fun dismissToast(id: Long) {
        if (toast?.id == id) toast = null
    }
}

/** What's on screen counts as out of date after this long away from it (as on the web, src/App.tsx). */
private const val STALE_MS = 10 * 60_000L

/** The longest a server that keeps dropping out is left alone before it's asked again. */
private const val AGAIN_MS = 5 * 60_000L

val LocalApp = staticCompositionLocalOf<AppViewModel> { error("No AppViewModel") }

/**
 * The signed-in server, for every screen past sign-in. A screen on its way out after signing out
 * still has the one it was drawn with.
 */
val LocalJf = staticCompositionLocalOf<Jellyfin> { error("Not signed in") }

/** What to say when something failed without words of its own. */
internal const val WENT_WRONG = "Something went wrong."

/**
 * One async section's state (§6): loading, loaded, empty or failed. A background refresh that fails
 * keeps what's on screen; only a first load shows the error.
 */
class Load<T> internal constructor(private val scope: CoroutineScope) {
    var data by mutableStateOf<T?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var loading by mutableStateOf(true)
        private set

    /** What's shown is what the server said last time; its new answer is on its way, or [error] says why not. */
    var lastTime by mutableStateOf(false)
        private set

    internal var loader: suspend () -> T = { throw IllegalStateException("not set") }

    /** What to show until the server answers, made from its answers of last time only. */
    internal var before: (suspend () -> T)? = null
    internal var seenRefresh = Int.MIN_VALUE
    private var job: Job? = null

    fun reload() = run()

    internal fun run() {
        job?.cancel()
        loading = true
        if (data == null) error = null
        job = scope.launch {
            try {
                val first = before
                if (data == null && first != null) {
                    runCatching { fromLastTime(first) }.getOrNull()?.let {
                        data = it
                        lastTime = true
                    }
                }
                val v = loader()
                data = v
                error = null
                lastTime = false
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (data == null || lastTime) error = e.message ?: WENT_WRONG
            } finally {
                loading = false
            }
        }
    }

    /** Update what's shown without a reload. */
    fun set(value: T) {
        data = value
        lastTime = false
    }
}

/** Holds a screen's loads for as long as the screen is on the back stack, so Back shows it as it was. */
class ScreenStore : ViewModel() {
    val loads = HashMap<String, Any>()
    val header = HeaderInfo()
}

/**
 * Loads something for as long as its screen is on the back stack, and again (quietly) whenever
 * [refresh] goes up. With [kept], what the server said last time shows until it answers; [before]
 * makes that out of its last answers in a way of its own.
 */
@Suppress("UNCHECKED_CAST")
@Composable
fun <T> rememberLoad(
    vararg keys: Any?,
    refresh: Int = LocalApp.current.refreshKey,
    kept: Boolean = false,
    before: (suspend () -> T)? = null,
    loader: suspend () -> T,
): Load<T> {
    val store: ScreenStore = viewModel()
    val key = keys.joinToString("|")
    val load = store.loads.getOrPut(key) { Load<T>(store.viewModelScope) } as Load<T>
    load.loader = loader
    load.before = before ?: loader.takeIf { kept }
    LaunchedEffect(load, refresh) {
        if (load.seenRefresh != refresh) {
            load.seenRefresh = refresh
            load.run()
        }
    }
    return load
}
