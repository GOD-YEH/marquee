package io.github.godyeh.marquee.player

import android.app.ActivityManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.ParserException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.Consumer
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.ForwardingRenderer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RenderersFactory
import androidx.media3.exoplayer.audio.AudioRendererEventListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.metadata.MetadataOutput
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.MergingMediaSource
import androidx.media3.exoplayer.text.TextOutput
import androidx.media3.exoplayer.text.TextRenderer
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.Loader
import androidx.media3.exoplayer.video.VideoRendererEventListener
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.CuesWithTiming
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.text.SubtitleParser
import io.github.godyeh.marquee.data.SoundOutput
import io.github.peerless2012.ass.AssTexType
import io.github.peerless2012.ass.media.AssHandler
import io.github.peerless2012.ass.media.extractor.AssMatroskaExtractor
import io.github.peerless2012.ass.media.kt.withAssSupport
import io.github.peerless2012.ass.media.parser.AssSubtitleParserFactory
import io.github.peerless2012.ass.media.render.AssRenderer
import io.github.peerless2012.ass.media.type.AssRenderType
import java.io.FileNotFoundException
import java.io.IOException

/**
 * A video for a player: what it is and where it comes from, what reads it and how patiently, the subtitle files beside it
 * by the numbers of their streams, and how many [bits] a second it takes, when that's known.
 */
@OptIn(UnstableApi::class)
class ToPlay(
    val item: MediaItem,
    val from: From,
    val data: DataSource.Factory,
    val patience: LoadErrorHandlingPolicy,
    val beside: Map<Int, SubtitleFile>,
    val bits: Double? = null,
)

/**
 * One ExoPlayer, and the libass that draws its styled subtitles over the video (§11), which keeps
 * HDR and the picture modes' effects. ExoPlayer sets up its video effects only if it has them before
 * it first prepares, so a picture mode chosen later takes a new one; [PlayerModel] swaps them.
 */
@OptIn(UnstableApi::class)
class Engine internal constructor(context: Context, val effects: List<Effect>?, private val subtitles: SubtitleFeed, screen: ScreenRate) {
    val ass = AssHandler(AssRenderType.OVERLAY_OPEN_GL)

    private val main = Handler(Looper.getMainLooper())

    /** libass draws along with the video's frames; paused there are none, and what it drew last would stay. */
    private val redraw = Runnable { ass.videoTimeCallback?.invoke(ass.videoTime) }

    @Volatile private var playing = false

    private val bytes = ActivityManager.MemoryInfo().let { context.getSystemService(ActivityManager::class.java).getMemoryInfo(it); reserveBytes(it.totalMem, Runtime.getRuntime().maxMemory()) }

    val sound = SoundOut(context.applicationContext)

    private val reserve = Reserve(bytes, held = { screen.changing }) { subtitles.fonts?.coming == true }

    val player: ExoPlayer = ExoPlayer.Builder(context, Renderers(context, ass, subtitles, sound) { if (!playing) main.post(redraw) })
        .setLoadControl(reserve)
        .setAudioAttributes(SoundOutput.FILM, true)
        .setHandleAudioBecomingNoisy(true)
        // With the screen off and background sound on, the phone and its Wi-Fi stay awake for it.
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .setSeekBackIncrementMs(10_000)
        .setSeekForwardIncrementMs(10_000)
        .build()

    init {
        ass.init(player)
        ass.renderCallback = { it?.setFontScale(subtitles.scale) }
        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                playing = isPlaying
            }

            override fun onTracksChanged(tracks: Tracks) {
                // libass says whether its lines differ from the last ones it drew, and the layer was wiped
                // when they were switched off: drawing a moment without any makes it say yes again.
                ass.render?.renderFrame(-1, AssTexType.BITMAP_ALPHA, ass.videoColorSpace)
                redraw.run()
            }
        })
        effects?.let(player::setVideoEffects)
    }

    /** Reads the media with libass's extractor and parser, so ASS tracks reach this player's libass. [begins]: it hasn't played yet. */
    fun source(video: ToPlay, begins: Boolean): MediaSource {
        val parsers = AlsoAsWords(AssSubtitleParserFactory(ass))
        val readers = ExtractorsFactory { DefaultExtractorsFactory().createExtractors().map { if (it is MatroskaExtractor) AssMatroskaExtractor(parsers, ass) else it }.toTypedArray() }
        val source = DefaultMediaSourceFactory(video.data, readers)
            .setSubtitleParserFactory(parsers)
            .setLoadErrorHandlingPolicy(video.patience)
            .createMediaSource(video.item)
        reserve.from = video.from
        // (On the phone it's a moment away.)
        val kept = if (video.from == From.Phone) source else Kept(source, behindUs(video.bits), begins && video.from == From.Server)
        if (video.beside.isEmpty()) return kept
        return MergingMediaSource(kept, *video.beside.values.map { it.source(parsers) { subtitles.delayUs } }.toTypedArray())
    }

    /** How much of what has played is still here, of a video with so many [bits] a second. */
    fun behindUs(bits: Double?): Long = behindUs(bytes, bits)

    fun scaleSubtitles() {
        ass.render?.setFontScale(subtitles.scale)
        redraw.run()
    }

    fun release() {
        main.removeCallbacks(redraw)
        player.release()
        ass.release()
    }
}

