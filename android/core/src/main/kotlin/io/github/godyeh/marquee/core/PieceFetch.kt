package io.github.godyeh.marquee.core

import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToLong

const val NO_COPY = "Your server can’t make a smaller copy. Choose Original for Download Quality in Settings to download the file as it is."

/** A server needs its time for a piece, most of all for the first one: longer than this without a word means it's gone. */
private const val STALL_S = 120L

/** A file can end a little before the library says it does. Then the server has nothing for its last seconds. */
private const val NEAR_THE_END_S = 20.0

/** Pieces follow each other if there's no more than this between them. */
private const val APART_S = 0.5

/** A server that begins anew does so at a whole picture, which is never further back than this. */
private const val BACK_S = 30

/** What it has beyond its list is worth asking for when the film lacks this much at its end. */
private const val BEHIND_S = 0.2
private const val MOST_MORE = 20

private const val MOOF = 0x6d6f6f66

/** As much of a file as can be its start and its index. */
private const val BEGINNING = 1L shl 20

/**
 * Fetches the smaller copy of a video that the server makes ([SmallerCopy]), by way of "<name>.part": piece by piece, as fast
 * as they're made, into one file (Pieces.kt). One that was cut off goes on from the piece after the last one that's here,
 * unless the server makes them differently by now: then it starts over. Where the server begins anew its pieces don't follow
 * on from the ones before: what comes twice then is left out. The same rules as electron/pieceFetch.ts.
 */
