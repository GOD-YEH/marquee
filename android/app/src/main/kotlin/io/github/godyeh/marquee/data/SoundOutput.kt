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
import io.github.godyeh.marquee.core.Sent
import io.github.godyeh.marquee.core.Sound
import io.github.godyeh.marquee.ui.theme.isTv

/**
 * What a TV's sound goes to: a receiver or soundbar can play Dolby and DTS that nothing on the TV decodes. Media3 is
 * asked, because it's what sends the sound there: what it says no to here it wouldn't play.
 */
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

    /** AudioDeviceInfo's types of a way out that carries such sound: optical, HDMI, ARC and eARC (literals: eARC is newer than minSdk). */
    private val DIGITAL = setOf(6, 9, 10, 29)

    /** How each kind of sound would get out right now, for withReceiver in core. Null when it's only the decoders' answer that counts. */
    fun sent(context: Context): ((Sound, Int) -> Sent?)? {
        if (!context.isTv) return null
        val output = runCatching {
            if (devices(context).none { it.type in DIGITAL }) return null
            AudioCapabilities.getCapabilities(context, FILM, null, emptyList())
        }.getOrNull() ?: return null
        return { kind, channels -> sent(output, kind, channels) }
    }

    /** Whether a TV's output gets this track as it is, right now. */
    fun takes(context: Context, s: MediaStream?): Boolean = s?.let(Sound::of)?.let { sent(context)?.invoke(it, s.channels ?: 2) } != null

    private fun sent(output: AudioCapabilities, kind: Sound, channels: Int): Sent? {
        val format = Format.Builder().setSampleMimeType(MIME.getValue(kind)).setChannelCount(channels).build()
        val encoding = output.getEncodingAndChannelConfigForPassthrough(format, FILM)?.first ?: return null
        // Media3 sends DTS-HD as plain DTS to an output that takes no more than that.
        return if (encoding == C.ENCODING_DTS && kind != Sound.Dts) Sent.Core else Sent.Whole
    }

    /** Where a film's sound goes. Before Android 13 nobody says, so it's everything that's connected. */
    private fun devices(context: Context): List<AudioDeviceInfo> {
        val audio = context.getSystemService(AudioManager::class.java)
        return if (Build.VERSION.SDK_INT >= 33) audio.getAudioDevicesForAttributes(FILM.platformAudioAttributes)
        else audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    }
}
