package io.github.godyeh.marquee.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/**
 * Answers from the server that were asked for before they're needed: as soon as a finger is on Play, or before the next
 * episode begins. The same rules as the desktop's (electron/early.ts). To be used from one thread, which [scope] runs on.
 * [clock]: milliseconds. [goodFor]: how long an answer is as good as a new one.
 */
class Early(private val scope: CoroutineScope, private val clock: () -> Long, private val goodFor: Long = 120_000) {
    private class Kept(val at: Long, val answer: Deferred<Any?>)

    private val kept = LinkedHashMap<String, Kept>()

    /** Asks for something that will be needed, unless it's here or on its way. */
    fun <T> get(key: String, ask: suspend () -> T): Deferred<T> {
        good<T>(key)?.let { return it }
        val answer = scope.async { ask() }
        keep(key, answer)
        // One that failed isn't kept: it's asked for again when it's needed.
        answer.invokeOnCompletion { e -> if (e != null && kept[key]?.answer === answer) kept.remove(key) }
        return answer
    }

    /** Has this for an answer: it's known already. */
    fun <T> give(key: String, answer: T) = keep(key, scope.async { answer })

    /** Takes the answer, once. It's asked for now if it isn't here, or couldn't be had. */
    suspend fun <T> take(key: String, ask: suspend () -> T): T {
        val here = good<T>(key)
        kept.remove(key)
        return try {
            here?.await() ?: ask()
        } catch (e: Exception) {
            // Whoever wanted it doesn't any more: that's no reason to ask again.
            if (e is CancellationException) currentCoroutineContext().ensureActive()
            if (here == null) throw e else ask()
        }
    }

    /** It has changed since: it's asked for again when it's needed. */
    fun forget(key: String) {
        kept.remove(key)
    }

    /** Whether it's here or on its way. */
    fun has(key: String): Boolean = good<Any?>(key) != null

    private fun keep(key: String, answer: Deferred<Any?>) {
        kept.remove(key)
        kept[key] = Kept(clock(), answer)
        while (kept.size > MOST) kept.remove(kept.keys.first())
    }

    @Suppress("UNCHECKED_CAST")
    private fun <T> good(key: String): Deferred<T>? = kept[key]?.takeIf { clock() - it.at < goodFor }?.answer as Deferred<T>?

    private companion object {
        /** So many at most: a finger can pass over a whole row of them. */
        const val MOST = 12
    }
}
