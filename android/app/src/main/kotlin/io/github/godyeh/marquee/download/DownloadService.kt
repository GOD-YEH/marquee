package io.github.godyeh.marquee.download

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import io.github.godyeh.marquee.graph
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Asks Android to let the app go on while [bytes] more come down, whether it's on screen or not. */
fun keepGoing(context: Context, bytes: Long, onMobileData: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && DownloadJob.start(context, bytes, onMobileData)) return
    // Refused while the app is in the background: downloads go on for as long as the app does.
    runCatching { ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java)) }
}

/**
 * Before Android 14: keeps downloads going with the app in the background, with a notification that
 * shows how far they are (§11, Android). The work itself is in [Downloads]; this only holds the
 * foreground, for as long as there's work. It ends itself: Android closes an app that ends a service
 * from outside before it has shown its notification, and a download can be over that soon.
 */
class DownloadService : Service() {
    private val scope = MainScope()
    private var watching: Job? = null
    private var started = 0

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        graph.downloads.helpers++
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        started = startId
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        try {
            ServiceCompat.startForeground(this, DownloadNotes.ONGOING_ID, DownloadNotes.ongoing(this), type)
        } catch (_: Exception) {
            // Not allowed now (Android's daily time for downloads is used up): they go on while the app is open.
            stopSelf()
            return START_NOT_STICKY
        }
        if (watching?.isActive != true) watching = scope.launch {
            val shade = getSystemService(NotificationManager::class.java)
            while (graph.downloads.working) {
                shade.notify(DownloadNotes.ONGOING_ID, DownloadNotes.ongoing(this@DownloadService))
                delay(DownloadNotes.EVERY_MS)
            }
            stopSelf(started)
        }
        return START_NOT_STICKY
    }

    /** Android 15+, where [DownloadJob] isn't allowed: the service had its time for today. Downloads wait until Marquee is opened. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        graph.downloads.stopAll("Paused by Android. Open Marquee to carry on.")
        stopSelf()
    }

    override fun onDestroy() {
        graph.downloads.helpers--
        scope.cancel()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        // One posted just before this would stay otherwise.
        getSystemService(NotificationManager::class.java).cancel(DownloadNotes.ONGOING_ID)
        super.onDestroy()
    }
}
