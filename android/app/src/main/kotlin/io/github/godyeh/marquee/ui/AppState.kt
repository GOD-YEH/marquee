package io.github.godyeh.marquee.ui

import android.app.Application
import android.os.SystemClock
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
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
import io.github.godyeh.marquee.core.countLabel
import io.github.godyeh.marquee.core.fromLastTime
import io.github.godyeh.marquee.core.fromServer
import io.github.godyeh.marquee.player.PlaybackBus
import io.github.godyeh.marquee.ui.components.Stage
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
    val store = Titles(SystemClock::elapsedRealtimeNanos) { id, data -> cells[id]?.value = data }

    /** [item] as it stands now. */
    @Composable
    fun current(item: Item): Item {
        val cell = remember(this, item.id) {
            cells.getOrPut(item.id) { mutableStateOf(null) }.also { if (it.value == null) it.value = store.data(item.id) }
        }
        val data = cell.value
        return if (data == null || data == item.userData) item else remember(item, data) { item.copy(userData = data) }
    }

    /** All of [items] as they stand now. */
    @Composable
    fun current(items: List<Item>): List<Item> = items.map { key(it.id) { current(it) } }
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

    /** Goes up, with [refreshKey], when someone asks for the page again: then all of it loads again. */
    var asked by mutableIntStateOf(0)
        private set

    /** That's on its way. */
    var reloading by mutableStateOf(false)
        private set

    var toast by mutableStateOf<Toast?>(null)
        private set

    /** The last search of this session, to pick up from. */
    var searched = ""

    /** Set by the downloads notification: the signed-in app opens its Downloads screen. */
    var openDownloads by mutableStateOf(false)

    /** Set by the TV's own home screen: the title to play. */
    var toPlay by mutableStateOf<String?>(null)

    /** The pages, once signed in, for a controller's, a remote's and a keyboard's buttons. */
    internal var pages: Pages? = null
    val sticks = Sticks { key -> pageKey(key.keyCode)?.let { pages?.pressed(it) } }

    /** Settings is on top: it says itself what the note about a new version would. */
    var inSettings by mutableStateOf(false)

    /** Several things are being chosen on the page: a tablet has a bar at the bottom then. */
    var choosing by mutableStateOf(false)
    private var toastId = 0L
    private var viewsJob: Job? = null
    private val shown = MutableStateFlow(false)
    private var leftAt = 0L

    /** When the server last came back, and how long it's given if it goes again soon after. */
    private var backAt = -SHAKY_MS
    private var againIn = 0L
    private var askedAt = 0L

    /** It's only asked because a picture didn't come. */
    private var doubting = false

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
            graph.connection.lost.collect {
                val client = jf ?: return@collect
                if (viewsJob?.isActive == true && !doubting) return@collect
                // Asked again until it answers, so everything comes back by itself. One that drops out
                // again and again is given longer each time.
                againIn = if (SystemClock.elapsedRealtime() - backAt < SHAKY_MS) (againIn * 2).coerceIn(ASK_MS, SHAKY_MS) else 0
                loadViews(client, after = againIn)
            }
        }
        viewModelScope.launch {
            graph.connection.doubts.collect {
                val client = jf ?: return@collect
                if (viewsJob?.isActive == true) return@collect
                loadViews(client, after = (askedAt + DOUBT_MS - SystemClock.elapsedRealtime()).coerceAtLeast(0))
                doubting = true
            }
        }
        // The phone has a network again: no need to wait.
        viewModelScope.launch {
            graph.connection.back.collect { jf?.let(::loadViews) }
        }
        viewModelScope.launch {
            graph.tvHome.tookOut.collect { refreshKey++ }
        }
        // Nor for downloads that wait for the server.
        viewModelScope.launch {
            snapshotFlow { graph.connection.offline }.collect { if (!it && jf != null) graph.downloads.resume() }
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
        takenOut.clear()
        savedHere.clear()
        client = graph.jellyfin(session, titles.store) { expire(client) }
        jf = client
        graph.downloads.signedIn(client)
        graph.tvHome.signedIn(client)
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
     * Libraries drive the header and Home: last time's first, then the server's. They're also how the
     * server is asked whether it's there: while it can't be reached, again and again for as long as
     * Marquee is on screen (§6), or as soon as another request gets through. Then everything that
     * couldn't be loaded meanwhile is.
     */
    private fun loadViews(client: Jellyfin, after: Long = 0) {
        viewsJob?.cancel()
        viewsError = null
        doubting = false
        viewsJob = viewModelScope.launch {
            if (views == null) views = runCatching { fromLastTime { client.views().items } }.getOrNull()
            delay(after)
            var missed = false
            val since = SystemClock.elapsedRealtime()
            while (jf === client) {
                shown.first { it }
                askedAt = SystemClock.elapsedRealtime()
                try {
                    views = fromServer { client.views().items }
                    viewsError = null
                    missed = graph.connection.settle() || missed
                    if (missed) backAt = SystemClock.elapsedRealtime()
                    // Places from downloads watched without a connection go to the server first, so
                    // Continue Watching shows them.
                    if (graph.downloads.sync(client) || missed) refreshKey++
                    missed = false
                    // Unless it went away again meanwhile.
                    if (!graph.connection.owes) return@launch
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    missed = true
                    if (views == null) viewsError = e.message ?: WENT_WRONG
                }
                val wait = ((SystemClock.elapsedRealtime() - since) / 4).coerceIn(ASK_MS, ASK_LONGEST_MS)
                if (graph.connection.offline) withTimeoutOrNull(wait) { snapshotFlow { graph.connection.offline }.first { !it } }
                else delay(wait)
            }
        }
    }

    /** Try Again: everything on screen is asked for once more. */
    fun reload() {
        reloadViews()
        refreshKey++
    }

    /**
     * The page pulled down, or the place you're in chosen once more at its top. It's done when all that was
     * asked for has come: one answer often leads to the next question, so it has to stay quiet for a moment.
     * [says]: the page says itself when the server is away.
     */
    fun reloadPage(says: Boolean = false) {
        val client = jf ?: return
        if (reloading) return
        reloading = true
        asked++
        reload()
        viewModelScope.launch {
            val start = SystemClock.elapsedRealtime()
            fun since() = SystemClock.elapsedRealtime() - start
            var quiet = 0
            while (quiet < 2 && since() < RELOAD_MOST_MS) {
                delay(80)
                quiet = if (client.waiting > 0 || since() < RELOAD_MS) 0 else quiet + 1
            }
            reloading = false
            if (graph.connection.offline && !says && jf === client) notify("Couldn’t reach your server", error = true)
        }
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
        graph.prefs.clearPicked(client.session.userId)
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
        graph.tvHome.signedOut()
        jf = null
        toast = null
        searched = ""
    }

    /** Work that should outlive the screen that started it (e.g. a download started from a sheet). */
    fun viewModelScopeLaunch(block: suspend () -> Unit) {
        viewModelScope.launch { block() }
    }

    /** Starts downloading these episodes, one after the other, and says how that went. [started]: they've all been asked for. */
    fun download(client: Jellyfin, episodes: List<Item>, started: () -> Unit = {}) = viewModelScopeLaunch {
        var going = 0
        var why: String? = null
        for (e in episodes) {
            val r = graph.downloads.start(client, e)
            if (r == null) going++ else if (why == null) why = r
        }
        started()
        val line = "Downloading ${countLabel(going, "episode")}"
        if (why == null) notify(line) else notify(if (going > 0) "$line. $why" else why, error = true)
    }

    /** Has a show's next episodes come by themselves from now on, or no longer. */
    fun follow(seriesId: String, on: Boolean) = viewModelScopeLaunch {
        val why = graph.downloads.follow(seriesId, on)
        if (why != null) notify(why, error = true)
        // While they do, the show's page says so itself.
        else if (!on) notify("Next episodes no longer download by themselves")
    }

    /** Marks [item] watched or not. It shows at once everywhere, and is taken back if the server says no. */
    fun setPlayed(item: Item, on: Boolean) = change("watched status") {
        titles.store.setPlayed(it, item, on)
        // What comes by itself goes by that.
        viewModelScopeLaunch { graph.downloads.sync(it) }
    }

    fun setFavorite(item: Item, on: Boolean) = change("Favorites") { titles.store.setFavorite(it, item, on) }

    /** What was saved for later here, the last one first: the server's own list is older. */
    val savedHere = mutableStateListOf<Item>()

    /** Saves a film or show for later, or takes it off the watchlist (core, Watchlist.kt). */
    fun setSaved(item: Item, on: Boolean) {
        savedHere.removeAll { it.id == item.id }
        if (on) savedHere.add(0, item)
        change("your watchlist") { titles.store.setSaved(it, item, on) }
    }

    /** What was taken out of Continue Watching just now: the server may not know yet. */
    val takenOut = mutableStateListOf<String>()

    /** Takes a title out of Continue Watching; [one] is what's kept about it (core, Watching.kt). It goes at once, and is back if the server says no. */
    fun takeOut(one: String) {
        takenOut += one
        notify("Removed until you play it again")
        change("Continue Watching") {
            try {
                it.takeOut(one)
            } catch (e: Exception) {
                takenOut -= one
                throw e
            }
        }
    }

    private fun change(what: String, block: suspend (Jellyfin) -> Unit) {
        val client = jf ?: return
        viewModelScope.launch {
            try {
                block(client)
                refreshKey++
                graph.tvHome.soon()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("Couldn’t update $what. ${e.message ?: ""}".trim(), error = true)
            }
        }
    }

    /** A short message at the bottom. One sentence goes without its full stop, as a label does. */
    fun notify(message: String, error: Boolean = false) {
        toast = Toast(++toastId, if (MORE_THAN_ONE.containsMatchIn(message)) message else message.replace(LAST_STOP, "$1"), error)
    }

    private companion object {
        /** A sentence ends and another begins. */
        val MORE_THAN_ONE = Regex("[.!?…]\\s")
        val LAST_STOP = Regex("([^.])\\.$")
    }

    fun dismissToast(id: Long) {
        if (toast?.id == id) toast = null
    }
}

