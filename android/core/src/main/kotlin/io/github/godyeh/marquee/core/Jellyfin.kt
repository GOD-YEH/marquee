package io.github.godyeh.marquee.core

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.CacheControl
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

/**
 * A failed request. [status] is the HTTP status, or 0 when the server couldn't be reached,
 * so callers can send a 401 to sign-in (STANDARDS §12).
 */
class ApiException(val status: Int, message: String, cause: Throwable? = null) : Exception(message, cause)

/** Who we are, sent with every request in the MediaBrowser Authorization header. */
data class ClientInfo(val deviceName: String, val deviceId: String, val version: String)

/** The addresses worth trying for what was typed, best first: people leave out "https://" and the port. */
fun serverCandidates(input: String): List<String> {
    val s = input.trim().trimEnd('/')
    if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(s)) return listOf(s)
    val host = s.substringBefore('/')
    val rest = s.substring(host.length)
    return when (Regex(":(\\d+)$").find(host)?.groupValues?.get(1)) {
        null -> listOf("https://$s", "http://$host:8096$rest", "http://$s")
        "443", "8920" -> listOf("https://$s", "http://$s")
        else -> listOf("http://$s", "https://$s")
    }
}

/** A failure to reach the server at all, in words people can act on. */
private fun unreachable(e: IOException) =
    ApiException(0, if (e is InterruptedIOException) "The server took too long to answer." else "Couldn’t reach the server.", e)

private const val UNREADABLE = "The server’s reply couldn’t be read."

private val JSON_TYPE = "application/json".toMediaType()

/** Marks calls that may only use the answers kept from last time ([fromLastTime]). */
private object Kept : CoroutineContext.Element, CoroutineContext.Key<Kept> {
    override val key get() = this
}

/**
 * Runs [block] with the answers the server gave last time, without asking it: a page has something
 * to show while the real answer is on its way. Fails when one of them wasn't kept.
 */
suspend fun <T> fromLastTime(block: suspend () -> T): T = withContext(Kept) { block() }

/** Marks calls that need the server itself ([fromServer]). */
private object Fresh : CoroutineContext.Element, CoroutineContext.Key<Fresh> {
    override val key get() = this
}

/** Runs [block] with answers from the server only: when it can't be reached that fails, instead of giving last time's. */
suspend fun <T> fromServer(block: suspend () -> T): T = withContext(Fresh) { block() }

