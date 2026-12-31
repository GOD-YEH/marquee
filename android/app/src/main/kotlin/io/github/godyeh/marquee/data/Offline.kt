package io.github.godyeh.marquee.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.File
import java.io.IOException
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.first
import okhttp3.Cache
import okhttp3.CacheControl
import okhttp3.OkHttpClient

/**
 * Whether the server answers, as the app's own requests find out. Goes offline when one can't reach it
 * and back online with the next one that does. Meanwhile AppState.kt asks again by itself, and once it
 * answers, what couldn't be loaded is tried again (docs/STANDARDS.md §6).
 */
class Connection(context: Context) {
    var offline by mutableStateOf(false)
        private set

    /** The phone is on a network. When it is and the app is offline all the same, it's the server that's away. */
    var network by mutableStateOf(true)
        private set

    /** What comes over that network is paid for by the megabyte, as mobile data is. */
    var metered by mutableStateOf(false)
        private set

    /** Goes up each time the server comes back: pictures that didn't come are tried again. */
    var returns by mutableIntStateOf(0)
        private set

    /** A request didn't reach the server. */
    val lost = MutableSharedFlow<Unit>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    /** A picture didn't come. Perhaps the server doesn't have it; perhaps the server isn't there. */
    val doubts = MutableSharedFlow<Unit>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    private val missed = AtomicBoolean(false)

    /** The phone has a network again while the server was out of reach: time to retry. */
    val back = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    private val main = Handler(Looper.getMainLooper())
    private val cm = context.getSystemService(ConnectivityManager::class.java)

    /** One of the app's windows is there. */
    private var open = false

    /** It went offline while none was. */
    private var unseen = true

    init {
        runCatching {
            // Without one there's no need to ask the server first.
            network = there()
            offline = !network
            metered = cm.getNetworkCapabilities(cm.activeNetwork)?.let { !unmetered(it) } ?: false
            cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    main.post {
                        this@Connection.network = true
                        if (offline) back.tryEmit(Unit)
                    }
                }

                override fun onLost(network: Network) {
                    main.post { this@Connection.network = false }
                }

                /** In the background Android keeps an app from the network, and lets it back a moment after it's opened. */
                override fun onBlockedStatusChanged(network: Network, blocked: Boolean) {
                    if (!blocked) main.post { if (offline) back.tryEmit(Unit) }
                }

                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    val paid = !unmetered(caps)
                    main.post { metered = paid }
                }
            })
        }
    }

    /** Also when the app is kept from it just now: then there's no active network, but there's this. */
    @Suppress("DEPRECATION")
    private fun there(): Boolean = cm.activeNetworkInfo != null

    /**
     * The first of the app's windows comes, or the last has gone. Without one the app may be kept from the network, as when
     * a TV's home asks for the pictures of its row (tv/TvPictures.kt). So what it found out by then says nothing about the server.
     */
    @Synchronized
    fun open(open: Boolean) {
        this.open = open
        if (!open || !unseen) return
        unseen = false
        runCatching { network = there() }
        if (network) offline = false
    }

    /** Known before the answer (or the lack of one) is handed on, so whoever asked can go by it. */
    @Synchronized
    internal fun reached(server: Boolean) {
        if (server && offline) returns++
        if (server) unseen = false else if (!offline && !open) unseen = true
        offline = !server
        if (server) return
        missed.set(true)
        lost.tryEmit(Unit)
    }

    fun doubt() {
        if (!offline) doubts.tryEmit(Unit)
    }

    /** Something couldn't be loaded, and waits for a refresh. */
    val owes: Boolean get() = missed.get()

    /** The same, for whoever brings the refresh. */
    fun settle(): Boolean = missed.getAndSet(false)
}

/** Whether a network costs nothing by the megabyte, as Wi-Fi does. */
fun unmetered(caps: NetworkCapabilities): Boolean = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ||
    (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_TEMPORARILY_NOT_METERED))

/** Whether the phone is on one now. */
fun onWifi(context: Context): Boolean {
    val cm = context.getSystemService(ConnectivityManager::class.java)
    return cm.getNetworkCapabilities(cm.activeNetwork)?.let(::unmetered) ?: false
}

/** Waits until the phone is on one. */
suspend fun awaitWifi(context: Context) {
    callbackFlow {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                if (unmetered(caps)) trySend(Unit)
            }
        }
        runCatching { cm.registerDefaultNetworkCallback(callback) }
        awaitClose { runCatching { cm.unregisterNetworkCallback(callback) } }
    }.first()
}

/** One request's way to the server: whether it got there. */
private class Trip(@Volatile var there: Boolean = false)

/**
 * The client for Jellyfin's API (not video or pictures), with the last answers kept on the phone:
 * when the server can't be reached, a page shows what it showed last time instead of an error, so
 * the app opens and its downloads play without a connection. Online, every request still goes to
 * the server. Answers are kept in the app's cache folder and cleared on sign-out.
 */
fun offlineApiClient(base: OkHttpClient, dir: File, connection: Connection): OkHttpClient =
    base.newBuilder()
        .cache(Cache(dir, 30L * 1024 * 1024))
        .addInterceptor { chain ->
            val req = chain.request()
            // Only what was kept (core's fromLastTime): says nothing about the server.
            if (req.cacheControl.onlyIfCached) return@addInterceptor chain.proceed(req)
            val trip = Trip()
            try {
                // While the server is out of reach there's something to show already, so don't wait long.
                val soon = if (connection.offline && req.method == "GET") chain.withConnectTimeout(4, TimeUnit.SECONDS) else chain
                soon.proceed(req.newBuilder().tag(Trip::class.java, trip).build()).also { connection.reached(true) }
            } catch (e: IOException) {
                if (chain.call().isCanceled()) throw e
                // One that takes too long to answer is still there.
                if (!trip.there || e !is SocketTimeoutException) connection.reached(false)
                // Some questions are only for the server itself (core's fromServer).
                if (req.method != "GET" || req.cacheControl.noCache) throw e
                // The last answer, however old; none kept → the original error.
                val cached = chain.proceed(req.newBuilder().cacheControl(CacheControl.FORCE_CACHE).build())
                if (cached.code == 504) {
                    cached.close()
                    throw e
                }
                cached
            }
        }
        .addNetworkInterceptor { chain ->
            chain.request().tag(Trip::class.java)?.there = true
            val res = chain.proceed(chain.request())
            val json = res.header("Content-Type")?.contains("json", ignoreCase = true) == true
            // Kept, but always asked for again online ("max-age=0"); anything else isn't kept.
            if (chain.request().method == "GET" && res.code == 200 && json) {
                res.newBuilder().removeHeader("Pragma").removeHeader("Expires").header("Cache-Control", "max-age=0").build()
            } else {
                res.newBuilder().header("Cache-Control", "no-store").build()
            }
        }
        .build()
