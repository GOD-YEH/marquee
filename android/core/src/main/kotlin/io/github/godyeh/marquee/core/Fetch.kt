package io.github.godyeh.marquee.core

import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import kotlin.math.exp

/** How fetching a file ended. */
sealed interface Fetched {
    data class Done(val size: Long) : Fetched

    /** The connection was lost, or the server is busy ([status]). [moved]: some of the file came down before that. */
    data class Dropped(val moved: Boolean, val status: Int = 0) : Fetched

    /** It can't be fetched, and trying again by itself wouldn't help. */
    data class Failed(val why: String, val status: Int = 0) : Fetched

    data object Cancelled : Fetched
}

/** Something that's being fetched. [run] blocks until it's over. */
interface Fetching {
    fun run(): Fetched

    /** From any thread. What's here already stays for the next time. */
    fun cancel()
}

const val NO_ROOM = "There isn’t enough space."
const val CANT_SAVE = "The file couldn’t be saved."

internal const val PART = ".part"
private const val TELL_NS = 500_000_000L

/**
 * What came down goes onto the storage for good each time this much has. When the phone goes off all of
 * a sudden, the end of a partial file can be blank, so then this much of it is fetched again ([cutLooseEnd]).
 */
internal const val LOOSE_BYTES = 32_000_000L
private val CONTENT_RANGE = Regex("""bytes (\d+)-\d+/(\d+|\*)""")

/**
 * Fetches one file into [target], by way of "<name>.part". One that was cut off goes on from where it
 * stopped. If the server's file has changed since, it starts over, so two files never end up in one:
 * the server is asked to compare ([stamp]), and the [size] has to be the same. [run] blocks until it's over.
 */
class FileFetch(
    private val ok: OkHttpClient,
    private val request: Request,
    private val target: File,
    /** What told the file apart, and how large it was, the last time the server answered ([onAnswer]). */
    private val stamp: String? = null,
    private val size: Long = 0,
    /** How much room there is for it, in bytes. */
    private val room: () -> Long = { Long.MAX_VALUE },
    /** The server answered: the file's whole size (0 when it didn't say), and its stamp. */
    private val onAnswer: (total: Long, stamp: String?) -> Unit = { _, _ -> },
    /** How far it is, about twice a second. */
    private val onBytes: (bytes: Long, total: Long) -> Unit = { _, _ -> },
) : Fetching {
    @Volatile private var call: Call? = null
    @Volatile private var cancelled = false
    private var got = 0L

    override fun cancel() {
        cancelled = true
        call?.cancel()
    }

    override fun run(): Fetched {
        val folder = target.absoluteFile.parentFile
        if (!folder.isDirectory && !folder.mkdirs()) return Fetched.Failed(CANT_SAVE)
        val part = File(target.path + PART)
        // Twice at most: once more from the start when what's here turns out to be of no use.
        return attempt(part) ?: attempt(part) ?: Fetched.Dropped(moved = false)
    }

    /** Null when it has to start over. */
    private fun attempt(part: File): Fetched? {
        val have = part.length()
        val ask = request.newBuilder()
            // The file as it is: a server that packs what it sends can't go on from the middle.
            .header("Accept-Encoding", "identity")
            .apply {
                if (have > 0) {
                    header("Range", "bytes=$have-")
                    if (stamp != null) header("If-Range", stamp)
                }
            }
            .build()
        val c = ok.newCall(ask)
        call = c
        if (cancelled) return Fetched.Cancelled
        return try {
            c.execute().use { take(it, part, have) }
        } catch (_: IOException) {
            if (cancelled) Fetched.Cancelled else Fetched.Dropped(got > 0)
        } finally {
            call = null
        }
    }

    private fun take(res: Response, part: File, have: Long): Fetched? {
        // Nothing comes after what's here: it was all here already, or the file is a shorter one now.
        if (res.code == 416 && have > 0) {
            return if (res.header("Content-Range")?.substringAfterLast('/')?.toLongOrNull() == have) finish(part) else startOver(part)
        }
        if (!res.isSuccessful) {
            return if (isBusy(res.code)) Fetched.Dropped(moved = false, res.code) else Fetched.Failed(downloadError(res.code), res.code)
        }
        val body = res.body ?: return Fetched.Dropped(moved = false)
        val range = if (res.code == 206) CONTENT_RANGE.matchEntire(res.header("Content-Range").orEmpty()) else null
        // The server may send the whole file, although it was asked for the rest.
        val from = if (res.code == 206) range?.groupValues?.get(1)?.toLong() ?: return startOver(part) else 0L
        val whole = range?.groupValues?.get(2)?.toLongOrNull() ?: body.contentLength().let { if (it >= 0) from + it else 0L }
        if (from > 0 && (from != have || (size > 0 && whole > 0 && whole != size))) return startOver(part)
        if (from == 0L && have > 0 && !part.delete()) return Fetched.Failed(CANT_SAVE)
        if (whole - from > room()) return Fetched.Failed(NO_ROOM)
        onAnswer(whole, stampOf(res))

        val out = try {
            FileOutputStream(part, from > 0)
        } catch (_: IOException) {
            return Fetched.Failed(CANT_SAVE)
        }
        out.use {
            val input = body.byteStream()
            val buffer = ByteArray(256 * 1024)
            var bytes = from
            var safe = from
            var told = System.nanoTime()
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                // What goes wrong here is the storage, not the connection.
                try {
                    out.write(buffer, 0, n)
                    bytes += n
                    if (bytes - safe >= LOOSE_BYTES) {
                        out.fd.sync()
                        safe = bytes
                    }
                } catch (e: IOException) {
                    return Fetched.Failed(if (isFull(e)) NO_ROOM else CANT_SAVE)
                }
                got += n
                val now = System.nanoTime()
                if (now - told >= TELL_NS) {
                    told = now
                    onBytes(bytes, whole)
                }
            }
            if (whole > 0 && bytes < whole) return Fetched.Dropped(got > 0)
            // On the storage for good before it gets its name.
            try {
                out.fd.sync()
            } catch (e: IOException) {
                return Fetched.Failed(if (isFull(e)) NO_ROOM else CANT_SAVE)
            }
        }
        return finish(part)
    }

    private fun startOver(part: File): Fetched? = if (part.delete()) null else Fetched.Failed(CANT_SAVE)

    private fun finish(part: File): Fetched {
        if (target.exists()) target.delete()
        return if (part.renameTo(target)) Fetched.Done(target.length()) else Fetched.Failed(CANT_SAVE)
    }

    /** What tells this version of the file apart from others. A weak ETag doesn't promise the same bytes. */
    private fun stampOf(res: Response): String? = res.header("ETag")?.takeUnless { it.startsWith("W/") } ?: res.header("Last-Modified")
}

