package io.github.godyeh.marquee.tv

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.tv.TvContract
import android.media.tv.TvContract.WatchNextPrograms
import android.net.Uri
import io.github.godyeh.marquee.AppGraph
import io.github.godyeh.marquee.MainActivity
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.MarqueeJson
import io.github.godyeh.marquee.core.OnTv
import io.github.godyeh.marquee.core.cardTitle
import io.github.godyeh.marquee.core.onTv
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.player.PlaybackBus
import io.github.godyeh.marquee.ui.theme.isTv
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Continue Watching on the TV's own home screen ("Play Next" on Android TV): what [onTv] says belongs there. Android
 * keeps the row and gives it to whatever draws the home screen; nothing of it leaves the TV. It's brought up to date
 * after everything that changes it here, when Marquee is left, and every hour for what was watched on another device.
 */
class TvHome(private val context: Context, private val graph: AppGraph) {
    private val here = context.isTv
    private val pictures = TvPictures(context)

    /** What the row was made from, so that what's chosen there can show its name and its picture at once. */
    private val kept = File(pictures.folder, "row.json")

    private var jf: Jellyfin? = null
    private var waiting: Job? = null
    private val turn = Mutex()

    /** Something was taken out of Continue Watching from there. */
    val tookOut = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    init {
        if (here) graph.appScope.launch { PlaybackBus.ended.collect { soon() } }
    }

    fun signedIn(client: Jellyfin) {
        if (!here) return
        jf = client
        TvHomeJob.start(context)
        soon(AT_START_MS)
    }

    /** The next person starts with none of it. */
    fun signedOut() {
        if (!here) return
        jf = null
        waiting?.cancel()
        TvHomeJob.end(context)
        graph.appScope.launch(Dispatchers.IO) { turn.withLock { clear() } }
    }

    /** Once things have settled: what changes it often comes in twos, such as a video that closes and the app that's left. */
    fun soon(after: Long = SETTLES_MS) {
        if (!here) return
        waiting?.cancel()
        waiting = graph.appScope.launch {
            delay(after)
            update()
        }
    }

    /** What's known about something in the row. */
    suspend fun known(id: String): Item? = withContext(Dispatchers.IO) {
        runCatching { MarqueeJson.decodeFromString<List<Item>>(kept.readText()) }.getOrNull()?.find { it.id == id }
    }

    suspend fun update() = withContext(Dispatchers.IO) {
        turn.withLock {
            // A TV that has no such row, or doesn't let it be seen.
            val there = there() ?: return@withLock
            val client = jf ?: graph.sessions.load()?.let { graph.jellyfin(it) } ?: return@withLock clear()
            val gone = there.filter { !it.wanted }.map { it.card }
            val row = try {
                client.onTv(gone, System.currentTimeMillis())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // With the server away it stays as it is. Once the server has ended the session nothing in it plays.
                if ((e as? ApiException)?.status == 401) clear()
                return@withLock
            }
            if (gone.isNotEmpty()) tookOut.tryEmit(Unit)
            write(there, row.map { it to pictures.of(client, it.item) })
        }
    }

    /** One of ours, as the TV has it. */
    private class There(val id: Long, val card: String, val wanted: Boolean, val mark: Long)

    private fun there(): List<There>? = runCatching {
        val columns = arrayOf(WatchNextPrograms._ID, WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID, WatchNextPrograms.COLUMN_BROWSABLE, WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_FLAG1)
        context.contentResolver.query(WatchNextPrograms.CONTENT_URI, columns, null, null, null)?.use { c ->
            // Someone who takes one out there leaves it with us, no longer to be shown.
            generateSequence { if (c.moveToNext()) There(c.getLong(0), c.getString(1).orEmpty(), c.getInt(2) != 0, c.getLong(3)) else null }.toList()
        }
    }.getOrNull()

