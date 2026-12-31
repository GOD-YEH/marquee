package io.github.godyeh.marquee.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.StreamKey
import androidx.media3.common.util.ExperimentalApi
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.LoadingInfo
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.source.MediaPeriod
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.SampleStream
import androidx.media3.exoplayer.source.TrackGroupArray
import androidx.media3.exoplayer.source.WrappingMediaSource
import androidx.media3.exoplayer.trackselection.ExoTrackSelection
import androidx.media3.exoplayer.upstream.Allocator
import androidx.media3.exoplayer.upstream.DefaultAllocator
import kotlin.math.min

// How much of a video is kept ready (§8): what's ahead, so a connection that's gone for a while isn't noticed, and a
// little of what has just played, so going back is at once.

/** Where a video comes from: that decides how much of it there's use for. */
enum class From {
    /** It's on the phone, a moment away. */
    Phone,

    /** The file as the server has it. */
    Server,

    /** The server makes it while it plays: what it has made for nothing is its time lost. */
    Converted,
}

/**
 * How many bytes of a video are kept, on a [device] with so much memory where the app itself may have up to [heap]: half of
 * that (the pictures on its pages aren't part of it), and a sixteenth of what everybody shares. For a phone that changes
 * nothing. A TV's box with 1 GB keeps 60 MB and one with 2 GB 120, which is what Google asks of them.
 */
fun reserveBytes(device: Long, heap: Long): Int = minOf(heap / 2, device / 16, 400L shl 20).toInt()

/** How much of what has played is kept, in µs, when it's [bytes] in all, of a video with so many [bits] a second. It takes from what can be kept ahead. */
fun behindUs(bytes: Int, bits: Double?): Long = (min(BACK_S, bytes / 5 * 8 / (bits ?: UNKNOWN_BITS)) * 1e6).toLong()

private const val BACK_S = 30.0

/** A file whose size nobody says is taken for a large one. */
private const val UNKNOWN_BITS = 40e6

/**
 * Minutes of a video from the server, as far as there's room for [bytes]: Media3 by itself keeps 50 seconds. A file on the
 * phone needs no more than it gives that anyway. While something is [awaited] that shows with it, a few seconds will do.
 * It doesn't begin while it's [held].
 */
@OptIn(UnstableApi::class)
class Reserve(private val bytes: Int, private val held: () -> Boolean = { false }, private val awaited: () -> Boolean) : DefaultLoadControl(
    DefaultAllocator(/* trimOnReset = */ true, C.DEFAULT_BUFFER_SEGMENT_SIZE),
    /* minBufferMs = */ AHEAD_MS - 60_000, DEFAULT_MIN_BUFFER_FOR_LOCAL_PLAYBACK_MS,
    /* maxBufferMs = */ AHEAD_MS, DEFAULT_MAX_BUFFER_FOR_LOCAL_PLAYBACK_MS,
    /* bufferForPlaybackMs = */ START_MS, DEFAULT_BUFFER_FOR_PLAYBACK_FOR_LOCAL_PLAYBACK_MS,
    DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS, DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_FOR_LOCAL_PLAYBACK_MS,
    DEFAULT_TARGET_BUFFER_BYTES, DEFAULT_PRIORITIZE_TIME_OVER_SIZE_THRESHOLDS, DEFAULT_PRIORITIZE_TIME_OVER_SIZE_THRESHOLDS_FOR_LOCAL_PLAYBACK,
    DEFAULT_BACK_BUFFER_DURATION_MS, DEFAULT_RETAIN_BACK_BUFFER_FROM_KEYFRAME,
) {
    @Volatile var from = From.Server

    override fun calculateTargetBufferBytes(parameters: LoadControl.Parameters, selections: Array<ExoTrackSelection?>): Int =
        if (from == From.Phone) super.calculateTargetBufferBytes(parameters, selections) else bytes

    override fun shouldContinueLoading(parameters: LoadControl.Parameters): Boolean =
        !(from == From.Converted && parameters.bufferedDurationUs > CONVERTED_MS * 1000) &&
            !(parameters.bufferedDurationUs > ENOUGH_MS * 1000 && awaited()) && super.shouldContinueLoading(parameters)

    override fun shouldStartPlayback(parameters: LoadControl.Parameters): Boolean = !held() && super.shouldStartPlayback(parameters)

    companion object {
        private const val AHEAD_MS = 300_000
        private const val CONVERTED_MS = 60_000L
        private const val ENOUGH_MS = 4_000L

        /** So much has to be here before it plays. What follows is on its way by then. */
        private const val START_MS = 500
    }
}

