package io.github.godyeh.marquee.download

import android.Manifest
import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.Notification
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.util.Log
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.CANT_SAVE
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.DownloadIndex
import io.github.godyeh.marquee.core.DownloadPlaces
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Fetched
import io.github.godyeh.marquee.core.Fetching
import io.github.godyeh.marquee.core.FileFetch
import io.github.godyeh.marquee.core.Follow
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.MarqueeJson
import io.github.godyeh.marquee.core.NO_ROOM
import io.github.godyeh.marquee.core.PieceFetch
import io.github.godyeh.marquee.core.PlaybackEvent
import io.github.godyeh.marquee.core.PlaybackReport
import io.github.godyeh.marquee.core.PositionSync
import io.github.godyeh.marquee.core.SPARE_BYTES
import io.github.godyeh.marquee.core.SavedSubtitle
import io.github.godyeh.marquee.core.Speed
import io.github.godyeh.marquee.core.ahead
import io.github.godyeh.marquee.core.bytesOf
import io.github.godyeh.marquee.core.copied
import io.github.godyeh.marquee.core.copyOf
import io.github.godyeh.marquee.core.copyWith
import io.github.godyeh.marquee.core.cutLooseEnd
import io.github.godyeh.marquee.core.downloadError
import io.github.godyeh.marquee.core.downloadFileName
import io.github.godyeh.marquee.core.downloadFolderName
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.findRepeated
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.fromServer
import io.github.godyeh.marquee.core.isDownloadable
import io.github.godyeh.marquee.core.leftBehind
import io.github.godyeh.marquee.core.marked
import io.github.godyeh.marquee.core.partSize
import io.github.godyeh.marquee.core.pickAudio
import io.github.godyeh.marquee.core.pickSubtitle
import io.github.godyeh.marquee.core.positionSync
import io.github.godyeh.marquee.core.readDownloads
import io.github.godyeh.marquee.core.retryAfter
import io.github.godyeh.marquee.core.roomFor
import io.github.godyeh.marquee.core.segmentsFrom
import io.github.godyeh.marquee.core.subtitlesToSave
import io.github.godyeh.marquee.core.watchedOnes
import io.github.godyeh.marquee.core.withChapters
import io.github.godyeh.marquee.data.Prefs
import io.github.godyeh.marquee.data.unmetered
import io.github.godyeh.marquee.ui.theme.thisDevice
import java.io.File
import java.io.FileOutputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

/** Times in a row the server may answer with an error before a download stops and waits for Try Again. */
private const val MAX_TRIES = 6

/** A place saved this recently is still being watched: the player tells the server itself. */
private const val WATCHING_MS = 15_000L

/** How long after a download its intro and credits may still turn up on the server, which looks for them overnight. */
private const val MARKING_MS = 7 * 24 * 60 * 60 * 1000L

/** The phone stays awake for waits up to this long; for longer ones it may sleep. */
private const val SHORT_WAIT_MS = 45_000L

/** No longer than Android lets downloads run in a day. */
private const val AWAKE_MS = 6 * 60 * 60 * 1000L

/** A show whose next episodes come by themselves. [why]: what keeps them from it. */
data class Following(val seriesId: String, val why: String?)

/**
 * Titles saved on the phone to watch without a connection (§11, Android).
 *
 * Marquee fetches the files itself, one at a time, and asks Android to let it go on in the background
 * ([keepGoing]): Android's own download service can't be used, because from Android 17 it may not
 * reach a server on the home network. A download goes on from where it stopped ([FileFetch]), waits
 * for Wi-Fi unless mobile data is allowed, and keeps trying while the server is away. Subtitles and
 * artwork come down beside the video. A smaller copy comes in pieces instead ([PieceFetch]), and the next
 * episodes of the shows chosen for it come by themselves, on Wi-Fi only ([follow]). Everything sits in the app's own folder on the phone's storage,
 * which Android removes with the app.
 *
 * The list is read and changed on the main thread; only files are touched elsewhere.
 */
