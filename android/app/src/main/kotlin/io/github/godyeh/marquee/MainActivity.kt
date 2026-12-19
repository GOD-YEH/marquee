package io.github.godyeh.marquee

import android.os.Bundle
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
        setContent {
            MarqueeTheme {
                CompositionLocalProvider(LocalApp provides app) { AppRoot() }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        graph.updater.checkIfDue()
    }
}
