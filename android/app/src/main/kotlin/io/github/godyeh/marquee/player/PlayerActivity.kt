package io.github.godyeh.marquee.player

import android.app.PictureInPictureParams
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.runtime.mutableStateOf
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.ui.theme.MarqueeTheme

/** Full-screen player (§8). Landscape, immersive, picture-in-picture when you leave while playing. */
class PlayerActivity : ComponentActivity() {
    private val model: PlayerModel by viewModels()
    private var controller: ListenableFuture<MediaController>? = null
    private val inPip = mutableStateOf(false)
    private val audio by lazy { getSystemService(Context.AUDIO_SERVICE) as AudioManager }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        window.attributes = window.attributes.apply {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        // Opened from the media notification or the system's media controls after the player had
        // closed: there's nothing to play, so go to the app instead of a spinner that never ends.
        if (PlayRequest.from(intent) == null) {
            startActivity(Intent(this, io.github.godyeh.marquee.MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            finish()
            return
        }
        handle(intent)
        // Binding a controller starts the media-session service, which shows the media notification.
        controller = MediaController.Builder(this, SessionToken(this, ComponentName(this, PlaybackService::class.java))).buildAsync()

        setContent {
            MarqueeTheme {
                PlayerScreen(
                    model = model,
                    inPip = inPip.value,
                    onClose = { model.stop() },
                    onFinished = { finish() },
                    onPip = ::enterPip,
                    volume = ::volumeFraction,
                    setVolume = ::setVolume,
                    brightness = ::brightness,
                    setBrightness = ::setBrightness,
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent) {
        PlayRequest.from(intent)?.let { model.start(it) }
    }

    // ---- Picture-in-picture

    private fun pipParams(): PictureInPictureParams {
        val v = model.player.videoSize
        val ratio = if (v.width > 0 && v.height > 0) Rational(v.width, v.height) else Rational(16, 9)
        val clamped = when {
            ratio.toFloat() > 2.39f -> Rational(239, 100)
            ratio.toFloat() < 1 / 2.39f -> Rational(100, 239)
            else -> ratio
        }
        val b = PictureInPictureParams.Builder().setAspectRatio(clamped)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) b.setAutoEnterEnabled(model.player.isPlaying).setSeamlessResizeEnabled(true)
        return b.build()
    }

    private fun enterPip() {
        if (packageManager.hasSystemFeature("android.software.picture_in_picture")) runCatching { enterPictureInPictureMode(pipParams()) }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && model.player.isPlaying) enterPip()
    }

    override fun onResume() {
        super.onResume()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) runCatching { setPictureInPictureParams(pipParams()) }
    }

    override fun onPause() {
        super.onPause()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) runCatching { setPictureInPictureParams(pipParams()) }
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        inPip.value = isInPictureInPictureMode
    }

    override fun onStart() {
        super.onStart()
        model.onScreen = true
    }

    override fun onStop() {
        super.onStop()
        model.onScreen = false
        // Background audio is off unless turned on in Settings (§11, Android). Closing the
        // picture-in-picture window also lands here.
        if (!graph.prefs.backgroundAudio || isFinishing) model.player.pause()
        if (inPip.value && !isChangingConfigurations) {
            model.stop()
            finish()
        }
    }

    override fun onDestroy() {
        controller?.let { MediaController.releaseFuture(it) }
        controller = null
        super.onDestroy()
    }

    // ---- Volume and brightness (touch gestures, §8)

    private fun volumeFraction(): Float {
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        return audio.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat() / max
    }

    private fun setVolume(f: Float) {
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, (f.coerceIn(0f, 1f) * max).toInt(), 0)
    }

    private fun brightness(): Float {
        val b = window.attributes.screenBrightness
        return if (b < 0) 0.5f else b
    }

    private fun setBrightness(f: Float) {
        window.attributes = window.attributes.apply { screenBrightness = f.coerceIn(0.01f, 1f) }
    }

    // ---- Keys (§8): hardware keyboards and remotes

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        val shift = event.isShiftPressed
        when (keyCode) {
            KeyEvent.KEYCODE_SPACE, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> model.togglePlay()
            KeyEvent.KEYCODE_DPAD_LEFT -> if (model.controlsHidden) model.seekBy(if (shift) -60 else -10) else return super.onKeyDown(keyCode, event)
            KeyEvent.KEYCODE_DPAD_RIGHT -> if (model.controlsHidden) model.seekBy(if (shift) 60 else 10) else return super.onKeyDown(keyCode, event)
            KeyEvent.KEYCODE_M -> model.toggleMute()
            KeyEvent.KEYCODE_A -> model.cycleAudio()
            KeyEvent.KEYCODE_S -> model.cycleSubtitles()
            KeyEvent.KEYCODE_N -> model.playNext()
            KeyEvent.KEYCODE_F -> model.toggleFit()
            KeyEvent.KEYCODE_Q, KeyEvent.KEYCODE_ESCAPE -> model.stop()
            KeyEvent.KEYCODE_ENTER -> when (model.prompt) {
                io.github.godyeh.marquee.core.Prompt.SkipIntro -> model.skipIntro()
                io.github.godyeh.marquee.core.Prompt.UpNext -> model.playNext()
                else -> return super.onKeyDown(keyCode, event)
            }
            else -> return super.onKeyDown(keyCode, event)
        }
        model.poke()
        return true
    }

    companion object {
        fun intent(context: Context, request: PlayRequest): Intent =
            request.into(Intent(context, PlayerActivity::class.java)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
}
