package io.github.godyeh.marquee.player

import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.TrackGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.TransferListener
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.exoplayer.FormatHolder
import androidx.media3.exoplayer.LoadingInfo
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.source.BaseMediaSource
import androidx.media3.exoplayer.source.MediaPeriod
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.SampleStream
import androidx.media3.exoplayer.source.SinglePeriodTimeline
import androidx.media3.exoplayer.source.TrackGroupArray
import androidx.media3.exoplayer.trackselection.ExoTrackSelection
import androidx.media3.exoplayer.upstream.Allocator
import androidx.media3.extractor.text.CueEncoder
import androidx.media3.extractor.text.CuesWithTiming
import androidx.media3.extractor.text.SubtitleParser
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.android.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * A subtitle file beside the video: from the server, or saved with a download. A server can need minutes for one that it
 * has to read out of the whole video first. With Media3's own source for such a file the video waits for it, and stops
 * when it can't be had; here the video plays, and the lines show once there are any. What came is kept for as long as the
 * title is open, so another quality or another player needs no request. [read] brings it, or null when it can't be had.
 */
@OptIn(UnstableApi::class)
class SubtitleFile(private val about: MediaItem.SubtitleConfiguration, private val scope: CoroutineScope, private val read: suspend () -> ByteArray?) {
    enum class State { Idle, Coming, Here, Gone }

    var state = State.Idle
        private set
    private val content = MutableStateFlow<ByteArray?>(null)
    private var coming: Job? = null

    /** Loads it, unless it's here or on its way. */
    fun load() {
        if (state == State.Coming || state == State.Here) return
        state = State.Coming
        coming = scope.launch {
            content.value = read()
            state = if (content.value != null) State.Here else State.Gone
        }
    }

    fun close() {
        coming?.cancel()
    }

    /** What a player reads it from. [parsers] are that player's, so its libass gets the styled ones. [later]: how much later than the video they're shown, in µs. */
    fun source(parsers: SubtitleParser.Factory, later: () -> Long): MediaSource = Beside(about, content, parsers, later)
}

@OptIn(UnstableApi::class)
private class Beside(
    private val about: MediaItem.SubtitleConfiguration,
    private val content: StateFlow<ByteArray?>,
    private val parsers: SubtitleParser.Factory,
    private val later: () -> Long,
) : BaseMediaSource() {
    private val item = MediaItem.Builder().setMediaId(about.id.orEmpty()).setUri(Uri.EMPTY).build()

    override fun getMediaItem() = item
    override fun prepareSourceInternal(listener: TransferListener?) = refreshSourceInfo(SinglePeriodTimeline(C.TIME_UNSET, /* isSeekable = */ true, /* isDynamic = */ false, /* useLiveConfiguration = */ false, /* manifest = */ null, item))
    override fun maybeThrowSourceInfoRefreshError() = Unit
    override fun createPeriod(id: MediaSource.MediaPeriodId, allocator: Allocator, startPositionUs: Long): MediaPeriod = Lines(about, content, parsers, later)
    override fun releasePeriod(period: MediaPeriod) = (period as Lines).close()
    override fun releaseSourceInternal() = Unit
}

/**
 * The lines of one, for the playback thread to read. It never says that it's behind or that something is wrong with it, so
 * nothing waits for it.
 */
@OptIn(UnstableApi::class)
private class Lines(about: MediaItem.SubtitleConfiguration, private val content: StateFlow<ByteArray?>, private val parsers: SubtitleParser.Factory, private val later: () -> Long) : MediaPeriod, SampleStream {
    private val file = Format.Builder().setId(about.id).setSampleMimeType(about.mimeType).setLanguage(about.language).setLabel(about.label).setSelectionFlags(about.selectionFlags).build()

    /** What comes out of it, the way Media3's own extractor for these says it. */
    private val format = file.buildUpon().setSampleMimeType(MimeTypes.APPLICATION_MEDIA3_CUES).setCodecs(file.sampleMimeType).setCueReplacementBehavior(parsers.getCueReplacementBehavior(file)).build()
    private val group = TrackGroup(about.id.orEmpty(), format)
    private val thread = CoroutineScope(Handler(Looper.myLooper()!!).asCoroutineDispatcher())
    private val encoder = CueEncoder()

    private var lines: List<CuesWithTiming>? = null
    private var reading = false
    private var next = 0
    private var told = false
    private var at = 0L

