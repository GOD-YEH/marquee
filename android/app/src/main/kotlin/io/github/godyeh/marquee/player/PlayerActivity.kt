package io.github.godyeh.marquee.player

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.PictureInPictureUiState
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.Display
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.annotation.RequiresApi
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.ui.MouseAsFinger
import io.github.godyeh.marquee.ui.Sticks
import io.github.godyeh.marquee.ui.asOk
import io.github.godyeh.marquee.ui.evenly
import io.github.godyeh.marquee.ui.pass
import io.github.godyeh.marquee.ui.theme.MarqueeTheme
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.isTv
import io.github.godyeh.marquee.ui.theme.forTv
import io.github.godyeh.marquee.ui.theme.tvChanged
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * The window round the player (§8). It opens over the app and closes back to it, turns a phone
 * sideways for the video, carries on in a small window when you leave, and knows the keys.
 */
class PlayerActivity : ComponentActivity() {
    private val model: PlayerModel by viewModels()
    private val levels by lazy { PhoneLevels(this) }
    private var controller: ListenableFuture<MediaController>? = null
    private var listening = false

    private val inPip = mutableStateOf(false)

    /** The phone has turned, or isn't going to: the controls can come. */
    private val settled = mutableStateOf(false)

    override fun attachBaseContext(newBase: Context) = super.attachBaseContext(newBase.forTv())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // It fades in over the app and away from it, on every Android version.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, R.anim.player_open, R.anim.stay)
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, R.anim.stay, R.anim.player_close)
        }
        val request = PlayRequest.from(intent)
        if (request == null || savedInstanceState != null && !model.opened) return leave()
        if (!model.opened) model.start(request)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        hideBars()
        window.attributes = window.attributes.apply {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            // Turning to landscape cross-fades instead of spinning a snapshot of the screen.
            rotationAnimation = WindowManager.LayoutParams.ROTATION_ANIMATION_CROSSFADE
        }
        // It turns once it has opened (onEnterAnimationComplete), so it never shows sideways while it
        // grows in; this is for when that never comes.
        if (savedInstanceState != null) turn() else window.decorView.postDelayed(::turn, 800)
        ContextCompat.registerReceiver(this, pipKeys, IntentFilter(PIP_KEY), ContextCompat.RECEIVER_NOT_EXPORTED)
        listening = true

        // Also while nothing of it is on screen: stopped from the notification, say.
        lifecycleScope.launch { snapshotFlow { model.finished }.collect { if (it) finish() } }
        // Android opens the small window by itself (12 and later), so it has to know beforehand.
        lifecycleScope.launch { snapshotFlow { listOf(model.paused, model.pictured, model.error, model.videoSize, model.title) }.collect { updatePip() } }

        // A controller's second stick, for as long as it's held.
        lifecycleScope.launch {
            snapshotFlow { sticks.y != 0f }.collectLatest { held ->
                while (held) {
                    louder(-sticks.y * 0.03f)
                    delay(50)
                }
            }
        }

        setContent(evenly()) {
            MarqueeTheme {
                val dark by animateFloatAsState(if (behindBlack.value) 1f else 0f, MqMotion.arriving(LEAVE_MS), label = "leaving")
                Box(Modifier.fillMaxSize()) {
                    LimitedText {
                        PlayerScreen(
                            model, levels, { mouse.mouse }, inPip = inPip.value, settled = settled.value, closing = closing.value,
                            // The video's own surface would show through the window as that fades.
                            hidePicture = dark == 1f, onPip = if (hasPip) ::enterPip else null,
                        )
                    }
                    // Black over everything, because the video ignores a layer's alpha.
                    if (dark > 0f) Box(Modifier.fillMaxSize().graphicsLayer { alpha = dark }.background(Color.Black))
                }
            }
        }
    }

    /**
     * There's nothing to play: it was opened from the system's media controls after the player had
     * closed, or the system brought it back long after ending the app. A video doesn't start by
     * itself then: the app shows.
     */
    private fun leave() {
        if (isTaskRoot) packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.setPackage(null)) }
        super.finish()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        PlayRequest.from(intent)?.let(model::start)
    }

    private fun hideBars() {
        WindowCompat.getInsetsController(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        // Another window, a small one or a split screen can have brought them back.
        if (hasFocus) hideBars()
    }

    // ---- Turning

    private var turned = false

    /** Turned for the video, so it's turned back when it closes. */
    private var sideways = false

    /** A phone plays sideways, either way up, even with rotation locked. Anything larger stays as it's held. */
    private fun turn() {
        if (turned || isFinishing) return
        turned = true
        val here = resources.configuration
        if (here.smallestScreenWidthDp < LARGE_DP && canTurn()) {
            sideways = true
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        }
        if (!sideways || here.orientation == Configuration.ORIENTATION_LANDSCAPE || isInMultiWindowMode) settled.value = true
        // Android may have its own reasons not to turn: then the controls fit the window as it is.
        else window.decorView.postDelayed({ settled.value = true }, TURN_WAIT_MS * 2)
    }

    /** A television, glasses, another screen the phone is connected to, or a window beside others: none of them turn. */
    private fun canTurn(): Boolean =
        packageManager.hasSystemFeature(PackageManager.FEATURE_SCREEN_PORTRAIT) && !isInMultiWindowMode &&
            !isTv &&
            ContextCompat.getDisplayOrDefault(this).displayId == Display.DEFAULT_DISPLAY

    override fun onEnterAnimationComplete() {
        super.onEnterAnimationComplete()
        turn()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (tvChanged()) return recreate()
        val landscape = newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE
        if (closing.value) {
            // Turned back: it goes once the turn has been drawn.
            if (!landscape) {
                window.decorView.removeCallbacks(closeNow)
                window.decorView.postDelayed(closeNow, TURNED_MS)
            }
        } else if (turned && landscape) {
            settled.value = true
        }
        updatePip()
    }

    // ---- Closing

    private val closing = mutableStateOf(false)
    private val behindBlack = mutableStateOf(false)
    private val closeNow = Runnable { close() }

    /**
     * A phone that was turned for the video turns back first, behind black, so the app never shows
     * sideways under it; then the window fades away over the app (§8). When the phone is really held
     * sideways nothing turns, and it doesn't wait for long.
     */
    override fun finish() {
        if (closing.value || isFinishing) return
        closing.value = true
        val seen = lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) && !inPip.value
        if (!seen || !sideways || resources.configuration.orientation != Configuration.ORIENTATION_LANDSCAPE) return close()
        behindBlack.value = true
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        window.decorView.postDelayed(closeNow, TURN_WAIT_MS)
    }

    private fun close() {
        if (isFinishing) return
        super.finish()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            @Suppress("DEPRECATION")
            overridePendingTransition(R.anim.stay, R.anim.player_close)
        }
    }

    override fun onStart() {
        super.onStart()
        if (!model.opened) return
        model.onScreen = true
        if (controller != null) return
        if (isTv) model.announced(true)
        // Binding a controller starts the media-session service, which shows the media notification.
        controller = MediaController.Builder(this, SessionToken(this, ComponentName(this, PlaybackService::class.java))).buildAsync()
    }

    override fun onStop() {
        super.onStop()
        if (!model.opened) return
        model.onScreen = false
        if (isChangingConfigurations) return
        // Sound goes on in the background only when Settings says so (§11, Android). A TV that's left is about something
        // else: it pauses there, and its home screen doesn't go on about the video.
        if (isTv) model.rest() else if (!graph.prefs.backgroundAudio) model.pause()
        if (isTv && !model.finished) {
            unbind()
            model.announced(false)
        }
    }

    override fun onDestroy() {
        unbind()
        if (listening) unregisterReceiver(pipKeys)
        super.onDestroy()
    }

    private fun unbind() {
        controller?.let(MediaController::releaseFuture)
        controller = null
    }

    // ---- Picture in picture

    private val hasPip by lazy { !isTv && packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) }

    private fun pipParams(): PictureInPictureParams {
        // Android takes shapes up to 2.39 to 1, either way.
        val shape = (if (model.shape > 0) model.shape else 16f / 9).coerceIn(1 / PIP_SHAPE, PIP_SHAPE)
        val b = PictureInPictureParams.Builder()
            .setAspectRatio(Rational((shape * 1000).roundToInt(), 1000))
            .setActions(
                listOf(
                    pipKey(PIP_BACK, R.drawable.ic_back_10, "Back 10 s"),
                    if (model.paused) pipKey(PIP_PLAY, R.drawable.ic_play, "Play") else pipKey(PIP_PLAY, R.drawable.ic_pause, "Pause"),
                    pipKey(PIP_FORWARD, R.drawable.ic_forward_10, "Forward 10 s"),
                ),
            )
        val w = window.decorView.width
        val h = window.decorView.height
        if (!inPip.value && w > 0 && h > 0) {
            // Where the picture is: the small window grows out of it.
            val pw = minOf(w.toFloat(), h * shape).roundToInt()
            val ph = minOf(h.toFloat(), w / shape).roundToInt()
            b.setSourceRectHint(Rect((w - pw) / 2, (h - ph) / 2, (w + pw) / 2, (h + ph) / 2))
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) b.setAutoEnterEnabled(carriesOn()).setSeamlessResizeEnabled(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) b.setTitle(model.title).setSubtitle(model.line)
        return b.build()
    }

    /** Whether leaving opens the small window: only for a video that's playing. */
    private fun carriesOn() = model.pictured && !model.paused && model.error == null && !closing.value

    private fun updatePip() {
        if (hasPip && !isFinishing) runCatching { setPictureInPictureParams(pipParams()) }
    }

    private fun enterPip() {
        if (runCatching { enterPictureInPictureMode(pipParams()) }.getOrDefault(false)) return
        model.say("Picture in picture is off for Marquee in Android’s settings")
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && hasPip && carriesOn()) runCatching { enterPictureInPictureMode(pipParams()) }
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        inPip.value = isInPictureInPictureMode
        if (isInPictureInPictureMode) {
            // It comes back as it left, with only the picture.
            model.openSheet(null)
            model.hideControls()
        } else if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
            // The small window was closed: Android stops it first, and then says that it isn't small any more.
            model.stop()
        }
    }

    @RequiresApi(Build.VERSION_CODES.S)
    override fun onPictureInPictureUiStateChanged(pipState: PictureInPictureUiState) {
        super.onPictureInPictureUiStateChanged(pipState)
        // On its way to the small window: the controls don't shrink with the picture.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && pipState.isTransitioningToPip) {
            model.openSheet(null)
            model.hideControls()
        }
    }

    private fun pipKey(what: Int, icon: Int, label: String) = RemoteAction(
        Icon.createWithResource(this, icon), label, label,
        PendingIntent.getBroadcast(this, what, Intent(PIP_KEY).setPackage(packageName).putExtra(PIP_WHAT, what), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
    )

    private val pipKeys = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.getIntExtra(PIP_WHAT, 0)) {
                PIP_BACK -> model.seekBy(-10)
                PIP_PLAY -> model.togglePlay()
                PIP_FORWARD -> model.seekBy(10)
            }
        }
    }

    // ---- A mouse or an air pointer (Touch.kt says what its button does)

    private val mouse = MouseAsFinger()

    override fun dispatchTouchEvent(event: MotionEvent): Boolean = mouse.pass(event) { super.dispatchTouchEvent(it) }

    // ---- Keys (§8): a keyboard's, the same as on the desktop, a remote's or a controller's

    private val sticks = Sticks { dispatchKeyEvent(it) }

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        sticks.moved(event)
        return super.dispatchGenericMotionEvent(event)
    }

    private fun louder(by: Float) {
        val level = levels.volume ?: return
        levels.volume = (level + by).coerceIn(0f, 1f)
        model.say("Volume ${((levels.volume ?: 0f) * 100).roundToInt()}%")
    }

    @SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val e = event.asOk()
        val plain = !e.isCtrlPressed && !e.isAltPressed && !e.isMetaPressed
        if (plain && !inPip.value && !closing.value && (if (e.action == KeyEvent.ACTION_DOWN) key(e) else e.action == KeyEvent.ACTION_UP && released(e))) return true
        // Otherwise Android makes another key of a controller's.
        return super.dispatchKeyEvent(e) || KeyEvent.isGamepadButton(e.keyCode)
    }

    /** What a key does; false when it's for the controls, or for Android. */
    private fun key(e: KeyEvent): Boolean {
        // Arrows and Enter are the controls' once the focus is on one of them.
        val onControls = model.controlsFocused || model.sheet != null
        when (e.keyCode) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
                if (onControls) return pokes()
                val by = if (e.isShiftPressed) 60 else 10
                return noted { steer(e, if (e.keyCode == KeyEvent.KEYCODE_DPAD_LEFT) -by else by) }
            }
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> {
                if (onControls) return pokes()
                val up = e.keyCode == KeyEvent.KEYCODE_DPAD_UP
                when {
                    // The buttons are over it, and nothing's under it.
                    model.timelineFocused -> if (up) model.focusControls()
                    // A remote has volume keys of its own; its arrows are for getting to the controls. (One that comes
                    // through a TV's cable calls itself a keyboard.)
                    isTv || e.device?.keyboardType != InputDevice.KEYBOARD_TYPE_ALPHABETIC -> model.focusControls(offered = up)
                    else -> {
                        louder(if (up) 0.05f else -0.05f)
                        return true
                    }
                }
            }
            KeyEvent.KEYCODE_TAB -> {
                // From one control to the next, once they're there to go to.
                if (onControls || model.controlsVisible) return pokes()
                model.focusControls()
                return true
            }
            KeyEvent.KEYCODE_Z -> return noted { model.nudgeSubtitles(-1) }
            KeyEvent.KEYCODE_X -> return noted { model.nudgeSubtitles(1) }
            KeyEvent.KEYCODE_SPACE -> if (onControls) return pokes() else once(e) { model.togglePlay() }
            KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> if (onControls || !model.canConfirm) return pokes() else once(e) { model.confirm() }
            KeyEvent.KEYCODE_DPAD_CENTER -> when {
                // The rest of a long press, after what it did.
                ok == Ok.Done -> return true
                onControls -> return pokes()
                e.repeatCount == 0 -> ok = Ok.Down
                ok == Ok.Down -> {
                    ok = Ok.Done
                    model.letGo()
                    model.openSheet(model.menuTab)
                }
            }
            KeyEvent.KEYCODE_K -> once(e) { model.togglePlay() }
            KeyEvent.KEYCODE_M -> return noted { once(e) { model.toggleMute() } }
            KeyEvent.KEYCODE_A -> return noted { once(e) { model.cycleAudio() } }
            KeyEvent.KEYCODE_S -> return noted { once(e) { model.cycleSubtitles() } }
            KeyEvent.KEYCODE_F -> once(e) { model.toggleFit() }
            KeyEvent.KEYCODE_I -> once(e) { model.toggleStats() }
            KeyEvent.KEYCODE_N -> once(e) { model.playNext() }
            KeyEvent.KEYCODE_Q, KeyEvent.KEYCODE_DEL, KeyEvent.KEYCODE_MEDIA_STOP -> once(e) { model.stop() }
            // A remote's own keys, and a controller's buttons.
            KeyEvent.KEYCODE_BUTTON_START, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> once(e) { model.togglePlay() }
            KeyEvent.KEYCODE_BUTTON_L1, KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD -> return noted { steer(e, -10) }
            KeyEvent.KEYCODE_BUTTON_R1, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD -> return noted { steer(e, 10) }
            KeyEvent.KEYCODE_BUTTON_L2 -> return noted { steer(e, -60) }
            KeyEvent.KEYCODE_BUTTON_R2 -> return noted { steer(e, 60) }
            KeyEvent.KEYCODE_MEDIA_PREVIOUS, KeyEvent.KEYCODE_CHANNEL_DOWN -> once(e) { model.chapter(false) }
            KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.KEYCODE_CHANNEL_UP -> once(e) { model.forwardOne() }
            KeyEvent.KEYCODE_BUTTON_X, KeyEvent.KEYCODE_CAPTIONS -> once(e) { model.openSheet(if (model.sheet?.tab == SheetTab.Subtitles) null else SheetTab.Subtitles) }
            KeyEvent.KEYCODE_BUTTON_Y, KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK ->
                once(e) { model.openSheet(if (model.sheet == null || model.sheet?.tab == SheetTab.Subtitles) model.gearTab else null) }
            KeyEvent.KEYCODE_BUTTON_SELECT, KeyEvent.KEYCODE_TV_ZOOM_MODE -> once(e) { model.toggleFit() }
            KeyEvent.KEYCODE_INFO -> once(e) { model.toggleStats() }
            KeyEvent.KEYCODE_BUTTON_B, KeyEvent.KEYCODE_ESCAPE -> {
                once(e) { onBackPressedDispatcher.onBackPressed() }
                return true
            }
            else -> return false
        }
        model.poke()
        return true
    }

    private fun steer(e: KeyEvent, seconds: Int) = model.steer(seconds, held = e.repeatCount > 0)

    /** OK on the picture: it counts when it's let go, because held down it opens the sheet, as it opens a title's menu on the pages. */
    private enum class Ok { Up, Down, Done }

    private var ok = Ok.Up

    private fun released(e: KeyEvent): Boolean {
        if (e.keyCode != KeyEvent.KEYCODE_DPAD_CENTER || ok == Ok.Up) return false
        if (ok == Ok.Down && !e.isCanceled && !model.arrive() && !model.confirm()) model.togglePlay()
        ok = Ok.Up
        model.poke()
        return true
    }

    /** For what says in a note what it did (PlayerModel.linger). */
    private inline fun noted(block: () -> Unit): Boolean {
        block()
        model.linger()
        return true
    }

    private fun pokes(): Boolean {
        model.poke()
        return false
    }

    /** Held down, a key like this still counts once. */
    private inline fun once(e: KeyEvent, block: () -> Unit) {
        if (e.repeatCount == 0) block()
    }

    companion object {
        /** From this narrowest side on it's a tablet, or a phone that's unfolded. */
        private const val LARGE_DP = 600

        /** How long closing waits for the screen to start turning back before it closes anyway. */
        private const val TURN_WAIT_MS = 400L

        /** After turning back, a moment before the player fades away; Android lets the turn finish first. */
        private const val TURNED_MS = 120L

        /** The picture and the controls go black this fast before the phone turns back. */
        private const val LEAVE_MS = 140

        private const val PIP_SHAPE = 2.39f
        private const val PIP_KEY = "io.github.godyeh.marquee.PIP_KEY"
        private const val PIP_WHAT = "what"
        private const val PIP_BACK = 1
        private const val PIP_PLAY = 2
        private const val PIP_FORWARD = 3

        fun intent(context: Context, request: PlayRequest): Intent =
            request.into(Intent(context, PlayerActivity::class.java)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
}
