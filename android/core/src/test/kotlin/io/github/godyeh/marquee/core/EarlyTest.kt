package io.github.godyeh.marquee.core

import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same cases as the desktop's tests/early.test.ts. */
@OptIn(ExperimentalCoroutinesApi::class)
class EarlyTest {
    /** Counts how often it's asked. */
    private class Server(private vararg val answers: Any) {
        var asked = 0
        val ask: suspend () -> String = {
            when (val a = answers.getOrNull(asked++)) {
                is Exception -> throw a
                null -> "answer $asked"
                else -> a.toString()
            }
        }
    }

    // As the app's own scope: one that fails takes nothing else with it.
    private fun TestScope.early(clock: () -> Long = { 0 }) = Early(CoroutineScope(backgroundScope.coroutineContext + SupervisorJob()), clock)

    @Test fun usedOnce() = runTest {
        val s = Server()
        val early = early()
        early.get("a", s.ask)
        assertEquals("answer 1", early.take("a", s.ask))
        assertEquals("answer 2", early.take("a", s.ask))
        assertEquals(2, s.asked)
    }

    @Test fun onItsWay() = runTest {
        val s = Server()
        val early = early()
        early.get("a", s.ask)
        early.get("a", s.ask)
        assertTrue(early.has("a"))
        assertFalse(early.has("b"))
        assertEquals("answer 1", early.take("a", s.ask))
        assertEquals(1, s.asked)
    }

    @Test fun askedAgainWhenItFailed() = runTest {
        val early = early()
        val soon = Server(IOException("no server"))
        early.get("a", soon.ask)
        assertEquals("answer 2", early.take("a", soon.ask))
        val later = Server(IOException("no server"))
        early.get("b", later.ask)
        runCurrent()
        assertFalse(early.has("b"))
        assertEquals("answer 2", early.take("b", later.ask))
        // One that fails again says so.
        val never = Server(IOException("no server"), IOException("still none"))
        early.get("c", never.ask)
        assertEquals("still none", runCatching { early.take("c", never.ask) }.exceptionOrNull()?.message)
        assertEquals("not now", runCatching { early.take<String>("d") { throw IOException("not now") } }.exceptionOrNull()?.message)
    }

    @Test fun oldOnesArentUsed() = runTest {
        var now = 0L
        val s = Server()
        val early = early { now }
        early.get("a", s.ask)
        runCurrent()
        now = 119_000
        assertTrue(early.has("a"))
        now = 121_000
        assertFalse(early.has("a"))
        assertEquals("answer 2", early.take("a", s.ask))
    }

    @Test fun theLastDozen() = runTest {
        val s = Server()
        val early = early()
        repeat(20) { early.get("$it", s.ask) }
        assertFalse(early.has("7"))
        assertTrue(early.has("8"))
        assertTrue(early.has("19"))
    }

    @Test fun knownAlready() = runTest {
        val s = Server()
        val early = early()
        early.give("a", "known")
        assertEquals("known", early.take("a", s.ask))
        assertEquals(0, s.asked)
        assertEquals("answer 1", early.take("a", s.ask))
    }

    @Test fun notWantedAnyMore() = runTest {
        val gate = CompletableDeferred<String>()
        var asked = 0
        val ask: suspend () -> String = { asked++; gate.await() }
        val early = early()
        early.get("a", ask)
        val player = launch { early.take("a", ask) }
        runCurrent()
        player.cancel()
        runCurrent()
        assertTrue(player.isCancelled)
        assertEquals(1, asked)
    }
}