/**
 * Where the text subtitles come out: the player's own layer draws them (SubtitleLayer.kt), not
 * Media3's. It also says how much later than the video both kinds are shown, and how large.
 */
@OptIn(UnstableApi::class)
class SubtitleFeed : TextOutput {
    var cues by mutableStateOf<List<Cue>>(emptyList())
        private set

    /** Later than the video, or earlier when negative. */
    @Volatile var delayUs = 0L

    /** The Size setting, for libass; the player's own layer reads it from the style. */
    @Volatile var scale = 1f

    /** Styled lines are drawn like any others, by the player's own layer: libass has nothing to do. */
    @Volatile var plain = false

    override fun onCues(cueGroup: CueGroup) {
        cues = cueGroup.cues
    }

    @Deprecated("Media3 still calls it next to onCues(CueGroup).")
    override fun onCues(cues: List<Cue>) = Unit

    /** What comes with the film for its styled lines, which wait for it. */
    @Volatile var fonts: Fonts? = null

    fun clear() {
        cues = emptyList()
    }
}

/**
 * libass gets the styled lines (ASS) as they are. They also come out as words, for the player's own layer to draw in the
 * person's look when that's what they want ([SubtitleStyle.styledToo]): either is there the moment it's chosen.
 */
@OptIn(UnstableApi::class)
private class AlsoAsWords(private val styled: SubtitleParser.Factory) : SubtitleParser.Factory by styled {
    private val words = DefaultSubtitleParserFactory()

    override fun create(format: Format): SubtitleParser {
        val first = styled.create(format)
        if (format.sampleMimeType != MimeTypes.TEXT_SSA) return first
        val second = words.create(format)
        return object : SubtitleParser {
            override fun parse(data: ByteArray, offset: Int, length: Int, options: SubtitleParser.OutputOptions, output: Consumer<CuesWithTiming>) {
                first.parse(data, offset, length, options) {}
                second.parse(data, offset, length, options, output)
            }

            override fun reset() {
                first.reset()
                second.reset()
            }

            override fun getCueReplacementBehavior() = second.cueReplacementBehavior
        }
    }
}

/**
 * ExoPlayer's renderers and libass's, with everything about subtitles able to run late or early.
 * [worked] is called on the playback thread each time libass has been told the time, a paused player
 * now and then too.
 */
@OptIn(UnstableApi::class)
private class Renderers(context: Context, private val ass: AssHandler, private val feed: SubtitleFeed, private val sound: SoundOut, private val worked: () -> Unit) : RenderersFactory {
    private val made = object : DefaultRenderersFactory(context) {
        override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParameters: Boolean): AudioSink? =
            super.buildAudioSink(context, enableFloatOutput, enableAudioOutputPlaybackParameters)?.let(sound::through)

        override fun buildAudioRenderers(
            context: Context,
            extensionRendererMode: Int,
            mediaCodecSelector: MediaCodecSelector,
            enableDecoderFallback: Boolean,
            audioSink: AudioSink,
            eventHandler: Handler,
            eventListener: AudioRendererEventListener,
            out: ArrayList<Renderer>,
        ) {
            super.buildAudioRenderers(context, extensionRendererMode, mediaCodecSelector, enableDecoderFallback, audioSink, eventHandler, eventListener, out)
            // After Media3's own, which come first with a receiver and with what the device decodes.
            out += OwnSound(eventHandler, eventListener, audioSink)
        }
    }
        // A decoder that won't start (some phones' hardware ones, for some files) makes way for the next one.
        .setEnableDecoderFallback(true)
        .withAssSupport(ass)

    override fun createRenderers(
        eventHandler: Handler,
        videoRendererEventListener: VideoRendererEventListener,
        audioRendererEventListener: AudioRendererEventListener,
        textRendererOutput: TextOutput,
        metadataRendererOutput: MetadataOutput,
    ): Array<Renderer> = made
        .createRenderers(eventHandler, videoRendererEventListener, audioRendererEventListener, feed, metadataRendererOutput)
        .map { r -> if (r is AssRenderer) Shifted(r, feed, worked) { feed.plain || feed.fonts?.due(ass::ass) == true } else if (r is TextRenderer) Shifted(r, feed) else r }
        .toTypedArray()
}

/**
 * Where the sound goes. Media3 sends Dolby and DTS as they are to whatever takes them (a TV's receiver), also what this
 * device could decode. Nothing here can change that sound then: it has one speed, and a volume of its own.
 */
@OptIn(UnstableApi::class)
class SoundOut(private val context: Context) {
    /** It's to be decoded here. Counts for what's loaded from then on. */
    @Volatile var decoded = false

