package io.github.godyeh.marquee.player

import android.content.Context
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Display
import androidx.annotation.RequiresApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import io.github.godyeh.marquee.core.MediaSource
import io.github.godyeh.marquee.ui.theme.isTv
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * A film has 24 pictures a second. A TV at 60 shows one of them longer than the next, and whatever moves judders. Most
 * TVs can change to the film's own rate, and go dark for a moment while they do: Android 12 has a setting for whether
 * they may ("Match content frame rate"). ExoPlayer only ever asks for a change that nobody sees, so where the TV's owner
 * says always, this asks for the other kind, and the video waits until the TV is there.
 */
internal class ScreenRate(private val context: Context, private val scope: CoroutineScope) {
    /** What the video's surface asks the TV for, in pictures a second; 0 leaves it to ExoPlayer. */
    var rate by mutableFloatStateOf(0f)
        private set

    /** The TV is changing, and shows nothing. */
    @Volatile var changing = false
        private set

    private var change: Job? = null

    /** Waits until the TV shows a picture again. */
    suspend fun settled() {
        change?.join()
    }

    /** The next video is [src], so [long] in ms. One with the same rate as the last has the TV as it needs it. */
    fun show(src: MediaSource?, long: Long) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val displays = context.getSystemService(DisplayManager::class.java)
        val always = context.isTv && displays.matchContentFrameRateUserPreference == DisplayManager.MATCH_CONTENT_FRAMERATE_ALWAYS
        val to = src?.takeIf { always && long > SHORT_MS }?.videoStream?.rate ?: 0f
        if (to == rate) return
        rate = to
        change?.cancel()
        changing = false
        val display = displays.getDisplay(Display.DEFAULT_DISPLAY)
        if (to == 0f || display == null || !goesDark(display, to)) return
        changing = true
        change = scope.launch {
            try {
                withTimeoutOrNull(CHANGE_MS) { displays.changes().first { !goesDark(display, to) } } ?: return@launch
                // It says so before its picture is back.
                delay(DARK_MS)
            } finally {
                if (rate == to) changing = false
            }
        }
    }

    @RequiresApi(Build.VERSION_CODES.S)
    private fun goesDark(display: Display, video: Float): Boolean {
        val now = display.mode
        val same = display.supportedModes.filter { it.physicalWidth == now.physicalWidth && it.physicalHeight == now.physicalHeight }
        return goesDark(now.alternativeRefreshRates.toList() + now.refreshRate, same.map { it.refreshRate }, video)
    }

    private fun DisplayManager.changes() = callbackFlow {
        val listener = object : DisplayManager.DisplayListener {
            override fun onDisplayAdded(id: Int) = Unit
            override fun onDisplayRemoved(id: Int) = Unit
            override fun onDisplayChanged(id: Int) {
                if (id == Display.DEFAULT_DISPLAY) trySend(Unit)
            }
        }
        registerDisplayListener(listener, Handler(Looper.getMainLooper()))
        awaitClose { unregisterDisplayListener(listener) }
    }

    private companion object {
        /** Not worth the dark: a trailer, a clip. */
        const val SHORT_MS = 5 * 60_000L

        /** A TV that hasn't begun to change by then isn't going to. */
        const val CHANGE_MS = 3_000L
        const val DARK_MS = 1_800L
    }
}

/** How unevenly a screen that shows [screen] pictures a second shows [video] of them: 0 when each stays as long as the next. */
internal fun uneven(screen: Float, video: Float): Float = abs(screen / (video * (screen / video).roundToInt().coerceAtLeast(1)) - 1)

/** Whether it takes a change that turns the screen dark to show [video] pictures a second evenly: [seen] are the rates it has without one, [all] those it has. */
internal fun goesDark(seen: List<Float>, all: List<Float>, video: Float): Boolean {
    val best = all.minOfOrNull { uneven(it, video) } ?: return false
    // (24 for a film's 23.976 will do where there's nothing better.)
    return best < 0.002f && seen.minOf { uneven(it, video) } - best > 0.0005f
}
