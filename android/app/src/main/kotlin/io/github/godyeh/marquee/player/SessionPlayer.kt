package io.github.godyeh.marquee.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.ForwardingSimpleBasePlayer
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * The player as the system sees it: the notification, the lock screen, headphones and media keys. It
 * says what ExoPlayer says, but what it's told goes to the model, so Next is the next episode, Stop
 * closes the player, Play tries again after an error, and a seek before the video has opened counts.
 */
@OptIn(UnstableApi::class)
class SessionPlayer(player: Player, private val model: PlayerModel) : ForwardingSimpleBasePlayer(player) {
    override fun getState(): State {
        val state = super.getState()
        val next = model.next != null
        return state.buildUpon()
            .setAvailableCommands(
                state.availableCommands.buildUpon()
                    .addIf(Player.COMMAND_SEEK_TO_NEXT, next)
                    .addIf(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, next)
                    .build(),
            )
            .build()
    }

    /** What comes next is known now. */
    fun changed() = invalidateState()

    override fun handleSetPlayWhenReady(playWhenReady: Boolean) = done { if (playWhenReady) model.play() else model.pause() }

    // The model gives ExoPlayer its video. Prepared without one it would say that it's over.
    override fun handlePrepare() = done { model.revive() }

    override fun handleSetPlaybackParameters(playbackParameters: PlaybackParameters) = done { model.changeSpeed(playbackParameters.speed) }

    override fun handleStop() = done { model.stop() }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int) = done {
        when (seekCommand) {
            Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> model.playNext()
            else -> model.seekTo(if (positionMs == C.TIME_UNSET) 0 else positionMs)
        }
    }

    private fun done(block: () -> Unit): ListenableFuture<*> {
        block()
        return Futures.immediateVoidFuture()
    }
}
