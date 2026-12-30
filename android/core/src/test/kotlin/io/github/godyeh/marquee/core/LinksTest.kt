package io.github.godyeh.marquee.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** The same rules as on desktop and web (tests/links.test.ts). */
class LinksTest {
    private fun names(vararg of: Pair<String?, String?>) = linksOf(of.map { ExternalUrl(it.first, it.second) }).map { it.name }

    @Test
    fun `TMDB and IMDb come first, by the names people know`() = assertEquals(
        listOf("TMDB", "IMDb", "Trakt", "TheTVDB"),
        names("Trakt" to "https://trakt.tv/movies/1", "IMDb" to "https://www.imdb.com/title/tt1", "TheMovieDb" to "https://www.themoviedb.org/movie/1", "TheTVDB" to "https://thetvdb.com/1"),
    )

    @Test
    fun `one of each, and the first of them`() = assertEquals(
        listOf(Link("TMDB", "https://www.themoviedb.org/tv/5")),
        linksOf(listOf(ExternalUrl("TMDB", "https://www.themoviedb.org/tv/5"), ExternalUrl("TMDB", "https://www.themoviedb.org/tv/5/episode_group/a"))),
    )

    @Test
    fun `only pages on the web`() {
        assertEquals(
            listOf("E"),
            names("A" to "javascript:alert(1)", "B" to "file:///etc/hosts", "C" to "not an address", "D" to "", null to "https://example.org/", "E" to "http://example.org/", "F" to null),
        )
        assertEquals(listOf("Fake"), names("Fake" to "https://notimdb.com/title/tt1"))
    }

    @Test
    fun `its page on the server's website`() {
        assertEquals("http://nas:8096/web/#/details?id=ab1&serverId=s9", serverPage("http://nas:8096", Item(id = "ab1", serverId = "s9")))
        assertEquals("https://home.example/jellyfin/web/#/details?id=ab1", serverPage("https://home.example/jellyfin/", Item(id = "ab1")))
    }
}