internal fun isFull(e: IOException): Boolean = e.message?.let { "ENOSPC" in it || "No space left" in it } == true

/** The server may well answer a little later. */
internal fun isBusy(status: Int): Boolean = status >= 500 || status == 408 || status == 429

/** The partial file of [target], after the app was cut off in the middle of it: its end may never have reached the storage. */
fun cutLooseEnd(target: File) {
    val part = File(target.path + PART)
    if (part.length() > 0) runCatching { RandomAccessFile(part, "rw").use { it.setLength((it.length() - LOOSE_BYTES).coerceAtLeast(0)) } }
}

/** How much of [target] has come down so far. */
fun partSize(target: File): Long = File(target.path + PART).length()

/** How fast a file comes down, evened out over some seconds. */
class Speed {
    private var since = 0L
    private var at = 0L
    private var bytes = 0L
    private var rate = 0.0

    /** [bytes] are here at [now] (ms). Returns bytes a second, or 0 while that can't be told yet. */
    fun add(now: Long, bytes: Long): Long {
        val passed = now - at
        if (since == 0L || bytes < this.bytes) {
            since = now
            rate = 0.0
        } else if (passed > 0) {
            val just = (bytes - this.bytes) * 1000.0 / passed
            rate = if (rate == 0.0) just else rate + (just - rate) * (1 - exp(-passed / 5000.0))
        }
        at = now
        this.bytes = bytes
        return if (now - since < 2_000) 0L else rate.toLong()
    }
}

/** How long to wait before trying again after [tries] in a row that brought nothing, in ms: 5 s, doubling to five minutes. */
fun retryAfter(tries: Int): Long = (5_000L shl (tries - 1).coerceIn(0, 6)).coerceAtMost(300_000L)
