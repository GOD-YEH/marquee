package io.github.godyeh.marquee.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject

/** Where a download stands, as the Downloads screen shows it. The names in the saved list are the first version's. */
@Serializable
enum class DownloadState {
    Queued, Downloading, WaitingForWifi, WaitingForNetwork, Retrying,

    /** Android stopped it until the app opens. */
    @SerialName("Paused") Stopped,

    /** The person paused it. */
    @SerialName("Held") Paused,
    Done, Failed,
}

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
    /** What tells the server's file apart ([FileFetch]), to go on with the same one after a break. */
    @SerialName("stamp") val stamp: String? = null,
    @SerialName("subtitles") val subtitles: List<SavedSubtitle> = emptyList(),
    @SerialName("art") val art: String? = null,
    /** Its intro, credits and so on as the server marked them, for Skip without a connection. Null until it has been asked. */
    @SerialName("segments") val segments: List<MediaSegment>? = null,
    @SerialName("positionTicks") val positionTicks: Long = 0,
    @SerialName("played") val played: Boolean = false,
    @SerialName("unsynced") val unsynced: Boolean = false,
    /** When [positionTicks] was last set on this phone (ms since 1970), to compare with the server's. */
    @SerialName("positionAt") val positionAt: Long = 0,
    @SerialName("addedAt") val addedAt: Long = 0,
) {
    /** One person's copy of one title: two people on a phone each have their own. */
    val key: String get() = "$userId/$itemId"

    val done: Boolean get() = state == DownloadState.Done

    /** Goes on by itself, now or once it can. */
    val active: Boolean get() = !done && state != DownloadState.Failed && state != DownloadState.Paused
    val source: MediaSource? get() = item.mediaSources.firstOrNull { it.id == sourceId } ?: item.mediaSources.firstOrNull()

    /** The title as it was left on this phone. */
    val asLeft: Item get() = item.copy(userData = (item.userData ?: UserData()).copy(playbackPositionTicks = positionTicks, playedPercentage = null, played = played))

    /** 0–1 while downloading; null when the size isn't known yet. */
    val fraction: Float? get() = if (total > 0) (bytes.toFloat() / total).coerceIn(0f, 1f) else null
}

/** The Downloads file: every title saved on this phone. */
@Serializable
data class DownloadIndex(@SerialName("entries") val entries: List<DownloadEntry> = emptyList())

/** Where downloaded titles were left, by [DownloadEntry.key]: saved apart from the list, which is long. */
@Serializable
data class DownloadPlaces(@SerialName("places") val places: Map<String, Place> = emptyMap()) {
    @Serializable
    data class Place(
        @SerialName("ticks") val ticks: Long = 0,
        @SerialName("played") val played: Boolean = false,
        @SerialName("unsynced") val unsynced: Boolean = false,
        @SerialName("at") val at: Long = 0,
    )

    /** [e] with its place, unless the list knows a newer one. */
    fun put(e: DownloadEntry): DownloadEntry = places[e.key]?.takeIf { it.at >= e.positionAt }
        ?.let { e.copy(positionTicks = it.ticks, played = it.played, unsynced = it.unsynced, positionAt = it.at) } ?: e

    companion object {
        fun of(entries: List<DownloadEntry>) = DownloadPlaces(entries.associate { it.key to Place(it.positionTicks, it.played, it.unsynced, it.positionAt) })
    }
}

/** What [readDownloads] could read, and whether that's all there was. */
class SavedDownloads(val entries: List<DownloadEntry>, val whole: Boolean)

/** Reads the Downloads file. One title that can't be read doesn't take the others with it. */
fun readDownloads(text: String): SavedDownloads {
    val list = runCatching { MarqueeJson.parseToJsonElement(text).jsonObject.getValue("entries").jsonArray }.getOrNull()
        // An empty list leaves its (default) entries out.
        ?: return SavedDownloads(emptyList(), whole = runCatching { MarqueeJson.decodeFromString(DownloadIndex.serializer(), text) }.isSuccess)
    val read = list.mapNotNull { runCatching { MarqueeJson.decodeFromJsonElement(DownloadEntry.serializer(), it) }.getOrNull() }
    return SavedDownloads(read, whole = read.size == list.size)
}