class PieceFetch(
    ok: OkHttpClient,
    /** Asks the server for the copy ([Jellyfin.copyRequest]), of its file [sourceId]. */
    private val ask: Request,
    private val sourceId: String,
    /** What an address in its answer is in full. */
    private val absolute: (String) -> String,
    private val target: File,
    /** How much room there is for more, in bytes. */
    private val room: () -> Long = { Long.MAX_VALUE },
    /** The server can stop making the copy it calls by this name. */
    private val release: (session: String) -> Unit = {},
    /** How far it is, after each piece: how much is here, and how large the whole of it will be at this rate. */
    private val onBytes: (bytes: Long, total: Long) -> Unit = { _, _ -> },
) : Fetching {
    private val ok = ok.newBuilder().readTimeout(STALL_S, TimeUnit.SECONDS).build()
    private val part = File(target.path + PART)

    @Volatile private var call: Call? = null
    @Volatile private var cancelled = false
    private var moved = false

    /** The server said no, or something went wrong there. */
    private class Refused(val status: Int) : Exception()

    /** What goes wrong with the file is the storage, not the server. */
    private class OnStorage(val why: IOException) : Exception()

    private inline fun <T> stored(work: () -> T): T = try {
        work()
    } catch (e: IOException) {
        throw OnStorage(e)
    }

    override fun cancel() {
        cancelled = true
        call?.cancel()
    }

    override fun run(): Fetched {
        val folder = target.absoluteFile.parentFile
        if (!folder.isDirectory && !folder.mkdirs()) return Fetched.Failed(CANT_SAVE)
        var session: String? = null
        return try {
            val said = MarqueeJson.decodeFromString(PlaybackInfoResponse.serializer(), String(get(ask)))
            session = said.playSessionId
            val list = said.mediaSources.firstOrNull { it.id == sourceId }?.transcodingUrl?.let { absolute(it).toHttpUrlOrNull() }?.let(::list)
            val head = list?.let { get(it.head) }
            if (list == null || head == null || readHead(head) == null) return Fetched.Failed(NO_COPY)
            stored { RandomAccessFile(part, "rw") }.use { fill(it, list, head) } ?: stored { finish() }
        } catch (e: OnStorage) {
            Fetched.Failed(if (isFull(e.why)) NO_ROOM else CANT_SAVE)
        } catch (e: Refused) {
            if (isBusy(e.status)) Fetched.Dropped(moved, e.status) else Fetched.Failed(downloadError(e.status), e.status)
        } catch (_: IOException) {
            if (cancelled) Fetched.Cancelled else Fetched.Dropped(moved)
        } catch (_: IllegalArgumentException) {
            // It isn't an answer that can be read.
            Fetched.Dropped(moved, 500)
        } finally {
            session?.let(release)
        }
    }

    /** Null once all of it is here. */
    private fun fill(out: RandomAccessFile, list: PieceList.Pieces, first: ByteArray): Fetched? {
        var head = first
        val about = readHead(head)!!
        val seconds = list.seconds
        val length = seconds.sum()
        val sizes = ArrayList<Int>()
        fun onto(data: ByteArray, at: Long) {
            out.seek(at)
            out.write(data)
        }
        fun from(at: Long, n: Int): ByteArray {
            out.seek(at)
            return ByteArray(minOf(n.toLong(), out.length() - at).toInt()).also(out::readFully)
        }
        fun record() = onto(recordOf(about.tracks, seconds, sizes), head.size.toLong())
        var end = stored {
            val start = ByteArray(min(out.length(), BEGINNING).toInt())
            out.readFully(start)
            val had = readBegun(start, out.length())
            if (had != null && had.count == seconds.size && abs(had.seconds - length) < 1 && readHead(had.head)?.packed == about.packed) {
                head = had.head
                sizes += had.sizes
            }
            (head.size + indexSize(about.tracks.size, seconds.size) + sizes.sumOf { it.toLong() }).also {
                out.setLength(it)
                onto(head, 0)
                record()
            }
        }
        var time = seconds.take(sizes.size).sum()
        var safe = end
        // What the server's times are off by, and where the last piece ended.
        var by = emptyMap<Int, Long>()
        var ended: Map<Int, LongRange>? = null
        fun follows(content: ByteArray): Boolean {
            val before = ended ?: return false
            val now = timesOf(content)
            return about.tracks.all { (id, scale) -> abs((now[id]?.first ?: 0) + (by[id] ?: 0) - (before[id]?.last ?: 0)) < APART_S * scale }
        }
        // A server that began sooner than it was asked to is that much behind, so it has more pieces than it said.
        var behind = 0.0
        var i = sizes.size
        while (i < list.urls.size || (behind > BEHIND_S && i < list.urls.size + MOST_MORE)) {
            if (cancelled) return Fetched.Cancelled
            val more = i >= list.urls.size
            val url = if (more) afterLast(list.urls.last(), i - list.urls.size + 1, time) else list.urls[i]
            val content = url?.let { piece(it, last = i > 0 && length - time < NEAR_THE_END_S) } ?: break // the film is over
            if (cancelled) return Fetched.Cancelled
            if (content.size > room()) return Fetched.Failed(NO_ROOM)
            val again = if (i > 0 && !follows(content)) clockOf(get(list.head)) else null
            stored {
                if (again != null) {
                    by = beginsAt(content, about.tracks, clockOf(head), again, time)
                    val begins = timesOf(content).mapValues { (id, x) -> x.first + by.getValue(id) }
                    // The pieces that are here end where this one begins.
                    var at = end
                    for (size in sizes.asReversed()) {
                        at -= size
                        val before = from(at, size)
                        val times = timesOf(before)
                        if (times.isNotEmpty() && times.all { (id, x) -> x.last <= (begins[id] ?: Long.MAX_VALUE) }) break
                        endAt(before, begins)
                        onto(before, at)
                    }
                }
                setTime(content, by)
                ended = timesOf(content)
                onto(content, end)
                end += content.size
                // Only what's here counts as here.
                if (end - safe >= LOOSE_BYTES) {
                    out.fd.sync()
                    safe = end
                }
                if (more) sizes[sizes.lastIndex] += content.size else sizes += content.size
                record()
            }
            moved = true
            time += seconds.getOrElse(i) { 0.0 }
            val (id, scale) = about.tracks.first()
            behind = ended?.get(id)?.let { time - it.last.toDouble() / scale } ?: 0.0
            onBytes(end, (end * length / time).roundToLong())
            i++
        }
        // On the storage for good before it gets its name.
        stored {
            var at = end - sizes.sumOf { it.toLong() }
            val put = sizes.map { size -> Put(size, timesIn(at, size, ::from)).also { at += size } }
            onto(indexOf(about.tracks, seconds.size, put), head.size.toLong())
            out.fd.sync()
        }
        return null
    }

    /**
     * What to add to the times of a piece that the server began anew with, and of those that come after it. [was] and [now] are
     * its clocks when the file was begun and now, and [asked] is when this piece should begin: it can be a little sooner. If
     * that's not what comes out, the server has it wrong, and it begins where it should.
     */
    private fun beginsAt(piece: ByteArray, tracks: List<PieceTrack>, was: Map<Int, Double>, now: Map<Int, Double>, asked: Double): Map<Int, Long> {
        val by = tracks.associate { (id) -> id to ((now[id] ?: 0.0) - (was[id] ?: 0.0)).roundToLong() }
        val (id, scale) = tracks.first()
        val begins = ((timesOf(piece)[id]?.first ?: 0) + by.getValue(id)).toDouble() / scale
        val off = if (begins < asked + 1 && begins > asked - BACK_S) 0.0 else asked - begins
        return tracks.associate { it.id to by.getValue(it.id) + (off * it.scale).roundToLong() }
    }

    /** When the tracks of a piece in the file begin and end, without reading the video in it. */
    private fun timesIn(start: Long, size: Int, from: (Long, Int) -> ByteArray): Map<Int, LongRange> = buildMap {
        var at = start
        while (at < start + size) {
            val box = ByteBuffer.wrap(from(at, 16).copyOf(16))
            val lasts = if (box.getInt(0) == 1) box.getLong(8) else box.getInt(0).toLong() and 0xffffffffL
            if (lasts < 8) break
            if (box.getInt(4) == MOOF) for ((id, x) in timesOf(from(at, lasts.toInt()))) put(id, (get(id)?.first ?: x.first)..x.last)
            at += lasts
        }
    }

    private fun finish(): Fetched {
        if (target.exists()) target.delete()
        return if (part.renameTo(target)) Fetched.Done(target.length()) else Fetched.Failed(CANT_SAVE)
    }

    /** What a piece adds to the file. [last]: null when there's nothing there any more. */
    private fun piece(url: HttpUrl, last: Boolean): ByteArray? = try {
        // One that isn't a piece of video: something went wrong there.
        contentOf(get(url)).takeIf { it.isNotEmpty() } ?: throw Refused(500)
    } catch (e: Refused) {
        when {
            e.status == 401 || e.status == 403 -> throw e
            last && (e.status == 404 || e.status == 500) -> null
            // Whatever it says of one piece, it may have it later.
            else -> throw if (isBusy(e.status)) e else Refused(500)
        }
    }

    private fun list(from: HttpUrl): PieceList.Pieces? {
        var url = from
        repeat(2) {
            when (val list = readList(String(get(url)), url)) {
                is PieceList.Elsewhere -> url = list.list
                is PieceList.Pieces -> return list
                null -> return null
            }
        }
        return null
    }

    private fun get(url: HttpUrl): ByteArray = get(Request.Builder().url(url).header("Authorization", ask.header("Authorization").orEmpty()).build())

    private fun get(request: Request): ByteArray {
        val c = ok.newCall(request)
        call = c
        if (cancelled) throw IOException()
        return c.execute().use { res -> if (res.isSuccessful) res.body?.bytes() ?: ByteArray(0) else throw Refused(res.code) }
    }
}
