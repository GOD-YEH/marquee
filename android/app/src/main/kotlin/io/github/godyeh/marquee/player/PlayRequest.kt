package io.github.godyeh.marquee.player

import android.content.Intent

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
) {
    fun into(i: Intent): Intent = i
        .putExtra("itemId", itemId)
        .putExtra("fromStart", fromStart)
        .putExtra("mediaSourceId", mediaSourceId)
        .putExtra("audioIndex", audioIndex ?: Int.MIN_VALUE)
        .putExtra("subtitleIndex", subtitleIndex ?: Int.MIN_VALUE)
        .putExtra("rememberAudio", rememberAudio)
        .putExtra("rememberSubtitle", rememberSubtitle)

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
            )
        }
    }
}
