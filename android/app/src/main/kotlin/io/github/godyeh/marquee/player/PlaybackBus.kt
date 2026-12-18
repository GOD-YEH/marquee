package io.github.godyeh.marquee.player

import androidx.media3.common.Player
import kotlinx.coroutines.flow.MutableStateFlow

/** Links the player screen, the media-session service and the rest of the app. */
object PlaybackBus {
    /** Goes up each time playback stops, so screens refresh resume points and watched marks. */
    val ended = MutableStateFlow(0)

    /**
     * The player the media session (notification, lock screen, media keys) controls. It can
     * change mid-video: a picture mode may need the player rebuilt.
     */
    val player = MutableStateFlow<Player?>(null)
}
