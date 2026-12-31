package io.github.godyeh.marquee.ui

import android.annotation.SuppressLint
import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Window
import androidx.activity.ComponentDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.window.DialogWindowProvider

/**
 * A press with a mouse, a trackpad or an air pointer does what a finger's does: dragged it scrolls a list, goes through
 * Home's picks and pulls a sheet down (Android's own lists only follow a finger). What only moves over things, the
 * wheel and the other buttons stay the mouse's.
 */
class MouseAsFinger {
    /** The last press was a mouse's. */
    var mouse = false
        private set
    private var turns = false

    /** What to go on with instead of [e]; to be recycled when it's another one. */
    fun of(e: MotionEvent): MotionEvent {
        if (e.actionMasked == MotionEvent.ACTION_DOWN) {
            mouse = e.getToolType(0) == MotionEvent.TOOL_TYPE_MOUSE
            turns = mouse && e.buttonState and (MotionEvent.BUTTON_SECONDARY or MotionEvent.BUTTON_TERTIARY) == 0
        }
        return if (turns) finger(e) else e
    }

    private fun finger(e: MotionEvent): MotionEvent {
        val dx = e.rawX - e.x
        val dy = e.rawY - e.y
        val props = Array(e.pointerCount) { i -> MotionEvent.PointerProperties().also { p -> e.getPointerProperties(i, p); p.toolType = MotionEvent.TOOL_TYPE_FINGER } }
        val at = Array(e.pointerCount) { i -> MotionEvent.PointerCoords().also { p -> e.getPointerCoords(i, p); p.x += dx; p.y += dy } }
        return MotionEvent.obtain(
            e.downTime, e.eventTime, e.action, e.pointerCount, props, at, e.metaState, 0, e.xPrecision, e.yPrecision, e.deviceId, e.edgeFlags,
            InputDevice.SOURCE_TOUCHSCREEN, e.flags,
        ).apply { offsetLocation(-dx, -dy) }
    }
}

/** Passes [event] on to [to], a mouse's press as a finger's. */
inline fun MouseAsFinger.pass(event: MotionEvent, to: (MotionEvent) -> Boolean): Boolean {
    val e = of(event)
    return to(e).also { if (e !== event) e.recycle() }
}

/** What a wheel turns past the end of a list goes no further: only what's held and let go of can pull the page down. */
@Composable
internal fun Modifier.wheelStops(): Modifier {
    val wheel = remember { WheelStops() }
    return nestedScroll(wheel).pointerInput(wheel) {
        awaitPointerEventScope {
            while (true) when (awaitPointerEvent(PointerEventPass.Initial).type) {
                PointerEventType.Scroll -> wheel.turning = true
                PointerEventType.Press -> wheel.turning = false
            }
        }
    }
}

private class WheelStops : NestedScrollConnection {
    var turning = false

    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset = if (turning) available else Offset.Zero
}

/** A sheet has a window of its own, whose presses and keys don't pass the activity: the same goes for them. */
@Composable
internal fun SheetControls() {
    val window = (LocalView.current.parent as? DialogWindowProvider)?.window ?: return
    DisposableEffect(window) {
        val was = window.callback
        window.callback = SheetWindow(was)
        onDispose { window.callback = was }
    }
}

private class SheetWindow(private val to: Window.Callback) : Window.Callback by to {
    private val mouse = MouseAsFinger()
    private val since = SystemClock.uptimeMillis()

    override fun dispatchTouchEvent(event: MotionEvent): Boolean = mouse.pass(event, to::dispatchTouchEvent)

    @SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // Held down until the sheet came, it's still held: that isn't a press on what's in it.
        if (event.downTime < since) return true
        if (to.dispatchKeyEvent(event.asOk())) return true
        if (event.keyCode != KeyEvent.KEYCODE_BUTTON_B || to !is ComponentDialog) return false
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) to.onBackPressedDispatcher.onBackPressed()
        return true
    }

    // Kotlin's "by" leaves out what has a body in the interface.
    override fun onProvideKeyboardShortcuts(data: MutableList<android.view.KeyboardShortcutGroup>?, menu: android.view.Menu?, deviceId: Int) =
        to.onProvideKeyboardShortcuts(data, menu, deviceId)

    override fun onPointerCaptureChanged(hasCapture: Boolean) = to.onPointerCaptureChanged(hasCapture)
}
