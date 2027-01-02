package io.github.godyeh.marquee.player

import android.app.Application
import android.media.AudioManager
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.net.toUri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.Cue
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.effect.SingleColorLut
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import io.github.godyeh.marquee.MarqueeApp
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.Chapter
import io.github.godyeh.marquee.core.Convert
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.Limit
import io.github.godyeh.marquee.core.Look
import io.github.godyeh.marquee.core.MediaSource
import io.github.godyeh.marquee.core.MediaStream
import io.github.godyeh.marquee.core.NEXT_AGAIN_MS
import io.github.godyeh.marquee.core.NOT_CONVERTED
import io.github.godyeh.marquee.core.PictureMode
import io.github.godyeh.marquee.core.PlayMethod
import io.github.godyeh.marquee.core.PlaybackEvent
import io.github.godyeh.marquee.core.PlaybackInfoResponse
import io.github.godyeh.marquee.core.PlaybackReport
import io.github.godyeh.marquee.core.Quality
import io.github.godyeh.marquee.core.QualityState
import io.github.godyeh.marquee.core.ReportQueue
import io.github.godyeh.marquee.core.Segment
import io.github.godyeh.marquee.core.SegmentAction
import io.github.godyeh.marquee.core.StreamPlan
import io.github.godyeh.marquee.core.SubtitleStyle
import io.github.godyeh.marquee.core.Thumbs
import io.github.godyeh.marquee.core.TrackMemory
import io.github.godyeh.marquee.core.keptUnder
import io.github.godyeh.marquee.core.bitrateOf
import io.github.godyeh.marquee.core.goesOnFrom
import io.github.godyeh.marquee.core.channelsName
import io.github.godyeh.marquee.core.chapterAt
import io.github.godyeh.marquee.core.chapterStarts
import io.github.godyeh.marquee.core.codecName
import io.github.godyeh.marquee.core.comingDown
import io.github.godyeh.marquee.core.english
import io.github.godyeh.marquee.core.fetchSubtitles
import io.github.godyeh.marquee.core.findSegments
import io.github.godyeh.marquee.core.fromServer
import io.github.godyeh.marquee.core.givesStills
import io.github.godyeh.marquee.core.howItPlays
import io.github.godyeh.marquee.core.onlySound
import io.github.godyeh.marquee.core.pictureLine
import io.github.godyeh.marquee.core.isHdr
import io.github.godyeh.marquee.core.isWords
import io.github.godyeh.marquee.core.languageName
import io.github.godyeh.marquee.core.nameAt
import io.github.godyeh.marquee.core.nearNext
import io.github.godyeh.marquee.core.nextChapter
import io.github.godyeh.marquee.core.nextDownloadedEpisode
import io.github.godyeh.marquee.core.pictureModeLut
import io.github.godyeh.marquee.core.playerTitles
import io.github.godyeh.marquee.core.previousChapter
import io.github.godyeh.marquee.core.saidIn
import io.github.godyeh.marquee.core.saidIsOver
import io.github.godyeh.marquee.core.saidUntil
import io.github.godyeh.marquee.core.segmentAt
import io.github.godyeh.marquee.core.span
import io.github.godyeh.marquee.core.standIn
import io.github.godyeh.marquee.core.streamPlan
import io.github.godyeh.marquee.core.thumbsFor
import io.github.godyeh.marquee.core.trackName
import io.github.godyeh.marquee.data.SoundOutput
import io.github.godyeh.marquee.ui.theme.isTv
import io.github.godyeh.marquee.ui.theme.forTv
import io.github.godyeh.marquee.ui.theme.thisDevice
import java.io.File
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sign
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Headers.Companion.toHeaders
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Request

/** A word about what just changed (§8): "Forward 20 s", "Muted". [side] is -1 or 1 for a double tap's, beside the finger. */
data class Note(val id: Long, val text: String, val side: Int = 0)

/**
 * Everything the player does (§8). It asks Jellyfin how to play, runs ExoPlayer, puts Jellyfin's
 * sound and subtitle tracks onto ExoPlayer's, skips what's set to be skipped, finds the next
 * episode, gets through a lost connection, and tells the server how far it is.
 *
 * The controls work from the first moment: what's known about a title shows at once ([PlayPreview]),
 * and playing, pausing and moving before it has opened set how it starts.
 */
@OptIn(UnstableApi::class)
class PlayerModel(app: Application) : AndroidViewModel(app) {
    private val graph = (app as MarqueeApp).graph
    private val prefs = graph.prefs
    private val reports = ReportQueue(graph.appScope)
    private var jf: Jellyfin? = null

    /** "this phone" or "this TV", and the same at the start of a sentence. */
    private val device: String get() = thisDevice(getApplication<Application>().forTv().resources.configuration)
    private val theDevice: String get() = device.replaceFirstChar { it.uppercase() }

    // ---- What's on

    var title by mutableStateOf("")
        private set
    var line by mutableStateOf("")
        private set
    var item by mutableStateOf<Item?>(null)
        private set
    var source by mutableStateOf<MediaSource?>(null)
        private set
    var chapters by mutableStateOf<List<Chapter>>(emptyList())
        private set
    var thumbs by mutableStateOf<Thumbs?>(null)
        private set
    /** Pictures for the timeline that are made here, out of the video's own file. */
    var stills by mutableStateOf<Stills?>(null)
        private set
    private var stillsOf: String? = null
    var next by mutableStateOf<Item?>(null)
        private set

    /** Whether this title's picture has been on screen; before that it's black. */
    var pictured by mutableStateOf(false)
        private set
    /** Not playing yet: asking the server, or loading the first of it. */
    var loading by mutableStateOf(true)
        private set
    /** Has nothing to play until more has loaded. */
    var buffering by mutableStateOf(false)
        private set
    /** The server can't be reached and nothing's left to play; it's trying again by itself. */
    var reconnecting by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var paused by mutableStateOf(false)
        private set
    var finished by mutableStateOf(false)
        private set

    var positionMs by mutableLongStateOf(0L)
        private set
    var durationMs by mutableLongStateOf(0L)
        private set
    /** How large the picture is. */
    var videoSize by mutableStateOf(VideoSize.UNKNOWN)
        private set
    /** Its width for a height of 1; 0 until it's known. */
    val shape: Float get() = videoSize.let { if (it.height > 0) it.width * it.pixelWidthHeightRatio / it.height else 0f }
    /** How far the player has loaded, for the timeline. */
    var bufferedMs by mutableLongStateOf(0L)
        private set

    /** [NO_SOUND] when it plays without. */
    var audioIndex by mutableStateOf<Int?>(null)
        private set
    /** -1 = subtitles off. */
    var subtitleIndex by mutableIntStateOf(-1)
        private set
    val audioList: List<MediaStream> get() = source?.audioStreams.orEmpty()
    val subtitleList: List<MediaStream> get() = source?.subtitleStreams.orEmpty()

    /** After a skip back: the subtitles that say what's said, and up to where they show, in ms (core/Said.kt). */
    private data class Said(val index: Int, val until: Long)

    private var said by mutableStateOf<Said?>(null)

    /** The ones that show: those that are chosen, or for a moment the ones that say what's said. */
    private val shown: MediaStream? get() = (said?.index ?: subtitleIndex).let { i -> subtitleList.firstOrNull { it.index == i } }

    /** The text subtitles to draw now, and what they look like. */
    val cues: List<Cue> get() = if (!styled) feed.cues else if (subtitleStyle.styledToo) asWords(feed.cues) else emptyList()

    /** The subtitles have a look of their own. */
    val styled: Boolean get() = shown?.codec?.lowercase() in setOf("ass", "ssa")

    /** No line of the subtitles is on the screen. Styled ones don't say (libass draws those), so with one chosen it's only known before the picture is here. */
    val wordless: Boolean get() = !pictured || cues.isEmpty() && (!styled || subtitleStyle.styledToo)
    var subtitleStyle by mutableStateOf(prefs.subtitleStyle)
        private set
    /** Tenths of a second the subtitles come later than the video; earlier when negative. For this video only. */
    var subtitleDelay by mutableIntStateOf(0)
        private set

    var speed by mutableFloatStateOf(1f)
        private set
    var fit by mutableStateOf(prefs.fitToScreen)
        private set
    var pictureMode by mutableStateOf(PictureMode.from(prefs.pictureMode))
        private set
    /** HDR video is shown as it is, whatever the picture mode. */
    val pictureModeBlocked: Boolean get() = pictureMode != PictureMode.Standard && source?.isHdr() == true

    /** Skip, Up Next, or nothing, for the moment that's on. */
    var prompt by mutableStateOf<SegmentAction>(SegmentAction.None)
        private set
    /** Whether the next episode plays by itself when this one ends. */
    val playsOn: Boolean get() = prefs.autoplayNext

    var note by mutableStateOf<Note?>(null)
        private set
    /** Facts about the playback, while they're switched on. */
    var stats by mutableStateOf<List<String>?>(null)
        private set

    // ---- The controls: they show on any input and leave 2.8 s later while it plays (§8)

    var controlsVisible by mutableStateOf(true)
        private set
    /** Goes up on every input, so the wait to hide starts again. */
    var inputTick by mutableLongStateOf(0L)
        private set

    fun poke() {
        controlsVisible = true
        inputTick++
    }

    /** For what says in a note what it did: that doesn't bring the controls, which would only cover the picture. They stay longer when they're up. */
    fun linger() {
        if (controlsVisible) inputTick++
    }

