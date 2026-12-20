package io.github.godyeh.marquee.player

import android.app.Application
import android.os.SystemClock
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import io.github.godyeh.marquee.core.nextDownloadedEpisode
import io.github.godyeh.marquee.core.DownloadEntry
import androidx.media3.datasource.DefaultDataSource
import android.net.Uri
import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.core.net.toUri
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.effect.SingleColorLut
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import io.github.peerless2012.ass.media.AssHandler
import io.github.peerless2012.ass.media.kt.withAssMkvSupport
import io.github.peerless2012.ass.media.kt.withAssSupport
import io.github.peerless2012.ass.media.parser.AssSubtitleParserFactory
import io.github.peerless2012.ass.media.type.AssRenderType
import androidx.media3.exoplayer.source.MediaSource as ExoSource
import io.github.godyeh.marquee.MarqueeApp
import io.github.godyeh.marquee.core.ITEM_FIELDS
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.MediaSource
import io.github.godyeh.marquee.core.MediaStream
import io.github.godyeh.marquee.core.PictureMode
import io.github.godyeh.marquee.core.PlayMethod
import io.github.godyeh.marquee.core.PlaybackEvent
import io.github.godyeh.marquee.core.PlaybackReport
import io.github.godyeh.marquee.core.Prompt
import io.github.godyeh.marquee.core.Segments
import io.github.godyeh.marquee.core.StreamPlan
import io.github.godyeh.marquee.core.TICKS_PER_SECOND
import io.github.godyeh.marquee.core.Thumbs
import io.github.godyeh.marquee.core.TrackMemory
import io.github.godyeh.marquee.core.isHdr
import io.github.godyeh.marquee.core.pickAudio
import io.github.godyeh.marquee.core.pickSubtitle
import io.github.godyeh.marquee.core.pictureModeLut
import io.github.godyeh.marquee.core.playbackInfoRequest
import io.github.godyeh.marquee.core.playerTitles
import io.github.godyeh.marquee.core.promptAt
import io.github.godyeh.marquee.core.segmentsFrom
import io.github.godyeh.marquee.core.streamPlan
import io.github.godyeh.marquee.core.thumbsFor
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** On-screen feedback for every change (§8): seek amount, volume, mute, track changes. */
data class Feedback(val id: Long, val text: String)

/**
 * Everything the player does: asks Jellyfin how to play, runs ExoPlayer, maps Jellyfin's audio and
 * subtitle choices onto ExoPlayer's tracks, reports progress, and finds the next episode.
 */
@OptIn(UnstableApi::class)
class PlayerModel(app: Application) : AndroidViewModel(app) {
    private val graph = (app as MarqueeApp).graph
    private var jf: Jellyfin? = null

    /**
     * Rebuilt when a picture mode needs ExoPlayer's video effects and the running player wasn't
     * set up with them (it only can be before it first plays), so the screen and media session
     * follow this.
     */
    private val playerState = mutableStateOf<ExoPlayer?>(null)
    val player: ExoPlayer get() = playerState.value!!

    /**
     * Draws ASS and SSA subtitles with libass, the way their makers styled and placed them, like the
     * desktop and web players (§11). Each player has its own; the screen puts its view over the video.
     */
    private val assState = mutableStateOf<AssHandler?>(null)
    val ass: AssHandler? get() = assState.value
    /** Whether the running player was built with video effects (it applies the picture mode). */
    private var hasEffects = false
    /** Makes the playing video's source again, for a rebuilt player to carry on from. */
    private var makeSource: (() -> ExoSource)? = null

