package io.github.godyeh.marquee.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.ConnectivityManager
import android.os.Build
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.IntentCompat
import io.github.godyeh.marquee.BuildConfig
import io.github.godyeh.marquee.core.AppRelease
import io.github.godyeh.marquee.core.isNewerVersion
import io.github.godyeh.marquee.core.parseAppRelease
import io.github.godyeh.marquee.graph
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.security.MessageDigest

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
 * Checks shortly after the app opens and then at most every 6 hours, downloads a newer APK in the
 * background (on Wi-Fi; on mobile data it asks first), and installs it when you choose Update.
 * Android shows its own confirmation the first time, and asks once to allow installs from Marquee.
 * From Android 12, once Marquee has installed itself, later updates need no confirmation. Android
 * installs an update only if it's signed with the same key as the installed app, so a download
 * can't replace Marquee with something else.
 */
class Updater(private val context: Context, private val ok: OkHttpClient, private val scope: CoroutineScope) {
    var state by mutableStateOf(initialState())
        private set

    private var release: AppRelease? = null
    private var lastCheck = 0L
    private var job: Job? = null
    private val dir = File(context.cacheDir, "updates")

    private fun initialState(): UpdateState = when {
        BuildConfig.DEBUG -> UpdateState.Off("Updates are off in development builds.")
        installedByPlay() -> UpdateState.Off("Google Play keeps Marquee up to date.")
        else -> UpdateState.Idle
    }

    /** When the app comes to the front: checks if it hasn't in the last 6 hours. */
    fun checkIfDue() {
        if (state is UpdateState.Off || job?.isActive == true) return
        if (state is UpdateState.Ready || state is UpdateState.Available) return
        val first = lastCheck == 0L
        if (!first && SystemClock.elapsedRealtime() - lastCheck < CHECK_EVERY_MS) return
        job = scope.launch {
            if (first) delay(FIRST_CHECK_MS) // so the first screen isn't slowed down
            check()
        }
    }

    /** Check for Updates in Settings. */
    fun checkNow() {
        if (state is UpdateState.Off || job?.isActive == true) return
        job = scope.launch { check() }
    }

    private suspend fun check() {
        state = UpdateState.Checking
        lastCheck = SystemClock.elapsedRealtime()
        val r = try {
            withContext(Dispatchers.IO) { latest() }
        } catch (e: Exception) {
            state = UpdateState.Error("Couldn't check for updates: ${e.message ?: e.javaClass.simpleName}")
            return
        }
        if (r == null || !isNewerVersion(r.version, BuildConfig.VERSION_NAME)) {
            release = null
            withContext(Dispatchers.IO) { dir.listFiles()?.forEach { it.delete() } }
            state = UpdateState.Latest
            return
        }
        release = r
        if (file(r).length() == r.apkSize) state = UpdateState.Ready(r.version)
        else if (onMobileData()) state = UpdateState.Available(r.version, r.apkSize)
        else download(r)
    }

    /** Download in Settings or the note, when the phone was on mobile data. */
    fun downloadNow() {
        val r = release ?: return
        if (job?.isActive == true) return
        job = scope.launch { download(r) }
    }

    private suspend fun download(r: AppRelease) {
        state = UpdateState.Downloading(r.version, 0)
        try {
            withContext(Dispatchers.IO) {
                dir.mkdirs()
                dir.listFiles()?.forEach { if (it.name != file(r).name) it.delete() }
                fetch(r) { percent -> scope.launch { if ((state as? UpdateState.Downloading)?.percent != percent) state = UpdateState.Downloading(r.version, percent) } }
            }
            state = UpdateState.Ready(r.version)
        } catch (e: Exception) {
            state = UpdateState.Error("Couldn't download ${r.version}: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    /** Update in Settings or the note: hands the downloaded APK to Android to install. */
    fun install() {
        val r = release ?: return
        val apk = file(r)
        if (state !is UpdateState.Ready || apk.length() != r.apkSize) return
        state = UpdateState.Installing(r.version)
        scope.launch {
            try {
                withContext(Dispatchers.IO) { commit(apk) }
                // Android now replaces the app, which closes it, or asks the person first (InstallResult).
            } catch (e: Exception) {
                state = UpdateState.Error("Couldn't install ${r.version}: ${e.message ?: e.javaClass.simpleName}")
            }
        }
    }

    /** Android's answer to an install that didn't go through. */
    internal fun finished(status: Int, message: String?) {
        val r = release ?: return
        state = when (status) {
            // Cancelled in Android's dialog: still ready for another try.
            PackageInstaller.STATUS_FAILURE_ABORTED -> UpdateState.Ready(r.version)
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
                UpdateState.Error("Couldn't install ${r.version}: it isn't signed like the Marquee on this phone. Uninstall Marquee and install ${r.version} from the releases page.")
            else -> UpdateState.Error("Couldn't install ${r.version}${message?.let { ": $it" } ?: "."}")
        }
    }

    private fun latest(): AppRelease? {
        val req = Request.Builder().url(BuildConfig.UPDATE_FEED).header("Accept", "application/vnd.github+json").build()
        ok.newCall(req).execute().use { res ->
            if (res.code == 404) return null // no release yet
            if (!res.isSuccessful) throw IllegalStateException("the server answered ${res.code}")
            return parseAppRelease(res.body?.string() ?: return null)
        }
    }

    /** Downloads to a temporary file, checks its size and SHA-256, then moves it into place. */
    private fun fetch(r: AppRelease, progress: (Int) -> Unit) {
        val part = File(dir, file(r).name + ".part")
        val sha = MessageDigest.getInstance("SHA-256")
        ok.newCall(Request.Builder().url(r.apkUrl).build()).execute().use { res ->
            if (!res.isSuccessful) throw IllegalStateException("the server answered ${res.code}")
            (res.body ?: throw IllegalStateException("the server sent nothing")).byteStream().use { input ->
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
            throw IllegalStateException("the download was damaged")
        }
        if (!part.renameTo(file(r))) throw IllegalStateException("couldn't save it")
    }

    private fun commit(apk: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
            // No confirmation when Marquee installed the copy it's updating (Android 12 and later).
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("marquee.apk", 0, apk.length()).use { out ->
                apk.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            val result = Intent(context, InstallResult::class.java).setPackage(context.packageName)
            val pending = PendingIntent.getBroadcast(context, id, result, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
            session.commit(pending.intentSender)
        }
    }

    private fun file(r: AppRelease) = File(dir, "Marquee-${r.version}.apk")

    private fun onMobileData(): Boolean = context.getSystemService(ConnectivityManager::class.java)?.isActiveNetworkMetered ?: false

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
    }
}

/** Android's reply to an update install: shows its confirmation when it needs one, or reports a failure. */
class InstallResult : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java) ?: return
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS -> Unit // Android has replaced the app and closed this copy.
            else -> context.graph.updater.finished(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE))
        }
    }
}
