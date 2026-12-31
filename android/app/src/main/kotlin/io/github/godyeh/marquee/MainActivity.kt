package io.github.godyeh.marquee

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewTreeObserver
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import io.github.godyeh.marquee.ui.AppRoot
import io.github.godyeh.marquee.ui.AppViewModel
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.MouseAsFinger
import io.github.godyeh.marquee.ui.PageKey
import io.github.godyeh.marquee.ui.asOk
import io.github.godyeh.marquee.ui.isArrow
import io.github.godyeh.marquee.ui.pageKey
import io.github.godyeh.marquee.ui.pass
import io.github.godyeh.marquee.ui.theme.MarqueeTheme
import io.github.godyeh.marquee.ui.theme.isTv
import io.github.godyeh.marquee.ui.theme.forTv
import io.github.godyeh.marquee.ui.theme.tvChanged

class MainActivity : ComponentActivity() {
    private val app: AppViewModel by viewModels()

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
        setContent {
            MarqueeTheme {
                CompositionLocalProvider(LocalApp provides app) { AppRoot() }
            }
        }
        // The splash screen stays for the moment it takes to read the saved sign-in, so the first thing
        // drawn is already the right screen.
        val root = findViewById<View>(android.R.id.content)
        root.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                if (app.booting) return false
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

    /** The downloads notification opens the Downloads screen. */
    private fun handle(intent: Intent) {
        if (intent.getStringExtra(OPEN) == OPEN_DOWNLOADS) app.openDownloads = true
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
        super.onStop()
    }

    companion object {
        const val OPEN = "open"
        const val OPEN_DOWNLOADS = "downloads"
    }
}
