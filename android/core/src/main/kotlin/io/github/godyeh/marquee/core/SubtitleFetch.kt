package io.github.godyeh.marquee.core

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

/** The server may have to read a whole film for one. */
private const val SERVER_MS = 5 * 60_000L

/** A proxy in front of it may give up waiting before that. The server reads on, so it's asked again, so many times. */
private val GAVE_UP = setOf(504, 524)
private const val TRIES = 6

/** What a proxy says whose server is away. That's waited for, as it is when nothing answers at all. */
private val AWAY = setOf(502, 503)
private val AGAIN_MS = longArrayOf(500, 1_000, 2_000, 4_000, 5_000)

/** Loads a subtitle file, however long the server takes for it, and past every break in the connection. Null when it can't be had. */
suspend fun fetchSubtitles(ok: OkHttpClient, request: Request): ByteArray? {
    val patient = ok.newBuilder().readTimeout(SERVER_MS, TimeUnit.MILLISECONDS).build()
    var gaveUp = 0
    var away = 0
    while (true) {
        val status = try {
            patient.newCall(request).await().use { r ->
                if (r.isSuccessful) return withContext(Dispatchers.IO) { r.body?.bytes() ?: ByteArray(0) }
                r.code
            }
        } catch (_: IOException) {
            0
        }
        when (status) {
            in GAVE_UP -> if (++gaveUp >= TRIES) return null
            0, in AWAY -> delay(AGAIN_MS[minOf(away++, AGAIN_MS.lastIndex)])
            else -> return null
        }
    }
}
