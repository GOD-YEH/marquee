package io.github.godyeh.marquee.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.IntentCompat
import io.github.godyeh.marquee.BuildConfig
import io.github.godyeh.marquee.core.AppRelease
import io.github.godyeh.marquee.core.isNewerVersion
import io.github.godyeh.marquee.core.parseAppRelease
import io.github.godyeh.marquee.data.awaitWifi
import io.github.godyeh.marquee.data.onWifi
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.ui.theme.isTv
import io.github.godyeh.marquee.ui.theme.thisDevice
import java.io.File
import java.security.MessageDigest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

/** Where updating Marquee stands. The same steps as the desktop's (`electron/updater.ts`). */
sealed interface UpdateState {
    /** No updating here: a development build, or Google Play does it. */
    data class Off(val why: String) : UpdateState
    data object Idle : UpdateState
    data object Checking : UpdateState
    data object Latest : UpdateState
    /** Out, but not downloaded because the phone is on mobile data. */
    data class Available(val version: String, val bytes: Long) : UpdateState
    data class Downloading(val version: String, val percent: Int) : UpdateState
    data class Ready(val version: String) : UpdateState
    data class Installing(val version: String) : UpdateState
    data class Error(val message: String) : UpdateState
}

/**
 * Keeps Marquee up to date from its GitHub releases, for copies installed from the APK.
 *
 * Checks shortly after the app opens and then at most every 6 hours (sooner after a check that
 * failed), downloads a newer APK in the background (on Wi-Fi; on mobile data it asks first), and
 * installs it when you choose Update.
 * Android shows its own confirmation the first time, and asks once to allow installs from Marquee.
 * From Android 12, once Marquee has installed itself, later updates need no confirmation. Android
 * installs an update only if it's signed with the same key as the installed app, so a download
 * can't replace Marquee with something else. On a TV it then goes in by itself, once Marquee is [left].
 *
 * Each goes in with the list of what to compile (Precompiled.kt). A TV's copy that came without one, from a file, is
 * [slow]: it's installed once more with it, by itself where Android lets it, or else from Settings.
 */
class Updater(private val context: Context, private val ok: OkHttpClient, private val scope: CoroutineScope) {
    var state by mutableStateOf(initialState())
        private set

    private var release: AppRelease? = null
    /** When the next check is due, on the phone's running clock; 0 before the first. */
    private var due = 0L
    private var askedAt = 0L
    private var job: Job? = null
    /** Until the phone is on Wi-Fi, for an update that's out. */
    private var waiting: Job? = null
    /** Since the app was left. */
    private var leaving: Job? = null
    /** It's being installed by itself: nobody is there to answer a question. */
    private var unasked = false
    private val dir = File(context.cacheDir, "updates")
    private val prepared = Prepared(context)

    /** A TV's copy that Android hasn't compiled, and that won't put that right by itself. */
    var slow by mutableStateOf(false)
        private set

    /** This version is going in once more, with its list. */
    var preparing by mutableStateOf(false)
        private set

    /** What Android was last handed came with a list. */
    private var withList = false

    private fun initialState(): UpdateState = when {
        !BuildConfig.UPDATES -> UpdateState.Off("Updates are off in development builds.")
        installedByPlay() -> UpdateState.Off("Google Play keeps Marquee up to date.")
        else -> UpdateState.Idle
    }

    /** When the app comes to the front: checks if it's time. */
    fun checkIfDue() {
        if (state !is UpdateState.Off && context.isTv) scope.launch {
            delay(FIRST_CHECK_MS)
            slow = withContext(Dispatchers.IO) { !prepared.now() && (prepared.tries >= TRIES || !preparesItself()) }
        }
        if (job?.isActive == true) return
        val now = SystemClock.elapsedRealtime()
        when (val s = state) {
            is UpdateState.Off, is UpdateState.Ready -> return
            // Android's question went away without an answer.
            is UpdateState.Installing -> if (now - askedAt > ANSWER_MS) state = UpdateState.Ready(s.version)
            else -> {
                if (now < due) return
                val first = due == 0L
                job = scope.launch {
                    if (first) delay(FIRST_CHECK_MS) // so the first screen isn't slowed down
                    check()
                }
            }
        }
    }

