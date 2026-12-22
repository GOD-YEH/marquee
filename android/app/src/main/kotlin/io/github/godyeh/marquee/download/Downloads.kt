package io.github.godyeh.marquee.download

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.DownloadIndex
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.MarqueeJson
import io.github.godyeh.marquee.core.PlaybackEvent
import io.github.godyeh.marquee.core.PlaybackReport
import io.github.godyeh.marquee.core.PositionSync
import io.github.godyeh.marquee.core.SavedSubtitle
import io.github.godyeh.marquee.core.downloadError
import io.github.godyeh.marquee.core.downloadFileName
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.isDownloadable
import io.github.godyeh.marquee.core.isoMillis
import io.github.godyeh.marquee.core.positionSync
import io.github.godyeh.marquee.core.subtitlesToSave
import io.github.godyeh.marquee.data.Connection
import io.github.godyeh.marquee.data.Prefs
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
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/** Room kept free on the phone beyond what the downloads need. */
private const val SPARE_BYTES = 200_000_000L

/** Tries in a row before a download that can't reach the server stops and waits for Try Again. */
private const val MAX_TRIES = 6

/**
 * Titles saved on the phone to watch without a connection (§11, Android).
 *
 * Marquee fetches the file itself, one at a time, in a foreground service with its own notification
 * ([DownloadService]): Android's download service can't be used, because from Android 17 it may not
 * reach a server on the home network. A download picks up where it stopped (an HTTP range on the
 * partial file), waits for Wi-Fi unless mobile data is allowed, and tries again after a dropped
 * connection. Subtitles and artwork come down beside the video. Everything sits in the app's own
 * folder on the phone's storage, which Android removes with the app.
 */
