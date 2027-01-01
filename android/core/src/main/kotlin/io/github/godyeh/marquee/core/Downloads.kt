package io.github.godyeh.marquee.core

import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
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
    /** A smaller copy has its own streams in [item], not those of the server's file. */
    @SerialName("copy") val copy: SmallerCopy? = null,
    /** Came by itself, as one of a show's next episodes (Following.kt), and goes once it's watched. */
    @SerialName("auto") val auto: Boolean = false,
) {
    /** One person's copy of one title: two people on a phone each have their own. */
    val key: String get() = "$userId/$itemId"

    val done: Boolean get() = state == DownloadState.Done

    /** Goes on by itself, now or once it can. */
    val active: Boolean get() = !done && state != DownloadState.Failed && state != DownloadState.Paused
    val source: MediaSource? get() = item.mediaSources.firstOrNull { it.id == sourceId } ?: item.mediaSources.firstOrNull()

    /** The title as it was left on this phone, and when. */
    val asLeft: Item get() {
        val data = item.userData ?: UserData()
        val last = if (positionAt > (isoMillis(data.lastPlayedDate) ?: 0)) java.time.Instant.ofEpochMilli(positionAt).toString() else data.lastPlayedDate
        return item.copy(userData = data.copy(playbackPositionTicks = positionTicks, played = played, lastPlayedDate = last))
    }

    /** How much of the phone it takes. */
    val here: Long get() = if (done) total else bytes

    /** 0–1 while downloading; null when the size isn't known yet. */
    val fraction: Float? get() = if (total > 0) (bytes.toFloat() / total).coerceIn(0f, 1f) else null
}

/** The Downloads file: every title saved on this phone, and the shows whose next episodes are to be. */
@Serializable
data class DownloadIndex(
    @SerialName("entries") val entries: List<DownloadEntry> = emptyList(),
    @SerialName("follows") val follows: List<Follow> = emptyList(),
)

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
class SavedDownloads(val entries: List<DownloadEntry>, val follows: List<Follow>, val whole: Boolean)