/** What came back, null for nothing. [kept]: the server couldn't be reached (or wasn't asked), so it's what it said last time. */
class Answer<T>(val value: T?, val kept: Boolean)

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
        val base = server.toHttpUrlOrNull() ?: throw ApiException(0, "That server address isn’t valid.")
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
    ): T? = answer(server, path, token, params, method, body, reader).value

    suspend fun <T> answer(
        server: String,
        path: String,
        token: String?,
        params: Map<String, Any?> = emptyMap(),
        method: String = "GET",
        body: String? = null,
        reader: DeserializationStrategy<T>?,
    ): Answer<T> {
        val whose = currentCoroutineContext()
        val req = Request.Builder()
            .url(url(server, path, params))
            .header("Authorization", authorization(token))
            .method(method, if (method == "GET") null else (body ?: "").toRequestBody(JSON_TYPE))
            .apply {
                if (whose[Kept] != null) cacheControl(CacheControl.FORCE_CACHE)
                else if (whose[Fresh] != null) cacheControl(CacheControl.FORCE_NETWORK)
            }
            .build()
        // Queued from the caller's thread, so requests go out in the order they're made (a playback
        // Start before its first Progress).
        val res = try {
            ok.newCall(req).await()
        } catch (e: IOException) {
            throw unreachable(e)
        }
        // OkHttp hands over the reply once its headers arrive; the body still has to come off the
        // network, which Android forbids on the main thread (NetworkOnMainThreadException for any
        // reply that hasn't fully arrived yet), so it's read, and parsed, on the IO dispatcher.
        return res.use { r ->
            withContext(Dispatchers.IO) {
                if (!r.isSuccessful) throw ApiException(r.code, httpMessage(r.code))
                val text = try {
                    r.body?.string().orEmpty()
                } catch (e: IOException) {
                    throw unreachable(e)
                }
                if (reader == null || text.isBlank()) return@withContext Answer(null, kept = false)
                try {
                    Answer(MarqueeJson.decodeFromString(reader, text), kept = r.networkResponse == null)
                } catch (e: Exception) {
                    throw ApiException(r.code, UNREADABLE, e)
                }
            }
        }
    }

    /** Whether the server is there at all. Any answer counts, but it has to come from the server itself, and soon. */
    suspend fun answers(server: String): Boolean {
        val soon = ok.newBuilder().callTimeout(4, TimeUnit.SECONDS).build()
        // Never kept, so an answer from last time can't stand in for a server that's gone.
        val req = Request.Builder().url(url(server, INFO_PATH)).cacheControl(CacheControl.Builder().noStore().build()).build()
        return runCatching { soon.newCall(req).await().close() }.isSuccess
    }

    /** Asks one address whether a Jellyfin server is there. */
    internal suspend fun ask(base: String): FoundServer {
        val soon = ok.newBuilder().callTimeout(FIND_MS, TimeUnit.MILLISECONDS).build()
        val req = Request.Builder().url(url(base, INFO_PATH)).header("Authorization", authorization(null)).build()
        try {
            return soon.newCall(req).await().use { r ->
                val text = withContext(Dispatchers.IO) { if (r.isSuccessful) r.body?.string() else null }
                val info = text?.let { runCatching { MarqueeJson.decodeFromString(PublicInfo.serializer(), it) }.getOrNull() }
                if (info == null || info.id.isEmpty() || info.version.isEmpty()) throw ApiException(r.code, "That address answers, but it isn’t a Jellyfin server.")
                // A server that moved (to https, usually) sends us on to its new address. Signing in has to
                // go there directly: a request that is sent on doesn't take the username and password along.
                val at = r.request.url.toString()
                FoundServer(if (at.endsWith(INFO_PATH, ignoreCase = true)) at.dropLast(INFO_PATH.length).trimEnd('/') else base, info)
            }
        } catch (e: IOException) {
            throw unreachable(e)
        }
    }
}

private const val INFO_PATH = "System/Info/Public"

/** How long an address gets to answer, and how long a better one still gets once another has. */
private const val FIND_MS = 8_000L
private const val BETTER_MS = 1_200L

/** How long a playback report may take. */
private const val REPORT_MS = 10_000L

/** A Jellyfin server, at the address to use from now on. */
data class FoundServer(val server: String, val info: PublicInfo)

/** Whether an address is on a server (which may sit under a path, as https://host/jellyfin). */
fun onServer(url: String, server: String): Boolean {
    val at = url.toHttpUrlOrNull() ?: return false
    val base = server.toHttpUrlOrNull() ?: return false
    val root = base.encodedPath.trimEnd('/')
    return at.scheme == base.scheme && at.host == base.host && at.port == base.port && (at.encodedPath == root || at.encodedPath.startsWith("$root/"))
}

