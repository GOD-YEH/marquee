package io.github.godyeh.marquee.player

import android.app.Activity
import android.media.AudioManager
import android.provider.Settings
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** The phone's volume and this window's brightness, 0 to 1, for a finger that slides up and down. */
interface Levels {
    /** Null when the volume isn't the phone's to change (some docks and speakers). */
    var volume: Float?
    var brightness: Float
}

class PhoneLevels(private val activity: Activity) : Levels {
    private val audio = activity.getSystemService(AudioManager::class.java)
    private val steps get() = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)

    /** Phones have 15 steps or so: a finger's level is finer, and the next drag starts from it. */
    private var fine = 0f

    override var volume: Float?
        get() {
            if (audio.isVolumeFixed) return null
            val step = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
            if ((fine * steps).roundToInt() != step) fine = step.toFloat() / steps
            return fine
        }
        set(v) {
            fine = v ?: return
            val step = (fine * steps).roundToInt()
            // Do Not Disturb can forbid it.
            if (step != audio.getStreamVolume(AudioManager.STREAM_MUSIC)) runCatching { audio.setStreamVolume(AudioManager.STREAM_MUSIC, step, 0) }
        }

    /** Eyes see a dark screen's steps more than a bright one's, so half way up is a quarter of the light. */
    override var brightness: Float
        get() {
            val own = activity.window.attributes.screenBrightness
            // Until someone changes it here, it's the phone's own.
            return sqrt(if (own >= 0) own else Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128) / 255f)
        }
        set(v) {
            activity.window.attributes = activity.window.attributes.apply { screenBrightness = (v * v).coerceIn(0.002f, 1f) }
        }
}
