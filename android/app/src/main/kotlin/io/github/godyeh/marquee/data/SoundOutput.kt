package io.github.godyeh.marquee.data

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.AudioCapabilities
import io.github.godyeh.marquee.core.MediaStream
import io.github.godyeh.marquee.core.Sound
import io.github.godyeh.marquee.ui.theme.isTv

/** What a TV's sound goes to: a receiver or soundbar gets Dolby and DTS as they are. Media3 is asked what it takes, because it's what sends the sound there. */
@OptIn(UnstableApi::class)
object SoundOutput {
    /** What the player says its sound is: Android answers for a kind of sound. */
    val FILM: AudioAttributes = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build()

    private val MIME = mapOf(
        Sound.Ac3 to MimeTypes.AUDIO_AC3,
        Sound.Eac3 to MimeTypes.AUDIO_E_AC3,
        Sound.Eac3Atmos to MimeTypes.AUDIO_E_AC3_JOC,
        Sound.TrueHd to MimeTypes.AUDIO_TRUEHD,
        Sound.Dts to MimeTypes.AUDIO_DTS,
        Sound.DtsHd to MimeTypes.AUDIO_DTS_HD,
        Sound.DtsExpress to MimeTypes.AUDIO_DTS_EXPRESS,
    )

    private val DTS = setOf(MimeTypes.AUDIO_DTS, MimeTypes.AUDIO_DTS_HD)
    private const val CORE_CHANNELS = 6

    /** AudioDeviceInfo's types of a way out that carries such sound: optical, HDMI, ARC and eARC (literals: eARC is newer than minSdk). */
    private val DIGITAL = setOf(6, 9, 10, 29)

    /** Whether a TV's output gets this track as it is, right now. */
    fun takes(context: Context, s: MediaStream?): Boolean {
        val kind = s?.let(Sound::of) ?: return false
        if (!context.isTv) return false
        val format = Format.Builder().setSampleMimeType(MIME.getValue(kind)).setChannelCount(s.channels ?: 2).build()
        return runCatching { devices(context).any { it.type in DIGITAL } && sentAs(context, format) != null && !cutsShort(context, format) }.getOrDefault(false)
    }

    /**
     * Whether an output would get this as plain DTS, which has six channels at most, though it has more. Media3 does that to
     * one that takes no DTS-HD, before Android 13 also when it takes no more than six. Decoded, all of them are heard.
     */
    fun cutsShort(context: Context, format: Format): Boolean =
        format.sampleMimeType in DTS && format.channelCount > CORE_CHANNELS && sentAs(context, format) == C.ENCODING_DTS

    private fun sentAs(context: Context, format: Format): Int? =
        AudioCapabilities.getCapabilities(context, FILM, null, emptyList()).getEncodingAndChannelConfigForPassthrough(format, FILM)?.first

    /** Where a film's sound goes. Before Android 13 nobody says, so it's everything that's connected. */
    private fun devices(context: Context): List<AudioDeviceInfo> {
        val audio = context.getSystemService(AudioManager::class.java)
        return if (Build.VERSION.SDK_INT >= 33) audio.getAudioDevicesForAttributes(FILM.platformAudioAttributes)
        else audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    }
}
