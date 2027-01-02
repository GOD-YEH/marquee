package io.github.godyeh.marquee.data

import android.content.Context
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import io.github.godyeh.marquee.core.DeviceCaps
import io.github.godyeh.marquee.core.DownloadSize
import io.github.godyeh.marquee.player.Decoders
import io.github.godyeh.marquee.core.MarqueeJson
import io.github.godyeh.marquee.core.Quality
import io.github.godyeh.marquee.core.SegmentType
import io.github.godyeh.marquee.core.Session
import io.github.godyeh.marquee.core.SkipMode
import io.github.godyeh.marquee.core.SkipPrefs
import io.github.godyeh.marquee.core.SubtitleStyle
import io.github.godyeh.marquee.core.TrackMemory
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The signed-in session. The access token is encrypted at rest with an AES key that never leaves
 * the Android Keystore (STANDARDS §12). The token is never logged.
 */
class SessionStore(context: Context) {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)

    fun load(): Session? {
        val server = prefs.getString("server", null) ?: return null
        val userId = prefs.getString("userId", null) ?: return null
        val userName = prefs.getString("userName", null) ?: return null
        val sealed = prefs.getString("token", null) ?: return null
        val token = runCatching { Vault.open(sealed) }.getOrNull() ?: return null
        return Session(server, token, userId, userName, prefs.getString("serverName", null))
    }

    fun save(s: Session) {
        prefs.edit {
            putString("server", s.server)
            putString("userId", s.userId)
            putString("userName", s.userName)
            putString("serverName", s.serverName)
            putString("token", Vault.seal(s.token))
            // Remembered for the sign-in screen after signing out.
            putString("lastServer", s.server)
            putString("lastUser", s.userName)
        }
    }

    fun clear() {
        prefs.edit {
            remove("token")
            remove("userId")
            remove("server")
        }
    }

    /** Whoever is signed in, without the (slower) token. */
    val userId: String? get() = prefs.getString("userId", null)

    val lastServer: String? get() = prefs.getString("lastServer", null)
    val lastServerName: String? get() = prefs.getString("serverName", null)
    val lastUser: String? get() = prefs.getString("lastUser", null)
}

private object Vault {
    private const val ALIAS = "marquee.session"
    private const val TRANSFORM = "AES/GCM/NoPadding"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    fun seal(plain: String): String {
        val c = Cipher.getInstance(TRANSFORM)
        c.init(Cipher.ENCRYPT_MODE, key())
        val iv = Base64.encodeToString(c.iv, Base64.NO_WRAP)
        val data = Base64.encodeToString(c.doFinal(plain.toByteArray()), Base64.NO_WRAP)
        return "$iv:$data"
    }

    fun open(sealed: String): String {
        val (iv, data) = sealed.split(':', limit = 2)
        val c = Cipher.getInstance(TRANSFORM)
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        return String(c.doFinal(Base64.decode(data, Base64.NO_WRAP)))
    }
}

/** Small remembered choices: device id, per-library sort and filter, per-show tracks, and how large a title's subtitles are. */
class Prefs(context: Context) {
    private val prefs = context.getSharedPreferences("prefs", Context.MODE_PRIVATE)

    val deviceId: String
        get() = prefs.getString("deviceId", null) ?: UUID.randomUUID().toString().also { prefs.edit { putString("deviceId", it) } }

    data class LibraryPrefs(val sort: Int = 0, val unwatched: Boolean = false)

    fun library(id: String) = LibraryPrefs(prefs.getInt("lib.$id.sort", 0), prefs.getBoolean("lib.$id.unwatched", false))

    fun setLibrary(id: String, p: LibraryPrefs) = prefs.edit {
        putInt("lib.$id.sort", p.sort)
        putBoolean("lib.$id.unwatched", p.unwatched)
    }

    /**
     * What this person searched for lately, newest first. A search counts once something was opened from it.
     * They're forgotten when the person signs out, or when somebody else searches here.
     */
    fun searches(userId: String): List<String> =
        prefs.getString(SEARCHES, null)?.takeIf { prefs.getString(SEARCHED_BY, null) == userId }?.split('\n')?.filter { it.isNotEmpty() }.orEmpty()

    fun rememberSearch(userId: String, term: String) {
        val t = term.trim().replace('\n', ' ')
        if (t.isEmpty()) return
        val list = (listOf(t) + searches(userId).filter { !it.equals(t, ignoreCase = true) }).take(MAX_SEARCHES)
        prefs.edit {
            putString(SEARCHES, list.joinToString("\n"))
            putString(SEARCHED_BY, userId)
        }
    }

    fun clearSearches() = prefs.edit {
        remove(SEARCHES)
        remove(SEARCHED_BY)
    }

