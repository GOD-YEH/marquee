package io.github.godyeh.marquee.core

import okhttp3.HttpUrl
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlin.math.roundToLong

// A smaller copy of a video comes from the server in pieces of a few seconds, made one after the other (HLS). This puts them
// into one MP4 file that plays and jumps like any other, and goes on after a break from the piece it stopped at. The same
// rules as the desktop's (electron/pieces.ts), and both are held to the examples in tests/examples/pieces.json.
//
// The file: what it holds (ftyp, moov), then an index for each of its tracks, then the pieces. The index (sidx) has a line for
// each piece, which is what lets a player jump, and here it's also the record of what has come: until the file is whole it's
// marked as free space, with the lines of the pieces that are still to come left at nothing.
//
// After a break the server begins at a whole picture, which can be seconds before the piece that was asked for, and some count
// the time from nothing again. So each piece gets its right time here, and what comes twice is left out.

/** A track of the file: its number, and how many parts a second of it has. */
data class PieceTrack(val id: Int, val scale: Long)

/** What a file holds: its tracks, and how the picture and the sound are [packed] (which every piece has to match). */
class PieceHead(val tracks: List<PieceTrack>, val packed: String)

private class Box(val type: String, val at: Int, val from: Int, val end: Int)

private fun ByteArray.i32(at: Int): Int = ByteBuffer.wrap(this).getInt(at)
private fun ByteArray.u32(at: Int): Long = i32(at).toLong() and 0xffffffffL
private fun ByteArray.i64(at: Int): Long = ByteBuffer.wrap(this).getLong(at)
private fun ByteArray.put32(at: Int, n: Int) { ByteBuffer.wrap(this).putInt(at, n) }
private fun ByteArray.mark(at: Int, type: String) = type.forEachIndexed { i, c -> this[at + i] = c.code.toByte() }

/** The boxes in this part of an MP4. One that doesn't fit ends the list. */
private fun boxes(b: ByteArray, from: Int = 0, end: Int = b.size): List<Box> = buildList {
    var at = from
    while (at + 8 <= end) {
        var size = b.u32(at)
        var head = 8
        if (size == 1L && at + 16 <= end) {
            size = b.i64(at + 8)
            head = 16
        }
        if (size < head || size > end - at) break
        add(Box(String(b, at + 4, 4, Charsets.ISO_8859_1), at, at + head, at + size.toInt()))
        at += size.toInt()
    }
}

private fun inside(b: ByteArray, box: Box?, vararg path: String): Box? = path.fold(box) { x, type -> x?.let { boxes(b, it.from, it.end).firstOrNull { y -> y.type == type } } }

/** What the first piece says. Null when it doesn't. */
fun readHead(head: ByteArray): PieceHead? {
    val moov = boxes(head).firstOrNull { it.type == "moov" } ?: return null
    val tracks = ArrayList<PieceTrack>()
    val packed = StringBuilder()
    for (trak in boxes(head, moov.from, moov.end).filter { it.type == "trak" }) {
        val tkhd = inside(head, trak, "tkhd") ?: return null
        val mdhd = inside(head, trak, "mdia", "mdhd") ?: return null
        val stsd = inside(head, trak, "mdia", "minf", "stbl", "stsd") ?: return null
        // Both start with a version: in 1, the two dates before these are twice as long.
        fun after(box: Box) = head.u32(box.from + 4 + if (head[box.from] == 1.toByte()) 16 else 8)
        val track = PieceTrack(after(tkhd).toInt(), after(mdhd))
        tracks += track
        packed.append(track).append(' ').append(head.copyOfRange(stsd.from, stsd.end).joinToString(" ")).append('\n')
    }
    return if (tracks.isEmpty()) null else PieceHead(tracks, packed.toString())
}

/** What goes into the file of a piece: the video itself, without the labels for sending it on its own. Empty when it isn't one. */
fun contentOf(piece: ByteArray): ByteArray {
    val parts = boxes(piece).filter { it.type == "moof" || it.type == "mdat" }
    if (parts.firstOrNull()?.type != "moof") return ByteArray(0)
    return ByteArrayOutputStream(piece.size).apply { for (x in parts) write(piece, x.at, x.end - x.at) }.toByteArray()
}