internal suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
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

    /** Finds the server for what was typed: every likely address is asked at once, and the best that answers wins. */
    suspend fun findServer(input: String): FoundServer = coroutineScope {
        val bases = serverCandidates(input)
        val answers = Channel<Pair<Int, Result<FoundServer>>>(bases.size)
        val asking = bases.mapIndexed { i, base -> launch { answers.send(i to runCatching { http.ask(base) }) } }
        val waiting = bases.indices.toMutableSet()
        var best: Pair<Int, FoundServer>? = null
        var error: Throwable? = null
        while (waiting.isNotEmpty()) {
            val (i, answer) = when {
                best == null -> answers.receive()
                waiting.any { it < best!!.first } -> withTimeoutOrNull(BETTER_MS) { answers.receive() } ?: break
                else -> break
            }
            waiting -= i
            answer.fold(
                { found -> if (best == null || i < best!!.first) best = i to found },
                // "It isn't a Jellyfin server" says more than "couldn't reach it".
                { e -> if (error == null || (e as? ApiException)?.status != 0) error = e },
            )
        }
        asking.forEach { it.cancel() }
        best?.second ?: throw (error ?: ApiException(0, "Couldn’t reach the server."))
    }

    /** The people the server shows on its sign-in page; none when it shows nobody. */
    suspend fun publicUsers(server: String): List<PublicUser> =
        http.call(server, "Users/Public", null, reader = ListSerializer(PublicUser.serializer())).orEmpty()

    fun userImage(server: String, u: PublicUser, w: Int): Art? = u.primaryImageTag?.let { tag ->
        Art(http.url(server, "UserImage", mapOf("userId" to u.id, "tag" to tag, "quality" to 90, "maxWidth" to w)).toString())
    }

    suspend fun login(server: String, username: String, password: String): Session {
        val body = MarqueeJson.encodeToString(mapOf("Username" to username, "Pw" to password))
        val r = try {
            http.call(server, "Users/AuthenticateByName", null, method = "POST", body = body, reader = AuthResult.serializer())
        } catch (e: ApiException) {
            if (e.status == 401) throw ApiException(401, "That username and password don’t match.")
            throw e
        } ?: throw ApiException(0, UNREADABLE)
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
    } ?: throw ApiException(0, UNREADABLE)

    /** True once the code has been approved. Fails with status 404 when the code has expired. */
    suspend fun quickConnectApproved(server: String, secret: String): Boolean =
        http.call(server, "QuickConnect/Connect", null, mapOf("secret" to secret), reader = QuickConnectState.serializer())?.authenticated == true

    suspend fun quickConnectLogin(server: String, secret: String): Session {
        val body = MarqueeJson.encodeToString(mapOf("Secret" to secret))
        val r = http.call(server, "Users/AuthenticateWithQuickConnect", null, method = "POST", body = body, reader = AuthResult.serializer())
            ?: throw ApiException(0, UNREADABLE)
        return Session(server, r.accessToken, r.user.id, r.user.name)
    }
}

/** Fields the title page needs, and the player after it. */
private const val ITEM_FIELDS =
    "Overview,PrimaryImageAspectRatio,Genres,Taglines,Studios,ChildCount,MediaSources,MediaStreams,People,ParentId,CanDownload,ProductionLocations,ExternalUrls,Chapters,Trickplay"
/** What can be found by a name that isn't quite right, and how long the library's names are good for. */
private val NAMED = setOf("Movie", "Series", "BoxSet")
private const val NAMES_NS = 10 * 60_000_000_000L

/** How long something that was found waits for titles in Chinese that are said so. */
private const val MORE_MS = 1000L

private const val LIST_FIELDS = "Overview,PrimaryImageAspectRatio,ChildCount,Genres,Taglines"

/** What an app wants to remember for an account, which the server keeps for it; and in there, what was taken out of Continue Watching. */
private const val PREFERENCES = "DisplayPreferences/marquee"
private const val REMOVED = "removedFromContinueWatching"

private fun removedIn(preferences: JsonObject): List<String> =
    ((preferences["CustomPrefs"] as? JsonObject)?.get(REMOVED) as? JsonPrimitive)?.contentOrNull.orEmpty().split(',').filter { it.isNotEmpty() }

/** A picture's address, and the soft version of it (BlurHash) to show until it's there. */
data class Art(val url: String, val hash: String? = null)

/** The first one not watched yet, or the first when all are. */
private fun List<Item>.firstUnwatched(): Item? = firstOrNull { !it.played } ?: firstOrNull()

/** Whether this, next in the server's list, follows on from [episode]: a show's specials come before its first season there. */
internal fun Item.follows(episode: Item): Boolean =
    id != episode.id && !(episode.parentIndexNumber == 0 && parentIndexNumber == 1 && indexNumber == 1)