class Downloads(
    private val context: Context,
    private val ok: OkHttpClient,
    private val prefs: Prefs,
    private val scope: CoroutineScope,
    /** Who was signed in last, for when the player opens without the rest of the app. */
    lastUser: String?,
) {
    private val cm = context.getSystemService(ConnectivityManager::class.java)
    private val indexFile = File(context.filesDir, "downloads.json")

    /** Where titles were left, on its own: it changes every few seconds of watching, and the list is long. */
    private val placesFile = File(context.filesDir, "downloads-places.json")
    private val writeLock = Mutex()

    /** Every download on the phone, whoever's account it came from. */
    private var all by mutableStateOf(emptyList<DownloadEntry>())

    /** The shows whose next episodes come by themselves, whoever's account it is. */
    private var follows by mutableStateOf(emptyList<Follow>())
    @Volatile private var latest = DownloadIndex()

    /** What keeps a show's next episodes from coming, by the show. */
    private var held by mutableStateOf(emptyMap<String, String>())

    /** The signed-in person. Each sees, plays and continues only their own; their id is theirs alone, whatever address the server has. */
    private var account by mutableStateOf(lastUser)
    private var jf: Jellyfin? = null
    val signedIn: Boolean get() = jf != null

    /** The signed-in person's downloads. */
    val entries: List<DownloadEntry> by derivedStateOf { all.filter(::mine) }

    /** The shows whose next episodes come by themselves for them. */
    val following: List<Following> by derivedStateOf { follows.filter { it.userId == account }.map { Following(it.seriesId, held[it.seriesId]) } }

    /** False for a moment after the app starts, while the list is read. */
    var loaded by mutableStateOf(false)
        private set

    /** Something is coming down, or will as soon as it can. */
    var working by mutableStateOf(false)
        private set

    /** Bytes a second of the one coming down, or 0 while that can't be told. */
    var perSecond by mutableLongStateOf(0L)
        private set

    /** Wakes the worker: another network, a new download, the mobile data setting, Try Again. */
    private val wake = Channel<Unit>(Channel.CONFLATED)
    private var worker: Job? = null
    private var fetching: Pair<String, Fetching>? = null
    private val tries = HashMap<String, Int>()
    private val starting = HashSet<String>()
    private val extras = Mutex()
    private var looksAhead: Job? = null
    private var looksAgain: Job? = null

    /** The title in the player: its file stays where it is. */
    private var open: String? = null

    /** How many of Android's jobs and services keep the app going for downloads now. */
    internal var helpers = 0

    /** Subtitles, artwork and segments the server had none of: not asked for again until the app's next start. */
    private val noLuck = HashSet<String>()
    private val awake = context.getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Marquee:downloads").apply { setReferenceCounted(false) }

    /** The network in use, and whether it's free to use as much of as we like. */
    private var network: Pair<Network, Boolean>? = askNetwork()

    private val loading: Job = scope.launch {
        val saved = withContext(Dispatchers.IO) { load() }
        all = saved.entries
        follows = saved.follows
        latest = saved
        loaded = true
        if (follows.isNotEmpty()) FollowJob.start(context)
        resume()
    }

    init {
        runCatching {
            cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = networkIs(network to unmetered(caps))
                override fun onLost(network: Network) = networkIs(null)
            }, Handler(Looper.getMainLooper()))
        }
    }

    private fun mine(e: DownloadEntry): Boolean = e.userId == account

    private val device: String get() = thisDevice(context.resources.configuration)

    /** Waits for the list to have been read. */
    suspend fun ready() = loading.join()

    fun entry(itemId: String): DownloadEntry? = entries.firstOrNull { it.itemId == itemId }

    /** The saved video for [e], when it's finished and still on the phone. */
    private fun file(e: DownloadEntry): File? = e.takeIf { it.done }?.file?.let { File(e.folder, it) }?.takeIf { it.isFile }

    fun playable(itemId: String): Pair<DownloadEntry, File>? = entry(itemId)?.let { e -> file(e)?.let { e to it } }

    fun artFile(e: DownloadEntry): File? = e.art?.let { File(e.folder, it) }?.takeIf { it.isFile }

    private fun root(): File? = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES)

    /** Free space where downloads go. */
    fun freeBytes(): Long = root()?.let { runCatching { StatFs(it.path).availableBytes }.getOrNull() } ?: 0L

    /** What the downloads take up, those still coming down included. */
    fun usedBytes(): Long = entries.sumOf { it.here }

    fun title(it: Item): String = when (it.type) {
        "Episode" -> listOfNotNull(it.seriesName, episodeLabel(it).ifEmpty { null }, it.name).joinToString(" · ")
        else -> it.name
    }

    /** Someone signed in: their downloads show, and any left unfinished go on. */
    fun signedIn(jf: Jellyfin) {
        this.jf = jf
        account = jf.session.userId
        resume()
    }

    /** Signed out: the downloads stay on the phone for when they sign in again, and stop until then. */
    fun signedOut() {
        jf = null
        account = null
        held = emptyMap()
        letGo()
    }

    /** The one coming down stops. It goes on from there next time. */
    private fun letGo() {
        worker?.cancel()
        fetching?.second?.cancel()
        if (all.any { it.state == DownloadState.Downloading }) update(all.map { if (it.state == DownloadState.Downloading) it.copy(state = DownloadState.Queued) else it })
    }

    /** Android's time for [FollowJob] is up. Unless something else keeps the app going, downloads go on next time. */
    internal fun timeIsUp() {
        val app = ActivityManager.RunningAppProcessInfo().also(ActivityManager::getMyMemoryState)
        if (helpers == 0 && app.importance > ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE) letGo()
    }

    // ---- Starting, pausing, removing

    /**
     * Starts downloading [item] (the version [sourceId], or its first). [audio] and [subtitle]: what's chosen
     * on its page, for a smaller copy, which has one sound. Returns why it couldn't, or null once it's on its
     * way. One that stopped goes on from what's here; one that's already coming down, or here, is left as it is.
     */
    suspend fun start(jf: Jellyfin, item: Item, sourceId: String? = null, audio: Int? = null, subtitle: Int? = null): String? {
        ready()
        val had = entry(item.id)
        if (had != null) {
            if (had.state != DownloadState.Failed) return null
            if (!had.startsAnew && (sourceId == null || sourceId == had.sourceId)) {
                resume(listOf(item.id))
                return null
            }
        }
        // Asked for by hand: it may come by itself again too.
        if (follows.any { it.userId == account && item.id in it.skip }) {
            follows = follows.map { if (it.userId == account) it.copy(skip = it.skip - item.id) else it }
            keep()
        }
        return begin(jf, item.id, sourceId ?: had?.sourceId, audio, subtitle)
    }

    /** A copy the server didn't make: nothing of it is here to go on from, and another size may have been chosen since. */
    private val DownloadEntry.startsAnew get() = state == DownloadState.Failed && copy != null && bytes == 0L

    private suspend fun begin(jf: Jellyfin, id: String, sourceId: String? = null, audio: Int? = null, subtitle: Int? = null, auto: Boolean = false): String? {
        if (!starting.add(id)) return null
        return try {
            add(jf, id, sourceId, audio, subtitle, auto)
        } finally {
            starting.remove(id)
        }
    }

    private suspend fun add(jf: Jellyfin, id: String, sourceId: String?, audio: Int?, subtitle: Int?, auto: Boolean): String? {
        // Everything its page shows, to have without the server too: a title from a list doesn't carry all of that.
        var item = try {
            fromServer { jf.item(id) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return e.message ?: "Couldn’t reach the server."
        }
        if (item.canDownload == false) return "The server doesn’t allow downloads for your account."
        if (!isDownloadable(item)) return "This title can’t be downloaded."
        val files = item.mediaSources.filter { it.isRemote != true }
        val source = files.firstOrNull { it.id == sourceId } ?: files.first()
        val base = root() ?: return "The storage of $device isn’t available."

        val size = bytesOf(source, prefs.downloadSize)
        val copy = copyOf(source, prefs.downloadSize)?.let { limit ->
            val memory = item.seriesId?.let(prefs::tracks)
            copyWith(
                source, limit,
                audio ?: pickAudio(source.mediaStreams, memory) ?: source.defaultAudioStreamIndex,
                subtitle ?: pickSubtitle(source.mediaStreams, memory) ?: source.defaultSubtitleStreamIndex,
            )
        }
        // Its details are those of what comes down.
        val its = if (copy != null) copied(source, copy) else source
        if (copy != null) item = item.copy(mediaSources = listOf(its))
        val room = roomFor(freeBytes(), all)
        if (size > room) {
            return "There isn’t enough space on $device: ${item.name} needs ${formatBytes(size)} and ${formatBytes((room + SPARE_BYTES).coerceAtLeast(0))} is free."
        }
        if (jf.session.userId != account) return null // signed out meanwhile
        // It takes the place of the one there was.
        entry(id)?.let { forget(listOf(it)) }
        val folder = File(base, downloadFolderName(id) { name -> File(base, name).exists() || all.any { File(it.folder).name == name } })
        if (!folder.mkdirs()) return CANT_SAVE

        val now = System.currentTimeMillis()
        val entry = DownloadEntry(
            itemId = id,
            server = jf.session.server,
            userId = jf.session.userId,
            item = item,
            sourceId = source.id,
            folder = folder.path,
            file = downloadFileName(item, its),
            total = size,
            positionTicks = item.resumeTicks,
            played = item.played,
            positionAt = now,
            addedAt = now,
            copy = copy,
            auto = auto,
        )
        update(all.filter { it.key != entry.key } + entry)
        kick()
        scope.launch { fetchExtras(jf, entry) }
        return null
    }

    /** Goes on with what's left: the app came to the front, the server answers again, mobile data is allowed (or no longer). */
    fun resume() {
        if (!loaded || jf == null) return
        if (entries.any { it.state == DownloadState.Stopped }) {
            update(all.map { if (mine(it) && it.state == DownloadState.Stopped) it.copy(state = DownloadState.Queued, error = null) else it })
        }
        stopIfBlocked()
        if (entries.any { it.active }) kick()
    }

    /** Goes on with those that were paused, or stopped, from what's here already. */
    fun resume(ids: Collection<String>) {
        for (e in entries.filter { it.itemId in ids && it.startsAnew }) anew(e)
        val some = entries.filter { it.itemId in ids && !it.done && it.state != DownloadState.Downloading && !it.startsAnew }
        if (some.isEmpty()) return
        for (e in some) {
            tries.remove(e.key)
            untell(e)
        }
        change(some) { it.copy(state = DownloadState.Queued, error = null) }
        kick()
    }

    /** Asks for it once more, as large as it may be by now. */
    private fun anew(e: DownloadEntry) {
        val jf = jf ?: return
        untell(e)
        scope.launch {
            val why = begin(jf, e.itemId, e.sourceId, e.copy?.audio, e.copy?.drawn, e.auto)
            if (why != null) change(e) { it.copy(error = why) }
        }
    }

    fun pause(ids: Collection<String>) {
        val some = entries.filter { it.itemId in ids && it.active }
        if (some.isEmpty()) return
        change(some) { it.copy(state = DownloadState.Paused, error = null) }
        if (some.any { it.key == fetching?.first }) fetching?.second?.cancel()
        // Another may be waiting behind them.
        wake.trySend(Unit)
    }

    /** Android ended the service (its daily time for downloads ran out, [DownloadService]): they wait for the app. */
    internal fun stopAll(why: String) {
        worker?.cancel()
        fetching?.second?.cancel()
        update(all.map { if (it.active) it.copy(state = DownloadState.Stopped, error = why) else it })
    }

    fun remove(ids: Collection<String>) {
        val gone = entries.filter { it.itemId in ids }
        // One that would only come again by itself stays away.
        follows = follows.map { f ->
            val away = gone.filter { !it.played && it.userId == f.userId && it.item.seriesId == f.seriesId && it.itemId !in f.skip }
            if (away.isEmpty()) f else f.copy(skip = f.skip + away.map { it.itemId })
        }
        forget(gone)
        lookAhead()
    }

    private fun forget(some: List<DownloadEntry>) {
        if (some.isEmpty()) return
        val keys = some.mapTo(HashSet()) { it.key }
        if (fetching?.first in keys) fetching?.second?.cancel()
        tries.keys -= keys
        some.forEach(::untell)
        update(all.filter { it.key !in keys })
        // Only ever inside the app's own downloads folder.
        val base = root()?.canonicalPath ?: return
        val gone = some.map { File(it.folder) }.filter { it.parentFile?.canonicalPath == base }.map { folder ->
            // Out of the way at once, so the same title can come down again; what's in it goes in the background.
            val away = File(folder.parentFile, "${folder.name}.removed-${System.nanoTime()}")
            if (folder.renameTo(away)) away else folder
        }
        scope.launch(Dispatchers.IO) { gone.forEach { it.deleteRecursively() } }
    }

    // ---- The next episodes of a show, by themselves (core, Following.kt)

    /**
     * Keeps the next episodes of a show on the phone from now on, or no longer. Returns what keeps the first of them
     * from coming, or null. Afterwards, those that are here stay, and those still on their way don't come.
     */
    suspend fun follow(seriesId: String, on: Boolean): String? {
        ready()
        val user = account ?: return "Sign in to download."
        held = held - seriesId
        val others = follows.filter { it.userId != user || it.seriesId != seriesId }
        if (on) {
            follows = others + Follow(user, seriesId)
            keep()
            FollowJob.start(context)
            lookAhead().join()
            return held[seriesId]
        }
        follows = others
        if (others.isEmpty()) FollowJob.end(context)
        val its = entries.filter { it.auto && it.item.seriesId == seriesId }
        change(its) { it.copy(auto = false) }
        forget(its.filter { !it.done })
        keep()
        return null
    }

    /** Looks at every show that's followed: what has been watched goes, and the next ones come. Once more when it's asked for meanwhile. */
    private fun lookAhead(): Job {
        val now = looksAhead?.takeIf { it.isActive } ?: return scope.launch { lookAheadNow() }.also { looksAhead = it }
        return looksAgain?.takeIf { it.isActive } ?: scope.launch {
            now.join()
            looksAgain = null
            lookAhead().join()
        }.also { looksAgain = it }
    }

    private suspend fun lookAheadNow() {
        ready()
        val jf = jf ?: return
        forget(watchedOnes(entries, open))
        for ((seriesId, before) in following) {
            val why = try {
                lookAt(jf, seriesId)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("Marquee", "Looking at a show’s next episodes failed", e)
                before
            }
            if (this.jf !== jf) return
            held = if (why != null) held + (seriesId to why) else held - seriesId
        }
    }

    /** One show. Returns what keeps an episode from coming. */
    private suspend fun lookAt(jf: Jellyfin, seriesId: String): String? {
        val from = fromServer { jf.nextEpisodes(seriesId) }
        // All of it has been watched.
        if (from.isEmpty()) return null
        fun follow() = follows.firstOrNull { it.userId == account && it.seriesId == seriesId }
        val wanted = ahead(from, follow()?.skip.orEmpty())
        for (id in wanted) {
            if (follow() == null || this.jf !== jf) return null
            if (entry(id) != null) continue
            begin(jf, id, auto = true)?.let { return it }
        }
        if (follow() != null) forget(leftBehind(entries, seriesId, wanted, open))
        return null
    }

    /** For [FollowJob], with the app closed: what was watched elsewhere since, and what comes next. */
    internal suspend fun catchUp() {
        val jf = jf ?: return
        syncNow(jf)
        lookAhead().join()
    }

    /** What's in the player now, or null once it's closed. */
    fun playing(itemId: String?) {
        open = itemId
    }

    // ---- The worker: one download at a time while any is waiting

    private fun kick() {
        val jf = jf ?: return
        wake.trySend(Unit)
        if (worker?.isActive == true) return hold()
        val before = worker
        worker = scope.launch {
            // One that was stopped lets go of its file first.
            before?.join()
            working = true
            hold()
            try {
                work(jf)
            } finally {
                sleepy()
                working = false
            }
        }
    }

    /** What's still to come, for Android to go by. */
    private fun hold() {
        val coming = entries.filter { it.active }
        heldOnMobileData = coming.any(::onMobileData)
        keepGoing(context, coming.sumOf { (it.total - it.bytes).coerceAtLeast(0) }, heldOnMobileData)
    }

    /** What Android was last told of the network they need. */
    private var heldOnMobileData = false

    /** What comes by itself never takes mobile data. */
    private fun onMobileData(e: DownloadEntry): Boolean = prefs.downloadOnMobileData && !e.auto

    /** Nothing can go on before there's Wi-Fi. */
    internal val waitsForWifi: Boolean get() = entries.filter { it.active }.let { some -> some.isNotEmpty() && some.all { it.state == DownloadState.WaitingForWifi } }

    private fun sleepy() {
        if (awake.isHeld) awake.release()
    }

    private suspend fun work(jf: Jellyfin) {
        while (true) {
            // Only the signed-in person's: someone else's wait for them to sign in.
            val coming = entries.filter { it.active && it.state != DownloadState.Stopped }
            if (coming.isEmpty()) return
            // Each says whether it waits for a network.
            val other = coming.filter { waiting(it) != it.state }
            if (other.isNotEmpty()) change(other) { it.copy(state = waiting(it), error = null) }
            val next = coming.firstOrNull { networkBlock(it) == null }
            if (next == null) {
                sleepy()
                // What's left may be for Wi-Fi only.
                if (coming.any(::onMobileData) != heldOnMobileData) hold()
                rest(60_000)
                continue
            }
            awake.acquire(AWAKE_MS)
            change(next) { it.copy(state = DownloadState.Downloading, error = null) }
            when (val r = fetchVideo(jf, next)) {
                is Fetched.Done -> {
                    tries.remove(next.key)
                    change(next) { it.copy(state = DownloadState.Done, bytes = r.size, total = r.size, error = null) }
                    // What comes by itself does so quietly.
                    if (!next.auto && all.any { it.key == next.key }) tell(next, DownloadNotes.done(context, title(next.item)))
                    if (next.copy != null) scope.launch { fetchExtras(jf, next) }
                    // Those it takes the place of can go.
                    if (next.auto) lookAhead()
                }
                // Removed, paused, or the network isn't one to use now: the list says which.
                Fetched.Cancelled -> Unit
                is Fetched.Failed -> {
                    tries.remove(next.key)
                    if (r.status == 401) {
                        // The others would hear the same. They go on once someone signs in.
                        update(all.map { if (mine(it) && it.active) it.copy(state = DownloadState.Stopped, error = r.why) else it })
                    } else {
                        fail(next, if (r.why == NO_ROOM) "There isn’t enough space on $device." else r.why)
                    }
                }
                is Fetched.Dropped -> {
                    // As long as more of it comes each time, it may be cut off as often as it likes.
                    val n = if (r.moved) 1 else (tries[next.key] ?: 0) + 1
                    tries[next.key] = n
                    if (r.status != 0 && n >= MAX_TRIES) {
                        tries.remove(next.key)
                        fail(next, if (next.copy != null) "Your server couldn’t convert this video." else downloadError(r.status))
                    } else {
                        change(next) { if (it.active) it.copy(state = DownloadState.Retrying) else it }
                        val wait = retryAfter(n)
                        if (wait > SHORT_WAIT_MS) sleepy()
                        rest(wait)
                    }
                }
            }
        }
    }

    private fun fail(e: DownloadEntry, why: String) {
        change(e) { it.copy(state = DownloadState.Failed, error = why) }
        if (!e.auto && all.any { it.key == e.key }) tell(e, DownloadNotes.failed(context, title(e.item), why))
    }

    /** Waits, until something changes that may help. */
    private suspend fun rest(ms: Long) {
        while (wake.tryReceive().isSuccess) Unit // from before
        withTimeoutOrNull(ms) { wake.receive() }
    }

    private fun askNetwork(): Pair<Network, Boolean>? =
        cm.activeNetwork?.let { n -> cm.getNetworkCapabilities(n)?.let { n to unmetered(it) } }

    /** Android also tells of every change in signal strength: only another network, or another kind, counts. */
    private fun networkIs(now: Pair<Network, Boolean>?) {
        if (now == network) return
        network = now
        stopIfBlocked()
        wake.trySend(Unit)
    }

    /** Off Wi-Fi, when the one coming down is only for that: it stops and waits. */
    private fun stopIfBlocked() {
        val (key, fetch) = fetching ?: return
        if (all.any { it.key == key && networkBlock(it) != null }) fetch.cancel()
    }

    /** Why a download can't go now: no network, or only mobile data when that isn't allowed. */
    private fun networkBlock(e: DownloadEntry): DownloadState? {
        val now = network ?: askNetwork().also { network = it } ?: return DownloadState.WaitingForNetwork
        return if (now.second || onMobileData(e)) null else DownloadState.WaitingForWifi
    }

    /** What one that's still to come is waiting for. */
    private fun waiting(e: DownloadEntry): DownloadState =
        networkBlock(e) ?: if (e.state == DownloadState.WaitingForWifi || e.state == DownloadState.WaitingForNetwork) DownloadState.Queued else e.state

    private suspend fun fetchVideo(jf: Jellyfin, e: DownloadEntry): Fetched {
        val speed = Speed()
        val target = File(e.folder, e.file ?: return Fetched.Failed(CANT_SAVE))
        val room = { freeBytes() - SPARE_BYTES }
        val fetch = if (e.copy != null) PieceFetch(
            ok, jf.copyRequest(e.itemId, e.sourceId, e.copy!!), e.sourceId, jf::absolute, target, room,
            release = { session -> scope.launch { jf.stopConverting(session) } },
            // How large it gets shows as it comes.
            onBytes = { bytes, total -> scope.launch { progress(e, bytes, speed, total) } },
        ) else FileFetch(
            ok,
            Request.Builder().url(jf.downloadUrl(e.sourceId)).header("Authorization", jf.authorization).build(),
            target,
            stamp = e.stamp,
            // Until the server has answered once, it's what the library says, which can be out of date.
            size = if (e.stamp != null) e.total else 0,
            room = room,
            onAnswer = { total, stamp -> scope.launch { change(e) { it.copy(total = if (total > 0) total else it.total, stamp = stamp) } } },
            onBytes = { bytes, _ -> scope.launch { progress(e, bytes, speed) } },
        )
        fetching = e.key to fetch
        try {
            return withContext(Dispatchers.IO) { fetch.run() }
        } finally {
            fetching = null
            perSecond = 0
        }
    }

    /** Shown at once, and saved with the next change of state. */
    private fun progress(e: DownloadEntry, bytes: Long, speed: Speed, total: Long? = null) {
        if (all.none { it.key == e.key && it.state == DownloadState.Downloading }) return
        perSecond = speed.add(SystemClock.elapsedRealtime(), bytes)
        all = all.map { if (it.key == e.key) it.copy(bytes = bytes, total = total ?: it.total) else it }
        latest = DownloadIndex(all, follows)
    }

    @SuppressLint("MissingPermission")
    private fun tell(e: DownloadEntry, note: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val shade = NotificationManagerCompat.from(context)
        runCatching {
            shade.notify(e.key.hashCode(), note)
            shade.notify(DownloadNotes.BUNDLE_ID, DownloadNotes.bundle(context))
        }
    }

    /** Takes back what [tell] said. */
    private fun untell(e: DownloadEntry) = NotificationManagerCompat.from(context).cancel(e.key.hashCode())

    /** Artwork, what can be skipped and subtitles, saved with the video. What didn't come is fetched again by [sync]. */
    private suspend fun fetchExtras(jf: Jellyfin, wanted: DownloadEntry) = extras.withLock {
        fun here() = all.firstOrNull { it.key == wanted.key }
        var e = here() ?: return@withLock
        val folder = File(e.folder)
        val art = if (e.art == null) jf.landscape(e.item, 640)?.url else null
        if (art != null && fetchSmall(jf, art, File(folder, "art"))) change(e) { it.copy(art = "art") }
        e = here() ?: return@withLock
        fetchSegments(jf, e)
        e = here() ?: return@withLock
        // The server is busy with the copy until then.
        if (e.copy != null && !e.done) return@withLock
        val source = e.source ?: return@withLock
        for ((stream, ext) in subtitlesToSave(source)) {
            e = here() ?: return@withLock // removed meanwhile
            if (e.subtitles.any { it.index == stream.index }) continue
            val file = "subtitle-${stream.index}.$ext"
            if (!fetchSmall(jf, jf.subtitleUrl(e.itemId, source.id, stream.index, ext), File(folder, file))) continue
            change(e) { x -> x.copy(subtitles = x.subtitles.filter { it.index != stream.index } + SavedSubtitle(stream.index, file)) }
        }
    }

    /** Where the intro, the credits and so on are, for Skip without a connection. */
    private suspend fun fetchSegments(jf: Jellyfin, e: DownloadEntry) {
        val known = e.segments
        if (known != null && (known.isNotEmpty() || System.currentTimeMillis() - e.addedAt > MARKING_MS)) return
        val what = "segments ${e.itemId}"
        if (what in noLuck) return
        val marked = try {
            fromServer { jf.segments(e.itemId) }
        } catch (x: CancellationException) {
            throw x
        } catch (x: Exception) {
            // An answer that says no comes from a server without them (before 10.10).
            if (x is ApiException && x.status != 0) emptyList() else return
        }
        // The episodes around it aren't there without a connection: what they tell is saved with it.
        val more = try {
            fromServer { findRepeated(withChapters(segmentsFrom(marked), e.item), e.item) { jf.chaptersAround(e.item, it) } }
        } catch (x: CancellationException) {
            throw x
        } catch (_: Exception) {
            emptyList()
        }
        val found = marked + more.map { it.marked() }
        if (found.isEmpty()) noLuck += what
        change(e) { it.copy(segments = found) }
    }

    private suspend fun fetchSmall(jf: Jellyfin, url: String, to: File): Boolean {
        if (url in noLuck) return false
        val saved = withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder().url(url).header("Authorization", jf.authorization).build()
                ok.newCall(req).execute().use { res ->
                    val body = res.body?.takeIf { res.isSuccessful } ?: return@runCatching false
                    val tmp = File(to.path + ".part")
                    tmp.outputStream().use { out -> body.byteStream().copyTo(out) }
                    tmp.renameTo(to)
                }
            }.getOrNull()
        }
        // Null: the server couldn't be reached.
        if (saved == false) noLuck += url
        return saved == true
    }

    // ---- Watching

    /**
     * Where a downloaded title was left on this phone. Reaching the credits (90%) counts as watched,
     * like the server. It stays [DownloadEntry.unsynced] until a report reaches the server.
     */
    fun savePosition(itemId: String, positionTicks: Long) {
        val e = entry(itemId) ?: return
        place(e) {
            it.copy(positionTicks = left(e, positionTicks), played = it.played || ended(e, positionTicks), unsynced = true, positionAt = System.currentTimeMillis())
        }
    }

    /** The server has heard that it was left at [positionTicks]. It may have gone on since, which the server hears next. */
    fun markSynced(itemId: String, positionTicks: Long) {
        val e = entry(itemId)?.takeIf { it.unsynced } ?: return
        if (e.positionTicks != left(e, positionTicks)) return
        place(e) { it.copy(unsynced = false) }
        // The one after the next can come.
        if (e.played) lookAhead()
    }

    /** What [positionTicks] is kept as: the start again once it reached the credits. */
    private fun left(e: DownloadEntry, positionTicks: Long): Long = if (ended(e, positionTicks)) 0 else positionTicks

    private fun ended(e: DownloadEntry, positionTicks: Long): Boolean = (e.item.runTimeTicks ?: 0L).let { it > 0 && positionTicks >= it * 9 / 10 }

    /**
     * Once the server answers. Where downloads were left without a connection goes to it, and what was
     * watched somewhere else since comes here: the newer place wins ([positionSync]). Subtitles and
     * artwork that didn't come down the first time are fetched, downloads waiting for the server go on,
     * and the next episodes come. True when the server learned something, so the screens showing it can reload.
     */
    suspend fun sync(jf: Jellyfin): Boolean {
        ready()
        if (jf.session.userId != account) return false
        return syncNow(jf).also { lookAhead() }
    }

    private suspend fun syncNow(jf: Jellyfin): Boolean {
        if (entries.isEmpty()) return false
        val asked = System.currentTimeMillis()
        val there = try {
            fromServer { jf.byIds(entries.map { it.itemId }) }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return false
        }
        resume()
        var told = false
        for (title in there) {
            val e = entry(title.id) ?: continue
            if (e.unsynced && System.currentTimeMillis() - e.positionAt < WATCHING_MS) continue
            when (positionSync(e, title, asked)) {
                PositionSync.Adopt -> place(e) { it.copy(positionTicks = title.resumeTicks, played = title.played, unsynced = false, positionAt = asked) }
                PositionSync.Send -> {
                    val heard = if (e.played && e.positionTicks == 0L) runCatching { jf.setPlayed(e.itemId, true) }.isSuccess
                    else jf.report(
                        PlaybackEvent.Stopped,
                        PlaybackReport(itemId = e.itemId, mediaSourceId = e.sourceId, positionTicks = e.positionTicks, isPaused = true, playMethod = "DirectPlay"),
                    )
                    if (heard) {
                        markSynced(e.itemId, e.positionTicks)
                        told = true
                    }
                }
                PositionSync.Nothing -> Unit
            }
        }
        for (e in entries) fetchExtras(jf, e)
        return told
    }

    // ---- The list

    private fun change(e: DownloadEntry, block: (DownloadEntry) -> DownloadEntry) = change(listOf(e), block)

    /** Several at once are one change: written once, and shown once. */
    private fun change(some: List<DownloadEntry>, block: (DownloadEntry) -> DownloadEntry) {
        val keys = some.mapTo(HashSet()) { it.key }
        if (all.any { it.key in keys }) update(all.map { if (it.key in keys) block(it) else it })
    }

    private fun update(next: List<DownloadEntry>) {
        all = next
        keep()
    }

    /** Writes the list, as it is now. */
    private fun keep() {
        latest = DownloadIndex(all, follows)
        save(indexFile) { MarqueeJson.encodeToString(DownloadIndex.serializer(), it) }
    }

    private fun place(e: DownloadEntry, block: (DownloadEntry) -> DownloadEntry) {
        all = all.map { if (it.key == e.key) block(it) else it }
        latest = DownloadIndex(all, follows)
        save(placesFile) { MarqueeJson.encodeToString(DownloadPlaces.serializer(), DownloadPlaces.of(it.entries)) }
    }

    /** Written whole to a new file, on the storage for good before it takes the old one's place: a crash or a dead battery can't leave half a list. */
    private fun save(file: File, text: (DownloadIndex) -> String) {
        scope.launch(Dispatchers.IO) {
            writeLock.withLock {
                runCatching {
                    val tmp = File(file.path + ".tmp")
                    FileOutputStream(tmp).use { out ->
                        out.write(text(latest).toByteArray())
                        out.fd.sync()
                    }
                    tmp.renameTo(file)
                }
            }
        }
    }

    private fun load(): DownloadIndex {
        val text = runCatching { indexFile.readText() }.getOrNull() ?: return DownloadIndex()
        val saved = readDownloads(text)
        // The next change writes the list anew, so one that can't be read (all of) is kept aside.
        if (!saved.whole) runCatching { indexFile.copyTo(File(indexFile.path + ".unreadable"), overwrite = true) }
        val places = runCatching { MarqueeJson.decodeFromString(DownloadPlaces.serializer(), placesFile.readText()) }.getOrDefault(DownloadPlaces())
        val base = root()?.takeIf { Environment.getExternalStorageState(it) == Environment.MEDIA_MOUNTED }
        if (base != null && saved.whole) sweep(base, saved.entries)
        val entries = saved.entries.map(places::put).map { e ->
            val target = File(e.folder, e.file.orEmpty())
            // The phone went off, or Android ended Marquee, in the middle of it.
            if (e.state == DownloadState.Downloading) cutLooseEnd(target)
            when {
                e.done && base != null && file(e) == null ->
                    e.copy(state = DownloadState.Failed, error = "The file isn’t on $device any more.", bytes = 0, stamp = null, subtitles = emptyList(), art = null)
                e.done || e.state == DownloadState.Failed -> e
                // It goes on from its partial file.
                e.state == DownloadState.Downloading || e.state == DownloadState.Retrying -> e.copy(state = DownloadState.Queued, error = null, bytes = partSize(target))
                else -> e.copy(bytes = partSize(target))
            }
        }
        return DownloadIndex(entries, saved.follows)
    }

    /** Files of downloads that were removed, when the app was closed before they were gone. */
    private fun sweep(base: File, entries: List<DownloadEntry>) {
        val known = entries.mapTo(HashSet()) { File(it.folder).name }
        val stray = base.listFiles().orEmpty().filter { it.name !in known }
        if (stray.isNotEmpty()) scope.launch(Dispatchers.IO) { stray.forEach { it.deleteRecursively() } }
    }
}