    fun hideControls() {
        controlsVisible = false
    }

    fun toggleControls() {
        if (controlsVisible) hideControls() else poke()
    }

    /** A key has moved the focus to one of the controls, so arrows and Enter are for those. */
    var controlsFocused = false
    /** The timeline has the focus: the arrows go through the video, as they do on the picture. */
    var timelineFocused = false
    /** Goes up when a remote's arrow wants to get to the controls, or to what's [offered] over them. */
    var focusTick by mutableIntStateOf(0)
        private set
    var focusOffered = false
        private set

    fun focusControls(offered: Boolean = false) {
        poke()
        focusOffered = offered
        focusTick++
    }

    // ---- ExoPlayer

    internal val screen = ScreenRate(getApplication(), viewModelScope)
    private val feed = SubtitleFeed().apply { scale = subtitleStyle.size / 100f; plain = subtitleStyle.styledToo }
    private val engineState = mutableStateOf<Engine?>(null)

    /** Another one takes over when a picture mode needs it, or a decoder got stuck: the screen and the media session follow this. */
    val engine: Engine get() = engineState.value!!
    val player: ExoPlayer get() = engine.player
    private var session: SessionPlayer? = null

    /** The video that's on, for a player that takes over to carry on with. */
    private var playing: ToPlay? = null

    /** Where the video starts, or starts again, for as long as the player doesn't have it. */
    private var heldMs: Long? = 0L
    /** Someone moved it before it had opened, so that's where it starts. */
    private var moved = false

    /** Where the video is. */
    fun now(): Long = heldMs ?: player.currentPosition.coerceAtLeast(0)

    private var request: PlayRequest? = null
    /** It has been given something to play. */
    val opened: Boolean get() = request != null
    private var plan: StreamPlan? = null
    private var playSessionId: String? = null
    private var convert = Convert.Needed
    /** The download that's playing, when it plays from the phone. */
    private var local: DownloadEntry? = null
    /** The download of what's on, if there is one, and its file: it plays from the phone whenever the phone can play it. */
    private var saved: Pair<DownloadEntry, File>? = null
    /** The server had no answer when it was opened, so there's no use in asking it to convert something at once. */
    private var alone = false
    /** The server has heard that it started. */
    private var started = false
    private var segments = emptyList<Segment>()
    /** Parts already skipped by themselves: going back into one offers its button instead. */
    private val skipped = HashSet<String>()
    /** "Cancel" on Up Next: this one plays to its end, and nothing follows. */
    private var stay = false

    // ---- Quality (core/Quality.kt): the file as it is, or something smaller that the server makes of it

    private val keeper = graph.quality.apply { picked = null }

    /** For the sheet: what's chosen, and what there is to choose from. Null when there's nothing smaller. */
    var quality by mutableStateOf<QualityState?>(null)
        private set

    /** What the server keeps to: the quality that was chosen, or what Auto has come down to. Null for the file as it is. */
    private var limit: Limit? = null

    /** Until when it stays as it is, because something smaller couldn't be had: [FOR_GOOD] while this video is on. */
    private var wholeUntil = 0L

    /** This phone has played the file as it is, so without a limit there's nothing to convert. */
    private var asIs = false

    /** How fast it comes from the server. */
    private var arrivals: Arrivals? = null

    /** When Marquee last looked whether the connection keeps up, where the video was, and whether it has waited for more of it since. */
    private class Seen(val at: Long, val ms: Long, var waited: Boolean)

    /** Null when it starts to look. */
    private var looked: Seen? = null

    // ---- The sheet with subtitles, sound and picture

    /** The page of the sheet that's open; null while it's closed. */
    var sheet by mutableStateOf<SheetTab?>(null)
        private set
    /** What the gear opens: Audio or Video, whichever was on last. */
    var gearTab by mutableStateOf(SheetTab.Audio)
        private set

    private var lastTab: SheetTab? = null
    /** What holding OK opens: the tab that was on last, and at first the subtitles, if there are any. */
    val menuTab: SheetTab get() = lastTab ?: if (subtitleList.isEmpty()) gearTab else SheetTab.Subtitles

    fun openSheet(tab: SheetTab?) {
        sheet = tab
        if (tab != null) lastTab = tab.tab
        if (tab == SheetTab.Audio || tab == SheetTab.Video) gearTab = tab
        poke()
    }

    /** What the server says about videos, asked for ahead or now. */
    private val ready = graph.ready

    private var loader: Job? = null
    private var extras: Job? = null
    private var reporter: Job? = null

    /** What a stream was asked for with: the tracks, the quality, and whether its sound has to be [decoded]. */
    private data class Plays(val audio: Int?, val subtitle: Int, val convert: Convert, val limit: Limit?, val picked: Quality?, val decoded: Boolean)

    /** What has played, to go back to when something else won't. */
    private var plays: Plays? = null
    private val wanted get() = Plays(audioIndex, subtitleIndex, convert, limit, keeper.picked, decoded)

    /** The server has been asked for another stream. What plays meanwhile is the one before. */
    private val asking get() = loader?.isActive == true

    /** Tracks that were chosen and couldn't be had: the keys that step through them go on from there. */
    private data class Tried(val audio: Int?, val subtitle: Int?)

    private var tried: Tried? = null
    /** When other tracks were chosen; 0 once they've played for a moment. */
    private var chosenAt = 0L

    private val listener = object : Player.Listener {
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = pausedChanged()

        override fun onPlaybackSuppressionReasonChanged(reason: Int) = pausedChanged()

        override fun onPlaybackStateChanged(state: Int) {
            buffering = state == Player.STATE_BUFFERING
            if (buffering) looked?.waited = true
            if (state == Player.STATE_READY) onReady()
            if (state == Player.STATE_ENDED) onEnded()
        }

        override fun onRenderedFirstFrame() {
            if (heldMs == null) pictured = true
        }

        override fun onVideoSizeChanged(size: VideoSize) {
            // Between two videos there's none for a moment.
            if (size.width > 0) videoSize = size
        }

        override fun onTracksChanged(tracks: Tracks) = applyTracks()

        override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
            if (reason != Player.DISCONTINUITY_REASON_SEEK || heldMs != null) return
            positionMs = now()
            updatePrompt()
            if (started) report(PlaybackEvent.Progress, "timeupdate")
        }