/** A folder name for the title [id] that isn't [taken] (someone else's copy of it, or one being removed). */
fun downloadFolderName(id: String, taken: (String) -> Boolean): String =
    generateSequence(1) { it + 1 }.map { if (it == 1) id else "$id-$it" }.first { !taken(it) }

/** Why a download stopped, from the server's HTTP status. */
fun downloadError(status: Int): String = when (status) {
    403 -> "The server doesn’t allow downloads for your account."
    404 -> "The server couldn’t find the file."
    else -> httpMessage(status)
}

/** "42% of 2.8 GB", or "1.2 GB so far" when the whole size isn't known. */
private fun soFar(e: DownloadEntry): String =
    e.fraction?.let { f -> "${(f * 100).toInt()}% of ${formatBytes(e.total)}" } ?: "${formatBytes(e.bytes)} so far"

/** "3m left", "1h 20m left", at [perSecond] bytes a second; empty while that can't be told. */
fun timeLeft(bytes: Long, perSecond: Long): String =
    if (bytes <= 0 || perSecond <= 0) "" else formatRuntime((bytes / perSecond).coerceAtLeast(60) * TICKS_PER_SECOND) + " left"

/** What a download's line says: "42% of 2.8 GB · 3m left" (at [perSecond] bytes a second), "Waiting for Wi-Fi"… */
fun downloadLine(e: DownloadEntry, perSecond: Long = 0): String = when (e.state) {
    DownloadState.Queued -> "Waiting to start"
    DownloadState.Downloading -> listOf(soFar(e), timeLeft(e.total - e.bytes, perSecond)).filter { it.isNotEmpty() }.joinToString(" · ")
    DownloadState.WaitingForWifi -> "Waiting for Wi-Fi"
    DownloadState.WaitingForNetwork -> "Waiting for a connection"
    DownloadState.Retrying -> "Waiting for the server"
    DownloadState.Stopped -> e.error ?: "Paused"
    DownloadState.Paused -> if (e.bytes > 0) "Paused · ${soFar(e)}" else "Paused"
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

/** Downloads in the order the screen lists them: those not here yet first, as they'll come down; then by show and episode, or name. */
fun sortDownloads(entries: List<DownloadEntry>): List<DownloadEntry> =
    entries.filter { !it.done }.sortedBy { it.addedAt } + entries.filter { it.done }.sortedWith(
        compareBy<DownloadEntry> { (it.item.seriesName ?: it.item.name).lowercase() }
            .thenBy { it.item.parentIndexNumber ?: 0 }
            .thenBy { it.item.indexNumber ?: 0 },
    )

/** What to do with a download's place once the server answers again. */
enum class PositionSync { Send, Adopt, Nothing }

/**
 * The newer place wins. What was watched on this phone without a connection goes to the server, unless
 * the title was played somewhere else since; what was watched elsewhere comes to the phone. [there] is
 * the server's title, asked for at [asked] (ms): what was played here since then is newer.
 */
fun positionSync(e: DownloadEntry, there: Item, asked: Long): PositionSync {
    val data = there.userData ?: return PositionSync.Nothing
    val playedAt = isoMillis(data.lastPlayedDate)
    return when {
        e.unsynced -> if (playedAt != null && playedAt > e.positionAt) PositionSync.Adopt else PositionSync.Send
        e.positionAt >= asked || (there.resumeTicks == e.positionTicks && there.played == e.played) -> PositionSync.Nothing
        else -> PositionSync.Adopt
    }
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
            // After the last special there's nothing, rather than the show from its start.
            (season != 0 && s > season) || (s == season && i > index)
        }
        .minWithOrNull(compareBy<Item> { it.parentIndexNumber }.thenBy { it.indexNumber })
}
