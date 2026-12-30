package io.github.godyeh.marquee.player

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import java.io.Closeable
import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import okhttp3.Headers
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * What a player reads of a file on the server before it can begin: its start, and its index, which is often at its end.
 * Each is a request all the way there and back, and together they're most of the wait for the first picture. They're read
 * ahead of the player here, while the server still says how it would have the video played (Ready.kt). [first] is how much
 * of the start to have. When the video begins there, its first moments are in that too.
 *
 * Where the index is, Media3's extractors find out by going through the file as the player will ([look]). A part is asked
 * for with its end, so its connection is free for the next one, and what has come of it can be used at once.
 *
 * Fonts that are attached to a film lie between its start and its video ([attached]). The player reads that part as an
 * empty one, without asking for any of it: they come beside the video (Fonts.kt).
 */
class Head(
    private val scope: CoroutineScope,
    private val ok: OkHttpClient,
    private val request: Request,
    private val first: Int,
    private val look: (Parts) -> Unit = { Film.of(it, STEP) },
) : Closeable {
    private val lock = ReentrantLock()
    private val news = lock.newCondition()
    private val pieces = ArrayList<Piece>()

    /** How long the file is, once the server has said so. */
    var length = -1L
        private set

    /** What else the server said about it. */
    var headers: Headers? = null
        private set

    /** Where the film's attachments are, if they're large and before the video. Known before the player gets as far. */
    @Volatile var attached: LongRange? = null
        private set

    /** How far the start has been looked through for them, and whether that's done. */
    private var walked = 0L
    private var sought = false

    /** No other part of it will be asked for. */
    private var settled = false

    /** Nothing is left of it here. */
    val closed get() = lock.withLock { settled && pieces.isEmpty() }

    /** A part of the file, which may still be on its way. */
    inner class Piece internal constructor(internal val start: Long, internal val most: Int) {
        private val bytes = ByteArray(most)
        private var here = 0
        private var over = false
        private val call = ok.newCall(request.newBuilder().header("Range", "bytes=$start-${start + most - 1}").build())

        /** Where it ends. What hasn't come yet counts, for as long as it may. */
        internal val end get() = start + if (over) here else most

        internal fun ask() = scope.launch(Dispatchers.IO) {
            try {
                call.execute().use { r ->
                    val range = r.header("Content-Range").orEmpty()
                    if (r.code != 206 || !range.startsWith("bytes $start-")) return@launch
                    lock.withLock {
                        length = range.substringAfterLast('/').toLongOrNull() ?: return@launch
                        headers = r.headers
                        news.signalAll()
                    }
                    val body = r.body!!.byteStream()
                    while (here < most) {
                        val n = body.read(bytes, here, most - here)
                        if (n < 0) break
                        lock.withLock {
                            here += n
                            if (start == 0L && !sought) {
                                seek(bytes, here)
                                // The rest of this is them.
                                if (attached != null) enough()
                            }
                            news.signalAll()
                        }
                    }
                }
            } catch (_: IOException) {
                // It ends where it broke off. The player asks for the rest itself, and hears why there's none.
            } finally {
                lock.withLock {
                    over = true
                    if (start == 0L) sought = true
                    news.signalAll()
                }
            }
        }

        /** Copies what has come from [position] on, once there's something. -1 where it ends. */
        internal fun read(position: Long, target: ByteArray, offset: Int, length: Int): Int {
            lock.withLock {
                while (start + clear() <= position && !over) news.await()
                val from = (position - start).toInt()
                val n = min(clear() - from, length)
                if (n <= 0) return -1
                bytes.copyInto(target, offset, from, from + n)
                return n
            }
        }

        /** As much of it may be read by the player: nothing that could be attachments. */
        private fun clear() = when {
            start != 0L -> here
            !sought -> min(here.toLong(), walked).toInt()
            else -> attached?.let { min(here.toLong(), it.first).toInt() } ?: here
        }

        /** All of it [from] a place up to another, once that has come. */
        internal fun all(from: Long, to: Long): ByteArray {
            lock.withLock {
                while (start + here < min(to, end)) news.await()
                return bytes.copyOfRange((from - start).toInt(), max(from - start, min(to, end) - start).toInt())
            }
        }

        /** What has come of it will do, unless there's little left: then its connection can be used again. */
        internal fun enough() {
            if (!over && most - here > LITTLE) call.cancel()
        }

        internal fun cancel() = call.cancel()
    }

    /** Goes on through the elements at the start of a Matroska file, of which [here] bytes have come: up to the attachments, or to the video. */
    private fun seek(b: ByteArray, here: Int) {
        while (true) {
            val at = walked.toInt()
            // An element's name and its length take 12 bytes at most.
            if (walked + 12 > here) return
            val name = vint(b, at, marked = true)
            val size = name?.let { vint(b, at + it.second, marked = false) }
            if (name == null || size == null || at == 0 && name.first != EBML || name.first == CLUSTER) break
            val inside = walked + name.second + size.second
            val end = inside + size.first
            if (name.first == ATTACHMENTS) {
                if (end - walked >= LARGE && end < length) attached = walked until end
                break
            }
            walked = if (name.first == SEGMENT) inside else end
        }
        sought = true
    }

    /** What the player gets for the attachments: an element that says it's empty, as long as they are. */
    internal fun emptied(at: Long, target: ByteArray, offset: Int, most: Int): Int {
        val part = attached!!
        val n = min(most.toLong(), part.last + 1 - at).toInt()
        target.fill(0, offset, offset + n)
        val size = part.last + 1 - part.first - VOID_HEAD
        for (i in 0 until n) {
            val byte = at - part.first + i
            if (byte >= VOID_HEAD) break
            target[offset + i] = if (byte == 0L) VOID else if (byte == 1L) 1 else (size shr (8 * (VOID_HEAD - 1 - byte).toInt())).toByte()
        }
        return n
    }

    /** Starts to read. What it finds is kept for two minutes. */
    fun begin(): Head {
        scope.launch(Dispatchers.IO) {
            try {
                look(Reader())
            } catch (_: IOException) {
                // As above.
            } finally {
                settle()
            }
            delay(KEPT_MS)
            close()
        }
        return this
    }

    private fun settle() = lock.withLock {
        settled = true
        // No more of the index is needed than it took to read it. The start goes on into the video.
        pieces.drop(1).forEach { if (it.start != attached?.let { a -> a.last + 1 }) it.enough() }
        news.signalAll()
    }

    /**
     * The part that has what's at [position], as soon as the server has answered for it. One that nobody has asked for may
     * be about to be: whoever looks for the index goes by the same bytes as the player. Null when the player is on its own.
     */
    internal fun at(position: Long): Piece? {
        lock.withLock {
            var patience = TimeUnit.MILLISECONDS.toNanos(ABOUT_TO_MS)
            while (true) {
                val piece = pieces.firstOrNull { position in it.start until it.end }
                when {
                    piece != null -> if (length >= 0) return piece else news.await()
                    settled || patience <= 0 -> return null
                    else -> patience = news.awaitNanos(patience)
                }
            }
        }
    }

    /** Reads from here for as long as there's what's asked for, and then through one of [server]'s. */
    @OptIn(UnstableApi::class)
    fun before(server: DataSource.Factory) = DataSource.Factory { HeadSource(this, server.createDataSource()) }

    override fun close() = lock.withLock {
        settled = true
        pieces.forEach { it.cancel() }
        pieces.clear()
        news.signalAll()
    }

    /** The file as it's looked through for its index: what's asked for of it is kept. */
    private inner class Reader : Parts() {
        override fun read(from: Long, to: Long): ByteArray {
            val piece = lock.withLock { pieces.firstOrNull { from in it.start until it.end } ?: ask(from, (to - from).toInt()) }
            val part = piece.all(from, to)
            length = this@Head.length
            if (part.isEmpty()) throw IOException("The rest didn’t come")
            return part
        }

        private fun ask(from: Long, wanted: Int): Piece {
            val left = if (length < 0) Long.MAX_VALUE else length - from
            // An index at the end comes in one go.
            val most = if (pieces.isEmpty()) max(first, wanted) else if (from - 1 == attached?.last) max(first, LITTLE * 4) else if (left <= PIECE_MOST) left.toInt() else max(LITTLE * 4, wanted)
            if (settled || pieces.sumOf { it.most } + most > ALL_MOST) throw IOException("That’s too much of it")
            return Piece(from, most).also {
                pieces += it
                news.signalAll()
                it.ask()
            }
        }
    }

    private companion object {
        /** As much is looked through at a time. */
        const val STEP = 16 shl 10
        const val LITTLE = 64 shl 10
        const val PIECE_MOST = 8 shl 20
        const val ALL_MOST = 14 shl 20

        /** Less than this comes along with the start. */
        const val LARGE = 256 shl 10
        const val EBML = 0x1A45DFA3L
        const val SEGMENT = 0x18538067L
        const val CLUSTER = 0x1F43B675L
        const val ATTACHMENTS = 0x1941A469L
        const val VOID: Byte = 0xEC.toByte()
        const val VOID_HEAD = 9L
        const val ABOUT_TO_MS = 100L
        const val KEPT_MS = 120_000L
    }
}