    /** What was up at the top of this person's Home lately, the latest last (core, Picks.kt). */
    fun picked(userId: String): List<String> = prefs.getString("picked.$userId", null)?.split(',').orEmpty()

    fun setPicked(userId: String, ids: List<String>) = prefs.edit { putString("picked.$userId", ids.joinToString(",")) }

    fun clearPicked(userId: String) = prefs.edit { remove("picked.$userId") }

    /** What was chosen for a show or a movie ([keptUnder]). */
    fun tracks(id: String): TrackMemory? =
        prefs.getString("tracks.$id", null)?.let { runCatching { MarqueeJson.decodeFromString(TrackMemory.serializer(), it) }.getOrNull() }

    fun setTracks(id: String, m: TrackMemory) = prefs.edit {
        if (m == TrackMemory()) remove("tracks.$id") else putString("tracks.$id", MarqueeJson.encodeToString(TrackMemory.serializer(), m))
    }

    /** How the player draws text subtitles (its sheet's Subtitles tab), but for what's kept with a title. */
    var subtitleStyle: SubtitleStyle
        get() = prefs.getString("player.subtitles", null)?.let { runCatching { MarqueeJson.decodeFromString(SubtitleStyle.serializer(), it) }.getOrNull() }?.forAll ?: SubtitleStyle()
        set(v) = prefs.edit { if (v.forAll == SubtitleStyle()) remove("player.subtitles") else putString("player.subtitles", MarqueeJson.encodeToString(SubtitleStyle.serializer(), v.forAll)) }

    /** Keep playing audio after leaving the player. Off by default (§11, Android). */
    var backgroundAudio: Boolean
        get() = prefs.getBoolean("player.background", false)
        set(v) = prefs.edit { putBoolean("player.background", v) }

    /** Play the next episode when one ends. On unless it's switched off. */
    var autoplayNext: Boolean
        get() = prefs.getBoolean("player.autoplayNext", true)
        set(v) = prefs.edit { putBoolean("player.autoplayNext", v) }

    /** How much of the connection a video may take, on Wi-Fi and where it's paid for by the megabyte (core/Quality.kt). */
    fun quality(metered: Boolean): Quality = Quality.from(prefs.getString(qualityOn(metered), null))

    fun setQuality(metered: Boolean, q: Quality) = prefs.edit { putString(qualityOn(metered), q.saved) }

    private fun qualityOn(metered: Boolean) = if (metered) "player.quality.mobile" else "player.quality.wifi"

    /** What to do with each kind of part that can be skipped (Settings, Skipping); a Skip button unless changed. */
    val skip: SkipPrefs
        get() = SegmentType.entries.associateWith { t -> prefs.getString("player.skip.${t.name}", null)?.let { n -> SkipMode.entries.firstOrNull { it.name == n } } ?: SkipMode.Button }

    fun setSkip(type: SegmentType, mode: SkipMode) = prefs.edit { putString("player.skip.${type.name}", mode.name) }

    var fitToScreen: Boolean
        get() = prefs.getBoolean("player.fit", true)
        set(v) = prefs.edit { putBoolean("player.fit", v) }

    /** Let downloads use mobile data; otherwise they wait for Wi-Fi (§11, Android). Off by default. */
    var downloadOnMobileData: Boolean
        get() = prefs.getBoolean("downloads.mobileData", false)
        set(v) = prefs.edit { putBoolean("downloads.mobileData", v) }

    /** How large new downloads may be (§11, "Smaller copies"); their file as it is unless changed. */
    var downloadSize: DownloadSize
        get() = DownloadSize.from(prefs.getInt("downloads.size", 0))
        set(v) = prefs.edit { putInt("downloads.size", v.saved) }

    /** Whether Marquee has asked to show download notifications (Android 13+); asked once. */
    var askedNotifications: Boolean
        get() = prefs.getBoolean("downloads.askedNotifications", false)
        set(v) = prefs.edit { putBoolean("downloads.askedNotifications", v) }

    /** Picture mode, by its name in core's PictureMode (Standard unless changed). */
    var pictureMode: String?
        get() = prefs.getString("player.pictureMode", null)
        set(v) = prefs.edit { putString("player.pictureMode", v) }

    private companion object {
        const val SEARCHES = "searches"
        const val SEARCHED_BY = "searchedBy"
        const val MAX_SEARCHES = 8
    }
}

