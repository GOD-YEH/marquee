package io.github.godyeh.marquee

import android.app.Application
import android.content.Context
import android.os.Build
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import io.github.godyeh.marquee.core.ClientInfo
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.JellyfinAuth
import io.github.godyeh.marquee.core.JellyfinHttp
import io.github.godyeh.marquee.core.Session
import io.github.godyeh.marquee.data.DeviceCapsProbe
import io.github.godyeh.marquee.data.Prefs
import io.github.godyeh.marquee.data.SessionStore
import io.github.godyeh.marquee.update.Updater
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

class MarqueeApp : Application(), SingletonImageLoader.Factory {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        graph = AppGraph(this)
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader.Builder(context)
            .components { add(OkHttpNetworkFetcherFactory(callFactory = { graph.ok })) }
            .crossfade(true)
            .build()
}

/** The app's long-lived objects, built once. */
class AppGraph(context: Context) {
    val prefs = Prefs(context)
    val sessions = SessionStore(context)

    val ok: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    val client = ClientInfo(
        deviceName = Build.MODEL ?: "Android",
        deviceId = prefs.deviceId,
        version = BuildConfig.VERSION_NAME,
    )

    val http = JellyfinHttp(ok, client)
    val auth = JellyfinAuth(http)
    val caps by lazy { DeviceCapsProbe.probe() }

    /** For work that must finish even when the screen that started it closes (e.g. the stop report). */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    fun jellyfin(session: Session, onUnauthorized: () -> Unit = {}) = Jellyfin(session, http, onUnauthorized)

    /** Updates from GitHub releases, for copies installed from the APK. */
    val updater = Updater(context.applicationContext, ok, appScope)
}

val Context.graph: AppGraph get() = (applicationContext as MarqueeApp).graph
