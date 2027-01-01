package io.github.godyeh.marquee.player

import android.os.SystemClock
import io.github.godyeh.marquee.AppGraph
import io.github.godyeh.marquee.core.Chosen
import io.github.godyeh.marquee.core.Convert
import io.github.godyeh.marquee.core.DownloadEntry
import io.github.godyeh.marquee.core.Early
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.Limit
import io.github.godyeh.marquee.core.MediaSource
import io.github.godyeh.marquee.core.PlaybackInfoResponse
import io.github.godyeh.marquee.core.Titles
import io.github.godyeh.marquee.core.bitrateOf
import io.github.godyeh.marquee.core.goesOnFrom
import io.github.godyeh.marquee.core.inCopy
import io.github.godyeh.marquee.core.pickAudio
import io.github.godyeh.marquee.core.pickSubtitle
import io.github.godyeh.marquee.core.playbackInfoRequest
import io.github.godyeh.marquee.download.Downloads
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import okhttp3.Request

/** What plays of a title: this file of it, with these tracks, and no larger than that. */
data class Choice(val source: MediaSource?, val audio: Int?, val subtitle: Int, val limit: Limit?)

/** What a stream is asked for with. */
data class Ask(val itemId: String, val sourceId: String?, val audio: Int?, val subtitle: Int, val convert: Convert, val limit: Limit?)

/**
 * What the server has to say about a video before it can play: its details, and how it would have it played. The player
 * takes that from here, and [prepare] has it here ahead (§8 "Ready before it's asked for"): Play is about to be pressed,
 * or the episode before it is about to end.
 */
class Ready(private val graph: AppGraph) {
    private val early = Early(graph.appScope, SystemClock::elapsedRealtime)

    /** The start and the index of the file that's about to play, by its address. */
    private var head: Pair<String, Head>? = null

    /** When something was last played ([Titles.now]). What a page knew before that may not be where it is now. */
    private var played = Titles.LAST_TIME

    fun prepare(jf: Jellyfin, req: PlayRequest) {
        graph.appScope.launch {
            try {
                graph.downloads.ready()
                if (here(req.itemId, req)) return@launch
                val it = early.get(key(jf, req.itemId)) { find(jf, req.itemId) }.await()
                // The episode a show is up to can be on the phone.
                if (here(it.id, req)) return@launch
                val c = choose(jf, it, req)
                val ask = Ask(it.id, req.mediaSourceId ?: c.source?.id, c.audio, c.subtitle, Convert.Needed, c.limit)
                val from = if (req.fromStart) 0 else goesOnFrom(it)
                early.get(key(jf, ask)) { put(jf, ask, from) }
                if (playsAsItIs(c)) readAhead(jf, it.id, c.source!!, fromStart = from == 0L)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // What's wrong is said once it's played.
            }
        }
    }

    private fun here(id: String, req: PlayRequest): Boolean = graph.downloads.playable(id, req)?.let { (e) -> req.from(e) } != null

    /** The details of what plays for a title: a show or season plays its next episode (or its first). */
    suspend fun title(jf: Jellyfin, id: String): Item = early.take(key(jf, id)) { find(jf, id) }

    /** How the server would have it played, from [ticks]. */
    suspend fun stream(jf: Jellyfin, ask: Ask, ticks: Long): PlaybackInfoResponse = early.take(key(jf, ask)) { put(jf, ask, ticks) }

    /** As far as can be said without the server: this phone plays the file itself, and nothing keeps it smaller. */
    private fun playsAsItIs(c: Choice): Boolean {
        val source = c.source ?: return false
        return c.limit == null && source.isRemote != true && listOfNotNull(source.videoStream, source.fileAudio.firstOrNull { it.index == c.audio }).all { graph.caps.plays(it, source.container) }
    }