/** What this phone decodes in hardware or software, mapped to Jellyfin codec names. */
object DeviceCapsProbe {
    private val VIDEO = mapOf(
        "video/avc" to "h264",
        "video/hevc" to "hevc",
        "video/x-vnd.on2.vp8" to "vp8",
        "video/x-vnd.on2.vp9" to "vp9",
        "video/av01" to "av1",
        "video/mp4v-es" to "mpeg4",
        "video/mpeg2" to "mpeg2video",
    )
    private val AUDIO = mapOf(
        "audio/mp4a-latm" to "aac",
        "audio/mpeg" to "mp3",
        "audio/opus" to "opus",
        "audio/vorbis" to "vorbis",
        "audio/flac" to "flac",
        "audio/alac" to "alac",
        "audio/mpeg-l2" to "mp2",
        "audio/ac3" to "ac3",
        "audio/eac3" to "eac3",
        "audio/eac3-joc" to "eac3",
        "audio/true-hd" to "truehd",
        "audio/vnd.dts" to "dts",
        "audio/vnd.dts.hd" to "dts",
        "audio/raw" to "pcm_s16le",
    )

    /** MediaCodecInfo.CodecProfileLevel's Dolby Vision profiles, by profile number (5: DvheStn, 7: DvheDtb, 8: DvheSt). */
    private val DOLBY_VISION = mapOf(0x20 to 5, 0x80 to 7, 0x100 to 8)

    /** CodecProfileLevel values of 10-bit profiles, by codec (literals: some constants are newer than minSdk). */
    private val TEN_BIT = mapOf(
        "h264" to setOf(0x10), // AVCProfileHigh10
        "hevc" to setOf(0x2, 0x1000, 0x2000), // Main10, Main10HDR10, Main10HDR10Plus
        "vp9" to setOf(0x4, 0x8, 0x1000, 0x2000, 0x4000, 0x8000), // Profile2/3 and their HDR forms
        "av1" to setOf(0x2, 0x1000, 0x2000), // Main10, Main10HDR10, Main10HDR10Plus
    )

    /** Profiles few decoders take: the server's names for them, and what a decoder that does says it takes. */
    private val UNUSUAL = mapOf(
        // Most XviD and DivX films. A decoder for the simple profile drops their frames or fails.
        "mpeg4" to mapOf("Advanced Simple Profile" to 0x8000), // MPEG4ProfileAdvancedSimple
        "h264" to mapOf("High 4:2:2" to 0x20, "High 4:4:4 Predictive" to 0x40), // AVCProfileHigh422, AVCProfileHigh444
    )

    private fun hardware(info: MediaCodecInfo): Boolean =
        if (Build.VERSION.SDK_INT >= 29) info.isHardwareAccelerated
        else !info.name.lowercase().let { it.startsWith("omx.google.") || it.startsWith("c2.android.") || it.startsWith("c2.google.") }

    fun probe(): DeviceCaps {
        val video = linkedSetOf("h264")
        // Android itself has the first ones everywhere.
        val audio = (linkedSetOf("aac", "mp3", "flac", "opus", "vorbis") + Decoders.codecs).toMutableSet()
        val dolbyVision = mutableSetOf<Int>()
        val tenBit = mutableSetOf<String>()
        val refuses = UNUSUAL.mapValues { it.value.keys.toMutableSet() }
        // The largest picture per codec: hardware decoders' when there are any (a software decoder
        // may take 4K but can't keep up with it), else software ones'.
        val hard = mutableMapOf<String, DeviceCaps.Size>()
        val soft = mutableMapOf<String, DeviceCaps.Size>()
        val bigger = { a: DeviceCaps.Size, b: DeviceCaps.Size -> DeviceCaps.Size(maxOf(a.width, b.width), maxOf(a.height, b.height)) }
        runCatching {
            for (info in MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos) {
                if (info.isEncoder) continue
                for (type in info.supportedTypes) {
                    val t = type.lowercase()
                    AUDIO[t]?.let { audio += it }
                    val caps = runCatching { info.getCapabilitiesForType(type) }.getOrNull()
                    if (t == "video/dolby-vision") caps?.profileLevels?.forEach { pl -> DOLBY_VISION[pl.profile]?.let(dolbyVision::add) }
                    val codec = VIDEO[t] ?: continue
                    video += codec
                    if (caps == null) continue
                    if (caps.profileLevels.any { it.profile in TEN_BIT[codec].orEmpty() }) tenBit += codec
                    for (pl in caps.profileLevels) UNUSUAL[codec]?.forEach { (name, profile) -> if (pl.profile == profile) refuses[codec]?.remove(name) }
                    caps.videoCapabilities?.let { vc ->
                        val size = DeviceCaps.Size(vc.supportedWidths.upper, vc.supportedHeights.upper)
                        (if (hardware(info)) hard else soft).merge(codec, size, bigger)
                    }
                }
            }
        }
        if ("pcm_s16le" in audio) audio += listOf("pcm_s24le", "pcm_s16be")
        return DeviceCaps(video, audio, dolbyVision = dolbyVision, maxSize = soft + hard, tenBit = tenBit, refuses = refuses)
    }
}
