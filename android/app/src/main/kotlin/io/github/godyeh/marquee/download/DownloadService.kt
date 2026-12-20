package io.github.godyeh.marquee.download

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.compose.runtime.snapshotFlow
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import io.github.godyeh.marquee.MainActivity
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.downloadLine
import io.github.godyeh.marquee.graph
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

private const val CHANNEL = "downloads"
private const val ONGOING_ID = 7_001

/**
 * Keeps downloads going with the app in the background, with a notification that shows how far
 * they are (§11, Android). The work itself is in [Downloads]; this only holds the foreground.
 */
class DownloadService : Service() {
    private val scope = MainScope()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val first = ongoing(this)
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        try {
            ServiceCompat.startForeground(this, ONGOING_ID, first, type)
        } catch (e: Exception) {
            // Not allowed now (Android's daily time for downloads is used up): they carry on while the app is open.
            stopSelf()
            return START_NOT_STICKY
        }
        scope.coroutineContext.cancelChildren()
        scope.launch {
            snapshotFlow { graph.downloads.entries.filter { it.active } }
                .distinctUntilChanged()
                .collect { active ->
                    // Nothing left: the service is about to stop, and a notice posted now would outlive it.
                    if (active.isNotEmpty()) getSystemService(NotificationManager::class.java).notify(ONGOING_ID, ongoing(this@DownloadService))
                }
        }
        return START_NOT_STICKY
    }

    /** Android 15+: the service had its time for today. Downloads wait until Marquee is opened. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        graph.downloads.pauseAll("Paused by Android. Open Marquee to carry on.")
        stopSelf()
    }

    override fun onDestroy() {
        scope.cancel()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        getSystemService(NotificationManager::class.java).cancel(ONGOING_ID)
        super.onDestroy()
    }

    companion object {
        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java)) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, DownloadService::class.java))
        }

        private fun channel(context: Context) {
            val nm = context.getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(CHANNEL) == null) {
                nm.createNotificationChannel(NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Titles being saved on this phone"
                    setShowBadge(false)
                })
            }
        }

        /** Opens Marquee's Downloads screen. */
        private fun open(context: Context): PendingIntent = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java).putExtra(MainActivity.OPEN, MainActivity.OPEN_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        /** "Downloading The Quiet Orchard · 42% · 1.2 of 2.8 GB", with a bar, and how many wait after it. */
        fun ongoing(context: Context): Notification {
            channel(context)
            val downloads = context.graph.downloads
            val active = downloads.entries.filter { it.active }
            val now = active.firstOrNull { it.state == DownloadState.Downloading } ?: active.firstOrNull()
            val more = (active.size - 1).coerceAtLeast(0)
            val b = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_download)
                .setContentTitle(now?.let { downloads.title(it.item) } ?: "Downloads")
                .setContentText(listOfNotNull(now?.let { downloadLine(it) }, if (more > 0) "$more more after this" else null).joinToString(" · "))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setContentIntent(open(context))
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            val f = now?.fraction
            if (now?.state == DownloadState.Downloading) b.setProgress(1000, ((f ?: 0f) * 1000).toInt(), f == null)
            return b.build()
        }

        /** "Downloaded The Quiet Orchard": tap to open Downloads. */
        fun doneNotification(context: Context, title: String): Notification {
            channel(context)
            return NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_downloaded)
                .setContentTitle("Downloaded")
                .setContentText(title)
                .setAutoCancel(true)
                .setContentIntent(open(context))
                .build()
        }
    }
}

private fun kotlin.coroutines.CoroutineContext.cancelChildren() {
    this[kotlinx.coroutines.Job]?.children?.forEach { it.cancel() }
}
