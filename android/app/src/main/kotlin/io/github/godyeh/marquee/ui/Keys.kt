package io.github.godyeh.marquee.ui

import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ViewConfiguration
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.nativeKeyCode
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.isSecondaryPressed
import androidx.compose.ui.input.pointer.pointerInput
import kotlin.math.abs
import kotlin.math.sign

/**
 * What the buttons of a controller, a remote control and a keyboard do on the app's pages, besides moving the focus and
 * pressing what has it (docs/SHORTCUTS.md has them all, and Settings lists them while there's something to press them on).
 */
enum class PageKey { Press, Back, Menu, Play, Search, Settings, Reload, Before, After, PageUp, PageDown }

fun pageKey(code: Int, ctrl: Boolean = false): PageKey? = when (code) {
    KeyEvent.KEYCODE_BUTTON_A -> PageKey.Press
    KeyEvent.KEYCODE_BUTTON_B, KeyEvent.KEYCODE_ESCAPE -> PageKey.Back
    KeyEvent.KEYCODE_BUTTON_X, KeyEvent.KEYCODE_BUTTON_SELECT, KeyEvent.KEYCODE_MENU -> PageKey.Menu
    KeyEvent.KEYCODE_BUTTON_START, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> PageKey.Play
    KeyEvent.KEYCODE_BUTTON_Y, KeyEvent.KEYCODE_SEARCH -> PageKey.Search
    KeyEvent.KEYCODE_BUTTON_L1 -> PageKey.Before
    KeyEvent.KEYCODE_BUTTON_R1 -> PageKey.After
    KeyEvent.KEYCODE_BUTTON_L2, KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_CHANNEL_UP -> PageKey.PageUp
    KeyEvent.KEYCODE_BUTTON_R2, KeyEvent.KEYCODE_PAGE_DOWN, KeyEvent.KEYCODE_CHANNEL_DOWN -> PageKey.PageDown
    KeyEvent.KEYCODE_F5 -> PageKey.Reload
    KeyEvent.KEYCODE_F -> PageKey.Search.takeIf { ctrl }
    KeyEvent.KEYCODE_R -> PageKey.Reload.takeIf { ctrl }
    KeyEvent.KEYCODE_COMMA -> PageKey.Settings.takeIf { ctrl }
    else -> null
}

/** A controller's main button is the same as OK on a remote: everything that can be pressed knows that one. */
fun KeyEvent.asOk(): KeyEvent =
    if (keyCode != KeyEvent.KEYCODE_BUTTON_A) this
    else KeyEvent(downTime, eventTime, action, KeyEvent.KEYCODE_DPAD_CENTER, repeatCount, metaState, deviceId, scanCode, flags, source)

val KeyEvent.isArrow: Boolean get() = keyCode in KeyEvent.KEYCODE_DPAD_UP..KeyEvent.KEYCODE_DPAD_RIGHT

/** The pages, for the buttons that aren't about one thing on them. */
interface Pages {
    /** An arrow is about to be pressed. True when that brings the focus back into sight instead of moving it. */
    fun arrow(code: Int): Boolean

    /** The focus is about to go up to the header, and not because what had it goes. */
    fun up()

    fun pressed(key: PageKey)
}

/**
 * What a title can do besides being opened: [onMenu] for the Menu key, a controller's X and a right click, [onPlay] for
 * Play on a remote and a controller's Start.
 */
fun Modifier.titleKeys(onMenu: (() -> Unit)?, onPlay: (() -> Unit)? = null): Modifier =
    onKeyEvent {
        val does = when (pageKey(it.key.nativeKeyCode)) {
            PageKey.Menu -> onMenu
            PageKey.Play -> onPlay
            else -> null
        }
        if (does != null && it.type == KeyEventType.KeyDown && it.nativeKeyEvent.repeatCount == 0) does()
        does != null
    }.pointerInput(onMenu != null) {
        if (onMenu == null) return@pointerInput
        awaitPointerEventScope {
            while (true) {
                val e = awaitPointerEvent(PointerEventPass.Initial)
                if (e.type != PointerEventType.Press || !e.buttons.isSecondaryPressed) continue
                e.changes.forEach { it.consume() }
                onMenu()
            }
        }
    }

