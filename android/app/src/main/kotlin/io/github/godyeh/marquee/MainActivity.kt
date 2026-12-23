package io.github.godyeh.marquee

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.view.ViewTreeObserver
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import io.github.godyeh.marquee.ui.AppRoot
import io.github.godyeh.marquee.ui.AppViewModel
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.theme.MarqueeTheme

class MainActivity : ComponentActivity() {
    private val app: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        // Dark only (§2.1): light status-bar icons on the dark background.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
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

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    /** The downloads notification opens the Downloads screen. */
    private fun handle(intent: Intent) {
        if (intent.getStringExtra(OPEN) == OPEN_DOWNLOADS) app.openDownloads = true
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
