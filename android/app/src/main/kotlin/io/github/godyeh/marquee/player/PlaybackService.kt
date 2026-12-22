package io.github.godyeh.marquee.player

import android.app.PendingIntent
import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import io.github.godyeh.marquee.R
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Media session for system media keys, lock-screen and notification controls (§8). The player
 * itself lives with the player screen; this service only exposes it to the system.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
    private var session: MediaSession? = null
    private val scope = MainScope()

    override fun onCreate() {
        super.onCreate()
        setMediaNotificationProvider(DefaultMediaNotificationProvider(this).apply { setSmallIcon(R.drawable.ic_notification) })
        PlaybackBus.player.value?.let { session = newSession(it) }
        scope.launch {
            PlaybackBus.player.collect { p ->
                val s = session
                when {
                    // The player screen closed: drop the session, so the notification and the system's
                    // media controls don't keep offering a player that's gone.
                    p == null -> if (s != null) {
                        removeSession(s)
                        s.release()
                        session = null
                        stopSelf()
                    }
                    // A player opened while this service was still running.
                    s == null -> session = newSession(p).also { addSession(it) }
                    // The player was rebuilt (picture modes, or picking up after a stall).
                    s.player !== p -> s.player = p
                }
            }
        }
    }

    private fun newSession(player: Player): MediaSession {
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, PlayerActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return MediaSession.Builder(this, player)
            .setSessionActivity(open)
            // The same steps as the player's own buttons, on either side of play and pause.
            .setMediaButtonPreferences(
                listOf(
                    button(CommandButton.ICON_SKIP_BACK_10, "Back 10 s", Player.COMMAND_SEEK_BACK, CommandButton.SLOT_BACK),
                    button(CommandButton.ICON_SKIP_FORWARD_10, "Forward 10 s", Player.COMMAND_SEEK_FORWARD, CommandButton.SLOT_FORWARD),
                    button(CommandButton.ICON_NEXT, "Next episode", Player.COMMAND_SEEK_TO_NEXT, CommandButton.SLOT_FORWARD_SECONDARY),
                ),
            )
            .build()
    }

    private fun button(icon: Int, label: String, command: Int, slot: Int): CommandButton =
        CommandButton.Builder(icon).setDisplayName(label).setPlayerCommand(command).setSlots(slot, CommandButton.SLOT_OVERFLOW).build()

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        val p = session?.player
        if (p == null || !p.playWhenReady || p.mediaItemCount == 0) stopSelf()
    }

    override fun onDestroy() {
        scope.cancel()
        session?.release()
        session = null
        super.onDestroy()
    }
}
