package io.github.godyeh.marquee.player

import android.os.SystemClock
import io.github.godyeh.marquee.AppGraph
import io.github.godyeh.marquee.core.Convert
import io.github.godyeh.marquee.core.Early
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.Limit
import io.github.godyeh.marquee.core.MediaSource
import io.github.godyeh.marquee.core.PlaybackInfoResponse
import io.github.godyeh.marquee.core.Titles
import io.github.godyeh.marquee.core.carryOn
import io.github.godyeh.marquee.core.pickAudio
import io.github.godyeh.marquee.core.pickSubtitle
import io.github.godyeh.marquee.core.playbackInfoRequest
import io.github.godyeh.marquee.download.Downloads
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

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

    /** When something was last played ([Titles.now]). What a page knew before that may not be where it is now. */
    private var played = Titles.LAST_TIME

    fun prepare(jf: Jellyfin, req: PlayRequest) {
        graph.appScope.launch {
            try {
                graph.downloads.ready()
                if (graph.downloads.playable(req.itemId, req) != null) return@launch
                val it = early.get(key(jf, req.itemId)) { find(jf, req.itemId) }.await()
                // The episode a show is up to can be on the phone.
                if (graph.downloads.playable(it.id, req) != null) return@launch
                val c = choose(jf, it, req)
                val ask = Ask(it.id, req.mediaSourceId ?: c.source?.id, c.audio, c.subtitle, Convert.Needed, c.limit)
                early.get(key(jf, ask)) { put(jf, ask, if (req.fromStart) 0 else carryOn(it.resumeTicks, it.runTimeTicks)) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // What's wrong is said once it's played.
            }
        }
    }

    /** The details of what plays for a title: a show or season plays its next episode (or its first). */
    suspend fun title(jf: Jellyfin, id: String): Item = early.take(key(jf, id)) { find(jf, id) }

    /** How the server would have it played, from [ticks]. */
    suspend fun stream(jf: Jellyfin, ask: Ask, ticks: Long): PlaybackInfoResponse = early.take(key(jf, ask)) { put(jf, ask, ticks) }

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
    }
}

/** The download that plays for [id]: a version that was picked has to be the one on the phone. */
fun Downloads.playable(id: String, req: PlayRequest) = playable(id)?.takeIf { (e, _) -> req.mediaSourceId == null || req.mediaSourceId == e.sourceId }
