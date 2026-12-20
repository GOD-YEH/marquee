package io.github.godyeh.marquee.ui

import android.app.Application
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.godyeh.marquee.MarqueeApp
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.Session
import io.github.godyeh.marquee.player.PlaybackBus
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** How long the saved sign-in check may hold the app on its start-up screen. */
private const val BOOT_CHECK_MS = 4_000L

/** Who to sign back in after the server ended the session (§6: server and user already filled in). */
data class Relogin(val server: String, val serverName: String?, val userName: String)

data class Toast(val id: Long, val message: String, val error: Boolean)

/** App-wide state: the session, the libraries, toasts, and the refresh counter screens watch. */
class AppViewModel(app: Application) : AndroidViewModel(app) {
    val graph = (app as MarqueeApp).graph

    var booting by mutableStateOf(true)
        private set
    var jf by mutableStateOf<Jellyfin?>(null)
        private set
    var views by mutableStateOf<List<Item>>(emptyList())
        private set
    var relogin by mutableStateOf<Relogin?>(null)
        private set

    /** Goes up after playback ends and after watched/favourite changes; screens refresh in place. */
    var refreshKey by mutableIntStateOf(0)
        private set

    var toast by mutableStateOf<Toast?>(null)
        private set

    /** Set by the downloads notification: the signed-in app opens its Downloads screen. */
    var openDownloads by mutableStateOf(false)
    private var toastId = 0L
    private var viewsJob: Job? = null

    init {
        viewModelScope.launch {
            val saved = graph.sessions.load()
            if (saved != null) {
                val client = graph.jellyfin(saved) { expire() }
                // Check the saved sign-in, but give a server that's away or slow a few seconds, not the
                // full network timeout: then the app opens with the session and its screens show the
                // errors and retry (a later 401 from any of them still returns to sign-in).
                val rejected = withTimeoutOrNull(BOOT_CHECK_MS) {
                    try {
                        client.me()
                        false
                    } catch (e: ApiException) {
                        e.status == 401
                    }
                } ?: false
                if (rejected) {
                    graph.sessions.clear()
                    relogin = Relogin(saved.server, saved.serverName, saved.userName)
                } else {
                    start(client)
                }
            }
            booting = false
        }
        viewModelScope.launch { PlaybackBus.ended.collect { if (it > 0) refreshKey++ } }
        // The phone has a network again: screens reload from the server, and offline watching syncs.
        viewModelScope.launch {
            graph.connection.back.collect {
                val client = jf ?: return@collect
                loadViews(client, keep = true)
                refreshKey++
            }
        }
    }

    private fun start(client: Jellyfin) {
        jf = client
        graph.downloads.signedIn(client.session.server, client.session.userId)
        loadViews(client)
    }

    /** Libraries drive the header and Home. If the server is offline, retry on a 5 s backoff doubling to 60 s (§6). */
    private fun loadViews(client: Jellyfin, keep: Boolean = false) {
        viewsJob?.cancel()
        if (!keep) views = emptyList()
        viewsJob = viewModelScope.launch {
            var wait = 5_000L
            while (jf === client) {
                try {
                    views = client.views().items
                    // The server answers: positions from downloads watched without a connection go to
                    // it, and Continue Watching reloads to show them.
                    if (graph.downloads.sync(client)) refreshKey++
                    return@launch
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    delay(wait)
                    wait = (wait * 2).coerceAtMost(60_000L)
                }
            }
        }
    }

    fun signedIn(session: Session) {
        graph.sessions.save(session)
        relogin = null
        start(graph.jellyfin(session) { expire() })
    }

    fun signOut() {
        val client = jf ?: return
        viewModelScope.launch { client.logout() }
        graph.sessions.clear()
        graph.clearOfflineCache()
        graph.downloads.signedOut()
        jf = null
        views = emptyList()
        relogin = null
    }

    /** The server rejected the token: back to sign-in with the server and user filled in. */
    fun expire() {
        val cur = jf ?: return
        graph.downloads.signedOut()
        jf = null
        views = emptyList()
        graph.sessions.clear()
        val s = cur.session
        relogin = Relogin(s.server, s.serverName, s.userName)
        toast = null
    }

    /** Work that should outlive the screen that started it (e.g. a watched toggle from a sheet). */
    fun viewModelScopeLaunch(block: suspend () -> Unit) {
        viewModelScope.launch { block() }
    }

    fun bump() {
        refreshKey++
    }

    fun notify(message: String, error: Boolean = false) {
        toast = Toast(++toastId, message, error)
    }

    fun dismissToast(id: Long) {
        if (toast?.id == id) toast = null
    }
}

val LocalApp = staticCompositionLocalOf<AppViewModel> { error("No AppViewModel") }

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

    internal var loader: suspend () -> T = { throw IllegalStateException("not set") }
    internal var seenRefresh = Int.MIN_VALUE
    private var job: Job? = null

    fun reload() = run(background = data != null)

    internal fun run(background: Boolean) {
        job?.cancel()
        loading = true
        if (!background) error = null
        job = scope.launch {
            try {
                val v = loader()
                data = v
                error = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!(background && data != null)) error = e.message ?: "Something went wrong."
            } finally {
                loading = false
            }
        }
    }

    /** Update what's shown without a reload (e.g. after a watched toggle). */
    fun set(value: T) {
        data = value
    }
}

/** Holds a screen's loads for as long as the screen is on the back stack, so Back shows it as it was. */
class ScreenStore : ViewModel() {
    val loads = HashMap<String, Any>()
}

@Suppress("UNCHECKED_CAST")
@Composable
fun <T> rememberLoad(vararg keys: Any?, refresh: Int = 0, loader: suspend () -> T): Load<T> {
    val store: ScreenStore = viewModel()
    val key = keys.joinToString("|")
    val load = store.loads.getOrPut(key) { Load<T>(store.viewModelScope) } as Load<T>
    load.loader = loader
    LaunchedEffect(load, refresh) {
        if (load.seenRefresh != refresh) {
            val background = load.seenRefresh != Int.MIN_VALUE && load.data != null
            load.seenRefresh = refresh
            load.run(background)
        }
    }
    return load
}