    /** Check for Updates in Settings. */
    fun checkNow() {
        if (state is UpdateState.Off || job?.isActive == true) return
        job = scope.launch { check() }
    }

    private suspend fun check() {
        // The note about a version that's out stays while it's checked again.
        val out = state as? UpdateState.Available
        if (out == null) state = UpdateState.Checking
        due = SystemClock.elapsedRealtime() + AGAIN_MS
        val r = try {
            withContext(Dispatchers.IO) { latest() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (out == null) state = UpdateState.Error(if (e is Refused) "Couldn’t check for updates. ${e.message}" else "Couldn’t reach GitHub to check for updates. Check your connection.")
            return
        }
        waiting?.cancel()
        due = SystemClock.elapsedRealtime() + CHECK_EVERY_MS
        if (r == null || !isNewerVersion(r.version, BuildConfig.VERSION_NAME)) {
            release = null
            withContext(Dispatchers.IO) { dir.listFiles()?.forEach { it.delete() } }
            state = UpdateState.Latest
            return
        }
        release = r
        if (file(r).length() == r.apkSize) state = UpdateState.Ready(r.version)
        else if (onWifi(context)) download(r)
        else {
            state = UpdateState.Available(r.version, r.apkSize)
            waiting = scope.launch {
                awaitWifi(context)
                job?.join() // a check on its way
                downloadNow()
            }
        }
    }

    /** Download in Settings or the note, when the phone was on mobile data. */
    fun downloadNow() {
        val r = release ?: return
        waiting?.cancel()
        if (job?.isActive == true) return
        job = scope.launch { download(r) }
    }

    private suspend fun download(r: AppRelease) {
        state = UpdateState.Downloading(r.version, 0)
        try {
            withContext(Dispatchers.IO) {
                dir.mkdirs()
                dir.listFiles()?.forEach { if (it.name != file(r).name) it.delete() }
                fetch(r) { percent -> scope.launch { if (state is UpdateState.Downloading) state = UpdateState.Downloading(r.version, percent) } }
            }
            state = UpdateState.Ready(r.version)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            due = SystemClock.elapsedRealtime() + AGAIN_MS
            state = UpdateState.Error("Couldn’t download ${r.version}. ${if (e is Refused) e.message else if (full(r)) NO_SPACE else "The connection was lost."}")
        }
    }

    /**
     * None of the app's windows is there any more. On a TV that's what closing it is on a computer, where an update goes in
     * at that moment as well: it does unless Marquee is [busy] with something, or Android would ask about it. A version is
     * tried once like that. What comes in between, such as Google's scan of apps it doesn't know, would do so every evening.
     */
    fun left(busy: () -> Boolean) {
        if (Build.VERSION.SDK_INT < 31 || !context.isTv) return
        leaving = scope.launch {
            delay(LEFT_MS)
            if (busy() || !preparesItself()) return@launch
            // A new version comes with its list. Without one, this version gets its own.
            if (state !is UpdateState.Ready) {
                if (state !is UpdateState.Off && job?.isActive != true && withContext(Dispatchers.IO) { !prepared.now() && prepared.tries < TRIES }) prepare(byItself = true)
                return@launch
            }
            val r = release ?: return@launch
            if (withContext(Dispatchers.IO) { runCatching { File(dir, "${file(r).name}.tried").createNewFile() }.getOrDefault(false) }) install(byItself = true)
        }
    }

    /** Android lets Marquee install itself without asking, so it can do that once it's left. */
    private fun preparesItself() = Build.VERSION.SDK_INT >= 31 && context.packageManager.canRequestPackageInstalls()

    /** From Settings: installs this version once more, so that Android compiles it. */
    fun prepare() = prepare(byItself = false)

    private fun prepare(byItself: Boolean) {
        if (preparing) return
        preparing = true
        unasked = byItself
        if (byItself) prepared.tries++
        scope.launch {
            try {
                withContext(Dispatchers.IO) { commit(File(context.applicationInfo.sourceDir), listOnly = true) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("Updater", "Couldn't install this version once more", e)
                preparing = false
            }
        }
    }

    /** One of them is there again. */
    fun back() {
        leaving?.cancel()
    }

    /** Update in Settings or the note: hands the downloaded APK to Android to install. */
    fun install() = install(byItself = false)

    private fun install(byItself: Boolean) {
        val r = release ?: return
        if (state !is UpdateState.Ready || job?.isActive == true) return
        unasked = byItself
        val apk = file(r)
        // Android clears the cache when space gets short.
        if (apk.length() != r.apkSize) return downloadNow()
        state = UpdateState.Installing(r.version)
        askedAt = SystemClock.elapsedRealtime()
        scope.launch {
            try {
                withContext(Dispatchers.IO) { commit(apk) }
                // Android now replaces the app, which closes it, or asks the person first (InstallResult).
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("Updater", "Couldn't hand over the update", e)
                state = UpdateState.Error("Couldn’t install ${r.version}. ${if (full(r)) NO_SPACE else "Android didn’t take the file."}")
            }
        }
    }

    /** Android wants to ask first. False when nobody is there: then it stays ready, for Settings. */
    internal fun mayAsk(session: Int): Boolean {
        if (!unasked) return true
        unasked = false
        runCatching { context.packageManager.packageInstaller.abandonSession(session) }
        if (preparing) {
            preparing = false
            prepared.undo()
            return false
        }
        release?.let { state = UpdateState.Ready(it.version) }
        return false
    }

    /** Android's answer to an install that didn't go through. */
    internal fun finished(status: Int, message: String?) {
        prepared.undo()
        if (preparing) {
            Log.w("Updater", "Android didn't install this version once more: $status $message")
            preparing = false
            unasked = false
            return
        }
        val r = release ?: return
        Log.w("Updater", "Android didn't install the update: $status $message")
        // Cancelled in Android's dialog, or nobody was there: still ready for another try.
        if (status == PackageInstaller.STATUS_FAILURE_ABORTED || unasked) {
            unasked = false
            state = UpdateState.Ready(r.version)
            return
        }
        // It may be the list that this Android doesn't take.
        if (withList && (status == PackageInstaller.STATUS_FAILURE_INVALID || status == PackageInstaller.STATUS_FAILURE)) {
            scope.launch {
                runCatching { withContext(Dispatchers.IO) { commit(file(r), list = false) } }
                    .onFailure { state = UpdateState.Error("Couldn’t install ${r.version}. Android didn’t take the file.") }
            }
            return
        }
        val here = thisDevice(context.resources.configuration)
        val why = when (status) {
            PackageInstaller.STATUS_FAILURE_CONFLICT -> "It isn’t signed like the Marquee on $here. Uninstall Marquee, then install ${r.version} from the releases page."
            PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "It doesn’t run on $here."
            PackageInstaller.STATUS_FAILURE_STORAGE -> NO_SPACE
            PackageInstaller.STATUS_FAILURE_BLOCKED -> "Installing it was blocked on $here."
            PackageInstaller.STATUS_FAILURE_INVALID -> "The file is damaged.".also { file(r).delete() }
            else -> "Android didn’t say why."
        }
        state = UpdateState.Error("Couldn’t install ${r.version}. $why")
    }

    /** What GitHub or the file itself had to say, in words for people. */
    private class Refused(message: String) : Exception(message)

    private fun full(r: AppRelease) = context.cacheDir.usableSpace < r.apkSize * 2

    private fun latest(): AppRelease? {
        val req = Request.Builder().url(BuildConfig.UPDATE_FEED).header("Accept", "application/vnd.github+json").build()
        ok.newCall(req).execute().use { res ->
            if (res.code == 404) return null // no release yet
            if (!res.isSuccessful) throw Refused("GitHub answered with an error (${res.code}).")
            return parseAppRelease(res.body?.string() ?: return null)
        }
    }

    /** Downloads to a temporary file, checks its size and SHA-256, then moves it into place. */
    private fun fetch(r: AppRelease, progress: (Int) -> Unit) {
        val part = File(dir, file(r).name + ".part")
        val sha = MessageDigest.getInstance("SHA-256")
        ok.newCall(Request.Builder().url(r.apkUrl).build()).execute().use { res ->
            if (!res.isSuccessful) throw Refused("GitHub answered with an error (${res.code}).")
            (res.body ?: throw Refused("GitHub sent nothing.")).byteStream().use { input ->
                part.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    var done = 0L
                    var shown = -1
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        sha.update(buf, 0, n)
                        done += n
                        val percent = (done * 100 / r.apkSize.coerceAtLeast(1)).toInt().coerceIn(0, 100)
                        if (percent != shown) progress(percent).also { shown = percent }
                    }
                }
            }
        }
        val hex = sha.digest().joinToString("") { "%02x".format(it) }
        if (part.length() != r.apkSize || (r.sha256 != null && hex != r.sha256)) {
            part.delete()
            throw Refused("The file arrived damaged.")
        }
        if (!part.renameTo(file(r))) throw Refused("It couldn’t be saved.")
    }

