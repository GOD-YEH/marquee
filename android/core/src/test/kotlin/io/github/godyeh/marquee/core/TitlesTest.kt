package io.github.godyeh.marquee.core

import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class TitlesTest {
    private lateinit var server: MockWebServer
    private var clock = 0L
    private val told = mutableListOf<Pair<String, UserData>>()
    private val titles = Titles({ ++clock }) { id, data -> told += id to data }
    private val jf by lazy {
        Jellyfin(Session(server.url("/").toString().trimEnd('/'), "tok", "u1", "chai"), JellyfinHttp(OkHttpClient(), ClientInfo("Pixel", "d", "1")), titles)
    }

    /** What the server says for each path; anything else is an empty list. */
    private val answers = HashMap<String, MockResponse>()

    @Before fun start() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) =
                answers.entries.firstOrNull { request.path!!.startsWith(it.key) }?.value ?: MockResponse().setBody("""{"Items":[],"TotalRecordCount":0}""")
        }
        server.start()
    }

    @After fun stop() { server.shutdown() }

    private fun episode(n: Int, played: Boolean = false) =
        Item(id = "e$n", type = "Episode", seriesId = "s", seasonId = "s1", userData = UserData(played = played, playbackPositionTicks = 5))

    @Test fun olderAnswersNeverReplaceNewerOnes() {
        val early = titles.now()
        val late = titles.now()
        titles.learn(listOf(Item(id = "a", userData = UserData(played = true))), late)
        titles.learn(listOf(Item(id = "a", userData = UserData(played = false))), early)
        assertTrue(titles.data("a")!!.played == true)
        assertEquals(1, told.size)
    }

    @Test fun asFreshAsTheServerSaidIt() {
        assertNull(titles.fresh("a"))
        // A list doesn't have all of it, and what was kept from last time isn't what the server says now.
        titles.learn(listOf(Item(id = "a")), titles.now())
        assertNull(titles.fresh("a"))
        titles.learn(listOf(Item(id = "a")), Titles.LAST_TIME, everything = true)
        assertNull(titles.fresh("a"))
        titles.learn(listOf(Item(id = "a", chapters = listOf(Chapter(0, "Opening")), userData = UserData(playbackPositionTicks = 1))), titles.now(), everything = true)
        titles.learn(listOf(Item(id = "a", userData = UserData(playbackPositionTicks = 7))), titles.now())
        val fresh = titles.fresh("a")!!
        assertEquals("Opening", fresh.chapters.single().name)
        assertEquals(7, fresh.resumeTicks)
        // It has been played since.
        val played = titles.now()
        assertNull(titles.fresh("a", played))
        titles.learn(listOf(Item(id = "a")), titles.now(), everything = true)
        assertEquals("a", titles.fresh("a", played)?.id)
    }

    @Test fun aListDoesNotForgetWhatTheTitlePageKnew() {
        titles.learn(listOf(Item(id = "a", name = "A", people = listOf(Person(name = "Ava")), overview = "Long")), titles.now(), everything = true)
        titles.learn(listOf(Item(id = "a", name = "A2")), titles.now())
        val known = titles.known("a")!!
        assertTrue(known.whole)
        assertEquals("A2", known.item.name)
        assertEquals("Ava", known.item.people.single().name)
        assertEquals("Long", known.item.overview)
        assertNull(titles.known("b"))
    }

    @Test fun markingAShowMarksItsEpisodesAtOnce() = runBlocking {
        val show = Item(id = "s", type = "Series", userData = UserData(unplayedItemCount = 2))
        titles.learn(listOf(show, episode(1), episode(2)), titles.now())
        titles.setPlayed(jf, show, true)
        assertTrue(titles.data("e1")!!.played == true)
        assertEquals(0L, titles.data("e2")!!.playbackPositionTicks)
        assertEquals(0, titles.data("s")!!.unplayedItemCount)
        assertEquals("POST /UserPlayedItems/s?userId=u1 HTTP/1.1", server.takeRequest().requestLine)
        assertTrue(titles.current(episode(1)).played)
    }

    @Test fun goesBackWhenTheServerSaysNo() {
        titles.learn(listOf(episode(1)), titles.now())
        answers["/UserPlayedItems/e1"] = MockResponse().setResponseCode(500)
        try {
            runBlocking { titles.setPlayed(jf, episode(1), true) }
            fail()
        } catch (e: ApiException) {
            assertEquals(500, e.status)
        }
        // Shown at once, then taken back, with its place in the video.
        assertEquals(listOf(false, true, false), told.map { it.second.played })
        assertEquals(5L, titles.data("e1")!!.playbackPositionTicks)
    }

    @Test fun savedForLaterAndOffAgain() = runBlocking {
        titles.learn(listOf(episode(1)), titles.now())
        titles.setSaved(jf, episode(1), true, at = 1_798_790_410_400)
        server.takeRequest().let {
            assertEquals("POST /UserItems/e1/UserData?userId=u1 HTTP/1.1", it.requestLine)
            assertEquals("{\"Rating\":7.179879041}", it.body.readUtf8())
        }
        assertTrue(titles.current(episode(1)).isSaved)
        assertEquals("its place stays", 5L, titles.data("e1")!!.playbackPositionTicks)
        titles.setSaved(jf, episode(1), false)
        assertEquals("DELETE /UserItems/e1/Rating?userId=u1 HTTP/1.1", server.takeRequest().requestLine)
        assertEquals(listOf(false, true, false), told.map { it.second.isSaved })
    }

    @Test fun anAnswerFromBeforeAChangeIsIgnored() = runBlocking {
        titles.learn(listOf(episode(1)), titles.now())
        val before = titles.now()
        titles.setFavorite(jf, episode(1), true)
        titles.learn(listOf(episode(1)), before)
        assertTrue(titles.data("e1")!!.isFavorite == true)
        titles.learn(listOf(episode(1)), titles.now())
        assertFalse(titles.data("e1")!!.isFavorite == true)
    }

    @Test fun leavingOutNoIsTheSameAsSayingIt() {
        titles.learn(listOf(Item(id = "a", userData = UserData(played = false, isFavorite = false))), titles.now())
        titles.learn(listOf(Item(id = "a", userData = UserData())), titles.now())
        assertEquals(1, told.size)
    }

    @Test fun librariesAndGenresAreNotTitles() = runBlocking {
        answers["/UserViews"] = MockResponse().setBody("""{"Items":[{"Id":"v1","Name":"Movies","UserData":{"Played":false}}]}""")
        answers["/Persons"] = MockResponse().setBody("""{"Items":[{"Id":"p1","Name":"Ava"}]}""")
        assertEquals(1, jf.views().items.size)
        assertNull(titles.known("v1"))
        jf.searchPeople("ava")
        assertEquals("Person", titles.known("p1")!!.item.type)
    }

    @Test fun afterPlayingTheSeasonAndShowAreAskedToo() = runBlocking {
        titles.learn(listOf(episode(1)), titles.now())
        titles.refresh(jf, listOf("e1"))
        val ids = server.takeRequest().requestUrl!!.queryParameter("ids")
        assertEquals("e1,s1,s", ids)
    }
}