    /** Only what's different is written: the TV draws its row anew for each. */
    private fun write(there: List<There>, row: List<Pair<OnTv, Uri>>) = runCatching {
        val tv = context.contentResolver
        val old = there.filter { it.wanted }.associateBy { it.card }
        val stay = HashSet<Long>()
        for ((one, picture) in row) {
            val values = values(one, picture)
            val mark = values.hashCode().toLong()
            values.put(WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_FLAG1, mark)
            val before = old[one.card]
            if (before == null) tv.insert(WatchNextPrograms.CONTENT_URI, values)
            else if (before.mark != mark) tv.update(TvContract.buildWatchNextProgramUri(before.id), values, null, null)
            before?.let { stay += it.id }
        }
        for (x in there) if (x.id !in stay) tv.delete(TvContract.buildWatchNextProgramUri(x.id), null, null)
        kept.writeText(MarqueeJson.encodeToString(row.map { it.first.item }))
        pictures.keep(row.map { it.second })
    }

    private fun values(one: OnTv, picture: Uri) = ContentValues().apply {
        val it = one.item
        val episode = it.type == "Episode"
        put(WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID, one.card)
        put(WatchNextPrograms.COLUMN_TYPE, if (episode) WatchNextPrograms.TYPE_TV_EPISODE else WatchNextPrograms.TYPE_MOVIE)
        put(WatchNextPrograms.COLUMN_WATCH_NEXT_TYPE, if (one.positionMs != null) WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE else WatchNextPrograms.WATCH_NEXT_TYPE_NEXT)
        put(WatchNextPrograms.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS, one.watchedAt)
        put(WatchNextPrograms.COLUMN_TITLE, cardTitle(it))
        put(WatchNextPrograms.COLUMN_EPISODE_TITLE, it.name.takeIf { episode })
        put(WatchNextPrograms.COLUMN_SEASON_DISPLAY_NUMBER, it.parentIndexNumber?.toString().takeIf { episode })
        put(WatchNextPrograms.COLUMN_EPISODE_DISPLAY_NUMBER, it.indexNumber?.toString().takeIf { episode })
        put(WatchNextPrograms.COLUMN_SHORT_DESCRIPTION, it.overview?.take(250))
        put(WatchNextPrograms.COLUMN_RELEASE_DATE, it.productionYear?.toString())
        put(WatchNextPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, one.positionMs)
        put(WatchNextPrograms.COLUMN_DURATION_MILLIS, one.lengthMs)
        put(WatchNextPrograms.COLUMN_POSTER_ART_URI, picture.toString())
        put(WatchNextPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, WatchNextPrograms.ASPECT_RATIO_16_9)
        put(WatchNextPrograms.COLUMN_INTENT_URI, MainActivity.toPlay(context, it.id).toUri(Intent.URI_INTENT_SCHEME))
    }

    private fun clear() {
        there()?.forEach { runCatching { context.contentResolver.delete(TvContract.buildWatchNextProgramUri(it.id), null, null) } }
        pictures.folder.deleteRecursively()
    }

    private companion object {
        const val SETTLES_MS = 1_500L

        /** Opening Marquee comes first. */
        const val AT_START_MS = 5_000L
    }
}

/** Someone took a title out of the TV's row. Any app could say so: [TvHome.update] goes by what the TV has. */
class TvHomeNews : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TvContract.ACTION_WATCH_NEXT_PROGRAM_BROWSABLE_DISABLED || !context.isTv) return
        val done = goAsync()
        context.graph.appScope.launch {
            withTimeoutOrNull(MOST_MS) { context.graph.tvHome.update() }
            done.finish()
        }
    }

    private companion object {
        /** Android ends a receiver after ten seconds. */
        const val MOST_MS = 8_000L
    }
}

/** For what was watched on another device meanwhile. */
class TvHomeJob : JobService() {
    private var work: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        work = graph.appScope.launch {
            graph.tvHome.update()
            jobFinished(params, false)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        work?.cancel()
        return false
    }

    companion object {
        private const val ID = 7_101
        private const val EVERY_MS = 60 * 60_000L

        /** No network is asked for: Android would take one without the internet for none, and the server is often at home. */
        fun start(context: Context) {
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (jobs.getPendingJob(ID) != null) return
            runCatching { jobs.schedule(JobInfo.Builder(ID, ComponentName(context, TvHomeJob::class.java)).setPeriodic(EVERY_MS).setPersisted(true).build()) }
        }

        fun end(context: Context) = context.getSystemService(JobScheduler::class.java).cancel(ID)
    }
}