    var item by mutableStateOf<Item?>(null)
        private set
    var source by mutableStateOf<MediaSource?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var loading by mutableStateOf(true)
        private set
    var audioIndex by mutableStateOf<Int?>(null)
        private set
    /** -1 = subtitles off. */
    var subtitleIndex by mutableStateOf(-1)
        private set
    var segments by mutableStateOf(Segments())
        private set
    var next by mutableStateOf<Item?>(null)
        private set
    var thumbs by mutableStateOf<Thumbs?>(null)
        private set
    var positionMs by mutableLongStateOf(0L)
        private set
    var durationMs by mutableLongStateOf(0L)
        private set
    /** How far the player has loaded, for the timeline. */
    var bufferedMs by mutableLongStateOf(0L)
        private set
    var playing by mutableStateOf(false)
        private set
    var buffering by mutableStateOf(false)
        private set
    var fit by mutableStateOf(graph.prefs.fitToScreen)
        private set
    var pictureMode by mutableStateOf(PictureMode.from(graph.prefs.pictureMode))
        private set
    /** HDR video is shown as it is, whatever the picture mode. */
    val pictureModeBlocked: Boolean get() = pictureMode != PictureMode.Standard && source?.isHdr() == true
    var feedback by mutableStateOf<Feedback?>(null)
        private set
    var finished by mutableStateOf(false)
        private set

    /** Controls show on any input and hide 2.8 s later while playing (§8). */
    var controlsVisible by mutableStateOf(true)
        private set
    /** Goes up on every input, so the hide timer restarts. */
    var inputTick by mutableLongStateOf(0L)
        private set
    val controlsHidden: Boolean get() = !controlsVisible

    fun poke() {
        controlsVisible = true
        inputTick++
    }

    fun hideControls() {
        controlsVisible = false
    }

    fun toggleControls() {
        if (controlsVisible) hideControls() else poke()
    }

    /** Player-only mute; the phone's own volume is left alone. */
    var muted by mutableStateOf(false)
        private set

    fun toggleMute() {
        muted = !muted
        player.volume = if (muted) 0f else 1f
        say(if (muted) "Muted" else "Sound on")
    }

    val titles: Pair<String, String> get() = item?.let { playerTitles(it) } ?: ("" to "")
    val audioList: List<MediaStream> get() = source?.audioStreams.orEmpty()
    val subtitleList: List<MediaStream> get() = source?.subtitleStreams.orEmpty()
    val prompt: Prompt get() = promptAt(positionMs / 1000.0, durationMs / 1000.0, segments, next != null)

    private var request: PlayRequest? = null
    private var plan: StreamPlan? = null
    private var playSessionId: String? = null
    private var started = false
    private var triedTranscode = false
    private var feedbackId = 0L
    private var ticker: Job? = null
    private var reporter: Job? = null
    private var loader: Job? = null
    /** The download playing, when it plays from the phone. */
    private var local: DownloadEntry? = null