    fun close() = thread.cancel()

    private fun parse(bytes: ByteArray): List<CuesWithTiming> {
        val found = ArrayList<CuesWithTiming>()
        try {
            parsers.create(file).parse(bytes, SubtitleParser.OutputOptions.allCues()) { found += it }
        } catch (e: RuntimeException) {
            // What came before the part that makes no sense still shows.
            Log.w("MarqueePlayer", "A subtitle file that makes no sense", e)
        }
        return found.sortedBy { it.startTimeUs }
    }

    /** Goes on from [us]. Lines that are over by then are left out: the renderer takes them one at a time. */
    private fun goTo(us: Long) {
        at = us
        val lines = lines ?: return
        next = firstLine(lines.size, { lines[it].startTimeUs }, { lines[it].endTimeUs }, us - later())
    }

    override fun prepare(callback: MediaPeriod.Callback, positionUs: Long) = callback.onPrepared(this)
    override fun maybeThrowPrepareError() = Unit
    override fun getTrackGroups() = TrackGroupArray(group)

    override fun selectTracks(selections: Array<ExoTrackSelection?>, mayRetain: BooleanArray, streams: Array<SampleStream?>, resets: BooleanArray, positionUs: Long): Long {
        for (i in selections.indices) {
            if (streams[i] != null && (selections[i] == null || !mayRetain[i])) streams[i] = null
            if (streams[i] != null || selections[i] == null) continue
            streams[i] = this
            resets[i] = true
            told = false
            goTo(positionUs)
            if (reading) continue
            reading = true
            thread.launch {
                val bytes = content.filterNotNull().first()
                lines = withContext(Dispatchers.Default) { parse(bytes) }
                goTo(at)
            }
        }
        return positionUs
    }

    override fun seekToUs(positionUs: Long): Long {
        goTo(positionUs)
        return positionUs
    }

    /** Called all the time with where the video is. */
    override fun discardBuffer(positionUs: Long, toKeyframe: Boolean) {
        at = positionUs
    }

    override fun readData(formatHolder: FormatHolder, buffer: DecoderInputBuffer, readFlags: Int): Int {
        if (!told || readFlags and SampleStream.FLAG_REQUIRE_FORMAT != 0) {
            formatHolder.format = format
            told = true
            return C.RESULT_FORMAT_READ
        }
        val lines = lines ?: return C.RESULT_NOTHING_READ
        val line = lines.getOrNull(next)
        if (line == null) {
            buffer.setFlags(C.BUFFER_FLAG_END_OF_STREAM)
            return C.RESULT_BUFFER_READ
        }
        buffer.timeUs = line.startTimeUs
        // Not only added: the player reads into the same one each time, and may have been told in it that this was the end.
        buffer.setFlags(C.BUFFER_FLAG_KEY_FRAME)
        if (readFlags and SampleStream.FLAG_OMIT_SAMPLE_DATA == 0) {
            val said = encoder.encode(line.cues, line.durationUs)
            buffer.ensureSpaceForWrite(said.size)
            buffer.data!!.put(said)
        }
        if (readFlags and SampleStream.FLAG_PEEK == 0) next++
        return C.RESULT_BUFFER_READ
    }

    override fun skipData(positionUs: Long): Int = 0
    override fun isReady() = true
    override fun maybeThrowError() = Unit
    override fun readDiscontinuity() = C.TIME_UNSET
    override fun getAdjustedSeekPositionUs(positionUs: Long, seekParameters: SeekParameters) = positionUs
    override fun getBufferedPositionUs() = C.TIME_END_OF_SOURCE
    override fun getNextLoadPositionUs() = C.TIME_END_OF_SOURCE
    override fun continueLoading(loadingInfo: LoadingInfo) = false
    override fun isLoading() = false
    override fun reevaluateBuffer(positionUs: Long) = Unit
}

/**
 * Which of [count] lines, in the order they [start], is the first that isn't over at [at]. One that doesn't say when it
 * [end]s (a negative time) is there until the next.
 */
internal fun firstLine(count: Int, start: (Int) -> Long, end: (Int) -> Long, at: Long): Int =
    (0 until count).firstOrNull { i -> (end(i).takeIf { it >= 0 } ?: if (i + 1 < count) start(i + 1) else Long.MAX_VALUE) > at } ?: count
