package io.github.godyeh.marquee.player

import androidx.media3.common.Player
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow

/** Links the player screen, the media-session service and the rest of the app. */
object PlaybackBus {
    /** The titles just played, once their video has closed, so screens refresh resume points and watched marks. */
    val ended = MutableSharedFlow<List<String>>(extraBufferCapacity = 8)

    /**
     * The player the media session (notification, lock screen, media keys) controls. It can
     * change mid-video: a picture mode may need the player rebuilt.
     */
    val player = MutableStateFlow<Player?>(null)
}
