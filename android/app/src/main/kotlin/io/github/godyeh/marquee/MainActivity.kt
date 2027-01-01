package io.github.godyeh.marquee

import android.annotation.SuppressLint
import android.app.ActivityOptions
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewTreeObserver
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.player.PlayerActivity
import io.github.godyeh.marquee.player.previewOf
import io.github.godyeh.marquee.ui.AppRoot
import io.github.godyeh.marquee.ui.AppViewModel
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.MouseAsFinger
import io.github.godyeh.marquee.ui.PageKey
import io.github.godyeh.marquee.ui.asOk
import io.github.godyeh.marquee.ui.evenly
import io.github.godyeh.marquee.ui.isArrow
import io.github.godyeh.marquee.ui.pageKey
import io.github.godyeh.marquee.ui.pass
import io.github.godyeh.marquee.ui.theme.MarqueeTheme
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.isTv
import io.github.godyeh.marquee.ui.theme.forTv
import io.github.godyeh.marquee.ui.theme.tvChanged
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val app: AppViewModel by viewModels()

    /** When the splash screen began to give way. */
    private var drawn: Long? = null

    override fun attachBaseContext(newBase: Context) = super.attachBaseContext(newBase.forTv())

    override fun onCreate(savedInstanceState: Bundle?) {
        // Dark only (§2.1): light status-bar icons on the dark background.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        // A TV has none, and a phone that's taken for one shouldn't either.
        if (isTv) WindowCompat.getInsetsController(window, window.decorView).hide(WindowInsetsCompat.Type.systemBars())
        if (savedInstanceState == null) handle(intent)
        // Chosen on the TV's own home screen: it plays as soon as it's known who's signed in.
        lifecycleScope.launch {
            snapshotFlow { app.toPlay.takeIf { !app.booting } }.filterNotNull().collectLatest {
                // Until the player is over it: Home would flash up in between.
                if (play(it)) delay(COVERED_MS)
                app.toPlay = null
            }
        }
        setContent(evenly()) {
            MarqueeTheme {
                CompositionLocalProvider(LocalApp provides app) { AppRoot() }
                if (app.toPlay != null) Box(Modifier.fillMaxSize().background(MqColor.bg))
            }
        }
        // The splash screen stays for the moment it takes to read the saved sign-in, so the first thing
        // drawn is already the right screen.
        val root = findViewById<View>(android.R.id.content)
        root.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                if (app.booting) return false
                drawn = SystemClock.uptimeMillis()
                root.viewTreeObserver.removeOnPreDrawListener(this)
                return true
            }
        })
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (tvChanged()) recreate()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    /** The downloads notification opens the Downloads screen, and what's in the TV's own Continue Watching plays (tv/TvHome.kt). */
    private fun handle(intent: Intent) {
        if (intent.getStringExtra(OPEN) == OPEN_DOWNLOADS) app.openDownloads = true
        // Opened again from the list of recent apps, it's what the app was opened with back then.
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        // Any app can ask for it, so it's no more than the name of something in the library.
        intent.getStringExtra(PLAY)?.takeIf(ID::matches)?.let { app.toPlay = it }
    }

    /** False when nobody is signed in. */
    private suspend fun play(id: String): Boolean {
        val jf = app.jf ?: return false
        val request = PlayRequest(id)
        graph.ready.prepare(jf, request)
        val preview = graph.tvHome.known(id)?.let { previewOf(graph.downloads, it) }
        // Android fades the splash screen out. A player that opens in the middle of that makes it flicker, and the video is on its way already.
        if ((SystemClock.uptimeMillis() - (drawn ?: SystemClock.uptimeMillis())) < SPLASH_MS) delay(SPLASH_MS)
        startActivity(PlayerActivity.intent(this, request.copy(preview = preview)), ActivityOptions.makeCustomAnimation(this, R.anim.player_open, R.anim.stay).toBundle())
        return true
    }

    /** A controller's, a remote's or a keyboard's (ui/Keys.kt). What has the focus gets it first. */
    @SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val down = event.action == KeyEvent.ACTION_DOWN
        if (down && event.isArrow && app.pages?.arrow(event.keyCode) == true) return true
        if (super.dispatchKeyEvent(event.asOk())) return true
        val key = pageKey(event.keyCode, event.isCtrlPressed) ?: return false
        val again = event.repeatCount > 0
        if (down && !again && key == PageKey.Back) onBackPressedDispatcher.onBackPressed()
        else if (down && (!again || key == PageKey.PageUp || key == PageKey.PageDown)) app.pages?.pressed(key)
        // Otherwise Android would make another key of it.
        return key != PageKey.Play || event.keyCode == KeyEvent.KEYCODE_BUTTON_START
    }

    private val mouse = MouseAsFinger()

    override fun dispatchTouchEvent(event: MotionEvent): Boolean = mouse.pass(event) { super.dispatchTouchEvent(it) }

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        app.sticks.moved(event)
        return super.dispatchGenericMotionEvent(event)
    }

    override fun onStart() {
        super.onStart()
        graph.updater.checkIfDue()
        app.shown(true)
    }

    override fun onStop() {
        app.shown(false)
        app.toPlay = null
        super.onStop()
    }

    companion object {
        private const val OPEN = "open"
        private const val OPEN_DOWNLOADS = "downloads"
        private const val PLAY = "play"
        private const val COVERED_MS = 2_000L
        private const val SPLASH_MS = 200L
        private val ID = Regex("[A-Za-z0-9-]{1,64}")

        /** Plays [id] over Home, wherever Marquee is by then. */
        fun toPlay(context: Context, id: String): Intent = opens(context, Intent.CATEGORY_LEANBACK_LAUNCHER).putExtra(PLAY, id)

        /** The Downloads screen, wherever Marquee is by then. */
        fun toDownloads(context: Context): Intent =
            opens(context, if (context.isTv) Intent.CATEGORY_LEANBACK_LAUNCHER else Intent.CATEGORY_LAUNCHER).putExtra(OPEN, OPEN_DOWNLOADS)

        /**
         * What the launcher opens the app with: otherwise Android would open it once more, over this, when it's chosen
         * there later. An open player closes, and keeps its place.
         */
        private fun opens(context: Context, launcher: String) = Intent(Intent.ACTION_MAIN).addCategory(launcher).setClass(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
}
