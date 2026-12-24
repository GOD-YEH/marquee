package io.github.godyeh.marquee.player

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.effect.Presentation
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.inspector.frame.FrameExtractor
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import java.io.Closeable
import java.io.IOException
import java.util.concurrent.ExecutionException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** How large something is, in dp. */
data class Room(val width: Float, val height: Float)

/** How large a picture of these proportions is over the timeline: as wide as there's room, and an upright one no taller. */
fun roomFor(width: Float, height: Float): Room {
    val scale = min(200f / width, 150f / height)
    return Room(width * scale, height * scale)
}

/**
 * Pictures of a video's moments for the timeline, made here out of its own [file], for videos the server has made none of
 * (§8). The index in the file says which of its frames can stand alone (Film.kt). One is loaded and decoded at a time, so
 * a picture costs about as much as a moment of playing. The desktop's (src/overlay/stills.ts) go by the same rules.
 */
class Stills(private val context: Context, private val scope: CoroutineScope, private val file: Parts) : Closeable {
    /** One on the phone costs nothing to look into. */
    val onPhone = file is PartsOnPhone

    /** Its pictures' proportions, once it's known that there will be some. */
    var room by mutableStateOf<Room?>(null)
        private set
    /** The picture for the last moment asked for or, until it's there, the one before. */
    var shown by mutableStateOf<ImageBitmap?>(null)
        private set
    /** There won't be any: this file, this phone or this server can't. */
    var none by mutableStateOf(false)
        private set

    private var film: Film? = null
    private var camera: Camera? = null
    private val kept = LinkedHashMap<Long, ImageBitmap>()
    private var wanted: Long? = null
    private var work: Job? = null
    private var idle: Job? = null
    private var failures = 0
    private var notBefore = 0L

    // One thing at a time: a file is read by one thread.
    private val reading = Dispatchers.IO.limitedParallelism(1)

    /** Has a moment's picture made. Only the last one asked for is. */
    fun want(ms: Long) {
        if (none) return
        film?.let { kept[it.at(ms * 1000)] }?.let { shown = it }
        wanted = ms
        if (work?.isActive != true && SystemClock.elapsedRealtime() >= notBefore) work = scope.launch { make() }
    }

    override fun close() {
        file.cancel()
        work?.cancel()
        rest()
        kept.clear()
        shown = null
        // Once it's done with what it's reading.
        CoroutineScope(reading).launch { file.close() }
    }

    private fun giveUp() {
        close()
        none = true
    }

    private suspend fun make() {
        try {
            val film = film ?: withContext(reading) { Film.of(file)?.takeIf { canTake(it.format) } } ?: return giveUp()
            this.film = film
            if (room == null && failures == 0) room = roomOf(film.format)
            while (true) {
                val at = film.at((wanted ?: return) * 1000)
                wanted = null
                val picture = kept.remove(at) ?: picture(film, at)
                if (picture == null) {
                    if (shown == null) room = null // no place is kept for what may never come
                    if (++failures >= FAILURES) return giveUp()
                    continue
                }
                failures = 0
                // The ones looked at longest ago are first in line to go.
                kept[at] = picture
                if (kept.size > KEPT) kept.remove(kept.keys.first())
                room = roomFor(picture.width.toFloat(), picture.height.toFloat())
                shown = picture
            }
        } catch (e: NoParts) {
            giveUp()
        } catch (e: IOException) {
            notBefore = SystemClock.elapsedRealtime() + AGAIN_MS
        }
    }

    private suspend fun picture(film: Film, at: Long): ImageBitmap? {
        val frame = withContext(reading) { film.frame(at) } ?: return null
        idle?.cancel()
        // Twice as large as they're shown, whatever the screen: sharp enough, and a kept 4K picture would take 30 MB.
        val camera = camera ?: Camera(context, height = (2 * roomOf(film.format).height).roundToInt()).also { camera = it }
        val picture = withTimeoutOrNull(TAKE_MS) { camera.take(plain(film.format), frame) }
        if (picture == null) {
            rest() // the next one gets a decoder that hasn't failed
            return null
        }
        idle = scope.launch {
            delay(IDLE_MS)
            rest()
        }
        return picture.asImageBitmap()
    }

    /** A phone has few decoders to give away, and a large picture's take much memory. */
    private fun rest() {
        idle?.cancel()
        camera?.close()
        camera = null
    }

