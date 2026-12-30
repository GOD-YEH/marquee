package io.github.godyeh.marquee.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.net.URI
import java.net.URLEncoder

/** One of a title's pages elsewhere, as the server gives it. */
@Serializable
data class ExternalUrl(@SerialName("Name") val name: String? = null, @SerialName("Url") val url: String? = null)

/** A page about a title or a person, on the web. */
data class Link(val name: String, val url: String)

private val KNOWN = listOf("themoviedb.org" to "TMDB", "imdb.com" to "IMDb")

/**
 * The pages the server knows about a title or a person: TMDB, IMDb, then the others by the names it gives
 * them. One of each, and web pages only. (src/links.ts on desktop and web, with the same tests.)
 */
fun linksOf(urls: List<ExternalUrl>): List<Link> = urls.mapNotNull { (given, url) ->
    val at = runCatching { URI(url.orEmpty()) }.getOrNull()
    val host = at?.host?.lowercase()
    if (host == null || at.scheme?.lowercase() !in setOf("http", "https")) return@mapNotNull null
    // Its name for one of them has changed over the years ("TheMovieDb"); the address hasn't.
    val name = KNOWN.firstOrNull { (site, _) -> host == site || host.endsWith(".$site") }?.second ?: given?.trim()
    if (name.isNullOrEmpty()) null else Link(name, url!!)
}.distinctBy { it.name }.sortedBy { link -> KNOWN.indexOfFirst { it.second == link.name }.let { if (it < 0) KNOWN.size else it } }

/** A title's or a person's page on the server's own website. */
fun serverPage(server: String, it: Item): String {
    fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
    return "${server.trimEnd('/')}/web/#/details?id=${enc(it.id)}" + it.serverId?.let { s -> "&serverId=${enc(s)}" }.orEmpty()
}