/** A number of Matroska's in [b] and how many bytes it takes; null for one that isn't. */
private fun vint(b: ByteArray, at: Int, marked: Boolean): Pair<Long, Int>? {
    val first = b[at].toInt() and 0xFF
    val takes = Integer.numberOfLeadingZeros(first) - 23
    if (takes > 8) return null
    var it = (if (marked) first else first and (0xFF shr takes)).toLong()
    for (i in 1 until takes) it = it shl 8 or (b[at + i].toLong() and 0xFF)
    return it to takes
}

@OptIn(UnstableApi::class)
private class HeadSource(private val head: Head, private val server: DataSource) : DataSource {
    private var spec: DataSpec? = null
    private var at = 0L
    private var piece: Head.Piece? = null
    private var asked = false

    override fun addTransferListener(transferListener: TransferListener) = server.addTransferListener(transferListener)

    override fun open(dataSpec: DataSpec): Long {
        spec = dataSpec
        at = dataSpec.position
        // (A player asks for a video without saying how much of it.)
        if (dataSpec.length == C.LENGTH_UNSET.toLong()) piece = waiting { head.at(at) }
        return if (piece != null || head.attached?.contains(at) == true) head.length - at else ask()
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        while (true) {
            val gap = head.attached
            if (gap != null && at in gap) {
                leave()
                return head.emptied(at, buffer, offset, length).also { at += it }
            }
            val most = if (gap != null && at < gap.first) min(length.toLong(), gap.first - at).toInt() else length
            val n = piece?.let { waiting { it.read(at, buffer, offset, most) } } ?: if (asked) server.read(buffer, offset, most) else -1
            if (n > 0) {
                at += n
                return n
            }
            if (asked) return n
            if (at >= head.length) return C.RESULT_END_OF_INPUT
            piece = waiting { head.at(at) }
            if (piece == null) ask()
        }
    }

    /** From here on the player is past what was read for it. */
    private fun ask(): Long {
        head.close()
        asked = true
        return spec!!.let { server.open(it.subrange(at - it.position)) }
    }

    override fun getUri(): Uri? = if (asked) server.uri else spec?.uri

    override fun getResponseHeaders(): Map<String, List<String>> = if (asked) server.responseHeaders else head.headers?.toMultimap().orEmpty()

    override fun close() {
        leave()
        spec = null
    }

    private fun leave() {
        piece = null
        if (!asked) return
        asked = false
        server.close()
    }

    /** The player's way of saying that it doesn't want this any more is to interrupt it. */
    private inline fun <T> waiting(wait: () -> T): T = try {
        wait()
    } catch (_: InterruptedException) {
        throw InterruptedIOException()
    }
}
