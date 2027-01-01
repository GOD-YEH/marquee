package io.github.godyeh.marquee.player

import android.content.Intent
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.goesOnFrom
import io.github.godyeh.marquee.core.playerTitles
import io.github.godyeh.marquee.download.Downloads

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
                    PlayPreview(title, i.getStringExtra("line").orEmpty(), i.getLongExtra("durationMs", 0), i.getLongExtra("positionMs", 0))
                },
            )
        }
    }
}

/** What the player shows before the server has answered: its names, how long it is and where it was left. */
data class PlayPreview(
    val title: String,
    val line: String = "",
    val durationMs: Long = 0,
    val positionMs: Long = 0,
)

/** The preview of a title a screen already has. */
fun previewOf(downloads: Downloads, it: Item, fromStart: Boolean = false): PlayPreview {
    val saved = downloads.entry(it.id)
    val (title, line) = playerTitles(it)
    val left = if (saved?.unsynced == true) saved.asLeft else it
    return PlayPreview(
        title = title,
        line = line,
        durationMs = (it.runTimeTicks ?: 0L) / 10_000,
        positionMs = if (fromStart) 0 else goesOnFrom(left) / 10_000,
    )
}
