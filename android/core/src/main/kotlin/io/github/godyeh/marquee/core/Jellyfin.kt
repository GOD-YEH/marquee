package io.github.godyeh.marquee.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.encodeToString
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonObject
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * A failed request. [status] is the HTTP status, or 0 when the server couldn't be reached,
 * so callers can send a 401 to sign-in (STANDARDS §12).
 */
class ApiException(val status: Int, message: String, cause: Throwable? = null) : Exception(message, cause)

/** Who we are, sent with every request in the MediaBrowser Authorization header. */
data class ClientInfo(val deviceName: String, val deviceId: String, val version: String)

/** Adds http:// when missing and drops trailing slashes, like the desktop client. */
fun normalizeServer(input: String): String {
    var s = input.trim().trimEnd('/')
    if (!s.startsWith("http://", ignoreCase = true) && !s.startsWith("https://", ignoreCase = true)) s = "http://$s"
    return s
}

private val JSON_TYPE = "application/json".toMediaType()

/** The transport shared by signed-out (sign-in) and signed-in calls. */
class JellyfinHttp(val ok: OkHttpClient, val client: ClientInfo) {

    /** Header values must be plain ASCII and can't contain quotes. */
    private fun clean(v: String) = v.map { if (it.code in 32..126 && it != '"') it else '_' }.joinToString("")

    fun authorization(token: String?): String = buildString {
        append("MediaBrowser Client=\"Marquee\", Device=\"${clean(client.deviceName)}\", ")
        append("DeviceId=\"${clean(client.deviceId)}\", Version=\"${clean(client.version)}\"")
        if (token != null) append(", Token=\"$token\"")
    }

    fun url(server: String, path: String, params: Map<String, Any?> = emptyMap()): HttpUrl {
        val base = server.toHttpUrlOrNull() ?: throw ApiException(0, "That server address isn't valid.")
        val b = base.newBuilder().addPathSegments(path.trimStart('/'))
        for ((k, v) in params) if (v != null && v.toString().isNotEmpty()) b.addQueryParameter(k, v.toString())
        return b.build()
    }

    suspend fun <T> call(
        server: String,
        path: String,
        token: String?,
        params: Map<String, Any?> = emptyMap(),
        method: String = "GET",
        body: String? = null,
        reader: DeserializationStrategy<T>?,
    ): T? {
        val req = Request.Builder()
            .url(url(server, path, params))
            .header("Authorization", authorization(token))
            .method(method, if (method == "GET") null else (body ?: "").toRequestBody(JSON_TYPE))
            .build()
        // Queued from the caller's thread, so requests go out in the order they're made (a playback
        // Start before its first Progress).
        val res = try {
            ok.newCall(req).await()
        } catch (e: IOException) {
            throw ApiException(0, "Couldn't reach the server.", e)
        }
        // OkHttp hands over the reply once its headers arrive; the body still has to come off the
        // network, which Android forbids on the main thread (NetworkOnMainThreadException for any
        // reply that hasn't fully arrived yet), so it's read, and parsed, on the IO dispatcher.
        return res.use { r ->
            withContext(Dispatchers.IO) {
                if (!r.isSuccessful) {
                    val msg = if (r.code == 401 && token != null) "You were signed out by the server." else "The server returned an error (HTTP ${r.code})."
                    throw ApiException(r.code, msg)
                }
                val text = try {
                    r.body?.string().orEmpty()
                } catch (e: IOException) {
                    throw ApiException(0, "Couldn't reach the server.", e)
                }
                if (reader == null || text.isBlank()) return@withContext null
                try {
                    MarqueeJson.decodeFromString(reader, text)
                } catch (e: Exception) {
                    throw ApiException(r.code, "The server sent something unexpected.", e)
                }
            }
        }
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) = cont.resume(response)
        override fun onFailure(call: Call, e: IOException) {
            if (!cont.isCancelled) cont.resumeWithException(e)
        }
    })
    cont.invokeOnCancellation { runCatching { cancel() } }
}

/** Sign-in calls, made before there is a session. */
class JellyfinAuth(private val http: JellyfinHttp) {

    suspend fun publicInfo(server: String): PublicInfo =
        http.call(server, "System/Info/Public", null, reader = PublicInfo.serializer())
            ?: throw ApiException(0, "That doesn't look like a Jellyfin server.")