    /** What's on goes out as it is. */
    @Volatile var untouched = false
        private set

    fun through(sink: AudioSink): AudioSink = object : ForwardingAudioSink(sink) {
        private fun stays(format: Format) = format.sampleMimeType != MimeTypes.AUDIO_RAW && (decoded || SoundOutput.cutsShort(context, format))

        override fun supportsFormat(format: Format): Boolean = !stays(format) && super.supportsFormat(format)
        override fun getFormatSupport(format: Format): Int = if (stays(format)) AudioSink.SINK_FORMAT_UNSUPPORTED else super.getFormatSupport(format)

        override fun configure(audioSinkConfig: AudioSink.AudioSinkConfig) {
            super.configure(audioSinkConfig)
            untouched = audioSinkConfig.format.sampleMimeType != MimeTypes.AUDIO_RAW
        }

        override fun reset() {
            super.reset()
            untouched = false
        }
    }
}

/** A subtitle renderer that believes the video is somewhere else in time. */
@OptIn(UnstableApi::class)
private class Shifted(renderer: Renderer, private val feed: SubtitleFeed, private val worked: () -> Unit = {}, private val waits: () -> Boolean = { false }) : ForwardingRenderer(renderer) {
    override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
        if (waits()) return
        super.render(positionUs - feed.delayUs, elapsedRealtimeUs)
        worked()
    }

    // Shown late, the last lines would still be waiting for their time when the video is over.
    override fun isEnded(): Boolean = true
}

/**
 * How fast a video comes in, for whether the connection keeps up with it (core/Quality.kt). Media3 says so on its
 * loading threads, for each request by itself. [inPieces]: the server converts the video as it plays, and sends it in
 * pieces. It answers for one once that's made, so what the connection carries shows from there on.
 */
@OptIn(UnstableApi::class)
class Arrivals(private val inPieces: Boolean) : TransferListener {
    private class Coming(val since: Long, var bytes: Long = 0)

    private val coming = HashMap<DataSource, Coming>()

    /** What has come of a file since that was last asked. */
    private var bytes = 0L

    /** The bits a second that the last pieces came with, and whether there's been another since that was last asked. */
    private var speed = 0.0
    private var another = false

    /** What came in, in bits a second: of a file in the last [seconds], and else how fast the last pieces came. */
    @Synchronized fun perSecond(seconds: Double): Double {
        val came = bytes * 8 / seconds
        bytes = 0
        return if (inPieces) speed else came
    }

    /** How fast the last pieces came, if there's been another. */
    @Synchronized fun news(): Double? = speed.takeIf { another }.also { another = false }

    override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit

    @Synchronized override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
        coming[source] = Coming(SystemClock.elapsedRealtime())
    }

    @Synchronized override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {
        bytes += bytesTransferred
        coming[source]?.let { it.bytes += bytesTransferred }
    }

    @Synchronized override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
        val piece = coming.remove(source) ?: return
        // Too little to tell, or it isn't a piece but the list of them.
        if (!inPieces || piece.bytes < PIECE || dataSpec.uri.lastPathSegment.orEmpty().endsWith(".m3u8")) return
        val fast = piece.bytes * 8000.0 / (SystemClock.elapsedRealtime() - piece.since).coerceAtLeast(1)
        speed = if (speed == 0.0) fast else speed + (fast - speed) * 0.3
        another = true
    }

    private companion object {
        const val PIECE = 64 * 1024
    }
}

/**
 * Keeps asking for the next piece of a video while the server can't be reached, for as long as the
 * model waits for it (PlayerModel, "The connection"): while there's enough loaded, a short break in
 * the connection goes unnoticed. [onLost] hears about it, on a loading thread.
 */
@OptIn(UnstableApi::class)
class Patience(private val onLost: () -> Unit) : DefaultLoadErrorHandlingPolicy(Int.MAX_VALUE) {
    override fun getRetryDelayMsFor(info: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
        if (isConnectionTrouble(info.exception)) {
            onLost()
            return RETRY_MS[(info.errorCount - 1).coerceIn(RETRY_MS.indices)]
        }
        return if (info.errorCount > OTHER_TRIES) C.TIME_UNSET else super.getRetryDelayMsFor(info)
    }

    private companion object {
        val RETRY_MS = longArrayOf(500, 1_000, 2_000, 4_000, 5_000)
        const val OTHER_TRIES = 3
    }
}

/** Whether a failure is about reaching the server rather than what it said or sent. */
@OptIn(UnstableApi::class)
fun isConnectionTrouble(e: Throwable?): Boolean = when (e) {
    is HttpDataSource.InvalidResponseCodeException -> e.responseCode in 502..504 // a proxy whose server is away
    is ParserException, is FileNotFoundException, is HttpDataSource.CleartextNotPermittedException, is HttpDataSource.InvalidContentTypeException, is Loader.UnexpectedLoaderException -> false
    is IOException -> !DataSourceException.isCausedByPositionOutOfRange(e)
    else -> false
}