/** How far a track's own time is from the film's, as the first piece says (elst), by track: each time the server begins anew it can be another. */
fun clockOf(head: ByteArray): Map<Int, Double> {
    val moov = boxes(head).firstOrNull { it.type == "moov" } ?: return emptyMap()
    val mvhd = inside(head, moov, "mvhd") ?: return emptyMap()
    val tracks = readHead(head)?.tracks ?: return emptyMap()
    val film = head.u32(mvhd.from + if (head[mvhd.from] == 1.toByte()) 20 else 12)
    return boxes(head, moov.from, moov.end).filter { it.type == "trak" }.mapIndexed { k, trak ->
        val (id, scale) = tracks[k]
        var time = 0.0
        inside(head, trak, "edts", "elst")?.let { elst ->
            val long = head[elst.from] == 1.toByte()
            for (i in 0 until head.i32(elst.from + 4)) {
                val at = elst.from + 8 + i * if (long) 20 else 12
                val lasts = if (long) head.i64(at) else head.u32(at)
                val starts = if (long) head.i64(at + 8) else head.i32(at + 4).toLong()
                // Nothing at first, then the track from this moment of its own.
                if (starts < 0) time += lasts.toDouble() * scale / film
                else {
                    time -= starts
                    break
                }
            }
        }
        id to time
    }.toMap()
}

/** Some of a track's pictures or sounds, one after the other (trun), from [start] on. */
private class Run(val b: ByteArray, val start: Int, val lasts: Long, val size: Int?) {
    private val has = b.i32(start)
    val count get() = b.i32(start + 4)
    /** Where it says where their bytes start. */
    val bytesAt = if (has and 1 != 0) start + 8 else null
    /** Where the line of the first is, and how long a line is. */
    val from = start + 8 + (if (has and 1 != 0) 4 else 0) + if (has and 4 != 0) 4 else 0
    val line = listOf(0x100, 0x200, 0x400, 0x800).count { has and it != 0 } * 4
    fun lasts(i: Int): Long = if (has and 0x100 != 0) b.u32(from + i * line) else lasts
    /** Null when it isn't said. */
    fun size(i: Int): Int? = if (has and 0x200 != 0) b.i32(from + i * line + if (has and 0x100 != 0) 4 else 0) else size
    fun only(n: Int) = b.put32(start + 4, n)
}

/** What a piece has of one track (traf), and when it begins. */
private class Stretch(val b: ByteArray, val id: Int, val at: Int, private val tfdt: Int, val runs: List<Run>) {
    private val long = b[tfdt] == 1.toByte()
    var time: Long
        get() = if (long) b.i64(tfdt + 4) else b.u32(tfdt + 4)
        set(t) { if (long) ByteBuffer.wrap(b).putLong(tfdt + 4, t) else b.put32(tfdt + 4, t.toInt()) }
}

private fun stretches(piece: ByteArray): List<Stretch> = boxes(piece).filter { it.type == "moof" }.flatMap { moof ->
    boxes(piece, moof.from, moof.end).filter { it.type == "traf" }.mapNotNull { traf ->
        val tfhd = inside(piece, traf, "tfhd")?.from ?: return@mapNotNull null
        val tfdt = inside(piece, traf, "tfdt")?.from ?: return@mapNotNull null
        val told = piece.i32(tfhd)
        var at = tfhd + 8 + (if (told and 1 != 0) 8 else 0) + if (told and 2 != 0) 4 else 0
        fun usual(flag: Int) = if (told and flag != 0) piece.i32(at).also { at += 4 } else null
        val lasts = usual(8)?.toLong() ?: 0
        val size = usual(16)
        Stretch(piece, piece.i32(tfhd + 4), traf.at, tfdt, boxes(piece, traf.from, traf.end).filter { it.type == "trun" }.map { Run(piece, it.from, lasts, size) })
    }
}

/** When each track begins and ends in a piece, in its own parts of a second. */
fun timesOf(piece: ByteArray): Map<Int, LongRange> = buildMap {
    for (s in stretches(piece)) {
        val end = s.time + s.runs.sumOf { run -> (0 until run.count).sumOf(run::lasts) }
        put(s.id, (get(s.id)?.first ?: s.time)..end)
    }
}

/**
 * Gives a piece its right time, in place: [by] is what's added for each track. What's before the film's beginning goes: a
 * server can have a moment of silence there, and Android's player doesn't take a time below nothing.
 */
