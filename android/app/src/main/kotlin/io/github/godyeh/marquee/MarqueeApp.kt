package io.github.godyeh.marquee

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.os.SystemClock
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import io.github.godyeh.marquee.core.BreakOff
import io.github.godyeh.marquee.core.ClientInfo
import io.github.godyeh.marquee.core.DeviceCaps
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.JellyfinAuth
import io.github.godyeh.marquee.core.JellyfinHttp
import io.github.godyeh.marquee.core.QualityKeeper
import io.github.godyeh.marquee.core.Session
import io.github.godyeh.marquee.core.Titles
import io.github.godyeh.marquee.core.withReceiver
import io.github.godyeh.marquee.data.Connection
import io.github.godyeh.marquee.data.DeviceCapsProbe
import io.github.godyeh.marquee.data.offlineApiClient
import io.github.godyeh.marquee.data.Prefs
import io.github.godyeh.marquee.data.SessionStore
import io.github.godyeh.marquee.data.SoundOutput
import io.github.godyeh.marquee.download.Downloads
import io.github.godyeh.marquee.player.PlayerActivity
import io.github.godyeh.marquee.player.Ready
import io.github.godyeh.marquee.tv.TvHome
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.isTv
import io.github.godyeh.marquee.update.Updater
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.launch
import java.io.File
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

class MarqueeApp : Application(), SingletonImageLoader.Factory {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        graph = AppGraph(this)
        registerActivityLifecycleCallbacks(Windows(graph))
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader.Builder(context)
            .components { add(OkHttpNetworkFetcherFactory(callFactory = { graph.ok })) }
            // A fifth of what an app usually gets, or a tenth on a device with little. The large heap is for the video that's kept ready (player/Reserve.kt).
            .memoryCache { MemoryCache.Builder().maxSizeBytes(getSystemService(ActivityManager::class.java).run { memoryClass * (1L shl 20) / if (isLowRamDevice) 10 else 5 }).build() }
            .crossfade(MqMotion.slow)
            .apply { if (isTv) decoderCoroutineContext(aside()) }
            .build()

    /** Two threads that give way to the page. A TV has four slow cores, and by itself Coil makes pictures on all of them while one moves on. */
    private fun aside() = Executors.newFixedThreadPool(2) { make -> Thread({ Process.setThreadPriority(5); make.run() }, "Pictures") }.asCoroutineDispatcher()
}

/** Which of the app's windows there are, for the updater to know when it has been left. */
private class Windows(private val graph: AppGraph) : Application.ActivityLifecycleCallbacks {
    private var shown = 0
    private var players = 0

    override fun onActivityStarted(activity: Activity) {
        if (shown++ > 0) return
        graph.connection.open(true)
        graph.updater.back()
    }

    override fun onActivityStopped(activity: Activity) {
        if (--shown > 0) return
        graph.connection.open(false)
        graph.tvHome.soon()
        // A video that's paused in the player is something to come back to.
        graph.updater.left { players > 0 || graph.downloads.entries.any { it.active } }
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
        if (activity is PlayerActivity) players++
    }

    override fun onActivityDestroyed(activity: Activity) {
        if (activity is PlayerActivity) players--
    }

    override fun onActivityResumed(activity: Activity) = Unit
    override fun onActivityPaused(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
}

/** The app's long-lived objects, built once. */
class AppGraph(context: Context) {
    private val app = context.applicationContext

    val prefs = Prefs(context)
    val sessions = SessionStore(context)

    /** For pictures, downloads and everything else that can wait its turn. */
    val ok: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .dispatcher(line(8))
        .connectionPool(ConnectionPool(16, 5, TimeUnit.MINUTES))
        .build()

    /** The same, for videos and their subtitles. They're seldom read from their start to their end. */
    val okForVideo: OkHttpClient = ok.newBuilder().dispatcher(line(8)).addInterceptor(BreakOff).build()

    /**
     * So many requests at a time go to one server, and the others wait in line. By itself OkHttp has one line of five for
     * everything: a page's questions, and a video that was just pressed, would wait for the pictures before them.
     */
    private fun line(atOnce: Int) = Dispatcher().apply { maxRequestsPerHost = atOnce }

    val client = ClientInfo(
        deviceName = Build.MODEL ?: "Android",
        deviceId = prefs.deviceId,
        version = BuildConfig.VERSION_NAME,
    )

    /** Whether the server answers; the API keeps its last answers for when it doesn't. */
    val connection = Connection(context)
    private val api = offlineApiClient(ok.newBuilder().dispatcher(line(12)).build(), File(context.cacheDir, "api"), connection)

    /** How much a video may ask of that connection. */
    val quality = QualityKeeper(SystemClock::elapsedRealtime) { prefs.quality(connection.metered) }

    /** Forgets the kept answers (on sign-out, so the next account doesn't see them offline). */
    fun clearOfflineCache() {
        appScope.launch(Dispatchers.IO) { runCatching { api.cache?.evictAll() } }
    }

    val http = JellyfinHttp(api, client)

    /** Signing in asks any address that's typed, so it doesn't go through the client that keeps answers and says whether the server is there. */
    val auth = JellyfinAuth(JellyfinHttp(ok, client))

    /** What's decoded here, whatever the sound goes to. */
    val decoders by lazy { DeviceCapsProbe.probe() }

    /** What plays here right now: a receiver can be switched on or off, or headphones connected. */
    val caps: DeviceCaps get() = SoundOutput.sent(app)?.let(decoders::withReceiver) ?: decoders

    /** For work that must finish even when the screen that started it closes (e.g. the stop report). */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    fun jellyfin(session: Session, titles: Titles = Titles(SystemClock::elapsedRealtimeNanos), onUnauthorized: () -> Unit = {}) = Jellyfin(session, http, titles, onUnauthorized)

    /** Titles saved on the phone to watch without a connection. */
    val downloads = Downloads(context.applicationContext, ok, prefs, appScope, sessions.userId)

    /** What the server says about videos that are likely to be played next. */
    val ready = Ready(this)

    /** Continue Watching on a TV's own home screen. */
    val tvHome = TvHome(app, this)

    /** Updates from GitHub releases, for copies installed from the APK. */
    val updater = Updater(context.applicationContext, ok, appScope)
}

val Context.graph: AppGraph get() = (applicationContext as MarqueeApp).graph
