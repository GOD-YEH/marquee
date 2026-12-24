package io.github.godyeh.marquee.player

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.ParserException
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.BinarySearchSeeker.BinarySearchSeekMap
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.text.SubtitleParser
import java.io.Closeable
import java.io.EOFException
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request

/** A file that's read in parts, on one thread at a time: one on the phone, or one the server has. */
abstract class Parts : Closeable {
    /** How long the file is; below 0 until a part of it has come. */
    var length = -1L
        protected set

    /** What's in it from [from] up to [to], or less where it ends before that. */
    abstract fun read(from: Long, to: Long): ByteArray

    /** From any thread: what it's reading isn't needed any more. */
    open fun cancel() = Unit

    override fun close() = Unit
}

class PartsOnPhone(private val file: File) : Parts() {
    private var open: RandomAccessFile? = null

    override fun read(from: Long, to: Long): ByteArray {
        val file = open ?: RandomAccessFile(file, "r").also { open = it }
        length = file.length()
        val part = ByteArray((min(to, length) - from).coerceAtLeast(0).toInt())
        file.seek(from)
        file.readFully(part)
        return part
    }

    override fun close() {
        open?.close()
    }
}

class PartsFromServer(ok: OkHttpClient, private val url: String, private val authorization: String) : Parts() {
    // The same connections as the player's, but an answer has to be all there within this.
    private val ok = ok.newBuilder().callTimeout(15, TimeUnit.SECONDS).build()

    @Volatile private var call: Call? = null

    override fun read(from: Long, to: Long): ByteArray {
        val request = Request.Builder().url(url).header("Authorization", authorization).header("Range", "bytes=$from-${to - 1}").build()
        val call = ok.newCall(request).also { call = it }
        call.execute().use { r ->
            if (r.code == 416) return ByteArray(0) // the file ends before this
            if (r.code != 206) {
                call.cancel() // it may be sending the whole file
                throw if (r.code >= 500) IOException("The server answered ${r.code}") else NoParts(r.code)
            }
            length = r.header("Content-Range")?.substringAfterLast('/')?.toLongOrNull() ?: -1
            // No more than what was asked for, whatever comes.
            val body = r.body!!.source()
            body.request(to - from)
            return body.buffer.readByteArray(min(body.buffer.size, to - from))
        }
    }

    override fun cancel() {
        call?.cancel()
    }
}

/** The server doesn't give out parts of this file. */
class NoParts(code: Int) : IOException("The server answered $code")

/**
 * The frames of a video's file that can stand alone. Media3's own extractors read it, but only what's needed of it is
 * loaded: its index, and then one such frame at a time.
 */
@OptIn(UnstableApi::class)
class Film private constructor(private val file: Parts) : Closeable {
    private val input = Leaps(file)
    private val video = Frames()
    private var index: SeekMap? = null
    private lateinit var extractor: Extractor

    /** What kind of video it is. */
    val format: Format get() = video.format!!

    /** When the frame for a moment shows, the last one up to it, in microseconds. */
    fun at(us: Long): Long = index!!.getSeekPoints(us).first.timeUs

    /** The frame that shows [at] a moment. Null when it isn't where the index says. */
    fun frame(us: Long): ByteArray? {
        val point = index!!.getSeekPoints(us).first
        input.leapTo(point.position)
        video.look(point.timeUs - NEAR_US)
        val there = tolerant {
            extractor.seek(point.position, point.timeUs)
            readOn(FRAME_MOST) { video.found != null }
        }
        // Frames are more or less alike: the next one should come with one answer, and little more than itself.
        if (there) input.ahead = max((input.ahead * 0.8).toLong(), ((input.position - point.position) * 1.2).toLong()).coerceIn(AHEAD_LEAST, AHEAD_MOST).toInt()
        return video.found.also { video.look(Long.MAX_VALUE) }
    }

    override fun close() = file.close()