fun setTime(piece: ByteArray, by: Map<Int, Long>) {
    for (s in stretches(piece)) {
        var time = s.time + (by[s.id] ?: 0)
        for (run in s.runs) {
            val bytesAt = run.bytesAt ?: break
            var gone = 0
            var bytes = 0
            while (time < 0 && gone < run.count && run.lasts(gone) > 0) {
                bytes += run.size(gone) ?: break
                time += run.lasts(gone++)
            }
            if (gone == 0) break
            piece.put32(bytesAt, piece.i32(bytesAt) + bytes)
            piece.copyInto(piece, run.from, run.from + gone * run.line, run.from + run.count * run.line)
            run.only(run.count - gone)
        }
        s.time = maxOf(0, time)
    }
}

/** Leaves out of a piece, in place, what each track has from the time in [at] on. False when that was all of it: then it's free space. */
fun endAt(piece: ByteArray, at: Map<Int, Long>): Boolean {
    var left = false
    for (s in stretches(piece)) {
        val end = at[s.id] ?: Long.MAX_VALUE
        var now = s.time
        var some = false
        for (run in s.runs) {
            var keep = 0
            while (keep < run.count && now < end) now += run.lasts(keep++)
            if (keep < run.count) run.only(keep)
            some = some || keep > 0
        }
        if (!some) piece.mark(s.at + 4, "free")
        left = left || some
    }
    if (!left) {
        piece.put32(0, piece.size)
        piece.mark(4, "free")
    }
    return left
}

private const val HEAD = 32
private const val LINE = 12

/** How much of the file the index takes, for so many pieces. */
fun indexSize(tracks: Int, pieces: Int): Int = tracks * (HEAD + LINE * pieces)

private class Line(val size: Int, val lasts: Long)

/** The index while the file isn't whole, which says what's here of it: [sizes] has those pieces, and [seconds] what the server's list says of all. */
fun recordOf(tracks: List<PieceTrack>, seconds: List<Double>, sizes: List<Int>): ByteArray = written(tracks, seconds.size, "free", 0) { track ->
    var time = 0.0
    var before = 0L
    0L to seconds.mapIndexed { i, s ->
        time += s
        val now = (time * track.scale).roundToLong()
        Line(sizes.getOrElse(i) { 0 }, now - before).also { before = now }
    }
}

/** A piece in the file: how large it is, and when its tracks begin and end, as it says itself ([timesOf]). */
class Put(val size: Int, val times: Map<Int, LongRange>)

/** The index of a whole file, for players. There's room for [count] lines: what's left of it stays free. */
fun indexOf(tracks: List<PieceTrack>, count: Int, pieces: List<Put>): ByteArray {
    // Free space belongs to what's before it.
    var ahead = 0
    val all = ArrayList<Put>()
    for (p in pieces) when {
        p.times.isNotEmpty() -> all += p
        all.isNotEmpty() -> all += all.removeAt(all.lastIndex).let { Put(it.size + p.size, it.times) }
        else -> ahead += p.size
    }
    return written(tracks, count, "sidx", ahead) { (id) ->
        var end = 0L
        val froms = all.map { (it.times[id]?.first ?: end).also { _ -> end = it.times[id]?.last ?: end } }
        (froms.firstOrNull() ?: 0L) to all.mapIndexed { i, p -> Line(p.size, maxOf(0, (froms.getOrNull(i + 1) ?: end) - froms[i])) }
    }
}

private fun written(tracks: List<PieceTrack>, count: Int, type: String, ahead: Int, table: (PieceTrack) -> Pair<Long, List<Line>>): ByteArray {
    val each = indexSize(1, count)
    val all = ByteArray(each * tracks.size)
    val v = ByteBuffer.wrap(all)
    tracks.forEachIndexed { k, track ->
        val (from, lines) = table(track)
        val at = k * each
        val size = indexSize(1, lines.size)
        v.putInt(at, size)
        all.mark(at + 4, type)
        v.putInt(at + 12, track.id)
        v.putInt(at + 16, track.scale.toInt())
        v.putInt(at + 20, from.toInt())
        // From the end of this to the first piece.
        v.putInt(at + 24, all.size - at - size + ahead)
        v.putShort(at + 30, lines.size.toShort())
        lines.forEachIndexed { i, l ->
            val line = at + HEAD + i * LINE
            v.putInt(line, l.size)
            v.putInt(line + 4, l.lasts.toInt())
            // It begins with a whole picture.
            v.putInt(line + 8, 0x90000000.toInt())
        }
        if (size < each) {
            v.putInt(at + size, each - size)
            all.mark(at + size + 4, "free")
        }
    }
    return all
}