    suspend fun login(server: String, username: String, password: String): Session {
        val body = MarqueeJson.encodeToString(mapOf("Username" to username, "Pw" to password))
        val r = try {
            http.call(server, "Users/AuthenticateByName", null, method = "POST", body = body, reader = AuthResult.serializer())
        } catch (e: ApiException) {
            if (e.status == 401) throw ApiException(401, "That username or password isn't right.")
            throw e
        } ?: throw ApiException(0, "The server sent something unexpected.")
        return Session(server, r.accessToken, r.user.id, r.user.name)
    }

    suspend fun quickConnectEnabled(server: String): Boolean = try {
        http.call(server, "QuickConnect/Enabled", null, reader = Boolean.serializer()) == true
    } catch (e: ApiException) {
        false
    }

    suspend fun quickConnectStart(server: String): QuickConnectStart = try {
        http.call(server, "QuickConnect/Initiate", null, method = "POST", reader = QuickConnectStart.serializer())
    } catch (e: ApiException) {
        // Servers before 10.9 used GET here.
        if (e.status == 405) http.call(server, "QuickConnect/Initiate", null, reader = QuickConnectStart.serializer()) else throw e
    } ?: throw ApiException(0, "The server sent something unexpected.")

    /** True once the code has been approved. Fails with status 404 when the code has expired. */
    suspend fun quickConnectApproved(server: String, secret: String): Boolean =
        http.call(server, "QuickConnect/Connect", null, mapOf("secret" to secret), reader = QuickConnectState.serializer())?.authenticated == true

    suspend fun quickConnectLogin(server: String, secret: String): Session {
        val body = MarqueeJson.encodeToString(mapOf("Secret" to secret))
        val r = http.call(server, "Users/AuthenticateWithQuickConnect", null, method = "POST", body = body, reader = AuthResult.serializer())
            ?: throw ApiException(0, "The server sent something unexpected.")
        return Session(server, r.accessToken, r.user.id, r.user.name)
    }
}

/** Fields the title page needs. */
const val ITEM_FIELDS: String = "Overview,PrimaryImageAspectRatio,Genres,Taglines,Studios,ChildCount,MediaSources,MediaStreams,People,ParentId,CanDownload"
private const val LIST_FIELDS = "Overview,PrimaryImageAspectRatio,ChildCount,Genres"

