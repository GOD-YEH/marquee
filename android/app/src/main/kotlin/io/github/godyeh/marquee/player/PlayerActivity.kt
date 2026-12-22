package io.github.godyeh.marquee.player

import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.background
import io.github.godyeh.marquee.ui.theme.MqMotion
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.Modifier
import androidx.compose.runtime.getValue
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Box
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.animateFloatAsState
import android.content.pm.ActivityInfo
import io.github.godyeh.marquee.R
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
        // Opening grows in over the app, closing shrinks away from it (§8), on every Android version.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, R.anim.player_open, R.anim.stay)
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, R.anim.stay, R.anim.player_close)
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        window.attributes = window.attributes.apply {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            // Turning to landscape cross-fades instead of spinning a snapshot of the screen.
            rotationAnimation = WindowManager.LayoutParams.ROTATION_ANIMATION_CROSSFADE
        }
        // Opened from the media notification or the system's media controls after the player had
        // closed: there's nothing to play, so go to the app instead of a spinner that never ends.
        if (PlayRequest.from(intent) == null) {
            startActivity(Intent(this, io.github.godyeh.marquee.MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            finish()
            return
        }
        handle(intent)
        // Landscape comes after the opening animation (onEnterAnimationComplete), so the player
        // never shows sideways while it grows in; this is the fallback if that never arrives.
        if (savedInstanceState != null) turnToLandscape() else window.decorView.postDelayed(::turnToLandscape, 800)
        // Binding a controller starts the media-session service, which shows the media notification.
        controller = MediaController.Builder(this, SessionToken(this, ComponentName(this, PlaybackService::class.java))).buildAsync()

        setContent {
            MarqueeTheme {
                // Going Home while playing opens picture-in-picture by itself (API 31+), so that is
                // kept up to date as playback starts and stops, not only on resume and pause.
                val playing = model.playing
                LaunchedEffect(playing) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) runCatching { setPictureInPictureParams(pipParams()) }
                }
                // Closing dips the picture and controls to black first (see finish()). A black cover
                // over everything, because the video's own surface ignores a layer's alpha.
                val dark by animateFloatAsState(if (leaving.value) 1f else 0f, tween(LEAVE_FADE_MS, easing = MqMotion.easeOut), label = "leaving")
                Box(Modifier.fillMaxSize()) {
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
                    hideVideo = dark >= 1f,
                )
                if (dark > 0f) Box(Modifier.fillMaxSize().graphicsLayer { alpha = dark }.background(Color.Black))
                }
            }
        }
    }

    private var turned = false

    /** The player is landscape (either way up, by the sensor, even with rotation locked). */
    private fun turnToLandscape() {
        if (turned || isFinishing) return
        turned = true
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }

    override fun onEnterAnimationComplete() {
        super.onEnterAnimationComplete()
        turnToLandscape()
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

    private var closing = false
    private val leaving = mutableStateOf(false)
    private val closeNow = Runnable { close() }

    /**
     * Closing turns the player back the way the app is held first, then it fades away (§8), so
     * the app never shows sideways under it. If the screen doesn't turn (the phone is held
     * sideways with auto-rotate on), it closes straight away.
     */
    override fun finish() {
        if (closing) return
        val landscape = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        if (turned && landscape && !inPip.value && !isFinishing) {
            closing = true
            leaving.value = true
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            window.decorView.postDelayed(closeNow, TURN_WAIT_MS)
            return
        }
        close()
    }

    private fun close() {
        if (isFinishing) return
        super.finish()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            @Suppress("DEPRECATION")
            overridePendingTransition(R.anim.stay, R.anim.player_close)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // Turned back for closing: close once the turn has been drawn.
        if (closing && newConfig.orientation != Configuration.ORIENTATION_LANDSCAPE) {
            window.decorView.removeCallbacks(closeNow)
            window.decorView.postDelayed(closeNow, TURNED_MS)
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
                is io.github.godyeh.marquee.core.SegmentAction.Button -> model.skipIntro()
                io.github.godyeh.marquee.core.SegmentAction.Next -> model.playNext()
                else -> return super.onKeyDown(keyCode, event)
            }
            else -> return super.onKeyDown(keyCode, event)
        }
        model.poke()
        return true
    }

    companion object {
        /** How long closing waits for the screen to start turning upright before closing anyway. */
        private const val TURN_WAIT_MS = 400L

        /** After turning upright, a moment for the turn's cross-fade before the player fades away. */
        private const val TURNED_MS = 380L

        /** The picture and controls fade to black this fast when closing. */
        private const val LEAVE_FADE_MS = 200

        fun intent(context: Context, request: PlayRequest): Intent =
            request.into(Intent(context, PlayerActivity::class.java)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
}
