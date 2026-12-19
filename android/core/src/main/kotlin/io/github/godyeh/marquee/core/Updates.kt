package io.github.godyeh.marquee.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/** A Marquee release on GitHub, as the Android app's updater needs it. */
data class AppRelease(
    val version: String,
    val apkUrl: String,
    val apkSize: Long,
    /** The APK's SHA-256 in hex, when GitHub gives one. */
    val sha256: String?,
    val pageUrl: String,
)

/**
 * Reads GitHub's answer for a repository's latest release: the version from its tag, and its
 * Android APK (`Marquee-Android-<version>.apk`). Null when the release has no APK or the answer
 * isn't a release.
 */
fun parseAppRelease(json: String): AppRelease? {
    val o = runCatching { Json.parseToJsonElement(json).jsonObject }.getOrNull() ?: return null
    val version = o.str("tag_name")?.removePrefix("v")?.takeIf { versionParts(it) != null } ?: return null
    val apk = o["assets"]?.runCatching { jsonArray }?.getOrNull()
        ?.mapNotNull { it as? JsonObject }
        ?.firstOrNull { a -> a.str("name").let { it != null && it.startsWith("Marquee-Android-") && it.endsWith(".apk") } }
        ?: return null
    val url = apk.str("browser_download_url") ?: return null
    val size = apk["size"]?.jsonPrimitive?.longOrNull ?: return null
    val sha = apk.str("digest")?.takeIf { it.startsWith("sha256:") }?.removePrefix("sha256:")?.lowercase()
    return AppRelease(version, url, size, sha, o.str("html_url") ?: url)
}

/** Whether [candidate] is a later version than [current], comparing numbers part by part: 0.3.10 is later than 0.3.9. */
fun isNewerVersion(candidate: String, current: String): Boolean {
    val a = versionParts(candidate.removePrefix("v")) ?: return false
    val b = versionParts(current.removePrefix("v")) ?: return true
    for (i in 0 until maxOf(a.size, b.size)) {
        val x = a.getOrElse(i) { 0 }
        val y = b.getOrElse(i) { 0 }
        if (x != y) return x > y
    }
    return false
}

/** "0.3.1" → [0, 3, 1]. A pre-release ("0.4.0-beta") or anything else that isn't plain numbers → null. */
private fun versionParts(v: String): List<Int>? =
    v.split('.').map { it.toIntOrNull()?.takeIf { n -> n >= 0 } ?: return null }.takeIf { it.isNotEmpty() }

private fun JsonObject.str(key: String): String? = runCatching { this[key]?.jsonPrimitive?.contentOrNull }.getOrNull()