/**
 * Whether OK is held down, which opens a title's menu, or was only pressed. Compose goes by when it hears of the key: on a
 * TV that's busy just then, a short press was a long one. The key knows better: held down it comes again and again, and
 * let go it says when that was.
 */
internal class Held {
    private var down = false

    /** Compose takes the key for held, and doesn't press anything any more when it's let go. */
    private var asks = false

    /** Compose's long press. A finger's is one. */
    fun long(menu: () -> Unit) {
        if (down) asks = true else menu()
    }

    /** The key went down, for the [again]th time while it's held. */
    fun down(again: Int, menu: () -> Unit) {
        if (again == 0) {
            down = true
            asks = false
        } else if (asks) {
            left()
            menu()
        }
    }

    /** The key was let go, [after] so many milliseconds. */
    fun up(after: Long, long: Long, press: () -> Unit, menu: () -> Unit) {
        val asked = asks
        left()
        if (asked) if (after < long) press() else menu()
    }

    /** What had the focus has it no longer, so it won't hear the rest of the key. */
    fun left() {
        down = false
        asks = false
    }
}

/** The keys that press what has the focus. */
private val PRESSING = setOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_SPACE)

/** Over something that can be pressed and held, whose long press goes to [held]. */
internal fun Modifier.holds(held: Held, press: () -> Unit, menu: () -> Unit): Modifier =
    onFocusChanged { if (!it.hasFocus) held.left() }.onPreviewKeyEvent {
        val e = it.nativeKeyEvent
        when {
            e.keyCode !in PRESSING -> Unit
            e.action == KeyEvent.ACTION_DOWN -> held.down(e.repeatCount, menu)
            e.isCanceled -> held.left()
            e.action == KeyEvent.ACTION_UP -> held.up(e.eventTime - e.downTime, ViewConfiguration.getLongPressTimeout().toLong(), press, menu)
        }
        false
    }

/**
 * A controller's second stick, and its triggers where they aren't buttons. (Android makes arrow keys of the first stick
 * and of the cross by itself.) [onTrigger] gets the key a trigger stands for.
 */
@Stable
class Sticks(private val onTrigger: (KeyEvent) -> Unit) {
    /** How far the second stick is pushed: -1 up, 1 down. */
    var y by mutableFloatStateOf(0f)
        private set
    private val held = booleanArrayOf(false, false)

    fun moved(e: MotionEvent) {
        if (!e.isFromSource(InputDevice.SOURCE_JOYSTICK) || e.actionMasked != MotionEvent.ACTION_MOVE) return
        // Which axes it has differs from one controller to the next.
        val device = e.device ?: return
        val axis = SECOND.firstOrNull { device.getMotionRange(it, e.source) != null && !isTrigger(device, it) }
        y = axis?.let { past(e.getAxisValue(it)) } ?: 0f
        trigger(0, KeyEvent.KEYCODE_BUTTON_L2, maxOf(e.getAxisValue(MotionEvent.AXIS_LTRIGGER), e.getAxisValue(MotionEvent.AXIS_BRAKE)), e, device)
        trigger(1, KeyEvent.KEYCODE_BUTTON_R2, maxOf(e.getAxisValue(MotionEvent.AXIS_RTRIGGER), e.getAxisValue(MotionEvent.AXIS_GAS)), e, device)
    }

    /** Resting, a trigger is at the end of its way; a stick is in the middle. */
    private fun isTrigger(device: InputDevice, axis: Int) = device.getMotionRange(axis)?.let { it.min >= 0f } == true

    private fun trigger(i: Int, code: Int, at: Float, e: MotionEvent, device: InputDevice) {
        if (at > 0.5f == held[i]) return
        held[i] = at > 0.5f
        if (held[i] && !device.hasKeys(code)[0]) onTrigger(KeyEvent(e.eventTime, SystemClock.uptimeMillis(), KeyEvent.ACTION_DOWN, code, 0, 0, e.deviceId, 0, 0, InputDevice.SOURCE_GAMEPAD))
    }

    private companion object {
        val SECOND = intArrayOf(MotionEvent.AXIS_RZ, MotionEvent.AXIS_RY)

        /** A stick is never quite still, and gentle at first. */
        const val REST = 0.18f
        fun past(v: Float): Float = if (abs(v) < REST) 0f else ((abs(v) - REST) / (1 - REST)).let { it * it } * sign(v)
    }
}
