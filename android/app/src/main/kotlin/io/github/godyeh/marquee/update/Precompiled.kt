package io.github.godyeh.marquee.update

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.AssetManager
import android.os.Build
import android.util.Log
import androidx.core.content.edit
import androidx.profileinstaller.DeviceProfileWriter
import androidx.profileinstaller.ProfileInstaller
import androidx.profileinstaller.ProfileVerifier
import io.github.godyeh.marquee.BuildConfig
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/*
 * Android compiles an app's code when it's installed if it's told which code matters. Google Play tells it, but an APK
 * opened from a file or handed over by another app comes without: everything is interpreted then, line by line, until
 * the device has been idle for long enough, which on a TV may be never. In that state each step along a row takes a slow
 * processor several times as long. The list is in the APK (baseline-prof.txt), so the updater passes it on as Play does.
 */

/** Android takes the list along with an APK from version 9. */
internal val CAN_PRECOMPILE = Build.VERSION.SDK_INT >= 28

/** The list in [apk], in the form this Android reads and in the file it looks for beside an APK; null when there's none to be had. */
@SuppressLint("RestrictedApi") // The library writes it for the installed app only; the same code does for one that's about to be.
internal fun precompiled(context: Context, apk: File): File? {
    if (!CAN_PRECOMPILE) return null
    val profile = File(context.cacheDir, "primary.prof")
    return try {
        profile.delete()
        val writer = DeviceProfileWriter(assetsOf(context, apk), Runnable::run, SILENT, "base.apk", "dexopt/baseline.prof", "dexopt/baseline.profm", profile)
        if (!writer.deviceAllowsProfileInstallerAotWrites() || !writer.read().transcodeIfNeeded().write() || profile.length() == 0L) return null
        File(context.cacheDir, "marquee.dm").also { dm ->
            ZipOutputStream(dm.outputStream()).use { zip ->
                zip.putNextEntry(ZipEntry("primary.prof"))
                profile.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
            }
        }
    } catch (e: Exception) {
        // The update goes in without it, only slower.
        Log.w("Updater", "No list of what to compile", e)
        null
    } finally {
        profile.delete()
    }
}

/** What's inside an APK that isn't installed. */
private fun assetsOf(context: Context, apk: File): AssetManager {
    val pm = context.packageManager
    val app = checkNotNull(pm.getPackageArchiveInfo(apk.path, 0)?.applicationInfo) { "no APK" }
    app.sourceDir = apk.path
    app.publicSourceDir = apk.path
    return pm.getResourcesForApplication(app).assets
}

private val SILENT = object : ProfileInstaller.DiagnosticsCallback {
    override fun onDiagnosticReceived(code: Int, data: Any?) = Unit
    override fun onResultReceived(code: Int, data: Any?) = Unit
}

/** Whether this copy was compiled as it was installed, or since. */
internal class Prepared(private val context: Context) {
    private val kept = context.getSharedPreferences("prepared", Context.MODE_PRIVATE)

    /** When this copy was put in. Another one, also of the same version, has another time. */
    private fun putIn(): Long = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime

    /** Reads files. */
    fun now(): Boolean {
        if (!CAN_PRECOMPILE) return true
        val here = putIn()
        val before = kept.getLong(BEFORE, 0)
        // One went in with its list: it's this one if it's no longer the copy that handed it over.
        if (before != 0L && before != here) kept.edit(commit = true) { putLong(COPY, here).remove(BEFORE).remove("$TRIES${BuildConfig.VERSION_CODE}") }
        return kept.getLong(COPY, 0) == here || runCatching { ProfileVerifier.writeProfileVerification(context).isCompiledWithProfile }.getOrDefault(true)
    }

    /** One is going in with its list. Said before it does, as Android closes the app then; [undo] takes it back. */
    fun goesIn() = kept.edit(commit = true) { putLong(BEFORE, putIn()) }

    fun undo() = kept.edit { remove(BEFORE) }

    /** How often this version was handed to Android once more without being asked for. */
    var tries: Int
        get() = kept.getInt("$TRIES${BuildConfig.VERSION_CODE}", 0)
        set(n) = kept.edit(commit = true) { putInt("$TRIES${BuildConfig.VERSION_CODE}", n) }

    private companion object {
        const val COPY = "copy"
        const val BEFORE = "before"
        const val TRIES = "tries"
    }
}