    private val listener = object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                playing = isPlaying
                if (started) report(PlaybackEvent.Progress, eventName = if (isPlaying) "unpause" else "pause")
            }

            override fun onPlaybackStateChanged(state: Int) {
                buffering = state == Player.STATE_BUFFERING
                if (state == Player.STATE_READY && !started) {
                    started = true
                    report(PlaybackEvent.Start)
                    startReporter()
                }
                if (state == Player.STATE_ENDED) onEnded()
            }

            override fun onTracksChanged(tracks: Tracks) {
                applyTracks()
            }

            override fun onPlayerError(e: PlaybackException) {
                onPlaybackError(e)
            }
        }

    init {
        playerState.value = buildPlayer(effects = pictureMode != PictureMode.Standard)
        PlaybackBus.player.value = player
        ticker = viewModelScope.launch {
            while (isActive) {
                positionMs = player.currentPosition.coerceAtLeast(0)
                bufferedMs = player.bufferedPosition.coerceAtLeast(0)
                durationMs = player.duration.takeIf { it != C.TIME_UNSET } ?: ((source?.runTimeTicks ?: item?.runTimeTicks ?: 0L) / 10_000)
                watchForStall()
                delay(250)
            }
        }
    }

    // ---- Starting

    fun start(req: PlayRequest) {
        if (req == request && loading && error == null) return
        // Opened again for what's already here (Resume on its page): carry on instead of ignoring it.
        if (req == request && item != null && !finished && error == null && !loading) {
            if (player.playbackState == Player.STATE_IDLE) retry() else player.play()
            poke()
            return
        }
        // Something else replaces what was playing: that one stops properly first.
        if (started) endedAfter(report(PlaybackEvent.Stopped))
        started = false
        finished = false
        triedTranscode = false
        recoveries = 0
        segments = Segments()
        next = null
        request = req
        val session = graph.sessions.load() ?: run { error = "You're not signed in."; return }
        jf = graph.jellyfin(session)
        load(req)
    }

    private fun load(req: PlayRequest, keepPositionMs: Long? = null) {
        val jf = jf ?: return
        loading = true
        error = null
        // One load at a time: a newer request wins over one still asking the server.
        loader?.cancel()
        loader = viewModelScope.launch {
            try {
                // A download plays from the phone, with or without a connection; the server, if it
                // answers in time, brings the latest details (resume point, watched).
                val wanted = { e: DownloadEntry -> req.mediaSourceId == null || req.mediaSourceId == e.sourceId }
                val saved = graph.downloads.playable(req.itemId)?.takeIf { (e, _) -> wanted(e) }
                var it = if (saved != null) fresh(jf, req.itemId) ?: saved.first.item else jf.item(req.itemId, "$ITEM_FIELDS,Chapters,Trickplay")
                // A kept answer (see data/Offline.kt) means the server didn't reply.
                val online = !graph.connection.offline && (saved == null || it !== saved.first.item)
                it = resolvePlayable(jf, it)
                val local = saved ?: graph.downloads.playable(it.id)?.takeIf { (e, _) -> wanted(e) }
                val memory = it.seriesId?.let { s -> graph.prefs.tracks(s) }
                // Where it was left on this phone counts when the server hasn't heard about it yet.
                val localTicks = local?.first?.takeIf { e -> e.unsynced || !online }?.positionTicks
                val resumeTicks = localTicks ?: it.resumeTicks
                val startTicks = when {
                    keepPositionMs != null -> keepPositionMs * 10_000
                    req.fromStart -> 0L
                    resumeTicks > 30 * TICKS_PER_SECOND -> resumeTicks
                    else -> 0L
                }
                val firstSource = local?.first?.source
                    ?: it.mediaSources.firstOrNull { s -> s.id == req.mediaSourceId } ?: it.mediaSources.firstOrNull()
                val streams = firstSource?.mediaStreams.orEmpty()
                val audio = req.audioIndex ?: pickAudio(streams, memory) ?: firstSource?.defaultAudioStreamIndex
                val sub = req.subtitleIndex ?: pickSubtitle(streams, memory) ?: firstSource?.defaultSubtitleStreamIndex ?: -1
                rememberTracks(it, streams, audio, sub, req.rememberAudio, req.rememberSubtitle)

                item = it
                audioIndex = audio
                subtitleIndex = sub
                if (local != null) playLocal(jf, it, local.first, local.second, startTicks, online)
                else prepare(jf, it, req.mediaSourceId ?: firstSource?.id, startTicks, forceTranscode = false)
                launch { segments = runCatching { segmentsFrom(jf.segments(it.id)) }.getOrDefault(Segments()) }
                launch {
                    next = when {
                        it.type != "Episode" -> null
                        // Without a connection, Up Next is the next episode on the phone.
                        !online && local != null -> nextDownloadedEpisode(graph.downloads.entries, it)
                        else -> runCatching { jf.nextEpisode(it) }.getOrNull() ?: nextDownloadedEpisode(graph.downloads.entries, it)
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = e.message ?: "Couldn't play this title."
                loading = false
            }
        }
    }

    /** The title's details from the server, or null if it doesn't answer within 4 s. */
    private suspend fun fresh(jf: Jellyfin, id: String): Item? = withTimeoutOrNull(4_000) {
        try {
            jf.item(id, "$ITEM_FIELDS,Chapters,Trickplay")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
    }

    /** A show or season plays its next episode (or its first). */
    private suspend fun resolvePlayable(jf: Jellyfin, it: Item): Item {
        val ep = when (it.type) {
            "Series" -> jf.nextUp(1, it.id).items.firstOrNull()
                ?: jf.seasons(it.id).items.firstOrNull { s -> s.indexNumber != 0 }?.let { s -> jf.episodes(it.id, s.id).items.firstOrNull() }
            "Season" -> it.seriesId?.let { s -> jf.episodes(s, it.id).items.let { eps -> eps.firstOrNull { e -> !e.played } ?: eps.firstOrNull() } }
            else -> return it
        } ?: throw IllegalStateException("There's nothing to play here yet.")
        return jf.item(ep.id, "$ITEM_FIELDS,Chapters,Trickplay")
    }

    private suspend fun prepare(jf: Jellyfin, it: Item, sourceId: String?, startTicks: Long, forceTranscode: Boolean) {
        var req: JsonObject = playbackInfoRequest(jf.session.userId, graph.caps, sourceId, startTicks, audioIndex, subtitleIndex.takeIf { s -> s >= 0 })
        if (forceTranscode) req = JsonObject(req + mapOf("EnableDirectPlay" to JsonPrimitive(false), "EnableDirectStream" to JsonPrimitive(false)))
        val info = jf.playbackInfo(it.id, req)
        info.errorCode?.let { code -> throw IllegalStateException(playbackError(code)) }
        val src = info.mediaSources.firstOrNull { s -> s.id == sourceId } ?: info.mediaSources.firstOrNull()
            ?: throw IllegalStateException("This title has no playable file.")
        val p = streamPlan(jf, it.id, src, info.playSessionId)
        source = src
        plan = p
        playSessionId = info.playSessionId
        thumbs = thumbsFor(it, src.id)

        val (title, sub) = playerTitles(it)
        val builder = MediaItem.Builder()
            .setUri(p.url)
            .setMediaId(it.id)
            .setMediaMetadata(
                MediaMetadata.Builder().setTitle(title).setSubtitle(sub).setArtist(sub)
                    .setArtworkUri(jf.backdrop(it, 960)?.toUri()).build(),
            )
            .setSubtitleConfigurations(externalSubtitles(jf, src))
        if (p.isHls) builder.setMimeType(MimeTypes.APPLICATION_M3U8)

        val data = OkHttpDataSource.Factory(graph.ok).setDefaultRequestProperties(mapOf("Authorization" to jf.authorization))
        local = null
        play(builder.build(), data, startTicks / 10_000)
    }

    /** Plays a download from the phone's storage, with the subtitles saved beside it. */
    private fun playLocal(jf: Jellyfin, it: Item, e: DownloadEntry, file: File, startTicks: Long, online: Boolean) {
        val src = e.source ?: throw IllegalStateException("This download has no video.")
        source = src
        plan = StreamPlan(file.toUri().toString(), PlayMethod.DirectPlay, false)
        playSessionId = null
        // Trickplay pictures come from the server.
        thumbs = if (online) thumbsFor(it, src.id) else null
        local = e
        val (title, sub) = playerTitles(it)
        val mediaItem = MediaItem.Builder()
            .setUri(file.toUri())
            .setMediaId(it.id)
            .setMediaMetadata(
                MediaMetadata.Builder().setTitle(title).setSubtitle(sub).setArtist(sub)
                    .setArtworkUri(graph.downloads.artFile(e)?.toUri() ?: jf.backdrop(it, 960)?.toUri()).build(),
            )
            .setSubtitleConfigurations(savedSubtitles(e, src))
            .build()
        play(mediaItem, DefaultDataSource.Factory(getApplication()), startTicks / 10_000)
    }

    private fun play(mediaItem: MediaItem, data: DataSource.Factory, startMs: Long) {
        val make = { sourceFactory(data).createMediaSource(mediaItem) }
        makeSource = make
        // The effects go only on SDR video with a picture mode; anything else plays as it always has.
        if (wantsEffects() != hasEffects) swapPlayer(wantsEffects())
        else if (hasEffects) player.setVideoEffects(videoEffects())
        player.setMediaSource(make(), startMs)
        player.prepare()
        player.playWhenReady = true
        loading = false
    }

    // ---- Picture mode (core/PictureMode.kt), applied as a colour lookup table on the GPU

    /** Reads the media with libass's extractor and parser, so ASS tracks reach the current player's libass. */
    private fun sourceFactory(data: DataSource.Factory): DefaultMediaSourceFactory {
        val ass = assState.value!!
        val parsers = AssSubtitleParserFactory(ass)
        return DefaultMediaSourceFactory(data, DefaultExtractorsFactory().withAssMkvSupport(parsers, ass))
            .setSubtitleParserFactory(parsers)
    }

    private fun buildPlayer(effects: Boolean): ExoPlayer {
        // Drawn on its own thread into a view over the video, which keeps HDR and the picture modes' effects.
        val ass = AssHandler(AssRenderType.OVERLAY_OPEN_GL)
        val p = ExoPlayer.Builder(getApplication(), StackingRenderersFactory(getApplication()).withAssSupport(ass))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build()
        ass.init(p)
        assState.value = ass
        p.addListener(listener)
        // ExoPlayer sets up its video effects only if it has them before it first prepares.
        if (effects) p.setVideoEffects(videoEffects())
        hasEffects = effects
        return p
    }

    private fun wantsEffects() = pictureMode != PictureMode.Standard && !pictureModeBlocked

    private fun videoEffects(): List<Effect> =
        if (pictureModeBlocked) emptyList() else listOfNotNull(pictureModeLut(pictureMode)?.let { SingleColorLut.createFromCube(it) })

    /**
     * Replaces the player with one built with or without video effects, keeping its volume and track
     * choices. The old one stops and lets go of the screen before it's released: released straight
     * away, a phone's hardware decoder can still hold the screen when the new player wants it, and
     * the picture freezes while the sound carries on.
     */
    private fun swapPlayer(effects: Boolean) {
        val old = player
        val oldAss = assState.value
        old.removeListener(listener)
        old.stop()
        // Waits (up to 2 s) until the decoder has let go of the screen.
        runCatching { old.clearVideoSurface() }
        val p = buildPlayer(effects)
        p.volume = old.volume
        p.trackSelectionParameters = old.trackSelectionParameters
        playerState.value = p
        if (PlaybackBus.player.value === old) PlaybackBus.player.value = p
        old.release()
        oldAss?.release()
    }

    // ---- Stalls: a picture or position that stops moving while the player says it's playing

    /** Whether the player screen is on show (also in picture-in-picture); set by the activity. */
    var onScreen = false

    private var lastProgress = -1L
    private var stalledSince = 0L
    private var lastRecovery = 0L
    private var recoveries = 0

    /**
     * A phone's decoder, or the video effects behind the picture modes, can stop delivering frames
     * without an error: the picture freezes while the sound carries on. While the screen shows a
     * playing video, the decoder's frame count should keep climbing; if it stands still for 5 s
     * (the position, for sound only), a fresh player picks up from the same point. At most every
     * 30 s, and three times a title, so a video that really is that still isn't restarted forever.
     */
    private fun watchForStall() {
        val p = player
        val now = SystemClock.elapsedRealtime()
        if (!onScreen || !p.isPlaying || loading || error != null) {
            stalledSince = now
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
            stalledSince = now
            return
        }
        if (now - stalledSince > 5_000 && now - lastRecovery > 30_000 && recoveries < 3) {
            lastRecovery = now
            stalledSince = now
            recoveries++
            recoverFromStall()
        }
    }

    private fun recoverFromStall() {
        val make = makeSource ?: return
        val pos = player.currentPosition
        android.util.Log.w("MarqueePlayer", "Playback stalled at $pos ms; restarting the player there")
        swapPlayer(hasEffects)
        player.setMediaSource(make(), pos)
        player.prepare()
        player.playWhenReady = true
    }

    fun choosePictureMode(mode: PictureMode) {
        if (mode == pictureMode) return
        pictureMode = mode
        graph.prefs.pictureMode = mode.name
        say(if (pictureModeBlocked) "HDR video is shown as it is" else "Picture: ${mode.label}")
        when {
            hasEffects -> player.setVideoEffects(videoEffects())
            wantsEffects() -> makeSource?.let { make ->
                // This player wasn't built with effects: a new one carries on from the same point.
                val pos = player.currentPosition
                val play = player.playWhenReady
                swapPlayer(true)
                player.setMediaSource(make(), pos)
                player.prepare()
                player.playWhenReady = play
            }
        }
    }

    private fun playbackError(code: String) = when (code) {
        "NotAllowed" -> "Your account isn't allowed to play this."
        "NoCompatibleStream" -> "The server couldn't find a way to play this on this phone."
        "RateLimitExceeded" -> "The server is busy. Try again in a moment."
        else -> "The server couldn't play this ($code)."
    }

    /** Text subtitles the server serves as separate files (§11: styled and switchable on the phone). */
    private fun externalSubtitles(jf: Jellyfin, src: MediaSource): List<MediaItem.SubtitleConfiguration> =
        src.subtitleStreams.mapNotNull { s ->
            val url = s.deliveryUrl?.takeIf { s.deliveryMethod == "External" } ?: return@mapNotNull null
            val ext = url.toUri().lastPathSegment?.substringAfterLast('.', "")?.lowercase().orEmpty()
            subtitleConfig(jf.absolute(url).toUri(), ext.ifEmpty { s.codec?.lowercase().orEmpty() }, s)
        }

    /** The subtitle files saved with a download; the same ids as from the server, so track choices match. */
    private fun savedSubtitles(e: DownloadEntry, src: MediaSource): List<MediaItem.SubtitleConfiguration> =
        e.subtitles.mapNotNull { saved ->
            val s = src.subtitleStreams.firstOrNull { it.index == saved.index } ?: return@mapNotNull null
            val f = File(e.folder, saved.file).takeIf { it.isFile } ?: return@mapNotNull null
            subtitleConfig(f.toUri(), saved.file.substringAfterLast('.').lowercase(), s)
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
            .setLabel(s.label)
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
        val b = player.trackSelectionParameters.buildUpon()
        val transcoding = plan?.method == PlayMethod.Transcode

        if (!transcoding) {
            val groups = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
            val embedded = src.audioStreams.filter { it.isExternal != true }
            val i = embedded.indexOfFirst { it.index == audioIndex }
            if (i in groups.indices) b.setOverrideForType(TrackSelectionOverride(groups[i].mediaTrackGroup, 0))
        }

        val sub = src.subtitleStreams.firstOrNull { it.index == subtitleIndex }
        val text = tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }
        val group = when {
            sub == null -> null
            sub.deliveryMethod == "External" -> text.firstOrNull { g -> (0 until g.length).any { g.getTrackFormat(it).id?.endsWith("jf:${sub.index}") == true } }
            sub.deliveryMethod == "Encode" -> null // burned into the picture by the server
            else -> {
                val embedded = text.filter { g -> (0 until g.length).none { g.getTrackFormat(it).id?.contains("jf:") == true } }
                val streams = src.subtitleStreams.filter { it.isExternal != true && it.deliveryMethod != "External" }
                streams.indexOfFirst { it.index == sub.index }.takeIf { it in embedded.indices }?.let { embedded[it] }
            }
        }
        if (group != null) {
            b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
        } else {
            b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        }
        val params = b.build()
        if (params != player.trackSelectionParameters) player.trackSelectionParameters = params
    }

    fun setAudio(index: Int) {
        val it = item ?: return
        if (index == audioIndex) return
        audioIndex = index
        rememberTracks(it, source?.mediaStreams.orEmpty(), index, subtitleIndex, saveAudio = true, saveSub = false)
        say("Audio: " + (audioList.firstOrNull { s -> s.index == index }?.label ?: "Track"))
        // Transcoding picks audio on the server, so ask again from where we are.
        if (plan?.method == PlayMethod.Transcode) reload() else applyTracks()
    }

    fun setSubtitle(index: Int) {
        val it = item ?: return
        if (index == subtitleIndex) return
        val before = source?.subtitleStreams?.firstOrNull { s -> s.index == subtitleIndex }
        val after = source?.subtitleStreams?.firstOrNull { s -> s.index == index }
        subtitleIndex = index
        rememberTracks(it, source?.mediaStreams.orEmpty(), audioIndex, index, saveAudio = false, saveSub = true)
        say(if (after == null) "Subtitles off" else "Subtitles: ${after.label}")
        // Burned-in subtitles need a new stream from the server.
        if (plan?.method == PlayMethod.Transcode && (before?.deliveryMethod == "Encode" || after?.deliveryMethod == "Encode")) reload() else applyTracks()
    }

    fun cycleAudio() {
        val list = audioList
        if (list.size < 2) return say("Only one audio track")
        val i = list.indexOfFirst { it.index == audioIndex }
        setAudio(list[(i + 1) % list.size].index)
    }

    fun cycleSubtitles() {
        val options = listOf(-1) + subtitleList.map { it.index }
        val i = options.indexOf(subtitleIndex)
        setSubtitle(options[(i + 1) % options.size])
    }

    /** Per-show choices (§8): only what the person changed is saved. */
    private fun rememberTracks(it: Item, streams: List<MediaStream>, audioIdx: Int?, sub: Int, saveAudio: Boolean, saveSub: Boolean) {
        val series = it.seriesId ?: return
        if (!saveAudio && !saveSub) return
        val old = graph.prefs.tracks(series) ?: TrackMemory()
        var m = old
        if (saveAudio) m = m.copy(audioLanguage = streams.firstOrNull { s -> s.index == audioIdx }?.language ?: old.audioLanguage)
        if (saveSub) {
            m = if (sub < 0) m.copy(subtitlesOff = true) else m.copy(subtitlesOff = false, subtitleLanguage = streams.firstOrNull { s -> s.index == sub }?.language)
        }
        graph.prefs.setTracks(series, m)
    }

    private fun reload() {
        val req = request ?: return
        val it = item ?: return
        val pos = player.currentPosition
        report(PlaybackEvent.Stopped)
        started = false
        load(req.copy(itemId = it.id, fromStart = false, mediaSourceId = source?.id, audioIndex = audioIndex, subtitleIndex = subtitleIndex, rememberAudio = false, rememberSubtitle = false), keepPositionMs = pos)
    }

    // ---- Controls

    fun togglePlay() {
        if (player.isPlaying) player.pause() else {
            if (player.playbackState == Player.STATE_ENDED) player.seekTo(0)
            player.play()
        }
    }

    fun seekBy(seconds: Int) {
        val to = (player.currentPosition + seconds * 1000L).coerceAtLeast(0).let { t -> if (durationMs > 0) t.coerceAtMost(durationMs) else t }
        player.seekTo(to)
        positionMs = to
        val amount = if (kotlin.math.abs(seconds) % 60 == 0) "${kotlin.math.abs(seconds) / 60} min" else "${kotlin.math.abs(seconds)} s"
        say(if (seconds >= 0) "Forward $amount" else "Back $amount")
        report(PlaybackEvent.Progress, eventName = "timeupdate")
    }

    fun seekTo(ms: Long) {
        player.seekTo(ms.coerceAtLeast(0).let { t -> if (durationMs > 0) t.coerceAtMost(durationMs) else t })
        positionMs = ms
        report(PlaybackEvent.Progress, eventName = "timeupdate")
    }

    fun chapter(forward: Boolean) {
        val chapters = item?.chapters.orEmpty().map { it.startPositionTicks / 10_000 }
        val now = player.currentPosition
        val target = if (forward) chapters.firstOrNull { it > now + 1_000 } else chapters.lastOrNull { it < now - 3_000 } ?: 0L
        if (target == null) {
            if (forward) next?.let { playNext() } ?: say("No more chapters")
            return
        }
        player.seekTo(target)
        say(if (forward) "Next chapter" else "Previous chapter")
    }

    fun skipIntro() {
        val end = segments.introEnd ?: return
        seekTo((end * 1000).toLong())
        say("Skipped intro")
    }

    fun playNext() {
        val n = next ?: return
        start(PlayRequest(n.id))
    }

    fun toggleFit() {
        fit = !fit
        graph.prefs.fitToScreen = fit
        say(if (fit) "Fit to screen" else "Fill screen")
    }

    fun say(text: String) {
        feedback = Feedback(++feedbackId, text)
    }

    /** Address of one trickplay sheet for the scrub preview, or null when there is none. */
    fun trickplayUrl(sheet: Int): String? {
        val t = thumbs ?: return null
        val id = item?.id ?: return null
        return jf?.trickplaySheet(id, t.sourceId, t.info.width, sheet)
    }

    fun clearFeedback(id: Long) {
        if (feedback?.id == id) feedback = null
    }

    private fun onEnded() {
        if (next != null) playNext() else stop()
    }

    private fun onPlaybackError(e: PlaybackException) {
        val it = item
        // Direct play failed on this phone: ask the server to convert it, once.
        if (it != null && !triedTranscode && plan?.method == PlayMethod.DirectPlay) {
            triedTranscode = true
            val wasLocal = local != null
            val pos = player.currentPosition
            val jf = jf ?: return
            loader?.cancel()
            loader = viewModelScope.launch {
                try {
                    prepare(jf, it, source?.id, pos * 10_000, forceTranscode = true)
                } catch (x: CancellationException) {
                    throw x
                } catch (x: Exception) {
                    error = if (wasLocal) "This phone couldn't play the downloaded file (${e.errorCodeName})." else x.message ?: "Couldn't play this title."
                }
            }
            return
        }
        error = when (e.errorCode) {
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "Couldn't reach the server."
            PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> "The server stopped sending the video."
            else -> "This phone couldn't play the video (${e.errorCodeName})."
        }
    }

    fun retry() {
        val req = request ?: return
        triedTranscode = false
        load(req.copy(itemId = item?.id ?: req.itemId), keepPositionMs = player.currentPosition.takeIf { it > 0 })
    }

    /** Stop for good: final report, then the screen closes. */
    fun stop() {
        val stopped = if (started) report(PlaybackEvent.Stopped) else null
        started = false
        player.stop()
        finished = true
        endedAfter(stopped)
    }

    /**
     * Tells the screens playback ended once [report] has reached the server: they refresh resume
     * points and watched marks on that, and asking before the stop lands showed the old position.
     */
    private fun endedAfter(report: Job?) {
        graph.appScope.launch {
            report?.join()
            PlaybackBus.ended.value++
        }
    }

    // ---- Progress reports (§8): start, every 10 s, pause, seek and stop

    private fun startReporter() {
        reporter?.cancel()
        reporter = viewModelScope.launch {
            while (isActive) {
                delay(10_000)
                if (player.isPlaying) report(PlaybackEvent.Progress, eventName = "timeupdate")
            }
        }
    }

    private fun report(event: PlaybackEvent, eventName: String? = null): Job? {
        val jf = jf ?: return null
        val it = item ?: return null
        val src = source ?: return null
        val body = PlaybackReport(
            itemId = it.id,
            mediaSourceId = src.id,
            playSessionId = playSessionId,
            positionTicks = player.currentPosition.coerceAtLeast(0) * 10_000,
            isPaused = !player.isPlaying,
            isMuted = player.volume == 0f,
            playMethod = plan?.method?.wire ?: PlayMethod.DirectPlay.wire,
            audioStreamIndex = audioIndex,
            subtitleStreamIndex = subtitleIndex,
            eventName = eventName,
        )
        // A download also keeps its place on the phone, for watching without a connection.
        val saved = graph.downloads.entry(it.id) != null
        if (saved) graph.downloads.savePosition(it.id, body.positionTicks, synced = false)
        // Stop reports must get out even as the screen closes.
        return graph.appScope.launch {
            val ok = jf.report(event, body)
            if (saved && ok) graph.downloads.markSynced(it.id)
        }
    }

    override fun onCleared() {
        // Closed some other way than stop() (Back, the system): the screens still refresh.
        if (!finished) endedAfter(if (started) report(PlaybackEvent.Stopped) else null)
        ticker?.cancel()
        reporter?.cancel()
        if (PlaybackBus.player.value === player) PlaybackBus.player.value = null
        player.release()
        assState.value?.release()
    }
}
