package io.github.godyeh.marquee.download

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import io.github.godyeh.marquee.MainActivity
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.downloadLine
import io.github.godyeh.marquee.graph

/** What downloads say in the notification shade (§11, Android). Tapping any of it opens the Downloads screen. */
object DownloadNotes {
    private const val CHANNEL = "downloads"
    private const val RESULTS = "io.github.godyeh.marquee.downloads"
    const val ONGOING_ID = 7_001
    const val BUNDLE_ID = 7_002

    /** How often [ongoing] is brought up to date: often enough to follow, seldom enough for the battery. */
    const val EVERY_MS = 1_000L

    /** "The Quiet Orchard", "42% of 2.8 GB · 3m left · 2 more after this", with a bar. */
    fun ongoing(context: Context): Notification {
        val downloads = context.graph.downloads
        val active = downloads.entries.filter { it.active }
        val now = active.firstOrNull { it.state == DownloadState.Downloading } ?: active.firstOrNull()
        val more = (active.size - 1).coerceAtLeast(0)
        val b = note(context, R.drawable.ic_download, now?.let { downloads.title(it.item) } ?: "Downloads")
            .setContentText(listOfNotNull(now?.let { downloadLine(it, downloads.perSecond) }, if (more > 0) "$more more after this" else null).joinToString(" · "))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        val f = now?.fraction
        if (now?.state == DownloadState.Downloading) b.setProgress(1000, ((f ?: 0f) * 1000).toInt(), f == null)
        return b.build()
    }

    /** "Downloaded", "The Quiet Orchard". */
    fun done(context: Context, title: String): Notification = result(context, R.drawable.ic_downloaded, "Downloaded", title)

    /** "Couldn’t download The Quiet Orchard", with why. */
    fun failed(context: Context, title: String, why: String): Notification = result(context, R.drawable.ic_download, "Couldn’t download $title", why)

    private fun result(context: Context, icon: Int, title: String, text: String): Notification = note(context, icon, title)
        .setContentText(text)
        .setStyle(NotificationCompat.BigTextStyle().bigText(text))
        .setGroup(RESULTS)
        .setAutoCancel(true)
        .build()

    /** What holds the results together: a season's episodes are one bundle in the shade. */
    fun bundle(context: Context): Notification = note(context, R.drawable.ic_downloaded, "Downloads")
        .setStyle(NotificationCompat.InboxStyle().setSummaryText("Downloads"))
        .setGroup(RESULTS)
        .setGroupSummary(true)
        .setAutoCancel(true)
        .build()

    private fun note(context: Context, icon: Int, title: String): NotificationCompat.Builder {
        val shade = context.getSystemService(NotificationManager::class.java)
        if (shade.getNotificationChannel(CHANNEL) == null) {
            shade.createNotificationChannel(NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Titles being saved to watch without a connection"
                setShowBadge(false)
            })
        }
        val open = Intent(context, MainActivity::class.java).putExtra(MainActivity.OPEN, MainActivity.OPEN_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(icon)
            .setContentTitle(title)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
}
