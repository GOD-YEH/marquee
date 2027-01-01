package io.github.godyeh.marquee.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Jellyfin's JSON uses PascalCase; Kotlin names stay camelCase with explicit serial names. */
val MarqueeJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    encodeDefaults = false
}

const val TICKS_PER_SECOND: Long = 10_000_000L

/** A signed-in account on one server. The token is kept encrypted by the app (never logged). */
@Serializable
data class Session(
    val server: String,
    val token: String,
    val userId: String,
    val userName: String,
    val serverName: String? = null,
)

@Serializable
data class UserData(
    @SerialName("PlaybackPositionTicks") val playbackPositionTicks: Long? = null,
    @SerialName("Played") val played: Boolean? = null,
    @SerialName("IsFavorite") val isFavorite: Boolean? = null,
    @SerialName("UnplayedItemCount") val unplayedItemCount: Int? = null,
    @SerialName("LastPlayedDate") val lastPlayedDate: String? = null,
    /** Whether it's on the watchlist, and since when (Watchlist.kt). */
    @SerialName("Rating") val rating: Double? = null,
)

@Serializable
data class MediaStream(
    @SerialName("Index") val index: Int = 0,
    @SerialName("Type") val type: String = "",
    @SerialName("Codec") val codec: String? = null,
    @SerialName("Language") val language: String? = null,
    @SerialName("DisplayTitle") val displayTitle: String? = null,
    @SerialName("Title") val title: String? = null,
    @SerialName("IsExternal") val isExternal: Boolean? = null,
    @SerialName("IsDefault") val isDefault: Boolean? = null,
    @SerialName("IsForced") val isForced: Boolean? = null,
    @SerialName("IsHearingImpaired") val isHearingImpaired: Boolean? = null,
    @SerialName("IsTextSubtitleStream") val isTextSubtitleStream: Boolean? = null,
    @SerialName("DeliveryMethod") val deliveryMethod: String? = null,
    @SerialName("DeliveryUrl") val deliveryUrl: String? = null,
    @SerialName("Width") val width: Int? = null,
    @SerialName("Height") val height: Int? = null,
    @SerialName("BitDepth") val bitDepth: Int? = null,
    @SerialName("VideoRange") val videoRange: String? = null,
    @SerialName("VideoRangeType") val videoRangeType: String? = null,
    @SerialName("Channels") val channels: Int? = null,
    @SerialName("ChannelLayout") val channelLayout: String? = null,
    @SerialName("Profile") val profile: String? = null,
    @SerialName("AverageFrameRate") val averageFrameRate: Float? = null,
    @SerialName("RealFrameRate") val realFrameRate: Float? = null,
) {
    /** Pictures a second, if the server knows and it can be true. */
    val rate: Float? get() = listOfNotNull(realFrameRate, averageFrameRate).firstOrNull { it in 10f..120f }
}

@Serializable
data class MediaSource(
    @SerialName("Id") val id: String = "",
    @SerialName("Name") val name: String? = null,
    @SerialName("Path") val path: String? = null,
    @SerialName("IsRemote") val isRemote: Boolean? = null,
    @SerialName("Container") val container: String? = null,
    @SerialName("Size") val size: Long? = null,
    @SerialName("Bitrate") val bitrate: Long? = null,
    @SerialName("RunTimeTicks") val runTimeTicks: Long? = null,
    @SerialName("MediaStreams") val mediaStreams: List<MediaStream> = emptyList(),
    @SerialName("DefaultAudioStreamIndex") val defaultAudioStreamIndex: Int? = null,
    @SerialName("DefaultSubtitleStreamIndex") val defaultSubtitleStreamIndex: Int? = null,
    @SerialName("SupportsDirectPlay") val supportsDirectPlay: Boolean? = null,
    @SerialName("SupportsDirectStream") val supportsDirectStream: Boolean? = null,
    @SerialName("SupportsTranscoding") val supportsTranscoding: Boolean? = null,
    @SerialName("TranscodingUrl") val transcodingUrl: String? = null,
    @SerialName("TranscodingSubProtocol") val transcodingSubProtocol: String? = null,
) {
    val audioStreams: List<MediaStream> get() = mediaStreams.filter { it.type == "Audio" }
    /** The sound tracks inside the file, in its order. */
    val fileAudio: List<MediaStream> get() = audioStreams.filter { it.isExternal != true }
    val subtitleStreams: List<MediaStream> get() = mediaStreams.filter { it.type == "Subtitle" }
    val videoStream: MediaStream? get() = mediaStreams.firstOrNull { it.type == "Video" }
}

