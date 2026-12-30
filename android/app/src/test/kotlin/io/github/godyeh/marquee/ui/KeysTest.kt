package io.github.godyeh.marquee.ui

import android.view.KeyEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class KeysTest {
    @Test
    fun aControllersButtons() {
        assertEquals(PageKey.Press, pageKey(KeyEvent.KEYCODE_BUTTON_A))
        assertEquals(PageKey.Back, pageKey(KeyEvent.KEYCODE_BUTTON_B))
        assertEquals(PageKey.Menu, pageKey(KeyEvent.KEYCODE_BUTTON_X))
        assertEquals(PageKey.Search, pageKey(KeyEvent.KEYCODE_BUTTON_Y))
        assertEquals(PageKey.Play, pageKey(KeyEvent.KEYCODE_BUTTON_START))
        assertEquals(listOf(PageKey.Before, PageKey.After), listOf(KeyEvent.KEYCODE_BUTTON_L1, KeyEvent.KEYCODE_BUTTON_R1).map { pageKey(it) })
        assertEquals(listOf(PageKey.PageUp, PageKey.PageDown), listOf(KeyEvent.KEYCODE_BUTTON_L2, KeyEvent.KEYCODE_BUTTON_R2).map { pageKey(it) })
    }

    @Test
    fun aRemotesButtons() {
        assertEquals(PageKey.Menu, pageKey(KeyEvent.KEYCODE_MENU))
        assertEquals(PageKey.Play, pageKey(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
        assertEquals(listOf(PageKey.PageUp, PageKey.PageDown), listOf(KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_CHANNEL_DOWN).map { pageKey(it) })
    }

    /** Compose moves the focus and presses what has it, and Android goes back. */
    @Test
    fun arrowsOkAndBackAreLeftAlone() {
        for (code in listOf(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_BACK)) assertNull(pageKey(code))
    }

    @Test
    fun lettersTypeUnlessCtrlIsHeld() {
        for (code in listOf(KeyEvent.KEYCODE_F, KeyEvent.KEYCODE_R, KeyEvent.KEYCODE_COMMA)) assertNull(pageKey(code))
        assertEquals(PageKey.Search, pageKey(KeyEvent.KEYCODE_F, ctrl = true))
        assertEquals(PageKey.Reload, pageKey(KeyEvent.KEYCODE_R, ctrl = true))
        assertEquals(PageKey.Settings, pageKey(KeyEvent.KEYCODE_COMMA, ctrl = true))
    }
}
