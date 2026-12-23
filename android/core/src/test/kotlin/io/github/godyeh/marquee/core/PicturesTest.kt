package io.github.godyeh.marquee.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same as on the web (tests/pictures.test.ts): a small picture stands in for the same one on its way larger. */
class PicturesTest {
    private fun at(id: String, wide: Int, tag: String = "a1") = "http://server/Items/$id/Images/Primary?tag=$tag&quality=90&maxWidth=$wide"

    @Test fun aPictureIsKnownByWhereItIsAndItsVersionWhateverItsSize() {
        assertEquals(pictureOf(at("1", 200)), pictureOf(at("1", 900)))
        assertNotEquals(pictureOf(at("1", 200)), pictureOf(at("2", 200)))
        assertNotEquals(pictureOf(at("1", 200)), pictureOf(at("1", 200, "b2")))
        assertEquals("file:///data/art/1", pictureOf("file:///data/art/1"))
    }

    @Test fun aSmallOneStandsInForTheLargeOneAndNeverForItself() {
        val pictures = Pictures()
        assertNull(pictures.standIn(at("3", 900)))
        pictures.arrived(at("3", 200), 200)
        assertEquals(at("3", 200), pictures.standIn(at("3", 900)))
        assertNull(pictures.standIn(at("3", 200)))
    }

    @Test fun theLargestOneThatHasComeIsTheOneThatIsKept() {
        val pictures = Pictures()
        pictures.arrived(at("4", 900), 900)
        pictures.arrived(at("4", 200), 200)
        assertEquals(at("4", 900), pictures.standIn(at("4", 400)))
        assertEquals(at("4", 900), pictures.standIn(at("4", 200)))
    }

    @Test fun aNewVersionOfAPictureHasNothingStandingInForIt() {
        val pictures = Pictures()
        pictures.arrived(at("5", 200, "old"), 200)
        assertNull(pictures.standIn(at("5", 900, "new")))
    }

    @Test fun theOnesSeenLongestAgoGoFirst() {
        val pictures = Pictures(most = 2)
        for (id in listOf("a", "b", "a", "c")) pictures.arrived(at(id, 200), 200)
        assertNull(pictures.standIn(at("b", 900)))
        assertEquals(at("a", 200), pictures.standIn(at("a", 900)))
    }
}
