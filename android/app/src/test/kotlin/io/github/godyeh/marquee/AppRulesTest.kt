package io.github.godyeh.marquee

import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.SUPPORTED_LIBRARIES
import io.github.godyeh.marquee.ui.screens.RECENT
import io.github.godyeh.marquee.ui.screens.SORTS
import io.github.godyeh.marquee.ui.screens.typesFor
import io.github.godyeh.marquee.ui.theme.MqMotion
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AppRulesTest {
    @Test
    fun librarySortsMatchTheDesktopApp() {
        assertEquals(
            listOf("Title", "Recently Added", "Release Date", "Rating", "Random"),
            SORTS.map { it.label },
        )
    }

    @Test
    fun whatsNewGoesByTheNewestEpisodeForShows() {
        assertEquals("Recently Added", SORTS[RECENT].label)
        assertEquals("DateLastContentAdded,SortName", SORTS[RECENT].by("tvshows"))
        assertEquals("DateCreated,SortName", SORTS[RECENT].by("movies"))
        assertEquals("DateCreated,SortName", SORTS[RECENT].by(null))
    }

    @Test
    fun movieAndShowLibrariesListTopLevelItemsOnly() {
        assertEquals("Movie", typesFor("movies")["includeItemTypes"])
        assertEquals("Series", typesFor("tvshows")["includeItemTypes"])
        assertEquals(false, typesFor("homevideos")["recursive"])
    }

    @Test
    fun musicAndBooksAreNotShownAsLibraries() {
        assertTrue("movies" in SUPPORTED_LIBRARIES)
        assertFalse("music" in SUPPORTED_LIBRARIES)
        assertFalse("books" in SUPPORTED_LIBRARIES)
    }

    @Test
    fun detailRouteCarriesTheSeason() {
        assertEquals("detail/abc?season=s1", Routes.detail("abc", "s1"))
        assertEquals("detail/abc?season=", Routes.detail("abc"))
    }

    @Test
    fun controlsHideAfterTheStandardDelay() {
        assertEquals(2800L, MqMotion.controlsHideMs)
    }
}
