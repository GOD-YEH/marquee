package io.github.godyeh.marquee.ui.theme

import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LayoutTest {
    @Test
    fun aPhoneHasTheTabBarAndATabletTheHeader() {
        assertTrue(layoutFor(411.dp, 914.dp).compact)
        assertTrue(layoutFor(320.dp, 427.dp).compact)
        assertTrue(layoutFor(640.dp, 480.dp).compact)
        assertFalse(layoutFor(841.dp, 701.dp).compact)
        assertFalse(layoutFor(1280.dp, 800.dp).compact)
    }

    /** A bar at the top and one at the bottom would leave half of a screen like that. */
    @Test
    fun aLowScreenHasOneBarOnly() {
        assertFalse(layoutFor(640.dp, 360.dp).compact)
        assertFalse(layoutFor(568.dp, 320.dp).compact)
        // Too narrow for the header's three groups.
        assertTrue(layoutFor(480.dp, 320.dp).compact)
    }

    @Test
    fun thePageKeepsClearOfWhatsAtItsSides() {
        val phone = layoutFor(800.dp, 360.dp)
        assertEquals(phone.pad, layoutFor(800.dp, 360.dp, side = 8.dp).pad)
        assertEquals(60.dp, layoutFor(800.dp, 360.dp, side = 48.dp).pad)
        assertEquals(36.dp, layoutFor(411.dp, 914.dp, side = 24.dp).pad)
    }

    /** It may cut off the edges of its picture: 5 % at each. */
    @Test
    fun aTvKeepsWordsFromItsEdges() {
        assertTrue(layoutFor(960.dp, 540.dp).pad < 48.dp)
        assertEquals(0.dp, layoutFor(1280.dp, 800.dp).over)
        // Whatever its density says: a TV has no tab bar, and its margins stay.
        for (w in listOf(960, 1130, 1280, 1920)) with(layoutFor(w.dp, (w * 9 / 16).dp, tv = true)) {
            assertFalse(compact)
            assertEquals(w * 0.05f, pad.value, 0.01f)
            assertEquals((w * 9 / 16) * 0.05f, over.value, 0.01f)
        }
    }

    @Test
    fun theLastTwoWordsStayTogether() {
        assertEquals("One that refuses to go\u00A0out.", "One that refuses to go out.".kept())
        assertEquals("Out.", "Out.".kept())
        assertEquals("", "".kept())
        // Too long a word to take along.
        assertEquals("A story of incomprehensibilities", "A story of incomprehensibilities".kept())
    }
}