    private fun readAhead(jf: Jellyfin, itemId: String, source: MediaSource, fromStart: Boolean) {
        val url = jf.streamUrl(itemId, source.id, null)
        if (head?.let { (of, it) -> of == url && !it.closed } == true) return
        head?.second?.close()
        // A second of the video, when it plays from there: enough to begin with.
        val much = if (fromStart) ((bitrateOf(source) ?: 0.0) / 8).toInt().coerceIn(START_LEAST, START_MOST) else BEGINNING
        val request = Request.Builder().url(url).header("Authorization", jf.authorization).build()
        head = url to Head(graph.appScope, graph.okForVideo, request, much).begin()
    }

    /** What has been read of a file already. The player that takes it closes it. */
    fun head(jf: Jellyfin, itemId: String, sourceId: String): Head? {
        val it = head?.takeIf { (of) -> of == jf.streamUrl(itemId, sourceId, null) } ?: return null
        head = null
        return it.second
    }

    /** What a [request][req] comes to, for the title [it] or the version of it that's [saved] on the phone. */
    fun choose(jf: Jellyfin, it: Item, req: PlayRequest, saved: MediaSource? = null): Choice {
        val source = saved ?: it.mediaSources.firstOrNull { s -> s.id == req.mediaSourceId } ?: it.mediaSources.firstOrNull()
        val streams = source?.mediaStreams.orEmpty()
        val memory = it.seriesId?.let(graph.prefs::tracks)
        return Choice(
            source,
            audio = req.audioIndex ?: pickAudio(streams, memory) ?: source?.defaultAudioStreamIndex,
            subtitle = req.subtitleIndex ?: pickSubtitle(streams, memory) ?: source?.defaultSubtitleStreamIndex ?: -1,
            limit = source?.let { s -> graph.quality.limitFor(way(jf), s) },
        )
    }

    /** Which connection a video comes over: Wi-Fi and mobile data aren't equally fast. */
    fun way(jf: Jellyfin?): String = jf?.session?.server.orEmpty() + if (graph.connection.metered) " mobile" else " wifi"

    /** [it] has been playing: where it was left, and what's next in its show, isn't what it was. */
    fun played(jf: Jellyfin, it: Item) {
        played = jf.titles.now()
        for (id in listOfNotNull(it.id, it.seasonId, it.seriesId)) early.forget(key(jf, id))
    }

    private fun key(jf: Jellyfin, what: Any) = "${jf.session.userId} $what"

    private suspend fun find(jf: Jellyfin, id: String): Item {
        val it = details(jf, id)
        val episode = when (it.type) {
            "Series" -> jf.nextEpisode(it.id)
            "Season" -> jf.nextInSeason(it)
            else -> return it
        } ?: throw IllegalStateException("There’s nothing to play here yet.")
        return details(jf, episode.id)
    }

    /** What its page has had from the server lately, or else what that says now. */
    private suspend fun details(jf: Jellyfin, id: String): Item = jf.titles.fresh(id, maxOf(played, jf.titles.now() - LATELY_NS)) ?: jf.item(id)

    private suspend fun put(jf: Jellyfin, ask: Ask, ticks: Long) = with(ask) {
        jf.playbackInfo(itemId, playbackInfoRequest(jf.session.userId, graph.caps, sourceId, ticks, audio, subtitle, convert, limit))
    }

    private companion object {
        /** After this long it may have been watched somewhere else. */
        const val LATELY_NS = 120_000_000_000L

        /** What comes before the video in a file, its index aside, takes less than this. */
        const val BEGINNING = 64 shl 10
        const val START_LEAST = 256 shl 10
        const val START_MOST = 3 shl 20
    }
}

/** The download that plays for [id]: a version that was picked has to be the one on the phone. */
fun Downloads.playable(id: String, req: PlayRequest) = playable(id)?.takeIf { (e, _) -> req.mediaSourceId == null || req.mediaSourceId == e.sourceId }

/** What this comes to for the download [e]: a smaller copy has one sound. Null when tracks were picked by hand that it doesn't have. */
fun PlayRequest.from(e: DownloadEntry): PlayRequest? =
    inCopy(e, Chosen(audioIndex, subtitleIndex, rememberAudio, rememberSubtitle))?.let { copy(audioIndex = it.audio, subtitleIndex = it.subtitle) }
