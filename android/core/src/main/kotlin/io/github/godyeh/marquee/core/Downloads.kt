package io.github.godyeh.marquee.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Where a download stands, as the Downloads screen shows it. Paused: Android stopped it until the app opens. */
@Serializable
enum class DownloadState { Queued, Downloading, WaitingForWifi, WaitingForNetwork, Retrying, Paused, Done, Failed }

/** One subtitle file saved next to a downloaded video, for a Jellyfin stream index. */
@Serializable
data class SavedSubtitle(
    @SerialName("index") val index: Int,
    @SerialName("file") val file: String,
)

/**
 * A title saved on the phone. [item] is the title page's details as they were when it was
 * downloaded (with the file's media streams, which the player matches tracks against offline).
 * [positionTicks] is where it was left on this phone; [unsynced] means the server hasn't heard
 * about that yet (it was watched without a connection).
 */
@Serializable
data class DownloadEntry(
    @SerialName("itemId") val itemId: String,
    @SerialName("server") val server: String,
    @SerialName("userId") val userId: String,
    @SerialName("item") val item: Item,
    @SerialName("sourceId") val sourceId: String,
    @SerialName("folder") val folder: String,
    @SerialName("file") val file: String? = null,
    @SerialName("state") val state: DownloadState = DownloadState.Queued,
    @SerialName("bytes") val bytes: Long = 0,
    @SerialName("total") val total: Long = 0,
    @SerialName("error") val error: String? = null,
    @SerialName("subtitles") val subtitles: List<SavedSubtitle> = emptyList(),
    @SerialName("art") val art: String? = null,
    @SerialName("positionTicks") val positionTicks: Long = 0,
    @SerialName("played") val played: Boolean = false,
    @SerialName("unsynced") val unsynced: Boolean = false,
    /** When [positionTicks] was last set on this phone (ms since 1970), to compare with the server's. */
    @SerialName("positionAt") val positionAt: Long = 0,
    @SerialName("addedAt") val addedAt: Long = 0,
) {
    val done: Boolean get() = state == DownloadState.Done
    val active: Boolean get() = state != DownloadState.Done && state != DownloadState.Failed
    val source: MediaSource? get() = item.mediaSources.firstOrNull { it.id == sourceId } ?: item.mediaSources.firstOrNull()

    /** 0–1 while downloading; null when the size isn't known yet. */
    val fraction: Float? get() = if (total > 0) (bytes.toFloat() / total).coerceIn(0f, 1f) else null
}

/** The Downloads file: every title saved on this phone. */
@Serializable
data class DownloadIndex(@SerialName("entries") val entries: List<DownloadEntry> = emptyList())

/** Why a download stopped, from the server's HTTP status. */
fun downloadError(status: Int): String = when (status) {
    401 -> "You were signed out by the server."
    403 -> "The server doesn't allow downloads for your account."
    404 -> "The server couldn't find the file."
    else -> "The server returned an error (HTTP $status)."
}

/** What a download's line says: "Downloading 42% · 1.2 of 2.8 GB", "Waiting for Wi-Fi"… */
fun downloadLine(e: DownloadEntry): String = when (e.state) {
    DownloadState.Queued -> "Waiting to start"
    DownloadState.Downloading -> e.fraction?.let { f -> "Downloading ${(f * 100).toInt()}% · ${formatBytes(e.bytes)} of ${formatBytes(e.total)}" }
        ?: "Downloading · ${formatBytes(e.bytes)}"
    DownloadState.WaitingForWifi -> "Waiting for Wi-Fi"
    DownloadState.WaitingForNetwork -> "Waiting for a connection"
    DownloadState.Retrying -> "Trying again soon"
    DownloadState.Paused -> e.error ?: "Paused"
    DownloadState.Done -> listOfNotNull(formatRuntime(e.item.runTimeTicks).ifEmpty { null }, formatBytes(e.total)).joinToString(" · ")
    DownloadState.Failed -> e.error ?: "The download stopped."
}

/** "740 MB", "9.8 GB", "48 GB". */
fun formatBytes(bytes: Long): String = when {
    bytes >= 10_000_000_000L -> "%.0f GB".format(bytes / 1e9)
    bytes >= 1_000_000_000L -> "%.1f GB".format(bytes / 1e9)
    bytes >= 1_000_000L -> "%.0f MB".format(bytes / 1e6)
    else -> "%.0f KB".format(bytes.coerceAtLeast(0) / 1e3)
}

