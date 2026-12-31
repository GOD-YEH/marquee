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

    /** What a key does that goes down, is held or not, and is let go. [slow]: Compose takes it for held, whatever it was. */
    private fun pressed(after: Long, again: Int, slow: Boolean): List<String> {
        val did = mutableListOf<String>()
        val held = Held()
        held.down(0) { did += "menu" }
        if (slow) held.long { did += "menu" }
        repeat(again) { held.down(it + 1) { did += "menu" } }
        held.up(after, 400, { did += "press" }, { did += "menu" })
        return did
    }

    @Test
    fun `a short press on a TV that's busy doesn't open the menu`() {
        assertEquals(listOf("press"), pressed(after = 60, again = 0, slow = true))
        // Compose does that by itself when it hears of it in time.
        assertEquals(emptyList<String>(), pressed(after = 60, again = 0, slow = false))
    }

    @Test
    fun `OK held down opens the menu once`() {
        assertEquals(listOf("menu"), pressed(after = 900, again = 5, slow = true))
        // From a remote whose keys don't come again, when it's let go.
        assertEquals(listOf("menu"), pressed(after = 900, again = 0, slow = true))
    }

    @Test
    fun `a finger's long press opens it at once, also after a key that went elsewhere`() {
        val did = mutableListOf<String>()
        val held = Held()
        held.long { did += "menu" }
        held.down(0) { did += "key" }
        held.left()
        held.long { did += "menu" }
        assertEquals(listOf("menu", "menu"), did)
    }
}