/** What's here of a file, and for how many pieces ([count]) and how many [seconds] it was made. */
class Begun(val head: ByteArray, val sizes: List<Int>, val count: Int, val seconds: Double)

/** [begun] is how the file starts, at least as far as the end of its index, and [size] all of it. Null when it isn't one of these. */
fun readBegun(begun: ByteArray, size: Long): Begun? {
    val moov = boxes(begun).firstOrNull { it.type == "moov" } ?: return null
    val index = boxes(begun, moov.end).firstOrNull() ?: return null
    if (index.type != "free" || index.end - index.at < HEAD) return null
    val lines = ByteBuffer.wrap(begun).getShort(index.at + 30).toInt() and 0xffff
    val head = begun.copyOf(moov.end)
    val tracks = readHead(head)?.tracks?.size ?: return null
    if (index.end - index.at != indexSize(1, lines)) return null
    val sizes = ArrayList<Int>()
    var end = moov.end + indexSize(tracks, lines).toLong()
    var time = 0L
    for (i in 0 until lines) {
        val line = index.at + HEAD + i * LINE
        time += begun.u32(line + 4)
        val bytes = begun.u32(line)
        // One that never reached the storage, or only a part of it, comes again.
        if (bytes == 0L || sizes.size < i || end + bytes > size) continue
        sizes += bytes.toInt()
        end += bytes
    }
    return Begun(head, sizes, lines, time.toDouble() / begun.u32(index.at + 16))
}

/** A list of pieces (m3u8). */
sealed interface PieceList {
    /** Where each is and how many [seconds] it takes, and where the one is that says what they hold. */
    data class Pieces(val head: HttpUrl, val urls: List<HttpUrl>, val seconds: List<Double>) : PieceList

    /** It's a list of lists. */
    data class Elsewhere(val list: HttpUrl) : PieceList
}

private val LAST = Regex("""(\d+)(\.\w+)$""")

/** Where the piece would be that comes [n] after the [last] one on the list, if the server has made more. [seconds]: when it begins. */
fun afterLast(last: HttpUrl, n: Int, seconds: Double): HttpUrl? {
    val (number, type) = LAST.find(last.pathSegments.last())?.destructured ?: return null
    return last.newBuilder().setPathSegment(last.pathSize - 1, last.pathSegments.last().dropLast(number.length + type.length) + (number.toInt() + n) + type).apply {
        if (last.queryParameter("runtimeTicks") != null) setQueryParameter("runtimeTicks", (seconds * 1e7).roundToLong().toString())
    }.build()
}

private val MAP = Regex("""#EXT-X-MAP:.*URI="([^"]+)".*""")
private val LASTS = Regex("""#EXTINF:([\d.]+).*""")

/** Reads the list that came from [url]. */
fun readList(list: String, url: HttpUrl): PieceList? {
    val lines = list.lines().map { it.trim() }
    fun after(i: Int) = lines.drop(i + 1).firstOrNull { it.isNotEmpty() && !it.startsWith("#") }?.let(url::resolve)
    val better = lines.indexOfFirst { it.startsWith("#EXT-X-STREAM-INF") }
    if (better >= 0) return after(better)?.let { PieceList.Elsewhere(it) }
    val head = lines.firstNotNullOfOrNull { MAP.matchEntire(it)?.groupValues?.get(1) }?.let(url::resolve) ?: return null
    val urls = ArrayList<HttpUrl>()
    val seconds = ArrayList<Double>()
    var lasts = 0.0
    for (l in lines) {
        LASTS.matchEntire(l)?.let { lasts = it.groupValues[1].toDoubleOrNull() ?: 0.0 }
        if (l.isEmpty() || l.startsWith("#") || lasts <= 0) continue
        urls += url.resolve(l) ?: return null
        seconds += lasts
        lasts = 0.0
    }
    return if (urls.isEmpty()) null else PieceList.Pieces(head, urls, seconds)
}