/** The one shared API layer for signed-in calls (STANDARDS §12). [titles] learns every title that comes back. */
class Jellyfin(
    val session: Session,
    private val http: JellyfinHttp,
    val titles: Titles = Titles(),
    private val onUnauthorized: () -> Unit = {},
) {
    private val server get() = session.server
    private val uid get() = session.userId

    private suspend fun <T> call(path: String, params: Map<String, Any?> = emptyMap(), method: String = "GET", body: String? = null, reader: DeserializationStrategy<T>?): T? =
        answer(path, params, method, body, reader).value

    private val onTheWay = AtomicInteger()

    /** How many answers are still on their way. */
    val waiting: Int get() = onTheWay.get()

    private suspend fun <T> answer(path: String, params: Map<String, Any?>, method: String, body: String?, reader: DeserializationStrategy<T>?): Answer<T> {
        onTheWay.incrementAndGet()
        try {
            return http.answer(server, path, session.token, params, method, body, reader)
        } catch (e: ApiException) {
            if (e.status == 401) onUnauthorized()
            throw e
        } finally {
            onTheWay.decrementAndGet()
        }
    }

    private suspend fun <T> get(path: String, params: Map<String, Any?>, reader: DeserializationStrategy<T>): T =
        call(path, params, reader = reader) ?: throw ApiException(0, UNREADABLE)

    /** A list of something other than titles (libraries, genres). */
    private suspend fun list(path: String, params: Map<String, Any?>): ItemsResult = get(path, params, ItemsResult.serializer())

    /** An answer with titles in it, which every screen learns. One kept from last time is older than anything heard since. */
    private suspend fun <T> learning(path: String, params: Map<String, Any?>, reader: DeserializationStrategy<T>, everything: Boolean = false, items: (T) -> List<Item>): T {
        val asked = titles.now()
        val a = answer(path, params, "GET", null, reader)
        return (a.value ?: throw ApiException(0, UNREADABLE)).also { titles.learn(items(it), if (a.kept) Titles.LAST_TIME else asked, everything) }
    }

    private suspend fun items(path: String, params: Map<String, Any?>): ItemsResult = learning(path, params, ItemsResult.serializer()) { it.items }

    private suspend fun people(params: Map<String, Any?>): List<Item> {
        fun people(r: ItemsResult) = r.items.map { it.copy(type = "Person") }
        return people(learning("Persons", mapOf("userId" to uid) + params, ItemsResult.serializer(), items = ::people))
    }

    /** Header value for media requests (images, streams) so the token never goes in a URL. */
    val authorization: String get() = http.authorization(session.token)

    /**
     * What a request for a video or its subtitles says of who's asking. A title's file can be on another server (a link
     * that's kept in the library): that one isn't told.
     */
    fun signIn(url: String): Map<String, String> = if (onServer(url, server)) mapOf("Authorization" to authorization) else emptyMap()

    /** Who's signed in, as the server has them: their name and their picture. */
    suspend fun me(): PublicUser = get("Users/Me", emptyMap(), PublicUser.serializer())

    /** Best effort: signing out with a token the server already dropped isn't an "expired" event. */
    suspend fun logout() {
        runCatching { http.call<Unit>(server, "Sessions/Logout", session.token, method = "POST", reader = null) }
    }

    suspend fun views() = list("UserViews", mapOf("userId" to uid))

    suspend fun resume(limit: Int = 16) = items(
        "UserItems/Resume",
        mapOf("userId" to uid, "limit" to limit, "fields" to LIST_FIELDS, "mediaTypes" to "Video", "enableImageTypes" to "Primary,Backdrop,Thumb,Logo"),
    )

    private val ours get() = mapOf("userId" to uid, "client" to "Marquee")
    private suspend fun preferences() = get(PREFERENCES, ours, JsonObject.serializer())

    /** What was taken out of Continue Watching (Watching.kt). */
    suspend fun removed(): List<String> = removedIn(preferences())

    private val takingOut = Mutex()

    /** One more. They go one after the other, each from what's there by then: another device adds to it too. */
    suspend fun takeOut(one: String): Unit = takingOut.withLock {
        val now = fromServer { preferences() }
        val custom = (now["CustomPrefs"] as? JsonObject).orEmpty() + (REMOVED to JsonPrimitive(withRemoval(removedIn(now), one).joinToString(",")))
        call<Unit>(PREFERENCES, ours, "POST", JsonObject(now + ("CustomPrefs" to JsonObject(custom))).toString(), reader = null)
    }

    /** The next episode of each show being watched, without those already started (they're in [resume]). */
    suspend fun nextUp(limit: Int = 16) = items(
        "Shows/NextUp",
        // While no show is being watched, older servers fill the list with the first episodes of others, if they're let.
        mapOf("userId" to uid, "limit" to limit, "fields" to LIST_FIELDS, "enableResumable" to false, "disableFirstEpisode" to true),
    )

    /** The episodes that were watched to their end, the last one first. */
    suspend fun watchedLast(limit: Int = 100): List<Item> = items(
        mapOf(
            "recursive" to true, "includeItemTypes" to "Episode", "isPlayed" to true, "sortBy" to "DatePlayed",
            "sortOrder" to "Descending", "limit" to limit, "enableTotalRecordCount" to false, "enableImages" to false, "fields" to "",
        ),
    ).items

    /**
     * The episode a show's Play button plays: the one stopped halfway if that's the last thing watched,
     * else the next in line, else (all watched) the first. Specials only when there's nothing else.
     */
    suspend fun nextEpisode(seriesId: String): Item? = coroutineScope {
        val last = async { runCatching { lastWatched(seriesId) }.getOrNull() }
        val next = nextInLine(seriesId)
        at(last.await(), next)?.let { return@coroutineScope it }
        val seasons = seasons(seriesId).items
        val season = seasons.filter { it.indexNumber != 0 }.firstUnwatched() ?: seasons.firstOrNull()
        season?.let { episodes(seriesId, it.id).items.firstUnwatched() }
    }

    /**
     * The next episodes of a show ([ahead]), from the one it's at: the one stopped halfway, or the next in line. None when all
     * of it has been watched. What was watched last is asked for anew ([fromServer]).
     */
    suspend fun nextEpisodes(seriesId: String): List<Item> = coroutineScope {
        val last = async { lastWatched(seriesId) }
        val first = at(last.await(), nextInLine(seriesId)) ?: return@coroutineScope emptyList()
        items(
            "Shows/$seriesId/Episodes",
            mapOf("userId" to uid, "startItemId" to first.id, "limit" to AHEAD * 8, "isMissing" to false, "fields" to "MediaSources,CanDownload"),
        ).items
    }

    private suspend fun lastWatched(seriesId: String): Item? = items(
        mapOf(
            "parentId" to seriesId, "recursive" to true, "includeItemTypes" to "Episode", "sortBy" to "DatePlayed",
            "sortOrder" to "Descending", "limit" to 1, "enableTotalRecordCount" to false,
        ),
    ).items.firstOrNull()

    /** Without enableResumable, a show whose next episode was started has no next episode at all. */
    private suspend fun nextInLine(seriesId: String): Item? = items(
        "Shows/NextUp",
        mapOf("userId" to uid, "limit" to 1, "seriesId" to seriesId, "fields" to "$LIST_FIELDS,CanDownload", "enableResumable" to true, "disableFirstEpisode" to false),
    ).items.firstOrNull()

    /** The episode a season's Play button plays. */
    suspend fun nextInSeason(season: Item): Item? = season.seriesId?.let { episodes(it, season.id).items.firstUnwatched() }

    suspend fun latest(parentId: String, limit: Int = 20): List<Item> = learning(
        "Items/Latest",
        mapOf("userId" to uid, "parentId" to parentId, "limit" to limit, "fields" to LIST_FIELDS, "groupItems" to true),
        ListSerializer(Item.serializer()),
    ) { it }

    suspend fun items(params: Map<String, Any?>) = items("Items", mapOf("userId" to uid, "fields" to LIST_FIELDS) + params)

    /** Titles by id, a hundred at a time (longer addresses are refused by some proxies). */
    suspend fun byIds(ids: List<String>): List<Item> = ids.chunked(100).flatMap { some -> items(mapOf("ids" to some.joinToString(","))).items }

    suspend fun item(id: String): Item =
        learning("Items/$id", mapOf("userId" to uid, "fields" to ITEM_FIELDS), Item.serializer(), everything = true) { listOf(it) }

    suspend fun seasons(seriesId: String) = items("Shows/$seriesId/Seasons", mapOf("userId" to uid, "fields" to LIST_FIELDS, "isMissing" to false))

    /** Without the ones the server only knows should exist: they can't be played. */
    suspend fun episodes(seriesId: String, seasonId: String) =
        items("Shows/$seriesId/Episodes", mapOf("userId" to uid, "seasonId" to seasonId, "fields" to "$LIST_FIELDS,MediaSources,CanDownload", "isMissing" to false))

    /** Twelve episodes of the season that [episode] is in, from a place in it on, with no more than their chapters ([findRepeated]). */
    suspend fun chaptersAround(episode: Item, from: Int): List<Item> = items(
        "Shows/${episode.seriesId}/Episodes",
        mapOf(
            "userId" to uid, "seasonId" to episode.seasonId, "fields" to "Chapters", "isMissing" to false,
            "enableImages" to false, "enableUserData" to false, "startIndex" to from, "limit" to 12,
        ),
    ).items

    /** The episode after [episode] in the show, if there is one. */
    suspend fun episodeAfter(episode: Item): Item? {
        val seriesId = episode.seriesId ?: return null
        val r = items(
            "Shows/$seriesId/Episodes",
            mapOf("userId" to uid, "startItemId" to episode.id, "limit" to 2, "fields" to "$LIST_FIELDS,MediaSources", "isMissing" to false),
        )
        return r.items.getOrNull(1)?.takeIf { it.follows(episode) }
    }

    suspend fun similar(id: String, limit: Int = 12) = items("Items/$id/Similar", mapOf("userId" to uid, "limit" to limit, "fields" to LIST_FIELDS))

    suspend fun genres(parentId: String): List<String> =
        list("Genres", mapOf("parentId" to parentId, "userId" to uid)).items.map { it.name }

    suspend fun search(term: String, limit: Int = 40): ItemsResult {
        val found = items(mapOf("searchTerm" to term, "recursive" to true, "limit" to limit, "includeItemTypes" to "Movie,Series,Episode,BoxSet"))
        val hit = found.items.any { it.type in NAMED }
        // Nothing is called that: what was probably meant instead. And those in Chinese that are said so, after what is.
        val more = try {
            val here = found.items.mapTo(HashSet()) { it.id }
            // What was found doesn't wait for a large library's names.
            if (hit) withTimeoutOrNull(MORE_MS) { others(term, true, here) }.orEmpty() else others(term, false, here)
        } catch (_: ApiException) {
            emptyList()
        }
        return found.copy(items = if (hit) found.items + more else more + found.items)
    }

    /** What the library's titles are called, and since when. They're asked for with the first search, and again after a while. */
    private class Names(val since: Long, val all: List<Named>, val chinese: List<Said>)

    private var names: Names? = null
    private val asking = Mutex()

    /** Has the names here by the time something is typed. */
    suspend fun readyNames() {
        try {
            names()
        } catch (_: ApiException) {
            // They're asked for again when they're needed.
        }
    }

    private suspend fun names(): Names = asking.withLock {
        names?.takeIf { System.nanoTime() - it.since < NAMES_NS } ?: list(
            "Items",
            mapOf(
                "userId" to uid, "recursive" to true, "includeItemTypes" to NAMED.joinToString(","), "fields" to "OriginalTitle", "sortBy" to "SortName", "sortOrder" to "Ascending",
                "enableImages" to false, "enableUserData" to false, "enableTotalRecordCount" to false,
            ),
        ).items.let { all ->
            // A large library takes a moment.
            withContext(Dispatchers.Default) {
                val called = all.map { it.id to listOfNotNull(it.name, it.originalTitle) }
                val chinese = called.filter { (_, names) -> names.any(Chinese::has) }.mapNotNull { (id, names) -> Chinese.inUse.named(id, names) }
                Names(System.nanoTime(), called.map { (id, names) -> Named(id, names) }, chinese)
            }
        }.also { names = it }
    }

    private suspend fun others(term: String, hit: Boolean, here: Set<String>): List<Item> {
        val names = names()
        val ids = withContext(Dispatchers.Default) {
            val said = if (names.chinese.isEmpty()) emptyList() else Chinese.inUse.find(term, names.chinese)
            (if (hit) said else (said + nearest(term, names.all)).distinct()) - here
        }
        if (ids.isEmpty()) return emptyList()
        val items = byIds(ids).associateBy { it.id }
        return ids.mapNotNull(items::get)
    }

    suspend fun searchPeople(term: String, limit: Int = 12) = people(mapOf("searchTerm" to term, "limit" to limit))

    /** Everything the user has hearted (people come from [favoritePeople]). */
    suspend fun favorites() = items(
        mapOf(
            "recursive" to true, "isFavorite" to true, "includeItemTypes" to "Movie,Series,Episode,BoxSet,Video,MusicVideo",
            "sortBy" to "SortName", "sortOrder" to "Ascending", "limit" to 500,
        ),
    ).items

    /** The films and shows that are saved for later, and some that have been watched since (Watchlist.kt). The newest in the library first. */
    suspend fun saved() = items(
        mapOf(
            "recursive" to true, "filters" to "Likes", "includeItemTypes" to "Movie,Series",
            "sortBy" to "DateCreated,SortName", "sortOrder" to "Descending", "limit" to 500,
        ),
    ).items

    suspend fun favoritePeople() = people(mapOf("isFavorite" to true, "limit" to 100))

    suspend fun personCredits(personId: String) = items(
        mapOf("personIds" to personId, "recursive" to true, "includeItemTypes" to "Movie,Series", "sortBy" to "PremiereDate,ProductionYear", "sortOrder" to "Descending"),
    ).items

    suspend fun setPlayed(id: String, played: Boolean) {
        call<Unit>("UserPlayedItems/$id", mapOf("userId" to uid), if (played) "POST" else "DELETE", reader = null)
    }

    suspend fun setFavorite(id: String, favorite: Boolean) {
        call<Unit>("UserFavoriteItems/$id", mapOf("userId" to uid), if (favorite) "POST" else "DELETE", reader = null)
    }

    /** What's kept with a title that's on the watchlist (Watchlist.kt), or nothing any more. */
    suspend fun setSaved(id: String, rating: Double?) {
        if (rating == null) call<Unit>("UserItems/$id/Rating", mapOf("userId" to uid), "DELETE", reader = null)
        else call<Unit>("UserItems/$id/UserData", mapOf("userId" to uid), "POST", JsonObject(mapOf("Rating" to JsonPrimitive(rating))).toString(), reader = null)
    }

    // ---- Playback

    suspend fun playbackInfo(itemId: String, request: JsonObject): PlaybackInfoResponse =
        call("Items/$itemId/PlaybackInfo", mapOf("userId" to uid), "POST", request.toString(), PlaybackInfoResponse.serializer())
            ?: PlaybackInfoResponse()

    /** Tells the server it can stop converting a video this phone no longer plays. */
    suspend fun stopConverting(playSessionId: String) {
        runCatching { call<Unit>("Videos/ActiveEncodings", mapOf("deviceId" to http.client.deviceId, "playSessionId" to playSessionId), "DELETE", reader = null) }
    }

    suspend fun segments(itemId: String): List<MediaSegment> =
        call("MediaSegments/$itemId", reader = MediaSegmentsResult.serializer())?.items.orEmpty()

    /**
     * Progress reports never throw: a failed report must not stop playback. Says whether the server
     * got it, so a download watched without a connection can tell it later. One it doesn't answer is
     * given up soon, so the reports behind it get through.
     */
    suspend fun report(event: PlaybackEvent, body: PlaybackReport): Boolean =
        withTimeoutOrNull(REPORT_MS) {
            runCatching { call<Unit>(event.path, method = "POST", body = MarqueeJson.encodeToString(PlaybackReport.serializer(), body), reader = null) }.isSuccess
        } ?: false

    fun streamUrl(itemId: String, sourceId: String, playSessionId: String?): String =
        http.url(server, "Videos/$itemId/stream", mapOf("static" to true, "mediaSourceId" to sourceId, "deviceId" to http.client.deviceId, "playSessionId" to playSessionId)).toString()

    /**
     * The original file of one version, for a download. A version's media source id is the id of
     * the item that holds its file, and the server checks the account may download.
     */
    fun downloadUrl(sourceId: String): String = http.url(server, "Items/$sourceId/Download").toString()

    /** What asks for the smaller [copy] of that file ([PieceFetch]). */
    fun copyRequest(itemId: String, sourceId: String, copy: SmallerCopy): Request = Request.Builder()
        .url(http.url(server, "Items/$itemId/PlaybackInfo", mapOf("userId" to uid)))
        .header("Authorization", authorization)
        .post(askForCopy(uid, sourceId, copy).toString().toRequestBody(JSON_TYPE))
        .build()

    /** An external subtitle file in [format] (ass, srt, vtt), for a download. */
    fun subtitleUrl(itemId: String, sourceId: String, index: Int, format: String): String =
        http.url(server, "Videos/$itemId/$sourceId/Subtitles/$index/0/Stream.$format").toString()

    /** Jellyfin gives transcoding and subtitle URLs relative to the server. */
    fun absolute(relative: String): String = if (relative.startsWith("http", ignoreCase = true)) relative else server.trimEnd('/') + "/" + relative.trimStart('/')

    fun trickplaySheet(itemId: String, sourceId: String, width: Int, sheet: Int): String =
        http.url(server, "Videos/$itemId/Trickplay/$width/$sheet.jpg", mapOf("mediaSourceId" to sourceId)).toString()

    // ---- Artwork: null when there's none. Episodes and seasons fall back to their show's.

    private fun art(it: Item?, id: String?, type: String, tag: String?, w: Int): Art? {
        if (id.isNullOrEmpty() || tag.isNullOrEmpty()) return null
        val url = http.url(server, "Items/$id/Images/$type", mapOf("tag" to tag, "quality" to 90, "maxWidth" to w)).toString()
        return Art(url, it?.imageBlurHashes?.get(type)?.get(tag))
    }

    /** A title's own main picture: a poster, an episode's still, a person's photo, a library's tile. */
    fun primary(it: Item, w: Int = 400): Art? = art(it, it.id, "Primary", it.imageTags["Primary"] ?: it.primaryImageTag, w)

    fun poster(it: Item, w: Int = 400): Art? =
        (if (it.type != "Episode") primary(it, w) else null) ?: art(it, it.seriesId, "Primary", it.seriesPrimaryImageTag, w) ?: primary(it, w)

    fun backdrop(it: Item, w: Int = 1920): Art? =
        art(it, it.id, "Backdrop", it.backdropImageTags.firstOrNull(), w)
            ?: art(it, it.parentBackdropItemId, "Backdrop", it.parentBackdropImageTags.firstOrNull(), w)

    /** Wide artwork, for "Continue Watching" style cards. */
    fun landscape(it: Item, w: Int = 640): Art? =
        (if (it.type == "Episode") primary(it, w) else null)
            ?: art(it, it.id, "Thumb", it.imageTags["Thumb"], w)
            ?: art(it, it.parentThumbItemId, "Thumb", it.parentThumbImageTag, w)
            ?: backdrop(it, w)
            ?: poster(it, w)

    fun logo(it: Item, w: Int = 800): Art? =
        art(it, it.id, "Logo", it.imageTags["Logo"], w) ?: art(it, it.parentLogoItemId, "Logo", it.parentLogoImageTag, w)

    fun personImage(p: Person, w: Int = 240): Art? = art(null, p.id, "Primary", p.primaryImageTag, w)
}

enum class PlaybackEvent(val path: String) {
    Start("Sessions/Playing"),
    Progress("Sessions/Playing/Progress"),
    Stopped("Sessions/Playing/Stopped"),
}