@Serializable
data class Person(
    @SerialName("Id") val id: String = "",
    @SerialName("Name") val name: String = "",
    @SerialName("Role") val role: String? = null,
    @SerialName("Type") val type: String? = null,
    @SerialName("PrimaryImageTag") val primaryImageTag: String? = null,
)

@Serializable
data class NameRef(@SerialName("Name") val name: String = "")

@Serializable
data class Chapter(
    @SerialName("StartPositionTicks") val startPositionTicks: Long = 0,
    @SerialName("Name") val name: String? = null,
)

/** One trickplay resolution: sheets of [tileWidth] x [tileHeight] thumbnails, one every [interval] ms. */
@Serializable
data class TrickplayInfo(
    @SerialName("Width") val width: Int = 0,
    @SerialName("Height") val height: Int = 0,
    @SerialName("TileWidth") val tileWidth: Int = 0,
    @SerialName("TileHeight") val tileHeight: Int = 0,
    @SerialName("ThumbnailCount") val thumbnailCount: Int = 0,
    @SerialName("Interval") val interval: Int = 0,
)

@Serializable
data class Item(
    @SerialName("Id") val id: String = "",
    @SerialName("Name") val name: String = "",
    /** What it's called where it's from. */
    @SerialName("OriginalTitle") val originalTitle: String? = null,
    /** The name it's sorted by, without "The" and the like. */
    @SerialName("SortName") val sortName: String? = null,
    @SerialName("Type") val type: String = "",
    @SerialName("CollectionType") val collectionType: String? = null,
    @SerialName("Overview") val overview: String? = null,
    @SerialName("Taglines") val taglines: List<String> = emptyList(),
    @SerialName("ProductionYear") val productionYear: Int? = null,
    @SerialName("PremiereDate") val premiereDate: String? = null,
    @SerialName("EndDate") val endDate: String? = null,
    @SerialName("OfficialRating") val officialRating: String? = null,
    @SerialName("CommunityRating") val communityRating: Double? = null,
    @SerialName("CriticRating") val criticRating: Double? = null,
    @SerialName("RunTimeTicks") val runTimeTicks: Long? = null,
    @SerialName("Genres") val genres: List<String> = emptyList(),
    @SerialName("Studios") val studios: List<NameRef> = emptyList(),
    @SerialName("People") val people: List<Person> = emptyList(),
    @SerialName("ImageTags") val imageTags: Map<String, String> = emptyMap(),
    @SerialName("BackdropImageTags") val backdropImageTags: List<String> = emptyList(),
    /** By kind of picture and its tag: a few letters that draw a soft version of it (BlurHash.kt). */
    @SerialName("ImageBlurHashes") val imageBlurHashes: Map<String, Map<String, String>> = emptyMap(),
    @SerialName("ParentBackdropItemId") val parentBackdropItemId: String? = null,
    @SerialName("ParentBackdropImageTags") val parentBackdropImageTags: List<String> = emptyList(),
    @SerialName("ParentThumbItemId") val parentThumbItemId: String? = null,
    @SerialName("ParentThumbImageTag") val parentThumbImageTag: String? = null,
    @SerialName("ParentLogoItemId") val parentLogoItemId: String? = null,
    @SerialName("ParentLogoImageTag") val parentLogoImageTag: String? = null,
    @SerialName("PrimaryImageTag") val primaryImageTag: String? = null,
    @SerialName("SeriesId") val seriesId: String? = null,
    @SerialName("SeriesName") val seriesName: String? = null,
    @SerialName("SeriesPrimaryImageTag") val seriesPrimaryImageTag: String? = null,
    @SerialName("SeasonId") val seasonId: String? = null,
    @SerialName("SeasonName") val seasonName: String? = null,
    @SerialName("IndexNumber") val indexNumber: Int? = null,
    @SerialName("ParentIndexNumber") val parentIndexNumber: Int? = null,
    @SerialName("ChildCount") val childCount: Int? = null,
    @SerialName("UserData") val userData: UserData? = null,
    @SerialName("MediaSources") val mediaSources: List<MediaSource> = emptyList(),
    @SerialName("PrimaryImageAspectRatio") val primaryImageAspectRatio: Double? = null,
    @SerialName("Status") val status: String? = null,
    /** A person's birthplace. */
    @SerialName("ProductionLocations") val productionLocations: List<String> = emptyList(),
    @SerialName("Chapters") val chapters: List<Chapter> = emptyList(),
    @SerialName("Trickplay") val trickplay: Map<String, Map<String, TrickplayInfo>> = emptyMap(),
    /** Whether the server lets this account download the file (Jellyfin's download permission). */
    @SerialName("CanDownload") val canDownload: Boolean? = null,
    @SerialName("ServerId") val serverId: String? = null,
    /** Its pages elsewhere, such as TMDB's (Links.kt). */
    @SerialName("ExternalUrls") val externalUrls: List<ExternalUrl> = emptyList(),
) {
    val played: Boolean get() = userData?.played == true
    val isFavorite: Boolean get() = userData?.isFavorite == true
    /** On the watchlist (Watchlist.kt), where films and whole shows can be. */
    val isSaved: Boolean get() = userData?.isSaved == true
    val canSave: Boolean get() = type == "Movie" || type == "Series"
    val resumeTicks: Long get() = userData?.playbackPositionTicks ?: 0L
    val isFolderLike: Boolean get() = type in setOf("CollectionFolder", "Folder", "UserView")
    val isPlayable: Boolean get() = type in PLAYABLE_TYPES

    /** Types that open the title page, and can be played from a card or the actions menu. */
    companion object {
        val PLAYABLE_TYPES: Set<String> = setOf("Movie", "Episode", "Series", "Season", "Video", "MusicVideo")
        val DIRECT_PLAY_TYPES: Set<String> = setOf("Movie", "Episode", "Video", "MusicVideo")
    }
}

