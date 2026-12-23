package io.github.godyeh.marquee.core

/** Which picture an address is of: the server makes any size of it, and says with the tag which version it is. */
fun pictureOf(url: String): String {
    val at = url.indexOf('?')
    if (at < 0) return url
    val tag = url.substring(at + 1).split('&').firstOrNull { it.startsWith("tag=") }.orEmpty().removePrefix("tag=")
    return "${url.take(at)}?$tag"
}

/**
 * The pictures that are here already, whatever their size (src/pictures.ts). Where the same one is on its way
 * larger, on the page a card opens for example, the small one stands in for it: it gets sharper, and nothing
 * changes place. For the main thread. It holds [most] of them, enough for a long session.
 */
class Pictures(private val most: Int = 3000) {
    private class Here(val url: String, val wide: Int)

    private val here = LinkedHashMap<String, Here>()

    /** One has come, [wide] pixels across. */
    fun arrived(url: String, wide: Int) {
        val id = pictureOf(url)
        val best = here.remove(id) // newest last
        here[id] = if (best != null && best.wide > wide) best else Here(url, wide)
        if (here.size > most) here.remove(here.keys.first())
    }

    /** The same picture at another size, if there's one here. */
    fun standIn(url: String): String? = here[pictureOf(url)]?.url?.takeIf { it != url }
}