    private fun open(): Boolean {
        // Subtitles aren't looked into, only passed over.
        val kinds = DefaultExtractorsFactory().setSubtitleParserFactory(SubtitleParser.Factory.UNSUPPORTED).createExtractors(Uri.EMPTY, emptyMap())
        extractor = kinds.firstOrNull { kind -> tolerant { kind.sniff(input) }.also { input.resetPeekPosition() } } ?: return false
        extractor.init(object : ExtractorOutput {
            private var first: Int? = null

            override fun track(id: Int, type: Int): TrackOutput {
                if (type == C.TRACK_TYPE_VIDEO && first == null) first = id
                return if (id == first) video else Unwanted
            }

            override fun endTracks() = Unit

            override fun seekMap(seekMap: SeekMap) {
                index = seekMap
            }
        })
        // A recording (TS) has no index: a place in it is found by trying, which is a lot to load for each picture.
        return tolerant { readOn(OPEN_MOST) { index != null && video.format != null } && index!!.isSeekable && index !is BinarySearchSeekMap }
    }

    /** A file that isn't as it should be ends in nothing, whatever an extractor makes of it. The server being away is another matter. */
    private inline fun tolerant(read: () -> Boolean): Boolean = try {
        read()
    } catch (_: ParserException) {
        false
    } catch (_: EOFException) {
        false
    } catch (_: RuntimeException) {
        false
    } catch (_: OutOfMemoryError) {
        false
    }

    /** Reads on until it's [there], or that has taken too much, or the file's end. */
    private inline fun readOn(most: Long, there: () -> Boolean): Boolean {
        val place = PositionHolder()
        val enough = input.loaded + most
        while (!there()) {
            if (input.loaded > enough) return false
            when (extractor.read(input, place)) {
                Extractor.RESULT_SEEK -> input.leapTo(place.position)
                Extractor.RESULT_END_OF_INPUT -> return there()
            }
        }
        return true
    }

    companion object {
        /** Null when the file has no video, or no index of it, or is none that Media3 can read. [ahead]: how much is read of it at a time. */
        fun of(file: Parts, ahead: Int = AHEAD_LEAST.toInt()): Film? = Film(file).takeIf {
            it.input.ahead = ahead
            it.open()
        }

        /** An index can say a little more or less than the frame itself. */
        private const val NEAR_US = 500_000L
        private const val OPEN_MOST = 32L shl 20
        private const val FRAME_MOST = 12L shl 20
        private const val AHEAD_MOST = 4L shl 20
    }
}

/** So much is asked for at a time, at least. */
private const val AHEAD_LEAST = 64L shl 10

/** No index and no frame is larger than this, but a broken file can say anything. */
private const val PART_MOST = 32 shl 20

/**
 * What an extractor reads the file through. What it passes over isn't loaded, however much that is: the fonts attached to
 * a video for its subtitles can weigh more than all its pictures here.
 */
@OptIn(UnstableApi::class)
internal class Leaps(private val file: Parts) : ExtractorInput {
    /** A part of the file, which begins at [start] and has what's at [at]. */
    private var part = ByteArray(0)
    private var start = 0L
    private var at = 0L
    private var peek = 0L

    /** How much to ask for at a time, when no more than that is needed. */
    var ahead = AHEAD_LEAST.toInt()

    /** How much of the file has been loaded so far, the same place counted each time. */
    var loaded = 0L
        private set

    fun leapTo(position: Long) {
        at = position
        peek = position
    }

    /** Sees to it that what's wanted is there, as far as the file goes, and says how much is. */
    private fun load(position: Long, wanted: Int): Int {
        if (at !in start..start + part.size) {
            part = ByteArray(0)
            start = at
        }
        if (position - at + wanted > PART_MOST) throw EOFException()
        val end = start + part.size
        if (position + wanted > end && !(file.length in 0..end)) {
            val more = file.read(end, max(position + wanted, end + ahead))
            loaded += more.size
            part = part.copyOfRange((at - start).toInt(), part.size) + more
            start = at
        }
        return (start + part.size - position).coerceIn(0, wanted.toLong()).toInt()
    }

    private fun copy(position: Long, target: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        val n = load(position, length)
        if (n == 0) return C.RESULT_END_OF_INPUT
        val from = (position - start).toInt()
        part.copyInto(target, offset, from, from + n)
        return n
    }