/**
 * A video that keeps the last [keepUs] of what has played, so a jump back within that has nothing to load. When it
 * [begins] in the middle, it does so at the key frame before that place, and so does a jump that asks for one ([toKey]):
 * for any other place all from there on would have to be loaded first, and decoded.
 */
@OptIn(UnstableApi::class)
class Kept(video: MediaSource, private val keepUs: Long, private val begins: Boolean) : WrappingMediaSource(video) {
    override fun createPeriod(id: MediaSource.MediaPeriodId, allocator: Allocator, startPositionUs: Long): MediaPeriod =
        KeptPeriod(super.createPeriod(id, allocator, startPositionUs), keepUs, begins)

    override fun releasePeriod(period: MediaPeriod) = super.releasePeriod((period as KeptPeriod).period)
}

/** A key frame further back than this isn't what somebody meant who asked for a moment. In most films there's one every ten seconds or sooner. */
private const val NEAR_US = 12_000_000L

/** For a jump to [to] from [now], in ms: how far before that it may begin. Going on from here never takes it back. */
@OptIn(UnstableApi::class)
fun toKey(now: Long, to: Long) = SeekParameters(if (to < now) NEAR_US else min(NEAR_US, (to - now) * 1000), 0)

/** Where to begin for [wanted], when the key frame before it is at [key]: there, unless that's more than [most] back. */
fun quickly(wanted: Long, key: Long, most: Long) = if (key <= wanted && wanted - key <= most) key else wanted

@OptIn(UnstableApi::class, ExperimentalApi::class)
private class KeptPeriod(val period: MediaPeriod, private val keepUs: Long, private var begins: Boolean) : MediaPeriod, MediaPeriod.Callback {
    private var told: MediaPeriod.Callback? = null

    // From the last picture before that which can be shown by itself.
    override fun discardBuffer(positionUs: Long, toKeyframe: Boolean) = period.discardBuffer(positionUs - keepUs, true)

    override fun prepare(callback: MediaPeriod.Callback, positionUs: Long) {
        told = callback
        period.prepare(this, positionUs)
    }

    override fun onPrepared(period: MediaPeriod) = told!!.onPrepared(this)
    override fun onContinueLoadingRequested(source: MediaPeriod) = told!!.onContinueLoadingRequested(this)

    // (Kotlin's "by" leaves out what has a default in Java.)
    override fun maybeThrowPrepareError() = period.maybeThrowPrepareError()
    override fun getTrackGroups(): TrackGroupArray = period.trackGroups
    override fun getStreamKeys(selections: List<ExoTrackSelection>): List<StreamKey> = period.getStreamKeys(selections)
    override fun selectTracks(selections: Array<ExoTrackSelection?>, mayRetain: BooleanArray, streams: Array<SampleStream?>, resets: BooleanArray, positionUs: Long): Long =
        period.selectTracks(selections, mayRetain, streams, resets, if (begins) key(positionUs, NEAR_US) else positionUs).also { begins = false }

    private fun key(positionUs: Long, most: Long) =
        if (most == 0L) positionUs else quickly(positionUs, period.getAdjustedSeekPositionUs(positionUs, SeekParameters.PREVIOUS_SYNC), most)

    override fun readDiscontinuity(): Long = period.readDiscontinuity()
    override fun setUsesStreamPrerollFlags() = period.setUsesStreamPrerollFlags()
    override fun seekToUs(positionUs: Long): Long = period.seekToUs(positionUs)
    override fun getAdjustedSeekPositionUs(positionUs: Long, seekParameters: SeekParameters): Long = key(positionUs, seekParameters.toleranceBeforeUs)
    override fun getBufferedPositionUs(): Long = period.bufferedPositionUs
    override fun getNextLoadPositionUs(): Long = period.nextLoadPositionUs
    override fun continueLoading(loadingInfo: LoadingInfo): Boolean = period.continueLoading(loadingInfo)
    override fun isLoading(): Boolean = period.isLoading
    override fun reevaluateBuffer(positionUs: Long) = period.reevaluateBuffer(positionUs)
    override fun setEndPositionUs(positionUs: Long): Long = period.setEndPositionUs(positionUs)
}
