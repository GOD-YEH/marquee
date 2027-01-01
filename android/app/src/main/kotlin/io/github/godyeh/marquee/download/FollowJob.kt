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
import io.github.godyeh.marquee.graph
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Keeps the next episodes of the shows chosen for it on the phone with Marquee closed (§11, "A show's next episodes"): a few
 * times a day, on Wi-Fi, when Android finds it a good moment. The work itself is in [Downloads]; this keeps the app going for
 * it for as long as Android lets it, and what isn't done by then goes on next time.
 */
class FollowJob : JobService() {
    private var work: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        val graph = graph
        val downloads = graph.downloads
        work = graph.appScope.launch {
            downloads.ready()
            if (!downloads.signedIn) withContext(Dispatchers.IO) { graph.sessions.load() }?.let { downloads.signedIn(graph.jellyfin(it)) }
            downloads.catchUp()
            while (downloads.working) delay(DownloadNotes.EVERY_MS)
            jobFinished(params, false)
        }
        return true
    }

    /** True has Android go on with it soon. */
    override fun onStopJob(params: JobParameters): Boolean {
        work?.cancel()
        return graph.downloads.working.also { graph.downloads.timeIsUp() }
    }

    companion object {
        private const val ID = 7_002
        private const val EVERY_MS = 6 * 60 * 60_000L

        fun start(context: Context) {
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (jobs.getPendingJob(ID) != null) return
            val job = JobInfo.Builder(ID, ComponentName(context, FollowJob::class.java)).setPeriodic(EVERY_MS).setPersisted(true)
            // Through a VPN, or without the internet, too: the server is often at home.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) job.setRequiredNetwork(
                NetworkRequest.Builder().removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED).build(),
            ) else job.setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
            runCatching { jobs.schedule(job.build()) }
        }

        fun end(context: Context) = context.getSystemService(JobScheduler::class.java).cancel(ID)
    }
}