@Serializable
data class ItemsResult(
    @SerialName("Items") val items: List<Item> = emptyList(),
    @SerialName("TotalRecordCount") val totalRecordCount: Int = 0,
)

@Serializable
data class PublicInfo(
    @SerialName("ServerName") val serverName: String = "",
    @SerialName("Version") val version: String = "",
    @SerialName("Id") val id: String = "",
)

/** Someone the server shows on its sign-in page (each person can be left off it). */
@Serializable
data class PublicUser(
    @SerialName("Id") val id: String = "",
    @SerialName("Name") val name: String = "",
    @SerialName("HasPassword") val hasPassword: Boolean = true,
    @SerialName("PrimaryImageTag") val primaryImageTag: String? = null,
)

@Serializable
data class UserRef(@SerialName("Id") val id: String = "", @SerialName("Name") val name: String = "")

@Serializable
data class AuthResult(@SerialName("AccessToken") val accessToken: String = "", @SerialName("User") val user: UserRef = UserRef())

@Serializable
data class QuickConnectStart(@SerialName("Secret") val secret: String = "", @SerialName("Code") val code: String = "")

@Serializable
data class QuickConnectState(@SerialName("Authenticated") val authenticated: Boolean = false)

@Serializable
data class PlaybackInfoResponse(
    @SerialName("MediaSources") val mediaSources: List<MediaSource> = emptyList(),
    @SerialName("PlaySessionId") val playSessionId: String? = null,
    @SerialName("ErrorCode") val errorCode: String? = null,
)

@Serializable
data class MediaSegment(
    @SerialName("Type") val type: String = "",
    @SerialName("StartTicks") val startTicks: Long = 0,
    @SerialName("EndTicks") val endTicks: Long = 0,
)

@Serializable
data class MediaSegmentsResult(@SerialName("Items") val items: List<MediaSegment> = emptyList())

/** Body of /Sessions/Playing, /Sessions/Playing/Progress and /Sessions/Playing/Stopped. */
@Serializable
data class PlaybackReport(
    @SerialName("ItemId") val itemId: String,
    @SerialName("MediaSourceId") val mediaSourceId: String,
    @SerialName("PlaySessionId") val playSessionId: String? = null,
    @SerialName("PositionTicks") val positionTicks: Long,
    @SerialName("IsPaused") val isPaused: Boolean,
    @SerialName("IsMuted") val isMuted: Boolean = false,
    @SerialName("VolumeLevel") val volumeLevel: Int = 100,
    @SerialName("CanSeek") val canSeek: Boolean = true,
    @SerialName("PlayMethod") val playMethod: String,
    @SerialName("AudioStreamIndex") val audioStreamIndex: Int? = null,
    @SerialName("SubtitleStreamIndex") val subtitleStreamIndex: Int = -1,
    @SerialName("EventName") val eventName: String? = null,
)