    @OptIn(UnstableApi::class)
    private fun canTake(f: Format): Boolean {
        val plain = plain(f)
        val decoders = try {
            MediaCodecUtil.getDecoderInfos(plain.sampleMimeType!!, false, false)
        } catch (_: MediaCodecUtil.DecoderQueryException) {
            return false
        }
        return decoders.any { it.isFormatFunctionallySupported(context, plain) }
    }

    /** Under Dolby Vision there's a video that needs none of it (one that does is left out, PlayerModel). */
    @OptIn(UnstableApi::class)
    private fun plain(f: Format): Format {
        val under = MediaCodecUtil.getAlternativeCodecMimeType(f) ?: return f
        return f.buildUpon().setSampleMimeType(under).setCodecs(null).build()
    }

    @OptIn(UnstableApi::class)
    private fun roomOf(f: Format): Room {
        val (width, height) = (f.width * f.pixelWidthHeightRatio).coerceAtLeast(1f) to f.height.toFloat().coerceAtLeast(1f)
        return if (f.rotationDegrees % 180 == 0) roomFor(width, height) else roomFor(height, width)
    }

    private companion object {
        /** So many are kept for when the finger comes back: about 20 MB. */
        const val KEPT = 60
        const val IDLE_MS = 10_000L
        /** A decoder that hasn't said anything for so long won't any more. */
        const val TAKE_MS = 5_000L
        /** A server that couldn't be reached is asked again after this. */
        const val AGAIN_MS = 5_000L
        /** After so many pictures in a row that came to nothing, there are none. */
        const val FAILURES = 3
    }
}

/**
 * Decodes single frames, each a film of its own to Media3's frame extractor. That keeps its decoder from one to the next,
 * chooses one in software so the player keeps the phone's, and brings HDR down to what a picture can show.
 * [height]: how many pixels tall the pictures are.
 */
@OptIn(UnstableApi::class)
private class Camera(private val context: Context, height: Int) : Closeable {
    private val size = listOf<Effect>(Presentation.createForHeight(height + height % 2))
    private var taken = 0

    // As long as one of them is open they all share a player.
    private val open = FrameExtractor.Builder(context, MediaItem.EMPTY).build()

    /** Null when the phone can't decode it. */
    suspend fun take(format: Format, frame: ByteArray): Bitmap? = try {
        val item = MediaItem.Builder().setUri("still:${taken++}").setTag(Single(format, frame)).build()
        FrameExtractor.Builder(context, item).setMediaSourceFactory(Singles).setEffects(size).build().use { it.getFrame(0).await().bitmap }
    } catch (e: ExecutionException) {
        Log.w("MarqueeStills", "No picture", e.cause)
        null
    }

    override fun close() = open.close()
}

@OptIn(UnstableApi::class)
private object Singles : MediaSource.Factory {
    override fun createMediaSource(mediaItem: MediaItem): MediaSource {
        val film = ExtractorsFactory { arrayOf(mediaItem.localConfiguration!!.tag as Extractor) }
        return ProgressiveMediaSource.Factory({ ByteArrayDataSource(ByteArray(1)) }, film).createMediaSource(mediaItem)
    }

    override fun setDrmSessionManagerProvider(drmSessionManagerProvider: DrmSessionManagerProvider) = this
    override fun setLoadErrorHandlingPolicy(loadErrorHandlingPolicy: LoadErrorHandlingPolicy) = this
    override fun getSupportedTypes() = intArrayOf(C.CONTENT_TYPE_OTHER)
}

/** What reads a film that's nothing but one frame, and that's here already. */
@OptIn(UnstableApi::class)
private class Single(private val format: Format, private val frame: ByteArray) : Extractor {
    private lateinit var track: TrackOutput

    override fun sniff(input: ExtractorInput) = true

    override fun init(output: ExtractorOutput) {
        track = output.track(0, C.TRACK_TYPE_VIDEO)
        output.endTracks()
        output.seekMap(SeekMap.Unseekable(C.TIME_UNSET))
    }

    override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int {
        track.format(format)
        track.sampleData(ParsableByteArray(frame), frame.size)
        track.sampleMetadata(0, C.BUFFER_FLAG_KEY_FRAME, frame.size, 0, null)
        return Extractor.RESULT_END_OF_INPUT
    }

    override fun seek(position: Long, timeUs: Long) = Unit

    override fun release() = Unit
}

private suspend fun <T> ListenableFuture<T>.await(): T = suspendCancellableCoroutine { c ->
    addListener({
        try {
            c.resume(get())
        } catch (e: Exception) {
            c.resumeWithException(e)
        }
    }, MoreExecutors.directExecutor())
}