class Downloads(
    private val context: Context,
    private val ok: OkHttpClient,
    private val prefs: Prefs,
    private val scope: CoroutineScope,
    private val connection: Connection,
    /** The signed-in account, to ask the server with. */
    private val jellyfin: () -> Jellyfin?,
) {
    private val cm = context.getSystemService(ConnectivityManager::class.java)
    private val indexFile = File(context.filesDir, "downloads.json")
    private val writeLock = Mutex()

    /** Wakes the worker: a network change, a new download, the mobile data setting. */
    private val wake = Channel<Unit>(Channel.CONFLATED)
    private var worker: Job? = null
    private val tries = HashMap<String, Int>()
    @Volatile private var call: Pair<String, Call>? = null

    /** Every download on the phone, whoever's account it came from. */
    private var all by mutableStateOf(load())

    /** The signed-in account (server, user). Each person sees, plays and continues only their own. */
    private var account by mutableStateOf<Pair<String, String>?>(null)

    private fun mine(e: DownloadEntry): Boolean = account?.let { e.server == it.first && e.userId == it.second } ?: false

    /** The signed-in person's downloads. */
    val entries: List<DownloadEntry> get() = all.filter { mine(it) }

    @Volatile private var latest = all

    init {
        // One cut off when the app last closed picks up again from its partial file.
        if (all.any { it.state == DownloadState.Downloading || it.state == DownloadState.Retrying }) {
            update(all.map { if (it.state == DownloadState.Downloading || it.state == DownloadState.Retrying) it.copy(state = DownloadState.Queued) else it })
        }
        runCatching {
            cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) { wake.trySend(Unit) }
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) { wake.trySend(Unit) }
                override fun onLost(network: Network) { wake.trySend(Unit) }
            })
        }
    }

    fun entry(itemId: String): DownloadEntry? = entries.firstOrNull { it.itemId == itemId }

    /** The saved video for [e], when it's finished and still on the phone. */
    fun file(e: DownloadEntry): File? = e.takeIf { it.done }?.file?.let { File(e.folder, it) }?.takeIf { it.isFile }

    fun playable(itemId: String): Pair<DownloadEntry, File>? = entry(itemId)?.let { e -> file(e)?.let { e to it } }

    fun artFile(e: DownloadEntry): File? = e.art?.let { File(e.folder, it) }?.takeIf { it.isFile }

    private fun root(): File? = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES)

    /** Free space where downloads go. */
    fun freeBytes(): Long = root()?.let { runCatching { StatFs(it.path).availableBytes }.getOrNull() } ?: 0L

    fun usedBytes(): Long = entries.filter { it.done }.sumOf { it.total }

    /** Someone signed in: their downloads show, and any left unfinished carry on. */
    fun signedIn(server: String, userId: String) {
        account = server to userId
        resume()
    }

    /** Signed out: the downloads stay on the phone for when they sign in again, and stop until then. */
    fun signedOut() {
        account = null
        worker?.cancel()
        call?.second?.cancel()
    }

    /** Carries on with what's left (the app came to the front, or the mobile data setting changed). */
    fun resume() {
        if (entries.any { it.state == DownloadState.Paused }) {
            update(all.map { if (mine(it) && it.state == DownloadState.Paused) it.copy(state = DownloadState.Queued, error = null) else it })
        }
        if (entries.any { it.active }) kick() else wake.trySend(Unit)
    }

    /** Android stopped the service (its daily time for downloads ran out): they wait for the app. */
    internal fun pauseAll(why: String) {
        worker?.cancel()
        call?.second?.cancel()
        update(all.map { if (it.active) it.copy(state = DownloadState.Paused, error = why) else it })
    }

    // ---- Starting

    /**
     * Starts downloading [item] (the version [sourceId], or its first). Returns why it couldn't,
     * or null once it's on its way. A title already downloading or downloaded is left as it is.
     */
    suspend fun start(jf: Jellyfin, item: Item, sourceId: String? = null): String? {
        entry(item.id)?.let { e ->
            if (e.state != DownloadState.Failed) return null
            remove(e)
        }
        // The full details: the list a card came from doesn't carry the files or the permission.
        val full = try {
            if (item.mediaSources.isNotEmpty() && item.canDownload != null) item else jf.item(item.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return e.message ?: "Couldn't reach the server."
        }
        if (full.canDownload == false) return "The server doesn't allow downloads for your account."
        if (!isDownloadable(full)) return "This title can't be downloaded."
        val source = full.mediaSources.firstOrNull { it.id == sourceId && it.isRemote != true }
            ?: full.mediaSources.first { it.isRemote != true }
        val base = root() ?: return "The phone's storage isn't available."
        val folder = File(base, full.id)
        if (!folder.isDirectory && !folder.mkdirs()) return "The file couldn't be saved."

        // Room for this one and what the others still have to bring.
        val size = source.size ?: 0L
        val pending = all.filter { it.active }.sumOf { (it.total - it.bytes).coerceAtLeast(0) }
        val free = freeBytes()
        if (size + pending + SPARE_BYTES > free) {
            return "There isn't enough space on this phone: ${full.name} needs ${formatBytes(size)} and ${formatBytes((free - pending).coerceAtLeast(0))} is free."
        }

        val entry = DownloadEntry(
            itemId = full.id,
            server = jf.session.server,
            userId = jf.session.userId,
            item = full,
            sourceId = source.id,
            folder = folder.path,
            file = downloadFileName(full, source),
            total = size,
            positionTicks = full.resumeTicks,
            played = full.played,
            addedAt = System.currentTimeMillis(),
        )
        update(all.filter { it.itemId != full.id } + entry)
        kick()
        scope.launch { fetchExtras(jf, entry) }
        return null
    }

    fun title(it: Item): String = when (it.type) {
        "Episode" -> listOfNotNull(it.seriesName, episodeLabel(it).ifEmpty { null }, it.name).joinToString(" · ")
        else -> it.name
    }

    // ---- The worker: one download at a time while any is waiting

    private fun kick() {
        wake.trySend(Unit)
        if (worker?.isActive == true) return
        DownloadService.start(context)
        worker = scope.launch {
            try {
                work()
            } finally {
                DownloadService.stop(context)
            }
        }
    }

    private suspend fun work() {
        while (true) {
            // Only the signed-in person's: someone else's wait for them to sign in.
            val next = entries.firstOrNull { it.active && it.state != DownloadState.Paused } ?: return
            val blocked = networkBlock()
            if (blocked != null) {
                update(all.map { if (mine(it) && it.active && it.state != DownloadState.Paused) it.copy(state = blocked) else it })
                // Waits for the network or the setting to change (and looks again now and then).
                withTimeoutOrNull(60_000) { wake.receive() }
                continue
            }
            val jf = jellyfin()?.takeIf { it.session.server == next.server && it.session.userId == next.userId } ?: return
            change(next.itemId) { it.copy(state = DownloadState.Downloading, error = null) }
            when (val r = withContext(Dispatchers.IO) { fetchVideo(jf, next) }) {
                is Outcome.Done -> {
                    tries.remove(next.itemId)
                    change(next.itemId) { it.copy(state = DownloadState.Done, bytes = r.size, total = r.size, error = null) }
                    entry(next.itemId)?.let { notifyDone(it) }
                }
                Outcome.Gone -> Unit
                is Outcome.Fail -> {
                    tries.remove(next.itemId)
                    change(next.itemId) { it.copy(state = DownloadState.Failed, error = r.why) }
                }
                Outcome.Retry -> {
                    val n = (tries[next.itemId] ?: 0) + 1
                    tries[next.itemId] = n
                    if (n >= MAX_TRIES) {
                        tries.remove(next.itemId)
                        change(next.itemId) { it.copy(state = DownloadState.Failed, error = "Couldn't reach the server.") }
                    } else {
                        change(next.itemId) { it.copy(state = DownloadState.Retrying) }
                        // 5 s, 10 s, 20 s… or sooner if the network changes.
                        withTimeoutOrNull(5_000L shl (n - 1)) { wake.receive() }
                    }
                }
            }
        }
    }

    /** Why downloads can't go now: no network, or only mobile data when that isn't allowed. */
    private fun networkBlock(): DownloadState? {
        val n = cm.activeNetwork ?: return DownloadState.WaitingForNetwork
        val caps = cm.getNetworkCapabilities(n) ?: return DownloadState.WaitingForNetwork
        val unmetered = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ||
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_TEMPORARILY_NOT_METERED))
        if (!unmetered && !prefs.downloadOnMobileData) return DownloadState.WaitingForWifi
        return null
    }

    private sealed interface Outcome {
        data class Done(val size: Long) : Outcome
        data object Retry : Outcome
        data object Gone : Outcome
        data class Fail(val why: String) : Outcome
    }

    /** Fetches the video into "<name>.part", from where it stopped, then gives it its name. Blocking. */
    private fun fetchVideo(jf: Jellyfin, e: DownloadEntry): Outcome {
        val name = e.file ?: return Outcome.Fail("The file couldn't be saved.")
        val folder = File(e.folder)
        if (!folder.isDirectory && !folder.mkdirs()) return Outcome.Fail("The file couldn't be saved.")
        val target = File(folder, name)
        val part = File(folder, "$name.part")
        var have = if (part.isFile) part.length() else 0L
        val req = Request.Builder()
            .url(jf.downloadUrl(e.sourceId))
            .header("Authorization", jf.authorization)
            .apply { if (have > 0) header("Range", "bytes=$have-") }
            .build()
        val c = ok.newCall(req)
        call = e.itemId to c
        try {
            c.execute().use { res ->
                if (res.code == 416 && have > 0 && e.total in 1..have) return finish(e, part, target)
                if (!res.isSuccessful) {
                    return if (res.code >= 500 || res.code == 408 || res.code == 429) Outcome.Retry else Outcome.Fail(downloadError(res.code))
                }
                val body = res.body ?: return Outcome.Retry
                // The server may not pick up mid-file: then it starts again.
                val append = res.code == 206 && have > 0
                if (!append) have = 0
                val length = body.contentLength()
                val total = if (length > 0) have + length else e.total
                if (length > 0 && length + SPARE_BYTES > freeBytes()) return Outcome.Fail("There isn't enough space on this phone.")
                FileOutputStream(part, append).use { out ->
                    val input = body.byteStream()
                    val buf = ByteArray(256 * 1024)
                    var bytes = have
                    var shown = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        bytes += n
                        val now = SystemClock.elapsedRealtime()
                        if (now - shown > 500) {
                            shown = now
                            progress(e.itemId, bytes, total)
                        }
                    }
                }
                if (total > 0 && part.length() < total) return Outcome.Retry
                return finish(e, part, target)
            }
        } catch (x: IOException) {
            if (c.isCanceled()) return Outcome.Gone
            if (x.message?.contains("ENOSPC") == true) return Outcome.Fail("There isn't enough space on this phone.")
            return Outcome.Retry
        } finally {
            call = null
        }
    }

    private fun finish(e: DownloadEntry, part: File, target: File): Outcome {
        if (target.exists()) target.delete()
        if (!part.renameTo(target)) return Outcome.Fail("The file couldn't be saved.")
        return Outcome.Done(target.length())
    }

    /** Progress, from the download's thread: shown at once, saved with the next change of state. */
    private fun progress(itemId: String, bytes: Long, total: Long) {
        scope.launch {
            val next = all.map { if (it.itemId == itemId && it.state == DownloadState.Downloading) it.copy(bytes = bytes, total = total) else it }
            all = next
            latest = next
        }
    }

    @SuppressLint("MissingPermission")
    private fun notifyDone(e: DownloadEntry) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        runCatching { NotificationManagerCompat.from(context).notify(e.itemId.hashCode(), DownloadService.doneNotification(context, title(e.item))) }
    }

    /** Subtitles and artwork, saved beside the video. Missing ones are fetched again on the next [sync]. */
    private suspend fun fetchExtras(jf: Jellyfin, e: DownloadEntry) {
        val source = e.source ?: return
        val folder = File(e.folder)
        val saved = e.subtitles.toMutableList()
        for ((stream, ext) in subtitlesToSave(source)) {
            if (saved.any { it.index == stream.index }) continue
            val file = "subtitle-${stream.index}.$ext"
            if (fetchSmall(jf, jf.subtitleUrl(e.itemId, source.id, stream.index, ext), File(folder, file))) saved += SavedSubtitle(stream.index, file)
        }
        var art = e.art
        if (art == null) {
            val url = jf.landscape(e.item, 640)?.url
            if (url != null && fetchSmall(jf, url, File(folder, "art"))) art = "art"
        }
        if (all.any { it.itemId == e.itemId } && (saved != e.subtitles || art != e.art)) change(e.itemId) { it.copy(subtitles = saved, art = art) }
    }

    private suspend fun fetchSmall(jf: Jellyfin, url: String, to: File): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder().url(url).header("Authorization", jf.authorization).build()
            ok.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@runCatching false
                val body = res.body ?: return@runCatching false
                val tmp = File(to.path + ".part")
                tmp.outputStream().use { out -> body.byteStream().copyTo(out) }
                tmp.renameTo(to)
            }
        }.getOrDefault(false)
    }

    // ---- Removing

    fun remove(itemId: String) {
        entry(itemId)?.let { remove(it) }
    }

    private fun remove(e: DownloadEntry) {
        call?.let { (id, c) -> if (id == e.itemId) c.cancel() }
        tries.remove(e.itemId)
        val folder = File(e.folder)
        val base = root()
        update(all.filter { it.itemId != e.itemId })
        // Only ever inside the app's own downloads folder.
        if (base != null && folder.canonicalPath.startsWith(base.canonicalPath + File.separator)) {
            scope.launch(Dispatchers.IO) { folder.deleteRecursively() }
        }
    }

    // ---- Watching

    /**
     * Where a downloaded title was left on this phone. Reaching the credits (90%) counts as watched,
     * like the server. It stays [DownloadEntry.unsynced] until a report reaches the server.
     */
    fun savePosition(itemId: String, positionTicks: Long, synced: Boolean) {
        val e = entry(itemId) ?: return
        val runtime = e.item.runTimeTicks ?: 0L
        val ended = runtime > 0 && positionTicks >= runtime * 9 / 10
        change(itemId) {
            it.copy(
                positionTicks = if (ended) 0 else positionTicks,
                played = it.played || ended,
                unsynced = !synced,
                positionAt = System.currentTimeMillis(),
            )
        }
    }

    fun markSynced(itemId: String) {
        if (entry(itemId)?.unsynced == true) change(itemId) { it.copy(unsynced = false) }
    }

    /**
     * Once the server answers: where downloads were left without a connection goes to it (unless the
     * title was played somewhere else since, then the phone takes the server's place), and subtitles
     * or artwork that didn't come down the first time are fetched. True when a place moved either
     * way, so the screens showing it can reload.
     */
    suspend fun sync(jf: Jellyfin): Boolean {
        var moved = false
        for (e in entries) {
            if (connection.offline) return moved
            if (e.server != jf.session.server || e.userId != jf.session.userId) continue
            if (e.unsynced) {
                // The server's side first: it may have been played somewhere else since.
                val server = try {
                    jf.item(e.itemId)
                } catch (x: CancellationException) {
                    throw x
                } catch (x: Exception) {
                    continue
                }
                // A kept answer (the server didn't reply) says nothing new.
                if (connection.offline) return moved
                when (positionSync(e, isoMillis(server.userData?.lastPlayedDate))) {
                    PositionSync.Adopt -> {
                        change(e.itemId) {
                            it.copy(positionTicks = server.resumeTicks, played = server.played, unsynced = false, item = server.copy(mediaSources = it.item.mediaSources))
                        }
                        moved = true
                    }
                    PositionSync.Send -> {
                        val ok = if (e.played && e.positionTicks == 0L) runCatching { jf.setPlayed(e.itemId, true) }.isSuccess
                        else jf.report(
                            PlaybackEvent.Stopped,
                            PlaybackReport(itemId = e.itemId, mediaSourceId = e.sourceId, positionTicks = e.positionTicks, isPaused = true, playMethod = "DirectPlay"),
                        )
                        if (ok) {
                            markSynced(e.itemId)
                            moved = true
                        }
                    }
                    PositionSync.Nothing -> Unit
                }
            }
            val missing = (e.source?.let { subtitlesToSave(it).size } ?: 0) > e.subtitles.size
            if (missing || (e.done && e.art == null)) fetchExtras(jf, e)
        }
        return moved
    }

    // ---- Saving the list

    private fun change(itemId: String, block: (DownloadEntry) -> DownloadEntry) {
        update(all.map { if (it.itemId == itemId) block(it) else it })
    }

    private fun update(next: List<DownloadEntry>) {
        all = next
        latest = next
        save()
    }

    private fun load(): List<DownloadEntry> =
        runCatching { MarqueeJson.decodeFromString(DownloadIndex.serializer(), indexFile.readText()).entries }.getOrDefault(emptyList())

    /** Written whole to a new file that then takes the old one's place, so a crash can't leave half a list. */
    private fun save() {
        scope.launch(Dispatchers.IO) {
            writeLock.withLock {
                runCatching {
                    val tmp = File(indexFile.path + ".tmp")
                    tmp.writeText(MarqueeJson.encodeToString(DownloadIndex.serializer(), DownloadIndex(latest)))
                    tmp.renameTo(indexFile)
                }
            }
        }
    }
}