    /** Hands [apk] to Android, with its [list] of what to compile if it has one; [listOnly]: not without. */
    private fun commit(apk: File, list: Boolean = true, listOnly: Boolean = false) {
        val dm = if (list) precompiled(context, apk) else null
        check(dm != null || !listOnly) { "no list" }
        withList = dm != null
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length() + (dm?.length() ?: 0L))
            // No confirmation when Marquee installed the copy it's updating (Android 12 and later).
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            // Android knows by its name which APK the list belongs to.
            for ((name, file) in listOfNotNull("marquee.apk" to apk, dm?.let { "marquee.dm" to it })) {
                session.openWrite(name, 0, file.length()).use { out ->
                    file.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
            }
            if (dm != null) prepared.goesIn()
            val result = Intent(context, InstallResult::class.java).setPackage(context.packageName)
            val pending = PendingIntent.getBroadcast(context, id, result, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
            session.commit(pending.intentSender)
        }
    }

    private fun file(r: AppRelease) = File(dir, "Marquee-${r.version}.apk")

    private fun installedByPlay(): Boolean {
        val pm = context.packageManager
        val from = if (Build.VERSION.SDK_INT >= 30) {
            runCatching { pm.getInstallSourceInfo(context.packageName).installingPackageName }.getOrNull()
        } else {
            @Suppress("DEPRECATION")
            runCatching { pm.getInstallerPackageName(context.packageName) }.getOrNull()
        }
        return from == "com.android.vending"
    }

    private companion object {
        const val FIRST_CHECK_MS = 5_000L
        const val CHECK_EVERY_MS = 6 * 60 * 60_000L
        /** After a check or a download that failed. */
        const val AGAIN_MS = 15 * 60_000L
        /** How long Android has to answer an install before Update is offered again. A TV takes a while to compile it. */
        const val ANSWER_MS = 3 * 60_000L
        /** Whoever has only slipped is back by then. Much later Android would have put the app to sleep. */
        const val LEFT_MS = 3_000L
        /** So often this version goes in once more by itself. Google may ask on the screen about a file it hasn't seen: a second time at most, then it's in Settings. */
        const val TRIES = 2
        const val NO_SPACE = "There isn’t enough space."
    }
}

/** Android's reply to an update install: shows its confirmation when it needs one, or reports a failure. */
class InstallResult : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                if (!context.graph.updater.mayAsk(intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1))) return
                val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java) ?: return
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS -> Unit // Android has replaced the app and closed this copy.
            else -> context.graph.updater.finished(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE))
        }
    }
}
