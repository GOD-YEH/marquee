package io.github.godyeh.marquee.download

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.PersistableBundle
import androidx.annotation.RequiresApi
import io.github.godyeh.marquee.graph
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Android 14 and later: downloads as a transfer the person started. Unlike a foreground service those
 * have no daily time limit, and when the network they need is gone Android starts them again once it's
 * back, also when the app has been closed since. The work itself is in [Downloads]; this keeps the
 * app going for it, with a notification that shows how far it is.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
class DownloadJob : JobService() {
    private val scope = MainScope()
    private var watching: Job? = null

    override fun onCreate() {
        super.onCreate()
        graph.downloads.helpers++
    }

    override fun onStartJob(params: JobParameters): Boolean {
        ending = false
        note(params)
        watching?.cancel()
        watching = scope.launch {
            val graph = graph
            val downloads = graph.downloads
            downloads.ready()
            // Started by Android, without the rest of the app: whoever is signed in there is signed in here.
            if (!downloads.signedIn) withContext(Dispatchers.IO) { graph.sessions.load() }?.let { downloads.signedIn(graph.jellyfin(it)) }
            else downloads.resume()
            // Once all that's left is for Wi-Fi, this isn't what it waits with.
            while (downloads.working && !(params.extras.getBoolean(MOBILE) && downloads.waitsForWifi)) {
                note(params)
                delay(DownloadNotes.EVERY_MS)
            }
            ending = true
            jobFinished(params, false)
        }
        return true
    }

    /** The network went, mostly. True has Android start it again when it's back. */
    override fun onStopJob(params: JobParameters): Boolean {
        watching?.cancel()
        return graph.downloads.working
    }

    override fun onDestroy() {
        graph.downloads.helpers--
        scope.cancel()
        super.onDestroy()
    }

    private fun note(params: JobParameters) =
        setNotification(params, DownloadNotes.ONGOING_ID, DownloadNotes.ongoing(this), JOB_END_NOTIFICATION_POLICY_REMOVE)

    companion object {
        private const val ID = 7_001
        private const val MOBILE = "mobile"

        /** The one there is has just said it's over, and Android may not have heard yet: another is needed. */
        private var ending = false

        /** False when Android doesn't allow it (it can be turned off in its settings). */
        fun start(context: Context, bytes: Long, onMobileData: Boolean): Boolean {
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (!jobs.canRunUserInitiatedJobs()) return false
            // Running already, or waiting for its network: a new one would only stop it.
            val there = jobs.getPendingJob(ID)
            if (there != null && !ending && there.extras.getBoolean(MOBILE) == onMobileData) return true
            // Any network that's up, through a VPN or without the internet too: the server is often at home.
            val network = NetworkRequest.Builder().removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            if (!onMobileData) network.addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
            val job = JobInfo.Builder(ID, ComponentName(context, DownloadJob::class.java))
                .setUserInitiated(true)
                .setRequiredNetwork(network.build())
                .setEstimatedNetworkBytes(if (bytes > 0) bytes else JobInfo.NETWORK_BYTES_UNKNOWN.toLong(), JobInfo.NETWORK_BYTES_UNKNOWN.toLong())
                .setExtras(PersistableBundle().apply { putBoolean(MOBILE, onMobileData) })
                .build()
            return runCatching { jobs.schedule(job) == JobScheduler.RESULT_SUCCESS }.getOrDefault(false)
        }
    }
}