/**
 * A file name safe on any phone storage: letters, digits, spaces and a few marks, at most 80
 * characters, with the source's container as its extension.
 */
fun downloadFileName(item: Item, source: MediaSource): String {
    val base = when (item.type) {
        "Episode" -> listOfNotNull(item.seriesName, episodeLabel(item).ifEmpty { null }, item.name).joinToString(" - ")
        else -> listOfNotNull(item.name, item.productionYear?.toString()?.let { "($it)" }).joinToString(" ")
    }
    val safe = base.map { c -> if (c.isLetterOrDigit() || c in " -_().,'&") c else ' ' }.joinToString("")
        .replace(Regex("\\s+"), " ").trim().take(80).trim().ifEmpty { "video" }
    // Jellyfin can give a list ("mov,mp4,m4a,3gp", "matroska,webm"): pick the name people know.
    val names = source.container?.lowercase()?.split(',')?.map { it.trim().filter { c -> c.isLetterOrDigit() } }?.filter { it.isNotEmpty() }.orEmpty()
    val ext = when {
        "mp4" in names -> "mp4"
        "mkv" in names || "matroska" in names -> "mkv"
        else -> names.firstOrNull() ?: "mkv"
    }
    return "$safe.$ext"
}

/** External text subtitles worth saving with a download, and the format each is fetched in. */
fun subtitlesToSave(source: MediaSource): List<Pair<MediaStream, String>> =
    source.subtitleStreams.filter { it.isExternal == true }.mapNotNull { s ->
        val ext = when (s.codec?.lowercase()) {
            "ass" -> "ass"
            "ssa" -> "ssa"
            "srt", "subrip" -> "srt"
            "vtt", "webvtt" -> "vtt"
            // Pictures (PGS, VobSub) can't be turned into text, so they stay with the server.
            "pgssub", "pgs", "dvdsub", "vobsub", "dvbsub" -> null
            // Other text formats: the server converts them to SRT.
            else -> if (s.isTextSubtitleStream == false) null else "srt"
        } ?: return@mapNotNull null
        s to ext
    }

/** Whether [item] can be downloaded at all: a single video with a file on the server. */
fun isDownloadable(item: Item): Boolean =
    item.type in Item.DIRECT_PLAY_TYPES && item.canDownload != false &&
        item.mediaSources.any { it.isRemote != true }

/** Downloads in the order the screen lists them: still downloading first, then by show and episode, or name. */
fun sortDownloads(entries: List<DownloadEntry>): List<DownloadEntry> =
    entries.sortedWith(
        compareBy<DownloadEntry> { if (it.active || it.state == DownloadState.Failed) 0 else 1 }
            .thenBy { (it.item.seriesName ?: it.item.name).lowercase() }
            .thenBy { it.item.parentIndexNumber ?: 0 }
            .thenBy { it.item.indexNumber ?: 0 },
    )

/** What to do with a download's place once the server answers again. */
enum class PositionSync { Send, Adopt, Nothing }

/**
 * The newer place wins: what was watched on this phone without a connection goes to the server,
 * unless the title was played somewhere else since, in which case the phone takes the server's.
 * [serverPlayedAt] is the server's last-played time (ms), if it has one.
 */
fun positionSync(e: DownloadEntry, serverPlayedAt: Long?): PositionSync = when {
    !e.unsynced -> PositionSync.Nothing
    serverPlayedAt != null && serverPlayedAt > e.positionAt -> PositionSync.Adopt
    else -> PositionSync.Send
}

/** Jellyfin's dates ("2026-12-19T08:00:15.7580000Z") in ms, or null. */
fun isoMillis(s: String?): Long? = s?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }

/** The downloaded episode after [episode] in the same show, for Up Next without a connection. */
fun nextDownloadedEpisode(entries: List<DownloadEntry>, episode: Item): Item? {
    val series = episode.seriesId ?: return null
    val season = episode.parentIndexNumber ?: return null
    val index = episode.indexNumber ?: return null
    return entries.asSequence()
        .filter { it.done && it.item.seriesId == series }
        .map { it.item }
        .filter { e ->
            val s = e.parentIndexNumber ?: return@filter false
            val i = e.indexNumber ?: return@filter false
            s > season || (s == season && i > index)
        }
        .minWithOrNull(compareBy<Item> { it.parentIndexNumber }.thenBy { it.indexNumber })
}
