package io.github.godyeh.marquee.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.flow.MutableSharedFlow
import okhttp3.Cache
import okhttp3.CacheControl
import okhttp3.OkHttpClient
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Whether the server answers. Goes offline when a request can't reach it and back online with the
 * next one that does; when the phone gets a network again, [back] tells the app to try.
 */
class Connection(context: Context) {
    var offline by mutableStateOf(false)
        private set

    /** The phone has a network again while the server was out of reach: time to retry. */
    val back = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    private val main = Handler(Looper.getMainLooper())

    init {
        runCatching {
            context.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    main.post { if (offline) back.tryEmit(Unit) }
                }
            })
        }
    }

    internal fun reached(server: Boolean) {
        main.post { offline = !server }
    }
}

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
            try {
                // While the server is out of reach there's something to show already, so don't wait long.
                val soon = if (connection.offline && req.method == "GET") chain.withConnectTimeout(4, TimeUnit.SECONDS) else chain
                soon.proceed(req).also { connection.reached(true) }
            } catch (e: IOException) {
                if (chain.call().isCanceled() || req.method != "GET") {
                    if (!chain.call().isCanceled()) connection.reached(false)
                    throw e
                }
                connection.reached(false)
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