/** What's on screen counts as out of date after this long away from it (as on the web, src/App.tsx). */
private const val STALE_MS = 10 * 60_000L

/** A server that can't be reached is asked again after a quarter of the time it has been away, but no sooner or later than this (as on the web). */
private const val ASK_MS = 5_000L
private const val ASK_LONGEST_MS = 30_000L

/** One that drops out again within this long of coming back is given longer each time, up to as long again. */
private const val SHAKY_MS = 5 * 60_000L

/** A reload shows for at least this long, so it doesn't only flicker. */
private const val RELOAD_MS = 500L

/** By then it's no longer a reload but a server that's slow or away. */
private const val RELOAD_MOST_MS = 10_000L

/** A picture that didn't come is a reason to ask, though not more often than this. */
private const val DOUBT_MS = 10_000L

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
    internal var seenAll = 0
    internal var seenAsked = 0

    /** It hasn't come (yet). */
    internal var missing = true
        private set
    private var job: Job? = null

    fun reload() = run()

    internal fun run() {
        job?.cancel()
        loading = true
        missing = true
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
                missing = false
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
    val selection = Selection()
    val focus = PageFocus()
    val stage = Stage()
    var place: RowPlace? = null
}

/**
 * Loads something for as long as its screen is on the back stack, and again (quietly) whenever
 * [refresh] goes up. What didn't come is asked for again with the app's next refresh in any case,
 * which is when the server is back, and everything when someone reloads the page. With [kept], what the server said last time shows until it
 * answers; [before] makes that out of its last answers in a way of its own.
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
    val all = LocalApp.current.refreshKey
    val asked = LocalApp.current.asked
    LaunchedEffect(load, refresh, all) {
        if (load.seenRefresh != refresh || load.seenAsked != asked || (load.missing && load.seenAll != all)) {
            load.seenAsked = asked
            load.seenRefresh = refresh
            load.seenAll = all
            load.run()
        }
    }
    return load
}