    /** How far one can go from [position], up to [length]. */
    private fun way(position: Long, length: Int): Int {
        if (length == 0) return 0
        if (file.length < 0) load(position, 1) // it says how long the file is
        val left = if (file.length < 0) length.toLong() else file.length - position
        return if (left <= 0) C.RESULT_END_OF_INPUT else min(left, length.toLong()).toInt()
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int = copy(at, buffer, offset, length).also { leapTo(at + max(it, 0)) }

    override fun skip(length: Int): Int = way(at, length).also { leapTo(at + max(it, 0)) }

    override fun peek(target: ByteArray, offset: Int, length: Int): Int = copy(peek, target, offset, length).also { peek += max(it, 0) }

    /** Does something again until it has been done for all of [length]. */
    private inline fun fully(length: Int, allowEndOfInput: Boolean, some: (done: Int) -> Int): Boolean {
        var done = 0
        while (done < length) {
            val n = some(done)
            if (n == C.RESULT_END_OF_INPUT) {
                if (allowEndOfInput && done == 0) return false
                throw EOFException()
            }
            done += n
        }
        return true
    }

    override fun readFully(target: ByteArray, offset: Int, length: Int, allowEndOfInput: Boolean) = fully(length, allowEndOfInput) { read(target, offset + it, length - it) }

    override fun readFully(target: ByteArray, offset: Int, length: Int) {
        readFully(target, offset, length, false)
    }

    override fun skipFully(length: Int, allowEndOfInput: Boolean) = fully(length, allowEndOfInput) { skip(length - it) }

    override fun skipFully(length: Int) {
        skipFully(length, false)
    }

    override fun peekFully(target: ByteArray, offset: Int, length: Int, allowEndOfInput: Boolean) = fully(length, allowEndOfInput) { peek(target, offset + it, length - it) }

    override fun peekFully(target: ByteArray, offset: Int, length: Int) {
        peekFully(target, offset, length, false)
    }

    override fun advancePeekPosition(length: Int, allowEndOfInput: Boolean) = fully(length, allowEndOfInput) { way(peek, length - it).also { n -> peek += max(n, 0) } }

    override fun advancePeekPosition(length: Int) {
        advancePeekPosition(length, false)
    }

    override fun resetPeekPosition() {
        peek = at
    }

    override fun getPeekPosition() = peek

    override fun getPosition() = at

    override fun getLength() = file.length

    override fun <E : Throwable> setRetryPosition(position: Long, e: E) {
        leapTo(position)
        throw e
    }
}

/** The video track, out of which the first frame that stands alone from a certain time on is taken. */
@OptIn(UnstableApi::class)
private class Frames : TrackOutput {
    var format: Format? = null
        private set
    var found: ByteArray? = null
        private set
    private var from = Long.MAX_VALUE
    private var bytes = ByteArray(256 shl 10)
    private var size = 0
    private var beside = 0

    fun look(from: Long) {
        this.from = from
        found = null
        size = 0
        beside = 0
    }

    override fun format(format: Format) {
        this.format = format
    }

    private fun room(length: Int) {
        if (length > PART_MOST - size) throw EOFException()
        if (size + length > bytes.size) bytes = bytes.copyOf(max(size + length, bytes.size * 2))
    }

    override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int): Int {
        room(length)
        val n = input.read(bytes, size, length)
        if (n == C.RESULT_END_OF_INPUT) return if (allowEndOfInput) n else throw EOFException()
        if (sampleDataPart == TrackOutput.SAMPLE_DATA_PART_MAIN) size += n else beside += n
        return n
    }

    override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) {
        if (sampleDataPart != TrackOutput.SAMPLE_DATA_PART_MAIN) {
            data.skipBytes(length)
            beside += length
            return
        }
        room(length)
        data.readBytes(bytes, size, length)
        size += length
    }

    /** The frame is what came last, but for [offset] bytes, which belong to the next one. */
    override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
        val end = this.size - offset
        val alone = flags and C.BUFFER_FLAG_KEY_FRAME != 0 && cryptoData == null
        if (found == null && alone && timeUs >= from) found = bytes.copyOfRange(max(0, end - (size - beside)), end)
        bytes.copyInto(bytes, 0, end, this.size)
        this.size = offset
        beside = 0
    }
}

/** The sound and the subtitles, which are passed over. */
@OptIn(UnstableApi::class)
private object Unwanted : TrackOutput {
    private val nowhere = ByteArray(4096)

    override fun format(format: Format) = Unit

    override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int): Int {
        val n = if (input is ExtractorInput) input.skip(length) else input.read(nowhere, 0, min(length, nowhere.size))
        return if (n == C.RESULT_END_OF_INPUT && !allowEndOfInput) throw EOFException() else n
    }

    override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) = data.skipBytes(length)

    override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) = Unit
}