/** The one shared API layer for signed-in calls (STANDARDS §12). */
class Jellyfin(
    val session: Session,
    private val http: JellyfinHttp,
    private val onUnauthorized: () -> Unit = {},
) {
    private val server get() = session.server
    private val uid get() = session.userId

    private suspend fun <T> call(path: String, params: Map<String, Any?> = emptyMap(), method: String = "GET", body: String? = null, reader: DeserializationStrategy<T>?): T? =
        try {
            http.call(server, path, session.token, params, method, body, reader)
        } catch (e: ApiException) {
            if (e.status == 401) onUnauthorized()
            throw e
        }

    private suspend fun <T> get(path: String, params: Map<String, Any?>, reader: DeserializationStrategy<T>): T =
        call(path, params, reader = reader) ?: throw ApiException(0, "The server sent something unexpected.")

    private suspend fun items(path: String, params: Map<String, Any?>) = get(path, params, ItemsResult.serializer())

    /** Header value for media requests (images, streams) so the token never goes in a URL. */
    val authorization: String get() = http.authorization(session.token)

    suspend fun me() { call<Unit>("Users/Me", reader = null) }

    /** Best effort: signing out with a token the server already dropped isn't an "expired" event. */
    suspend fun logout() {
        runCatching { http.call<Unit>(server, "Sessions/Logout", session.token, method = "POST", reader = null) }
    }

    suspend fun views() = items("UserViews", mapOf("userId" to uid))

    suspend fun resume(limit: Int = 16) = items(
        "UserItems/Resume",
        mapOf("userId" to uid, "limit" to limit, "fields" to LIST_FIELDS, "mediaTypes" to "Video", "enableImageTypes" to "Primary,Backdrop,Thumb,Logo"),
    )

    suspend fun nextUp(limit: Int = 16, seriesId: String? = null) = items(
        "Shows/NextUp",
        mapOf("userId" to uid, "limit" to limit, "seriesId" to seriesId, "fields" to LIST_FIELDS, "enableResumable" to false, "disableFirstEpisode" to false),
    )

    suspend fun latest(parentId: String, limit: Int = 20): List<Item> = get(
        "Items/Latest",
        mapOf("userId" to uid, "parentId" to parentId, "limit" to limit, "fields" to LIST_FIELDS, "groupItems" to true),
        ListSerializer(Item.serializer()),
    )

    suspend fun items(params: Map<String, Any?>) = items("Items", mapOf("userId" to uid, "fields" to LIST_FIELDS) + params)

    suspend fun item(id: String, fields: String = ITEM_FIELDS): Item = get("Items/$id", mapOf("userId" to uid, "fields" to fields), Item.serializer())

    suspend fun seasons(seriesId: String) = items("Shows/$seriesId/Seasons", mapOf("userId" to uid, "fields" to LIST_FIELDS))

    suspend fun episodes(seriesId: String, seasonId: String) =
        items("Shows/$seriesId/Episodes", mapOf("userId" to uid, "seasonId" to seasonId, "fields" to "$LIST_FIELDS,MediaSources,CanDownload"))

    /** The episode after [episode] in the show, if there is one. */
    suspend fun nextEpisode(episode: Item): Item? {
        val seriesId = episode.seriesId ?: return null
        val r = items("Shows/$seriesId/Episodes", mapOf("userId" to uid, "startItemId" to episode.id, "limit" to 2, "fields" to "$LIST_FIELDS,MediaSources"))
        return r.items.getOrNull(1)?.takeIf { it.id != episode.id }
    }

    suspend fun similar(id: String, limit: Int = 12) = items("Items/$id/Similar", mapOf("userId" to uid, "limit" to limit, "fields" to LIST_FIELDS))

    suspend fun genres(parentId: String): List<String> =
        items("Genres", mapOf("parentId" to parentId, "userId" to uid)).items.map { it.name }

    suspend fun search(term: String, limit: Int = 40) =
        items(mapOf("searchTerm" to term, "recursive" to true, "limit" to limit, "includeItemTypes" to "Movie,Series,Episode,BoxSet"))

    suspend fun searchPeople(term: String, limit: Int = 12) =
        items("Persons", mapOf("searchTerm" to term, "limit" to limit, "userId" to uid)).items.map { it.copy(type = "Person") }

    /** Everything the user has hearted (people come from [favoritePeople]). */
    suspend fun favorites() = items(
        mapOf(
            "recursive" to true, "isFavorite" to true, "includeItemTypes" to "Movie,Series,Episode,BoxSet,Video,MusicVideo",
            "sortBy" to "SortName", "sortOrder" to "Ascending", "limit" to 500,
        ),
    ).items

    suspend fun favoritePeople() =
        items("Persons", mapOf("userId" to uid, "isFavorite" to true, "limit" to 100)).items.map { it.copy(type = "Person") }

    suspend fun personCredits(personId: String) = items(
        mapOf("personIds" to personId, "recursive" to true, "includeItemTypes" to "Movie,Series", "sortBy" to "PremiereDate,ProductionYear", "sortOrder" to "Descending"),
    ).items

    suspend fun setPlayed(id: String, played: Boolean) {
        call<Unit>("UserPlayedItems/$id", mapOf("userId" to uid), if (played) "POST" else "DELETE", reader = null)
    }

    suspend fun setFavorite(id: String, favorite: Boolean) {
        call<Unit>("UserFavoriteItems/$id", mapOf("userId" to uid), if (favorite) "POST" else "DELETE", reader = null)
    }

    // ---- Playback

    suspend fun playbackInfo(itemId: String, request: JsonObject): PlaybackInfoResponse =
        call("Items/$itemId/PlaybackInfo", mapOf("userId" to uid), "POST", request.toString(), PlaybackInfoResponse.serializer())
            ?: PlaybackInfoResponse()

    suspend fun segments(itemId: String): List<MediaSegment> =
        call("MediaSegments/$itemId", reader = MediaSegmentsResult.serializer())?.items.orEmpty()

    /**
     * Progress reports never throw: a failed report must not stop playback. Says whether the server
     * got it, so a download watched without a connection can tell it later.
     */
    suspend fun report(event: PlaybackEvent, body: PlaybackReport): Boolean =
        runCatching { call<Unit>(event.path, method = "POST", body = MarqueeJson.encodeToString(PlaybackReport.serializer(), body), reader = null) }.isSuccess

    fun streamUrl(itemId: String, sourceId: String, playSessionId: String?): String =
        http.url(server, "Videos/$itemId/stream", mapOf("static" to true, "mediaSourceId" to sourceId, "deviceId" to http.client.deviceId, "playSessionId" to playSessionId)).toString()

    /**
     * The original file of one version, for a download. A version's media source id is the id of
     * the item that holds its file, and the server checks the account may download.
     */
    fun downloadUrl(sourceId: String): String = http.url(server, "Items/$sourceId/Download").toString()

    /** An external subtitle file in [format] (ass, srt, vtt), for a download. */
    fun subtitleUrl(itemId: String, sourceId: String, index: Int, format: String): String =
        http.url(server, "Videos/$itemId/$sourceId/Subtitles/$index/0/Stream.$format").toString()

    /** Jellyfin gives transcoding and subtitle URLs relative to the server. */
    fun absolute(relative: String): String = if (relative.startsWith("http", ignoreCase = true)) relative else server.trimEnd('/') + "/" + relative.trimStart('/')

    fun trickplaySheet(itemId: String, sourceId: String, width: Int, sheet: Int): String =
        http.url(server, "Videos/$itemId/Trickplay/$width/$sheet.jpg", mapOf("mediaSourceId" to sourceId)).toString()

    // ---- Artwork (falls back to the parent series' images, like desktop)

    fun image(id: String?, type: String, tag: String?, maxWidth: Int? = null, maxHeight: Int? = null): String? {
        if (id.isNullOrEmpty() || tag.isNullOrEmpty()) return null
        return http.url(server, "Items/$id/Images/$type", mapOf("tag" to tag, "quality" to 90, "maxWidth" to maxWidth, "maxHeight" to maxHeight)).toString()
    }

    fun poster(it: Item, w: Int = 400): String? = when {
        it.imageTags["Primary"] != null && it.type != "Episode" -> image(it.id, "Primary", it.imageTags["Primary"], w)
        it.seriesId != null && it.seriesPrimaryImageTag != null -> image(it.seriesId, "Primary", it.seriesPrimaryImageTag, w)
        else -> image(it.id, "Primary", it.imageTags["Primary"] ?: it.primaryImageTag, w)
    }

    fun backdrop(it: Item, w: Int = 1920): String? = when {
        it.backdropImageTags.isNotEmpty() -> image(it.id, "Backdrop", it.backdropImageTags[0], w)
        it.parentBackdropItemId != null && it.parentBackdropImageTags.isNotEmpty() -> image(it.parentBackdropItemId, "Backdrop", it.parentBackdropImageTags[0], w)
        else -> null
    }

    /** Landscape art for Continue Watching style cards. */
    fun landscape(it: Item, w: Int = 640): String? = when {
        it.type == "Episode" && it.imageTags["Primary"] != null -> image(it.id, "Primary", it.imageTags["Primary"], w)
        it.imageTags["Thumb"] != null -> image(it.id, "Thumb", it.imageTags["Thumb"], w)
        it.parentThumbItemId != null && it.parentThumbImageTag != null -> image(it.parentThumbItemId, "Thumb", it.parentThumbImageTag, w)
        else -> backdrop(it, w) ?: poster(it, w)
    }

    fun logo(it: Item, w: Int = 800): String? = when {
        it.imageTags["Logo"] != null -> image(it.id, "Logo", it.imageTags["Logo"], w)
        it.parentLogoItemId != null && it.parentLogoImageTag != null -> image(it.parentLogoItemId, "Logo", it.parentLogoImageTag, w)
        else -> null
    }

    fun personImage(p: Person, w: Int = 240): String? = image(p.id, "Primary", p.primaryImageTag, w)
}

enum class PlaybackEvent(val path: String) {
    Start("Sessions/Playing"),
    Progress("Sessions/Playing/Progress"),
    Stopped("Sessions/Playing/Stopped"),
}