/** Reads the Downloads file. One title that can't be read doesn't take the others with it. */
fun readDownloads(text: String): SavedDownloads {
    val all = runCatching { MarqueeJson.parseToJsonElement(text).jsonObject }.getOrNull() ?: return SavedDownloads(emptyList(), emptyList(), whole = false)
    // One with nothing in it is left out.
    fun list(name: String) = all[name]?.let { runCatching { it.jsonArray }.getOrNull() }.orEmpty()
    fun <T> List<JsonElement>.read(kind: DeserializationStrategy<T>) = mapNotNull { runCatching { MarqueeJson.decodeFromJsonElement(kind, it) }.getOrNull() }
    val entries = list("entries").read(DownloadEntry.serializer())
    return SavedDownloads(entries, list("follows").read(Follow.serializer()), whole = entries.size == list("entries").size && (all["entries"] ?: JsonArray(emptyList())) is JsonArray)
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
    // How large a copy gets is known once it's made.
    e.fraction?.let { f -> "${(f * 100).toInt()}% of ${if (e.copy != null) "about " else ""}${formatBytes(e.total)}" } ?: "${formatBytes(e.bytes)} so far"

/** "3m left", "1h 20m left", at [perSecond] bytes a second; empty while that can't be told. */
fun timeLeft(bytes: Long, perSecond: Long): String =
    if (bytes <= 0 || perSecond <= 0) "" else formatRuntime((bytes / perSecond).coerceAtLeast(60) * TICKS_PER_SECOND) + " left"

/** About one that came by itself, as one of a show's next episodes. */
const val ONCE_WATCHED = "Until watched"

/** What's known about one that's here: "720p", "1.9 GB", "Until watched". */
fun aboutHere(e: DownloadEntry): List<String> = listOfNotNull(e.copy?.name, formatBytes(e.total), ONCE_WATCHED.takeIf { e.auto })

/** What a download's line says: "42% of 2.8 GB · 3m left" (at [perSecond] bytes a second), "Waiting for Wi-Fi"… */
fun downloadLine(e: DownloadEntry, perSecond: Long = 0): String = when (e.state) {
    DownloadState.Queued -> "Waiting to start"
    DownloadState.Downloading -> listOf(soFar(e), timeLeft(e.total - e.bytes, perSecond)).filter { it.isNotEmpty() }.joinToString(" · ")
    DownloadState.WaitingForWifi -> "Waiting for Wi-Fi"
    DownloadState.WaitingForNetwork -> "Waiting for a connection"
    DownloadState.Retrying -> "Waiting for the server"
    DownloadState.Stopped -> e.error ?: "Paused"
    DownloadState.Paused -> if (e.bytes > 0) "Paused · ${soFar(e)}" else "Paused"
    DownloadState.Done -> (listOfNotNull(formatRuntime(e.item.runTimeTicks).takeIf { it.isNotEmpty() && !e.auto }) + aboutHere(e)).joinToString(" · ")
    DownloadState.Failed -> e.error ?: "The download stopped."
}

/** "740 MB", "9.8 GB", "48 GB". */
fun formatBytes(bytes: Long): String = when {
    bytes >= 10_000_000_000L -> english("%.0f GB", bytes / 1e9)
    bytes >= 1_000_000_000L -> english("%.1f GB", bytes / 1e9)
    bytes >= 1_000_000L -> english("%.0f MB", bytes / 1e6)
    else -> english("%.0f KB", bytes.coerceAtLeast(0) / 1e3)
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

/** Kept free on the phone beyond what downloads need. */
const val SPARE_BYTES = 200_000_000L

/** How large a new download can be: what's [free], less what the others still have to bring. */
fun roomFor(free: Long, entries: List<DownloadEntry>): Long =
    free - SPARE_BYTES - entries.filter { it.active || it.state == DownloadState.Paused }.sumOf { (it.total - it.bytes).coerceAtLeast(0) }

// ---- Choosing several at once (docs/STANDARDS.md §4 "Choosing several"; the desktop's are in electron/downloadRules.ts)

/** Some of a list that one press chooses, or lets go again. */
data class Group(val name: String, val ids: List<String>)

/** Everything there is, then what sets some of it apart: a group with none or all of it doesn't. */
private fun groupsIn(all: List<String>, some: List<Group>): List<Group> = listOf(Group("All", all)) + some.filter { it.ids.isNotEmpty() && it.ids.size < all.size }

/** On the Downloads screen: what's watched, and each show with more than one. */
fun downloadGroups(entries: List<DownloadEntry>): List<Group> {
    val shows = entries.filter { it.item.type == "Episode" && !it.item.seriesName.isNullOrEmpty() }.groupBy { it.item.seriesId ?: it.item.seriesName }.values
        .filter { it.size > 1 }.map { of -> Group(of[0].item.seriesName!!, of.map { it.itemId }) }.sortedBy { it.name.lowercase() }
    return groupsIn(entries.map { it.itemId }, listOf(Group("Watched", entries.filter { it.done && it.played }.map { it.itemId })) + shows)
}

/** An episode as a season's groups see it. [state]: how its download stands, null when there's none. */
class Pickable(val id: String, val played: Boolean, val state: DownloadState?)

/** In a season: what isn't watched yet, and what's here. */
fun seasonGroups(episodes: List<Pickable>): List<Group> = groupsIn(
    episodes.map { it.id },
    listOf(
        Group("Unwatched", episodes.filter { !it.played }.map { it.id }),
        Group("Downloaded", episodes.filter { it.state == DownloadState.Done }.map { it.id }),
    ),
)

/** What's chosen after a press on one of them, or on a group: those too, or without them when they all were. */
fun pressed(chosen: Set<String>, ids: Collection<String>): Set<String> = if (chosen.containsAll(ids)) chosen - ids.toSet() else chosen + ids

/** From one to another in a list, whichever comes first; only [to] when [from] isn't in it. */
fun stretch(ids: List<String>, from: String?, to: String): List<String> {
    val a = ids.indexOf(from)
    val b = ids.indexOf(to)
    return if (a < 0 || b < 0) listOf(to) else ids.subList(minOf(a, b), maxOf(a, b) + 1)
}

/** What can be done with those chosen, and which of them each is for, by how their download stands (null: there's none). */
enum class Act(val on: (DownloadState?) -> Boolean) {
    Download({ it == null || it == DownloadState.Failed }),
    Pause({ it != null && it != DownloadState.Done && it != DownloadState.Failed && it != DownloadState.Paused }),
    Resume({ it == DownloadState.Paused || it == DownloadState.Failed }),
    Remove({ it != null });

    /** What its button says: how many it's for, when that isn't all of those [chosen]. */
    fun label(of: Int, chosen: Int): String = if (of in 1 until chosen) "$name $of" else name
}

/** What's said once downloads were removed, or cancelled on their way. [here]: "this phone". */
fun removedLine(gone: List<DownloadEntry>, here: String): String {
    val e = gone.singleOrNull() ?: return "Removed ${countLabel(gone.size, "download")}"
    return when {
        e.done -> "Removed ${e.item.name} from $here"
        e.state == DownloadState.Failed -> "Removed ${e.item.name}"
        else -> "Cancelled ${e.item.name}"
    }
}
