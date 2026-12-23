package io.github.godyeh.marquee.player

import android.content.Intent
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.unit.IntSize
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.carryOn
import io.github.godyeh.marquee.core.playerTitles
import io.github.godyeh.marquee.download.Downloads
import io.github.godyeh.marquee.ui.OnPage

/**
 * What to play. Track indexes come from the title page's pickers; [rememberAudio] and
 * [rememberSubtitle] say which of them the person changed there, so only those are saved
 * as the show's choice (§8).
 */
data class PlayRequest(
    val itemId: String,
    val fromStart: Boolean = false,
    val mediaSourceId: String? = null,
    val audioIndex: Int? = null,
    val subtitleIndex: Int? = null,
    val rememberAudio: Boolean = false,
    val rememberSubtitle: Boolean = false,
    /** What to show while it opens. */
    val preview: PlayPreview? = null,
) {
    /** The same video played the same way, whatever was known about it when it was asked for. */
    fun same(o: PlayRequest?): Boolean = o != null && copy(preview = null) == o.copy(preview = null)

    fun into(i: Intent): Intent {
        i.putExtra("itemId", itemId)
            .putExtra("fromStart", fromStart)
            .putExtra("mediaSourceId", mediaSourceId)
            .putExtra("audioIndex", audioIndex ?: Int.MIN_VALUE)
            .putExtra("subtitleIndex", subtitleIndex ?: Int.MIN_VALUE)
            .putExtra("rememberAudio", rememberAudio)
            .putExtra("rememberSubtitle", rememberSubtitle)
        preview?.let { p ->
            i.putExtra("title", p.title)
                .putExtra("line", p.line)
                .putExtra("backdrop", p.backdrop)
                .putExtra("card", p.card)
                .putExtra("onPage", p.onPage?.run { floatArrayOf(at.left, at.top, at.right, at.bottom, window.width.toFloat(), window.height.toFloat()) })
                .putExtra("durationMs", p.durationMs)
                .putExtra("positionMs", p.positionMs)
        }
        return i
    }

    companion object {
        fun from(i: Intent): PlayRequest? {
            val id = i.getStringExtra("itemId") ?: return null
            return PlayRequest(
                itemId = id,
                fromStart = i.getBooleanExtra("fromStart", false),
                mediaSourceId = i.getStringExtra("mediaSourceId"),
                audioIndex = i.getIntExtra("audioIndex", Int.MIN_VALUE).takeIf { it != Int.MIN_VALUE },
                subtitleIndex = i.getIntExtra("subtitleIndex", Int.MIN_VALUE).takeIf { it != Int.MIN_VALUE },
                rememberAudio = i.getBooleanExtra("rememberAudio", false),
                rememberSubtitle = i.getBooleanExtra("rememberSubtitle", false),
                preview = i.getStringExtra("title")?.let { title ->
                    PlayPreview(
                        title, i.getStringExtra("line").orEmpty(), i.getStringExtra("backdrop"), i.getStringExtra("card"),
                        i.getFloatArrayExtra("onPage")?.takeIf { it.size == 6 }?.let { OnPage(Rect(it[0], it[1], it[2], it[3]), IntSize(it[4].toInt(), it[5].toInt())) },
                        i.getLongExtra("durationMs", 0), i.getLongExtra("positionMs", 0),
                    )
                },
            )
        }
    }
}

/** What the player shows before the server has answered: its names, its artwork, how long it is and where it was left. */
data class PlayPreview(
    val title: String,
    val line: String = "",
    /** The wide picture, at the address the title page uses, so it's usually here already. */
    val backdrop: String? = null,
    /** The picture a card shows: on screen a moment ago, for until the wide one is here. */
    val card: String? = null,
    /** Where the page it's opened from has the wide one on the screen, if it does. */
    val onPage: OnPage? = null,
    val durationMs: Long = 0,
    val positionMs: Long = 0,
)

/** The preview of a title a screen already has. */
fun previewOf(jf: Jellyfin?, downloads: Downloads, it: Item, fromStart: Boolean = false): PlayPreview {
    val saved = downloads.entry(it.id)
    val (title, line) = playerTitles(it)
    val ticks = if (saved?.unsynced == true) saved.positionTicks else it.resumeTicks
    return PlayPreview(
        title = title,
        line = line,
        backdrop = saved?.let(downloads::artFile)?.let { f -> "file://${f.path}" } ?: jf?.backdrop(it)?.url,
        card = jf?.landscape(it)?.url,
        durationMs = (it.runTimeTicks ?: 0L) / 10_000,
        positionMs = if (fromStart) 0 else carryOn(ticks, it.runTimeTicks) / 10_000,
    )
}