        override fun onPlayerError(e: PlaybackException) = onFailure(e)
    }

    /** With a picture mode on, Media3 draws the picture itself and doesn't say how large it is. The track does. */
    private val formats = object : AnalyticsListener {
        override fun onVideoInputFormatChanged(eventTime: AnalyticsListener.EventTime, format: Format, decoderReuseEvaluation: DecoderReuseEvaluation?) {
            if (format.width <= 0 || format.height <= 0) return
            val turned = format.rotationDegrees % 180 != 0
            videoSize = if (turned) VideoSize(format.height, format.width, 1 / format.pixelWidthHeightRatio) else VideoSize(format.width, format.height, format.pixelWidthHeightRatio)
        }
    }

    init {
        install(Engine(getApplication(), if (pictureMode == PictureMode.Standard) null else videoEffects(), feed, screen))
        viewModelScope.launch {
            while (isActive) {
                if (onScreen || !paused) tick()
                delay(TICK_MS)
            }
        }
        // A network that came back is worth a try at once.
        viewModelScope.launch {
            graph.connection.back.collect { if (lostAtStart) retry() }
        }
    }

    private fun tick() {
        val at = now()
        if (heldMs == null) {
            val loaded = player.bufferedPosition.coerceAtLeast(0)
            // More has come, so the connection is back.
            if (loaded > bufferedMs) lost = false
            bufferedMs = loaded
            player.duration.let { d -> if (d != C.TIME_UNSET && d > 0) durationMs = d }
            if (chosenAt > 0 && !asking && player.isPlaying && SystemClock.elapsedRealtime() - chosenAt > SETTLED_MS) {
                chosenAt = 0
                plays = wanted
            }
        }
        positionMs = if (durationMs > 0) at.coerceAtMost(durationMs) else at
        said?.let { if (saidIsOver(at, it.until)) hush() }
        updatePrompt()
        watchPicture()
        watchConnection()
        watchSubtitles()
        keepUp()
        lookAhead()
        if (stats != null) stats = statsLines()
    }

    // ---- Starting

    fun start(req: PlayRequest) {
        // Opened again for what's already here (Resume on its page): carry on with it.
        if (req.same(request) && !finished) {
            if (error != null) retry() else play()
            poke()
            return
        }
        open(req)
    }

    private fun open(req: PlayRequest) {
        close()
        request = req
        finished = false
        val p = req.preview
        title = p?.title.orEmpty()
        line = p?.line.orEmpty()
        item = null
        source = null
        saved = null
        chapters = emptyList()
        thumbs = null
        next = null
        lookedAhead = -NEXT_AGAIN_MS
        segments = emptyList()
        skipped.clear()
        stay = false
        prompt = SegmentAction.None
        pictured = false
        plan = null
        playSessionId = null
        convert = Convert.Needed
        quality = null
        limit = null
        asIs = false
        plays = null
        tried = null
        moved = false
        heldMs = p?.positionMs ?: 0L
        positionMs = heldMs ?: 0L
        durationMs = p?.durationMs ?: 0L
        bufferedMs = 0
        delaySubtitles(0)
        recoveries = 0
        triedAgainAt = -AGAIN_MS
        sheet = null
        poke()
        player.playWhenReady = true
        pausedChanged()
        load(req)
    }

    /** Ends what was on: its sound stops now, and the server hears where it was left. */
    private fun close() {
        letGo()
        said = null
        loader?.cancel()
        receiver?.cancel()
        extras?.cancel()
        reporter?.cancel()
        calm()
        val was = item
        val jf = jf
        val told = if (started) report(PlaybackEvent.Stopped) else null
        if (told != null && was != null && jf != null) ready.played(jf, was)
        graph.downloads.playing(null)
        started = false
        playing = null
        arrivals = null
        player.stop()
        player.clearMediaItems()
        feed.clear()
        noStills()
        noFiles()
        // The screens refresh resume points and watched marks on this: asking before the server has
        // heard would show the old ones.
        if (was != null) graph.appScope.launch {
            told?.join()
            if (told != null && jf != null) ready.played(jf, was)
            PlaybackBus.ended.tryEmit(listOf(was.id))
        }
        local = null
    }

    private fun load(req: PlayRequest) {
        loading = true
        error = null
        lostAtStart = false
        val session = graph.sessions.load() ?: return fail("You’re not signed in.")
        val jf = graph.jellyfin(session).also { this.jf = it }
        loader?.cancel()
        loader = viewModelScope.launch {
            try {
                graph.downloads.ready()
                // A download plays from the phone with the details saved with it: nothing waits for the server.
                var it = graph.downloads.playable(req.itemId, req)?.first?.item ?: ready.title(jf, req.itemId)
                var here = graph.downloads.playable(it.id, req)
                var want = req
                here?.first?.let { e ->
                    val ofIt = req.from(e)
                    // Tracks picked by hand that a smaller copy doesn't have come from the server, if it answers.
                    val there = if (ofIt == null) attempt { fromServer { jf.item(e.itemId) } } else null
                    if (there != null) {
                        it = there
                        here = null
                    } else want = ofIt ?: req.copy(rememberAudio = false, rememberSubtitle = false).from(e) ?: req
                }
                saved = here
                graph.downloads.playing(it.id)

                item = it
                showStyle(prefs.subtitleStyle.inTitle(prefs.tracks(it.keptUnder)))
                playerTitles(it).let { (name, under) -> title = name; line = under }
                it.runTimeTicks?.let { t -> if (t > 0) durationMs = t / 10_000 }
                chapters = it.chapters
                // The page a download was opened from knows where it was left, by the server and on this phone.
                if (!moved && !(here != null && req.preview != null && req.itemId == it.id)) {
                    heldMs = if (req.fromStart) 0 else goesOnFrom(here?.first?.asLeft ?: it) / 10_000
                }

                val choice = ready.choose(jf, it, want, here?.first?.source)
                val first = choice.source
                source = first
                audioIndex = choice.audio
                subtitleIndex = choice.subtitle
                limit = choice.limit
                rememberTracks(audio = want.rememberAudio, subtitle = want.rememberSubtitle)
                wholeUntil = 0

                findExtras(jf, it, fresh = it !== here?.first?.item)
                if (here == null) return@launch stream(jf, it, req.mediaSourceId ?: first?.id)
                // Sound this phone can't play is often in the file in another form too.
                val heard = soundIn(first)
                if (want.audioIndex == null && first != null && heard != null && !caps.plays(heard, first.container)) {
                    audioIndex = standIn(first.fileAudio, audioIndex) { caps.plays(it, first.container) } ?: audioIndex
                }
                // Where it isn't, and for a picture it can't show, the server converts the title if it's there.
                val stuck = !playsFrom(here.first)
                if (stuck && attempt { withTimeoutOrNull(CONVERT_WAIT_MS) { stream(jf, it, first?.id) } } != null) return@launch
                alone = stuck || graph.connection.offline
                playLocal(jf, it, here.first, here.second)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                fail(e.message ?: "Couldn’t play this title.", lost = unreached(e))
            }
        }
    }

    /**
     * What can be skipped, and what comes after. Playing doesn't wait for either. The details of a title that aren't
     * [fresh] were saved with its download, and the server may know more by now.
     */
    private fun findExtras(jf: Jellyfin, it: Item, fresh: Boolean) {
        extras?.cancel()
        extras = viewModelScope.launch {
            launch {
                findSegments({ jf.segments(it.id) }, graph.downloads.entry(it.id)?.segments, { item ?: it }, around = { from -> jf.chaptersAround(it, from) }) { segments = it }
            }
            if (!fresh) launch {
                val now = attempt { fromServer { jf.item(it.id) } } ?: return@launch
                // What's in the file is what was downloaded, whatever the server has by now.
                item = now.copy(mediaSources = it.mediaSources)
                playerTitles(now).let { (name, under) -> title = name; line = under }
                chapters = now.chapters
                source?.let { src -> thumbs = thumbsFor(now, src.id) }
            }
            if (it.type != "Episode") return@launch
            // Without the server, Up Next is the next episode on the phone.
            next = (if (graph.connection.offline) null else attempt { fromServer { jf.episodeAfter(it) } }) ?: nextDownloadedEpisode(graph.downloads.entries, it)
            session?.changed()
        }
    }

    private suspend fun <T> attempt(block: suspend () -> T): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    /**
     * Asks the server how to play the video with the tracks chosen now, and plays it from where it
     * is. Whatever plays meanwhile plays on until the answer is here.
     */
    private suspend fun stream(jf: Jellyfin, it: Item, sourceId: String?) {
        while (true) {
            val asked = wanted
            val info = try {
                ready.stream(jf, Ask(it.id, sourceId, asked.audio, asked.subtitle, asked.convert, asked.limit), now() * 10_000)
            } catch (e: ApiException) {
                // One that fails at making something smaller may still have the file.
                if (asked.limit == null || unreached(e)) throw e else PlaybackInfoResponse()
            }
            // Chosen again while the server was thinking: that's another question.
            if (asked != wanted) continue
            val found = info.mediaSources.firstOrNull { s -> s.id == sourceId } ?: info.mediaSources.firstOrNull()
            if (asked.limit != null && (info.errorCode != null || found?.transcodingUrl == null)) {
                asItIs()
                // Which is what's on already, unless it has only been asked for.
                if (local == null && heldMs == null && plays?.copy(picked = keeper.picked) == wanted) {
                    plays = wanted
                    return
                }
                continue
            }
            info.errorCode?.let { code -> throw IllegalStateException(refusal(code)) }
            val src = found ?: throw IllegalStateException("This title has no playable file.")
            if (asked.convert != Convert.Needed && src.transcodingUrl == null) throw IllegalStateException("$theDevice can’t play this as it is, and the server didn’t offer to convert it.")

            if (info.playSessionId != playSessionId) freeConverter()
            local = null
            source = src
            plan = streamPlan(jf, it.id, src, info.playSessionId)
            playSessionId = info.playSessionId
            thumbs = thumbsFor(it, src.id)
            showQuality()
            // While a smaller one plays, the connection has nothing left for the file itself.
            if (asked.limit != null) noStills() else makeStills(src, src.id) { PartsFromServer(graph.ok, jf.streamUrl(it.id, src.id, null), jf.authorization) }
            val address = plan!!
            val media = MediaItem.Builder()
                .setUri(address.url)
                .setMediaId(it.id)
                .setMediaMetadata(metadata(it, jf.backdrop(it, 960)?.url?.toUri()))
                .apply { if (address.isHls) setMimeType(MimeTypes.APPLICATION_M3U8) }
                .build()
            val came = Arrivals(inPieces = address.isHls).also { arrivals = it }
            val server = OkHttpDataSource.Factory(graph.okForVideo).setDefaultRequestProperties(jf.signIn(address.url)).setTransferListener(came)
            val head = ready.head(jf, it.id, src.id)
            val direct = address.method == PlayMethod.DirectPlay
            if (!direct) head?.close()
            bringFonts(address.url.takeIf { direct }, head) { Request.Builder().url(address.url).header("Authorization", jf.authorization).build() }
            play(
                ToPlay(
                    media, if (address.method == PlayMethod.Transcode) From.Converted else From.Server,
                    if (direct) (head ?: fonts?.second?.head)?.before(server) ?: server else server,
                    Patience { lost = true }, servedSubtitles(jf, src), asked.limit?.bitrate?.toDouble() ?: bitrateOf(src),
                ),
            )
            return
        }
    }

    /** The fonts in the file that's about to play, if its start has been read ahead ([head]). The same file again has them already. */
    private fun bringFonts(url: String?, head: Head?, request: () -> Request) {
        if (url != null && fonts?.first == url) return
        fonts?.second?.close()
        fonts = if (url != null && head != null) url to Fonts(head, viewModelScope, graph.ok, request()) else null
        feed.fonts = fonts?.second
    }

    /** Another stream takes over: the server can stop converting the one that's on. */
    private fun freeConverter() {
        val jf = jf ?: return
        val session = playSessionId.takeIf { plan?.method == PlayMethod.Transcode } ?: return
        graph.appScope.launch { jf.stopConverting(session) }
    }

    private fun soundIn(src: MediaSource?) = src?.fileAudio?.firstOrNull { it.index == audioIndex }
    private fun playsFrom(e: DownloadEntry) = listOfNotNull(soundIn(e.source), e.source?.videoStream).all { caps.plays(it, e.source?.container) }

    // ---- Sound that goes out as it is, to a TV's receiver (Engine.kt, SoundOut)

    /** The output said it takes such sound, and then it didn't. */
    private var refused = false

    /** At another speed than its own, sound has to be decoded, and not by a receiver. */
    private val decoded get() = speed != 1f || refused

    private val caps get() = graph.caps

    /** A TV that changes to the video's frame rate takes its receiver away meanwhile. Sound that's for that one waits until it's back. */
    private var receiver: Job? = null

    private fun loadWithReceiver(at: Long) {
        val sound = soundIn(source)
        val app = getApplication<Application>()
        // (Asked right after the change began: the output is still there.)
        if (!screen.changing || decoded || plan?.method == PlayMethod.Transcode || !SoundOutput.takes(app, sound)) return load(at)
        heldMs = at
        player.stop()
        receiver = viewModelScope.launch {
            screen.settled()
            withTimeoutOrNull(RECEIVER_MS) { while (!SoundOutput.takes(app, sound)) delay(TICK_MS) }
            load(now())
        }
    }

    /** Plays a download from the phone's storage, with the subtitles saved beside it. */
    private fun playLocal(jf: Jellyfin, it: Item, e: DownloadEntry, file: File) {
        val src = e.source ?: throw IllegalStateException("This download has no video.")
        freeConverter()
        source = src
        plan = StreamPlan(file.toUri().toString(), PlayMethod.DirectPlay, false)
        playSessionId = null
        thumbs = thumbsFor(it, src.id)
        makeStills(src, file.path) { PartsOnPhone(file) }
        local = e
        bringFonts(null, null) { error("They’re in the file") }
        arrivals = null
        showQuality()
        val media = MediaItem.Builder()
            .setUri(file.toUri())
            .setMediaId(it.id)
            .setMediaMetadata(metadata(it, graph.downloads.artFile(e)?.toUri() ?: jf.backdrop(it, 960)?.url?.toUri()))
            .build()
        play(ToPlay(media, From.Phone, DefaultDataSource.Factory(getApplication()), DefaultLoadErrorHandlingPolicy(), savedSubtitles(e, src)))
    }

    /** Gets ready to make the timeline's pictures out of a file, unless it's the same [one] as before. */
    private fun makeStills(src: MediaSource, one: String, file: () -> Parts) {
        if (one == stillsOf) return
        noStills()
        stillsOf = one
        if (src.givesStills()) stills = Stills(getApplication(), viewModelScope, file())
    }

    private fun noStills() {
        stills?.close()
        stills = null
        stillsOf = null
    }

    private fun metadata(it: Item, art: Uri?): MediaMetadata {
        val (name, under) = playerTitles(it)
        return MediaMetadata.Builder().setTitle(name).setSubtitle(under).setArtist(under).setArtworkUri(art).build()
    }

    private fun play(video: ToPlay) {
        val at = now()
        playing = video
        // The effects go only on SDR video with a picture mode; anything else plays as it always has.
        if (wantsEffects() != (engine.effects != null)) swap(wantsEffects())
        else if (engine.effects != null) player.setVideoEffects(videoEffects())
        receiver?.cancel()
        screen.show(source, durationMs)
        player.videoChangeFrameRateStrategy = if (screen.rate > 0) C.VIDEO_CHANGE_FRAME_RATE_STRATEGY_OFF else C.VIDEO_CHANGE_FRAME_RATE_STRATEGY_ONLY_IF_SEAMLESS
        loadWithReceiver(at)
    }

    /** Where it was last begun: nothing before that is loaded. */
    private var begunAt = 0L

    /** Gives the player the video that's on, from [at]. */
    private fun load(at: Long) {
        val video = playing ?: return
        if (resting) {
            heldMs = at
            return
        }
        lost = false
        dryMs = 0
        keeper.opened()
        looked = null
        engine.sound.decoded = decoded
        player.setPlaybackSpeed(speed)
        player.setMediaSource(engine.source(video, begins = !started), at)
        player.prepare()
        begunAt = at
        heldMs = null
        loadSubtitles()
    }

    private fun onReady() {
        loading = false
        if (!asking) {
            plays = wanted
            if (local == null && plan?.method != PlayMethod.Transcode) asIs = true
        }
        calm()
        loadSubtitles()
        if (started) return
        started = true
        report(PlaybackEvent.Start)
        reporter?.cancel()
        reporter = viewModelScope.launch {
            while (isActive) {
                delay(REPORT_MS)
                if (!paused) report(PlaybackEvent.Progress, "timeupdate", regular = true)
            }
        }
    }

    // ---- Ending

    private fun onEnded() {
        if (next != null && !stay && playsOn) playNext() else stop()
    }

    fun playNext() {
        val n = next ?: return
        open(PlayRequest(n.id, preview = previewOf(graph.downloads, n)))
    }

    private var lookedAhead = -NEXT_AGAIN_MS

    /** The next episode is made ready before this one ends. */
    private fun lookAhead() {
        val n = next ?: return
        val jf = jf ?: return
        val now = SystemClock.elapsedRealtime()
        if (paused || heldMs != null || now - lookedAhead < NEXT_AGAIN_MS) return
        if (!nearNext(positionMs / 1000.0, durationMs / 1000.0, bufferedMs / 1000.0, offered = prompt == SegmentAction.Next)) return
        lookedAhead = now
        ready.prepare(jf, PlayRequest(n.id))
    }

    /** Cancel on Up Next: this one plays to its end, and nothing follows. */
    fun stay() {
        stay = true
        updatePrompt()
    }

    /** Stops for good; the screen closes on [finished]. */
    fun stop() {
        close()
        finished = true
    }

    private fun fail(message: String, lost: Boolean = false) {
        error = message
        lostAtStart = lost
        loading = false
        calm()
        heldMs = now()
        player.stop()
    }

    /** Try Again: from where it stopped, with the tracks chosen by now. */
    fun retry() {
        val req = request ?: return
        val it = item
        heldMs = now()
        moved = moved || it != null && positionMs > 0
        convert = Convert.Needed
        load(if (it == null) req else req.copy(itemId = it.id, audioIndex = audioIndex.takeIf { i -> i != NO_SOUND }, subtitleIndex = subtitleIndex, rememberAudio = false, rememberSubtitle = false))
    }

    // ---- When something goes wrong

    private fun onFailure(e: PlaybackException) {
        Log.w(TAG, "Playback failed: ${e.errorCodeName}", e)
        heldMs = now()
        when {
            local == null && isConnectionTrouble(e.cause) -> {
                // The loaders don't give up on the connection by themselves; if one does, wait for the server like for any other loss.
                load(now())
                lost = true
            }
            // Something else on the phone took the decoder. It's worth asking for once this is on screen (onScreen).
            e.errorCode == PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED ->
                if (onScreen) {
                    if (again()) load(now()) else fail("Something else on $device is using its video decoder.")
                }
            e.errorCode in 7_000..7_999 && engine.effects != null -> {
                pictureMode = PictureMode.Standard
                say("$theDevice can’t show that picture mode")
                swap(false)
                load(now())
            }
            // The sound's way out broke (headphones that went away, say): a new one usually works.
            e.errorCode in 5_000..5_999 && again() -> load(now())
            // One that says it takes this sound and doesn't.
            e.errorCode in 5_000..5_999 && engine.sound.untouched && !decoded -> {
                refused = true
                tracksChosen(true)
            }
            else -> anotherWay(
                decoding = e.errorCode in 4_000..5_999,
                why = when {
                    e.errorCode == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> "The server stopped sending the video."
                    local != null -> "$theDevice couldn’t play the downloaded file (error ${e.errorCode})."
                    else -> "$theDevice couldn’t play the video (error ${e.errorCode})."
                },
            )
        }
    }

    private var triedAgainAt = -AGAIN_MS

    /** Whether to try the same thing again: now and then, not over and over. */
    private fun again(): Boolean {
        val now = SystemClock.elapsedRealtime()
        if (now - triedAgainAt < AGAIN_MS) return false
        triedAgainAt = now
        return true
    }

    /**
     * A picture this phone has no decoder for is no error to the player, which leaves it out: sound
     * over black. The server can convert it.
     */
    private fun noPicture() {
        heldMs = now()
        player.stop()
        loading = true
        val why = if (local != null) "$theDevice can’t show this download’s format. It plays from the server when you’re connected." else "$theDevice can’t show this video’s format."
        if (local != null && alone) fail(why, lost = true) else anotherWay(decoding = true, why)
    }

    /** The video didn't play this way ([why]): back to what did, or the server converts it, or it's over. */
    private fun anotherWay(decoding: Boolean, why: String) {
        val jf = jf
        val it = item ?: return
        val played = plays != null
        if (undo()) {
            say("Couldn’t switch. $why")
            // The tracks of a converted stream are the server's work; any others are all in the file.
            if (plan?.method != PlayMethod.Transcode && convert == Convert.Needed && limit == null) return load(now())
        } else when {
            // A download that won't play may still come from the server, as it is or converted.
            local != null -> {
                convert = if (decoding) Convert.All else Convert.Needed
                saved = null
            }
            // The server forgot the stream it was converting (it restarted, say): it can make another.
            plan?.method == PlayMethod.Transcode && !decoding && (played || limit == null) && again() -> Unit
            // It says it makes something smaller, and nothing comes of it.
            limit != null -> asItIs()
            convert == Convert.All -> return fail(why)
            else -> convert = if (decoding || convert == Convert.Container) Convert.All else Convert.Container
        }
        if (jf == null) return fail(why)
        loader?.cancel()
        loader = viewModelScope.launch {
            try {
                stream(jf, it, source?.id)
            } catch (x: CancellationException) {
                throw x
            } catch (x: Exception) {
                fail(if (unreached(x)) why else x.message ?: why, lost = unreached(x))
            }
        }
    }

    /** Back to the tracks and the quality that played before the ones just chosen. False when it isn't about those. */
    private fun undo(): Boolean {
        val was = plays ?: return false
        val audio = was.audio != audioIndex
        val subtitle = was.subtitle != subtitleIndex
        val sized = was.limit != limit
        val sped = speed != 1f && !was.decoded
        plays = null
        if (!audio && !subtitle && !sized && !sped) return false
        if (sped) speed = 1f
        if (audio || subtitle) tried = Tried(audioIndex.takeIf { audio }, subtitleIndex.takeIf { subtitle })
        audioIndex = was.audio
        subtitleIndex = was.subtitle
        convert = was.convert
        limit = was.limit
        keeper.picked = was.picked
        if (sized) wholeUntil = FOR_GOOD
        showQuality()
        rememberTracks(audio, subtitle)
        return true
    }

    private fun unreached(e: Exception) = (e as? ApiException)?.status == 0

    private fun refusal(code: String) = when (code) {
        "NotAllowed" -> "Your account isn’t allowed to play this."
        "NoCompatibleStream" -> "The server couldn’t find a way to play this on $device."
        "RateLimitExceeded" -> "The server is busy. Try again in a moment."
        else -> "The server couldn’t play this ($code)."
    }

    // ---- The connection
    //
    // The loaders keep trying by themselves (Engine.kt, Patience), so nothing shows while there's
    // enough loaded. When it runs out, this finds out whether the server is there, says so if it
    // isn't, and carries on from the same place once it is.

    /** A loader couldn't reach the server lately. Set on a loading thread. */
    @Volatile private var lost = false
    /** The error on screen is about the connection, so it can go by itself. */
    private var lostAtStart = false
    /** Since when there has been nothing to play; 0 while there is. */
    private var dryMs = 0L
    private var waiting: Job? = null

    private fun dry() = local == null && heldMs == null && error == null && player.playbackState == Player.STATE_BUFFERING

    private fun watchConnection() {
        if (!dry()) return
        val now = SystemClock.elapsedRealtime()
        if (dryMs == 0L) dryMs = now
        if (waiting?.isActive == true || !lost && now - dryMs < QUIET_MS) return
        waiting = viewModelScope.launch { waitForServer() }
    }

    private suspend fun waitForServer() {
        val server = jf?.session?.server ?: return
        val since = SystemClock.elapsedRealtime()
        while (dry()) {
            val there = graph.http.answers(server)
            if (!dry()) return
            val now = SystemClock.elapsedRealtime()
            when {
                now - since > GIVE_UP_MS -> return fail(if (there) "The server took too long to send the video." else "The connection to the server was lost.", lost = true)
                !there -> {
                    reconnecting = true
                    withTimeoutOrNull(ASK_AGAIN_MS) { graph.connection.back.first() }
                }
                // There again, or there all along but nothing has come for long: over a new connection.
                reconnecting || now - dryMs > STALL_MS -> {
                    load(now())
                    // Loaded like that, it says so itself when it plays (onReady); until then it isn't asked again.
                    delay(RELOADS_IN_MS)
                }
                else -> delay(ASK_AGAIN_MS)
            }
        }
    }

    /** It plays, or something else does: no more waiting for the server. */
    private fun calm() {
        waiting?.cancel()
        waiting = null
        dryMs = 0
        lost = false
        reconnecting = false
    }

    // ---- A picture that stops moving while the player says it's playing

    /** The video waits for the player to be on show again, without a decoder and with nothing loaded. */
    private var resting = false

    /**
     * Pauses and lets go of everything it takes to play, on a TV that shows something else by now: many have a single
     * decoder for all apps, and little memory. It's all fetched again, at the same place, once the player is back ([onScreen]).
     */
    fun rest() {
        pause()
        resting = true
        if (error != null || playing == null) return
        heldMs = now()
        player.stop()
    }

    /** Whether the player is on show (also in picture-in-picture); set by the activity. */
    var onScreen = false
        set(v) {
            field = v
            if (v && resting) {
                resting = false
                if (error == null) load(now())
                return
            }
            // Its decoder was taken away while it was out of sight.
            if (v && player.playbackState == Player.STATE_IDLE && player.playerError?.errorCode == PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED) load(now())
        }

    private var lastProgress = -1L
    private var stillSince = 0L
    private var lastRecovery = 0L
    private var recoveries = 0

    /** Whether the system may show what plays, and steer it. */
    fun announced(on: Boolean) {
        PlaybackBus.player.value = session.takeIf { on }
    }

    /**
     * A phone's decoder, or the video effects behind the picture modes, can stop delivering frames
     * without an error: the picture freezes while the sound carries on. While the screen shows a
     * playing video, the decoder's frame count should keep climbing; if it stands still for 5 s
     * (the position, for sound only), a fresh player picks up from the same point. At most every
     * 30 s, and three times a title, so a video that really is that still isn't restarted forever.
     */
    private fun watchPicture() {
        val p = player
        val now = SystemClock.elapsedRealtime()
        if (!onScreen || !p.isPlaying || loading || error != null) {
            stillSince = now
            lastProgress = -1L
            return
        }
        val counters = if (p.videoFormat != null) p.videoDecoderCounters else null
        val progress = counters?.let { c ->
            c.ensureUpdated()
            c.renderedOutputBufferCount.toLong() + c.skippedOutputBufferCount + c.droppedBufferCount
        } ?: (p.currentPosition / 500)
        if (progress != lastProgress) {
            lastProgress = progress
            stillSince = now
            return
        }
        if (now - stillSince > 5_000 && now - lastRecovery > 30_000 && recoveries < 3) {
            lastRecovery = now
            stillSince = now
            recoveries++
            val at = now()
            Log.w(TAG, "The picture stopped at $at ms; a new player takes over there")
            swap(engine.effects != null)
            load(at)
        }
    }

    // ---- Picture modes (core/PictureMode.kt), a colour lookup table applied on the GPU

    private fun wantsEffects() = pictureMode != PictureMode.Standard && !pictureModeBlocked

    private fun videoEffects(): List<Effect> =
        if (pictureModeBlocked) emptyList() else listOfNotNull(pictureModeLut(pictureMode)?.let { SingleColorLut.createFromCube(it) })

    fun choosePictureMode(mode: PictureMode) {
        if (mode == pictureMode) return
        pictureMode = mode
        prefs.pictureMode = mode.name
        if (pictureModeBlocked) say("HDR video is shown as it is")
        when {
            engine.effects != null -> player.setVideoEffects(videoEffects())
            wantsEffects() && heldMs == null -> {
                // This player wasn't built with effects: a new one carries on from the same point.
                val at = now()
                swap(true)
                load(at)
            }
        }
    }

    private fun install(e: Engine) {
        engineState.value = e
        e.player.addListener(listener)
        e.player.addAnalyticsListener(formats)
        session = SessionPlayer(e.player, this).also { PlaybackBus.player.value = it }
    }

    /**
     * Another player takes over, built with or without video effects, with the same volume, speed and
     * tracks. The old one stops and lets go of the screen before it's released: released straight
     * away, a phone's hardware decoder can still hold the screen when the new player wants it, and
     * the picture freezes while the sound carries on.
     */
    private fun swap(effects: Boolean) {
        val old = engine
        val p = old.player
        p.removeListener(listener)
        p.removeAnalyticsListener(formats)
        p.stop()
        // Waits (up to 2 s) until the decoder has let go of the screen.
        runCatching { p.clearVideoSurface() }
        feed.clear()
        val e = Engine(getApplication(), if (effects) videoEffects() else null, feed, screen)
        e.player.volume = p.volume
        e.sound.decoded = decoded
        e.player.setPlaybackSpeed(speed)
        e.player.trackSelectionParameters = p.trackSelectionParameters
        e.player.videoChangeFrameRateStrategy = p.videoChangeFrameRateStrategy
        e.player.playWhenReady = p.playWhenReady
        install(e)
        old.release()
    }

    // ---- Subtitle files beside the video (SubtitleFile.kt)

    /** Those of this title, by where they are. What came is kept while it's open. */
    /** The fonts in the file that's on, by its address. */
    private var fonts: Pair<String, Fonts>? = null

    private val files = HashMap<Uri, SubtitleFile>()

    /** The ones beside the video that's on, by the number of their stream. */
    private val beside get() = playing?.beside.orEmpty()

    /** The file of the subtitles that are chosen, since when the video has played without them, and what has been said about that. */
    private var wordsOf: SubtitleFile? = null
    private var waitsSince = 0L
    private var saidOf: SubtitleFile.State? = null

    /** Text subtitles the server serves as separate files (§11: styled and switchable on the phone). */
    private fun servedSubtitles(jf: Jellyfin, src: MediaSource): Map<Int, SubtitleFile> = src.subtitleStreams.mapNotNull { s ->
        val address = s.deliveryUrl?.takeIf { s.deliveryMethod == "External" }?.let(jf::absolute)?.toHttpUrlOrNull() ?: return@mapNotNull null
        val ext = address.pathSegments.last().substringAfterLast('.', "").lowercase()
        subtitleFile(address.toString().toUri(), ext.ifEmpty { s.codec?.lowercase().orEmpty() }, s) {
            fetchSubtitles(graph.okForVideo, Request.Builder().url(address).headers(jf.signIn(address.toString()).toHeaders()).build())
        }
    }.toMap()

    /** The subtitle files saved with a download; the same ids as from the server, so track choices match. */
    private fun savedSubtitles(e: DownloadEntry, src: MediaSource): Map<Int, SubtitleFile> = e.subtitles.mapNotNull { saved ->
        val s = src.subtitleStreams.firstOrNull { it.index == saved.index } ?: return@mapNotNull null
        val f = File(e.folder, saved.file).takeIf { it.isFile } ?: return@mapNotNull null
        subtitleFile(f.toUri(), saved.file.substringAfterLast('.').lowercase(), s) { withContext(Dispatchers.IO) { runCatching { f.readBytes() }.getOrNull() } }
    }.toMap()

    private fun subtitleFile(address: Uri, format: String, s: MediaStream, read: suspend () -> ByteArray?): Pair<Int, SubtitleFile>? {
        val about = subtitleConfig(address, format, s) ?: return null
        return s.index to files.getOrPut(address) { SubtitleFile(about, viewModelScope, read) }
    }

    /**
     * Loads the file of the subtitles that are chosen, if they have one. One that the server has to read out of the whole
     * video first waits until that plays: it has enough to do until then.
     */
    private fun loadSubtitles() {
        val on = shown ?: return
        if (showing && styled && !subtitleStyle.styledToo) fonts?.second?.load(engine.ass.ass)
        val file = beside[on.index] ?: return
        if (showing || local != null || on.isExternal == true) file.load()
    }

    /** The video has what it needs to play. */
    private val showing get() = player.playbackState == Player.STATE_READY

    /** Says so when they take their time, or can't be had. */
    private fun watchSubtitles() {
        val file = beside[subtitleIndex]
        val now = SystemClock.elapsedRealtime()
        if (file !== wordsOf) {
            wordsOf = file
            waitsSince = now
            saidOf = null
        }
        val state = file?.state ?: return
        // Nobody misses the words of a video that isn't there yet.
        if (!showing && saidOf == null) waitsSince = now
        if (state == saidOf) return
        when (state) {
            SubtitleFile.State.Gone -> say("Couldn’t load those subtitles")
            SubtitleFile.State.Coming -> if (now - waitsSince > SLOW_MS) say("Loading subtitles…") else return
            else -> return
        }
        saidOf = state
    }

    private fun noFiles() {
        files.values.forEach { it.close() }
        files.clear()
        wordsOf = null
        fonts?.second?.close()
        fonts = null
        feed.fonts = null
    }

    private fun subtitleConfig(uri: Uri, format: String, s: MediaStream): MediaItem.SubtitleConfiguration? {
        val mime = when (format) {
            "srt", "subrip" -> MimeTypes.APPLICATION_SUBRIP
            "vtt", "webvtt" -> MimeTypes.TEXT_VTT
            "ass", "ssa" -> MimeTypes.TEXT_SSA
            "ttml" -> MimeTypes.APPLICATION_TTML
            else -> return null
        }
        return MediaItem.SubtitleConfiguration.Builder(uri)
            .setId("jf:${s.index}")
            .setMimeType(mime)
            .setLanguage(s.language)
            .setLabel(trackName(s, s.index).line)
            .setSelectionFlags(if (s.isForced == true) C.SELECTION_FLAG_FORCED else 0)
            .build()
    }

    // ---- Tracks

    /**
     * Puts the chosen Jellyfin streams onto ExoPlayer's tracks. Embedded tracks are matched by
     * order within their type; external subtitles by the id they were added with.
     */
    private fun applyTracks() {
        val src = source ?: return
        val tracks = player.currentTracks
        val groups = tracks.groups
        if (groups.isEmpty()) return
        if (tracks.containsType(C.TRACK_TYPE_VIDEO) && !tracks.isTypeSupported(C.TRACK_TYPE_VIDEO, true)) return noPicture()
        val b = player.trackSelectionParameters.buildUpon()

        var silent = false
        if (plan?.method != PlayMethod.Transcode) {
            val chosen = soundGroup(src, audioIndex)
            val plays = chosen?.isTrackSupported(0) != false
            if (plays && chosen != null) b.setOverrideForType(TrackSelectionOverride(chosen.mediaTrackGroup, 0))
            // Not one this phone can play: the server converts it. No other is heard in its place meanwhile.
            if (!plays && convert == Convert.Needed) {
                if (local != null && this.plays == null && alone) return makeDo()
                restream(Convert.Container)
            }
            silent = !plays || audioIndex == NO_SOUND
        }
        b.setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, silent)

        val sub = shown
        val text = groups.filter { it.type == C.TRACK_TYPE_TEXT }
        fun ids(g: Tracks.Group) = (0 until g.length).mapNotNull { g.getTrackFormat(it).id }
        val group = when {
            sub == null || burnedIn(sub) -> null
            local != null || sub.deliveryMethod != "External" -> match(
                text.filter { g -> ids(g).none { "jf:" in it } },
                src.subtitleStreams.filter { it.isExternal != true && it.deliveryMethod != "External" },
                sub.index,
            )
            else -> null
        } ?: text.firstOrNull { g -> sub != null && ids(g).any { it.endsWith("jf:${sub.index}") } }
        if (group != null) {
            b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
        } else {
            b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        }
        val params = b.build()
        if (params != player.trackSelectionParameters) player.trackSelectionParameters = params
    }

    /** The player's track for the sound at [index]. */
    private fun soundGroup(src: MediaSource, index: Int?): Tracks.Group? =
        match(player.currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }, src.fileAudio, index)

    /** A download whose sound this phone can't play, without a server to convert it: the same sound from another track, or the picture alone. */
    private fun makeDo() {
        val src = source ?: return
        audioIndex = standIn(src.fileAudio, audioIndex) { soundGroup(src, it.index)?.isTrackSupported(0) == true } ?: NO_SOUND
        convert = Convert.Needed
        plays = wanted
        if (audioIndex == NO_SOUND) say("$theDevice can’t play this sound without the server")
        applyTracks()
    }

    /** The player's track for the stream at [index]: by its place among the others, or by its number when some aren't in the player's list. */
    private fun match(groups: List<Tracks.Group>, streams: List<MediaStream>, index: Int?): Tracks.Group? {
        val i = streams.indexOfFirst { it.index == index }
        if (i < 0) return null
        if (groups.size == streams.size) return groups[i]
        return groups.firstOrNull { it.getTrackFormat(0).id?.substringAfterLast(':')?.toIntOrNull() == streams[i].index + 1 } ?: groups.getOrNull(i)
    }

    /** The video skips from one place to another, in ms. A little back is asking what they said there. */
    private fun skipped(from: Long, to: Long) {
        val src = source ?: return
        val on = said
        val until = saidUntil(from, to, on?.until) ?: return hush()
        if (on != null) {
            said = on.copy(until = until)
            return
        }
        // For one that's inside the video of the server's, and doesn't come with it, the server would have to read all of that.
        val index = saidIn(src.mediaStreams, audioIndex, subtitleIndex) { it.isWords && !burnedIn(it) && (local != null || it.isExternal == true || it.deliveryMethod != "External") } ?: return
        said = Said(index, until)
        loadSubtitles()
        applyTracks()
    }

    /** What was said has shown for long enough, or something else is wanted. */
    private fun hush() {
        if (said == null) return
        said = null
        applyTracks()
    }

    /** Drawn into the picture by the server. */
    private fun burnedIn(s: MediaStream?) = s?.deliveryMethod == "Encode"

    fun setAudio(index: Int) {
        tried = null
        if (index == audioIndex) return
        hush()
        audioIndex = index
        rememberTracks(audio = true)
        tracksChosen(convert != Convert.Needed || plan?.method == PlayMethod.Transcode)
    }

    fun setSubtitle(index: Int) {
        tried = null
        wordsOf = null
        hush()
        if (index == subtitleIndex) {
            // Asked for once more, for they couldn't be had.
            if (beside[index]?.state == SubtitleFile.State.Gone) loadSubtitles()
            return
        }
        val before = subtitleList.firstOrNull { it.index == subtitleIndex }
        val after = subtitleList.firstOrNull { it.index == index }
        subtitleIndex = index
        rememberTracks(subtitle = true)
        // The server draws these into the picture, so with or without them is another stream.
        tracksChosen(local == null && (burnedIn(before) || burnedIn(after)))
    }

    private fun tracksChosen(ask: Boolean) {
        // Still opening: it opens with these.
        if (plan == null) return
        chosenAt = SystemClock.elapsedRealtime()
        loadSubtitles()
        val it = item
        val jf = jf
        val (entry, file) = saved ?: (null to null)
        when {
            !ask -> applyTracks()
            // Back to the download, now that this phone can play what's chosen from it.
            it != null && jf != null && entry != null && file != null && playsFrom(entry) -> {
                loader?.cancel()
                convert = Convert.Needed
                playLocal(jf, it, entry, file)
            }
            // Whether the sound has to be converted is a new question for every track.
            else -> restream(if (convert == Convert.Container) Convert.Needed else convert)
        }
        if (started) report(PlaybackEvent.Progress, "timeupdate")
    }

    /** Another stream of the same video. What plays now plays on until the server has answered. */
    private fun restream(how: Convert) {
        val jf = jf ?: return
        val it = item ?: return
        convert = how
        loader?.cancel()
        loader = viewModelScope.launch {
            try {
                stream(jf, it, source?.id)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val why = e.message ?: "The server didn’t say why."
                // The one before still plays; without one there's nothing to go back to.
                if (undo() && heldMs == null) {
                    say("Couldn’t switch. $why")
                    plays = wanted
                    applyTracks()
                    // Something smaller may be had once the server is there again.
                    if (unreached(e)) wholeUntil = SystemClock.elapsedRealtime() + AGAIN_MS
                } else if (local != null && heldMs == null) makeDo()
                else fail(why, lost = unreached(e))
            }
        }
    }

    // ---- Another quality

    /** Which connection it comes over: Wi-Fi and mobile data aren't equally fast. */
    private val place get() = ready.way(jf)

    private fun showQuality() {
        quality = source?.takeIf { local == null }?.let { keeper.state(it, limit) }
        if (quality == null && sheet == SheetTab.Quality) sheet = SheetTab.Video
    }

    /** Picked in the player: for this one and the episodes after it, until the player is closed. */
    fun setQuality(q: Quality) {
        if (quality?.chosen == q) return
        keeper.picked = q
        wholeUntil = 0
        limitTo(source?.let { keeper.limitFor(place, it) })
    }

    /** At another quality, from where it is. What plays now plays on until the server has answered. */
    private fun limitTo(to: Limit?) {
        val same = to == limit
        limit = to
        showQuality()
        when {
            error != null -> retry()
            // Still opening: it opens with that.
            same || plan == null -> Unit
            else -> restream(if (asIs && convert == Convert.All) Convert.Needed else convert)
        }
    }

    /** The server makes nothing smaller of this video. */
    private fun asItIs() {
        limit = null
        wholeUntil = FOR_GOOD
        showQuality()
        // Auto says nothing of what it tries before there's a picture.
        if (pictured || keeper.chosen != Quality.Auto) say(NOT_CONVERTED)
    }

    /** Once a second: whether the connection keeps up with the video, and what then, when that's left to Marquee. */
    private fun keepUp() {
        val now = SystemClock.elapsedRealtime()
        val before = looked
        if (before != null && now - before.at < 1_000) return
        val src = source
        val came = arrivals
        if (src == null || came == null || loading || heldMs != null || asking || reconnecting || lost) {
            keeper.moved()
            looked = null
            return
        }
        val at = player.currentPosition
        looked = Seen(now, at, waited = buffering)
        val passed = (now - (before?.at ?: now)) / 1000.0
        val bits = came.perSecond(passed)
        if (limit != null) came.news()?.let(keeper::brings)
        showQuality()
        if (now < wholeUntil) return
        // Mobile data has a choice of its own, and it counts as soon as the phone is on that; a larger one only where
        // it has to load anyway (seekTo).
        val most = if (keeper.picked == null && keeper.chosen is Quality.Most) keeper.limitFor(place, src) else null
        val to = when {
            most != null && most.bitrate < (limit?.bitrate ?: Long.MAX_VALUE) -> most
            before == null || paused -> null
            else -> keeper.second(place, src, limit, Look(passed, (at - before.ms) / 1000.0, speed, (player.bufferedPosition - at) / 1000.0, before.waited, bits))
        } ?: return
        say(comingDown(to))
        limitTo(to)
    }

    fun cycleAudio() {
        val list = audioList
        if (list.size < 2) return say("Only one audio track")
        val i = (list.indexOfFirst { it.index == (tried?.audio ?: audioIndex) } + 1) % list.size
        setAudio(list[i].index)
        say("Audio: ${list.nameAt(i)}")
    }

    fun cycleSubtitles() {
        val list = subtitleList
        if (list.isEmpty()) return say("No subtitles")
        val i = list.indexOfFirst { it.index == (tried?.subtitle ?: subtitleIndex) } + 1
        setSubtitle(list.getOrNull(i)?.index ?: -1)
        say(if (i < list.size) "Subtitles: ${list.nameAt(i)}" else "Subtitles off")
    }

    /** Per-show choices (§8): only what the person changed is saved. */
    private fun rememberTracks(audio: Boolean = false, subtitle: Boolean = false) {
        val series = item?.seriesId ?: return
        if (!audio && !subtitle) return
        val streams = source?.mediaStreams.orEmpty()
        var m = prefs.tracks(series) ?: TrackMemory()
        if (audio) m = m.withAudio(streams, audioIndex)
        if (subtitle) m = m.withSubtitle(streams, subtitleIndex)
        prefs.setTracks(series, m)
    }

    // ---- What subtitles look like, and when they show

    fun styleSubtitles(style: SubtitleStyle) {
        prefs.subtitleStyle = style
        item?.keptUnder?.let { prefs.setTracks(it, (prefs.tracks(it) ?: TrackMemory()).withLook(style)) }
        showStyle(style)
    }

    private fun showStyle(style: SubtitleStyle) {
        if (style == subtitleStyle) return
        subtitleStyle = style
        feed.scale = style.size / 100f
        feed.plain = style.styledToo
        loadSubtitles()
        engine.scaleSubtitles()
    }

    /** [tenths] of a second later than the video. */
    fun delaySubtitles(tenths: Int) {
        subtitleDelay = tenths.coerceIn(-600, 600)
        feed.delayUs = subtitleDelay * 100_000L
    }

    /** The delay keys: a tenth of a second at a time, and it says where that is. */
    fun nudgeSubtitles(tenths: Int) {
        delaySubtitles(subtitleDelay + tenths)
        say("Subtitle delay ${delayLabel(subtitleDelay)}")
    }

    // ---- Controls

    private fun pausedChanged() {
        val now = !player.playWhenReady || player.playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE
        if (now == paused) return
        paused = now
        if (started) report(PlaybackEvent.Progress, if (now) "pause" else "unpause")
    }

    fun play() {
        if (player.playbackState == Player.STATE_ENDED) player.seekTo(0)
        player.play()
        // Already meant to play, but stopped by a call or another app: the listener has nothing new to say.
        pausedChanged()
    }

    fun pause() = player.pause()

    /** Play, from the system's controls, for a player that has stopped by itself. */
    fun revive() {
        if (error != null) retry() else if (player.playerError != null) load(now())
    }

    fun togglePlay() {
        if (error != null) return retry()
        if (paused) play() else pause()
    }

    private var burst = 0
    private var burstAt = 0L

    /** Counts the jumps back and forward, for the arrows that turn with them: whichever way one was asked for. */
    var jumpsBack by mutableIntStateOf(0)
        private set
    var jumpsOn by mutableIntStateOf(0)
        private set

    /** Seeks one after another in the same direction add up in what's said: "Forward 30 s". */
    fun seekBy(seconds: Int, side: Int = 0) {
        if (seconds < 0) jumpsBack++ else jumpsOn++
        val t = SystemClock.elapsedRealtime()
        burst = if (t - burstAt < BURST_MS && burst.sign == seconds.sign) burst + seconds else seconds
        burstAt = t
        skip(now() + seconds * 1000L)
        say("${if (seconds < 0) "Back" else "Forward"} ${span(abs(burst))}", side)
    }

    private fun skip(to: Long, picked: Boolean = false) {
        // (The tracks first: the player looks for their lines where it goes next.)
        if (heldMs == null) skipped(now(), to)
        seekTo(to, picked)
    }

    /** Where a finger or the arrows are taking the video, until it goes there. */
    val scrub = mutableStateOf<Long?>(null)
    private val steer = Steer(SystemClock::elapsedRealtime)
    private var arrival: Job? = null

    /** An arrow, pressed or [held] down (Steer.kt). The controls come once it's about the timeline. */
    fun steer(seconds: Int, held: Boolean = false) {
        val by = seconds * 1000L
        val to = when {
            durationMs <= 0 || error != null -> return if (held) Unit else seekBy(seconds)
            held -> steer.hold(by, scrub.value, now(), durationMs)
            else -> steer.press(by, scrub.value, now(), durationMs) ?: return seekBy(seconds)
        }
        // The timeline says it now.
        poke()
        note = null
        scrub.value = to
        arrival?.cancel()
        arrival = viewModelScope.launch {
            delay(if (held) HELD_MS else REST_MS)
            arrive()
        }
    }

    /** The video goes where the arrows lead. False when they aren't leading anywhere. */
    fun arrive(): Boolean {
        val to = scrub.value
        if (!letGo() || to == null) return false
        skip(to, picked = true)
        poke()
        return true
    }

    /** The arrows lead nowhere any more, and the video stays where it is. */
    fun letGo(): Boolean {
        val on = arrival ?: return false
        arrival = null
        scrub.value = null
        on.cancel()
        return true
    }

    /** [picked] on the timeline: a place that isn't loaded begins at the key frame before it, which is also the picture that showed there (§8). */
    fun seekTo(ms: Long, picked: Boolean = false) {
        val to = ms.coerceAtLeast(0).let { if (durationMs > 0) it.coerceAtMost(durationMs) else it }
        if (heldMs != null) {
            heldMs = to
            moved = true
        } else {
            // Where it has to load anyway it comes as good as it can be had by now.
            val here = to in max(begunAt, player.currentPosition - engine.behindUs(playing?.bits) / 1000)..player.bufferedPosition
            if (!here) begunAt = to
            val better = if (here) null else limit?.let { l -> source?.let { keeper.better(place, it, l) } }
            // What it waits for there says nothing about the connection yet.
            keeper.moved()
            looked = null
            val quick = picked && !here && local == null && plan?.method == PlayMethod.DirectPlay
            player.setSeekParameters(if (quick) toKey(player.currentPosition, to) else SeekParameters.EXACT)
            player.seekTo(to)
            if (better != null) limitTo(better.limit)
        }
        positionMs = to
        updatePrompt()
    }

    fun chapter(forward: Boolean) {
        val at = now() / 1000.0
        val starts = chapterStarts(chapters)
        val to = if (forward) nextChapter(starts, at) ?: return say("Last chapter") else previousChapter(starts, at)
        seekTo((to * 1000).toLong())
        val name = chapterAt(chapters, to)
        if (name.isNotEmpty() && starts.size > 1) say(name)
    }

    /** The Next button: the next episode, or the next chapter of something with none. */
    fun forwardOne() = if (next != null) playNext() else chapter(true)

    fun changeSpeed(to: Float) {
        speed = to
        // Untouched sound has to be decoded for that, and may go out untouched again afterwards.
        val anew = if (to != 1f) engine.sound.untouched else plays?.decoded == true && limit == null && SoundOutput.takes(getApplication(), soundIn(source))
        if (anew) return tracksChosen(true)
        engine.sound.decoded = decoded
        player.setPlaybackSpeed(to)
        plays = plays?.copy(decoded = decoded)
    }

    /** Player-only mute; the phone's own volume is left alone. */
    var muted by mutableStateOf(false)
        private set

    fun toggleMute() {
        // A TV's sound may be its receiver's, where only the TV's own mute gets to.
        if (getApplication<Application>().isTv) return getApplication<Application>().getSystemService(AudioManager::class.java).adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, AudioManager.FLAG_SHOW_UI)
        muted = !muted
        player.volume = if (muted) 0f else 1f
        say(if (muted) "Muted" else "Sound on")
    }

    fun changeFit(to: Boolean) {
        if (to == fit) return
        fit = to
        prefs.fitToScreen = to
        say(if (to) "Fit to screen" else "Fill screen")
    }

    fun toggleFit() = changeFit(!fit)

    // ---- Skipping (core/Segments.kt)

    private fun updatePrompt() {
        if (error != null || finished || heldMs != null && item == null) {
            prompt = SegmentAction.None
            return
        }
        val action = segmentAt(positionMs / 1000.0, durationMs / 1000.0, segments, prefs.skip, next != null, skipped)
        prompt = when (action) {
            is SegmentAction.Auto -> {
                skipped += action.seg.key
                skipTo(action.seg)
                SegmentAction.None
            }
            is SegmentAction.AutoNext -> {
                skipped += action.seg.key
                if (!stay) return playNext()
                SegmentAction.None
            }
            SegmentAction.Next -> if (stay) SegmentAction.None else action
            else -> action
        }
    }

    fun skip() {
        skipTo((prompt as? SegmentAction.Button ?: return).seg)
    }

    private fun skipTo(seg: Segment) {
        seekTo((seg.end * 1000).toLong())
        say(seg.type.skipped)
    }

    /** Whether a button is offered that Enter presses. */
    val canConfirm: Boolean get() = prompt is SegmentAction.Button || prompt == SegmentAction.Next && next != null

    /** What Enter does: the button that's offered. False when there's none. */
    fun confirm(): Boolean {
        if (!canConfirm) return false
        if (prompt is SegmentAction.Button) skip() else playNext()
        return true
    }

    // ---- Words on the screen

    private var noteId = 0L

    fun say(text: String, side: Int = 0) {
        note = Note(++noteId, text, side)
    }

    fun clearNote(id: Long) {
        if (note?.id == id) note = null
    }

    fun toggleStats() {
        stats = if (stats == null) statsLines() else null
    }

    private fun statsLines(): List<String> {
        val p = player
        val src = source
        val sound = src?.audioStreams?.firstOrNull { it.index == audioIndex }
        val counters = p.videoDecoderCounters?.also { it.ensureUpdated() }
        fun line(name: String, vararg parts: String?) = parts.filter { !it.isNullOrEmpty() }.joinToString(" · ").ifEmpty { null }?.let { "$name: $it" }
        val burned = burnedIn(src?.subtitleStreams?.firstOrNull { it.index == subtitleIndex })
        val made = local == null && plan?.method == PlayMethod.Transcode && (limit != null || !onlySound(src, convert, burned))
        return listOfNotNull(
            "Playback: " + howItPlays(src, plan, local != null, convert, burned, limit),
            "Picture: " + pictureLine(videoSize.takeIf { it.width > 0 }?.let { "${it.width}×${it.height}" }, src?.videoStream, made),
            line("Audio", codecName(sound?.codec, sound?.profile), channelsName(sound?.channels), languageName(sound?.language), "untouched".takeIf { engine.sound.untouched }) ?: if (audioIndex == NO_SOUND) "Audio: None" else "Audio: Default",
            line("File", src?.container?.uppercase(), src?.bitrate?.let { english("%.1f Mbps", it / 1e6) }),
            english("Buffered ahead: %.1f s", (bufferedMs - positionMs).coerceAtLeast(0) / 1000.0),
            counters?.let { "Dropped frames: ${it.droppedBufferCount} of ${it.renderedOutputBufferCount + it.droppedBufferCount}" },
            "Picture mode: ${if (pictureModeBlocked) "Standard (HDR)" else pictureMode.label}",
        )
    }

    /** The wide picture of an episode, for Up Next. */
    fun artOf(it: Item): Art? = jf?.landscape(it)

    /** For what the server gives only to someone signed in. */
    val authorization: String get() = jf?.authorization.orEmpty()

    /** Address of one sheet of preview pictures, or null when there are none. */
    fun trickplayUrl(sheet: Int): String? {
        val t = thumbs ?: return null
        val id = item?.id ?: return null
        return jf?.trickplaySheet(id, t.sourceId, t.info.width, sheet)
    }

    // ---- What the server hears (§8): start, every 10 s, pause, seek, tracks and stop, in that order

    private fun report(event: PlaybackEvent, eventName: String? = null, regular: Boolean = false): Job? {
        val jf = jf ?: return null
        val it = item ?: return null
        val src = source ?: return null
        val body = PlaybackReport(
            itemId = it.id,
            mediaSourceId = src.id,
            playSessionId = playSessionId,
            positionTicks = now() * 10_000,
            isPaused = paused,
            isMuted = muted,
            playMethod = plan?.method?.wire ?: PlayMethod.DirectPlay.wire,
            audioStreamIndex = audioIndex.takeIf { it != NO_SOUND },
            subtitleStreamIndex = subtitleIndex,
            eventName = eventName,
        )
        // A download also keeps its place on the phone, for watching without a connection.
        val saved = graph.downloads.entry(it.id) != null
        if (saved) graph.downloads.savePosition(it.id, body.positionTicks)
        return reports.add(regular) { if (jf.report(event, body) && saved) graph.downloads.markSynced(it.id, body.positionTicks) }
    }

    override fun onCleared() {
        // Closed some other way than stop() (by the system): the server and the screens still hear.
        if (!finished) close()
        if (PlaybackBus.player.value === session) PlaybackBus.player.value = null
        // What was picked here goes with the player.
        keeper.picked = null
        engine.release()
    }

    private companion object {
        /** A download plays without its sound: this phone can't play it, and there's no server to convert it. */
        const val NO_SOUND = -1

        const val TAG = "MarqueePlayer"
        const val TICK_MS = 250L
        const val REPORT_MS = 10_000L

        /** How long a download this phone can't play waits for the server to convert it. */
        const val CONVERT_WAIT_MS = 4_000L

        /** How long a receiver may take to be back, once the TV shows a picture again. */
        const val RECEIVER_MS = 3_000L

        /** When subtitles haven't come for so long, it says that they're on their way. */
        const val SLOW_MS = 1_500L

        /** How long the arrows rest before the video goes where they lead; a little longer once one was held, which is seldom right the first time. */
        const val REST_MS = 500L
        const val HELD_MS = 800L

        /** Seeks closer together than this add up. */
        const val BURST_MS = 900L

        /** Nothing to play for this long: is the server still there? */
        const val QUIET_MS = 5_000L

        /** It's there, but nothing has come for this long: the stream is asked for again. */
        const val STALL_MS = 25_000L

        /** How long to keep trying to reach a server that's gone. */
        const val GIVE_UP_MS = 120_000L
        const val ASK_AGAIN_MS = 2_000L
        const val RELOADS_IN_MS = 15_000L

        /** How long other tracks have to play before they count as working. */
        const val SETTLED_MS = 3_000L

        /** The same thing is tried again at most this often. */
        const val AGAIN_MS = 30_000L
        const val FOR_GOOD = Long.MAX_VALUE
    }
}

/** "+0.3 s", "-1.0 s", "0 s". */
fun delayLabel(tenths: Int): String =
    if (tenths == 0) "0 s" else (if (tenths > 0) "+" else "-") + english("%.1f s", abs(tenths) / 10.0)
