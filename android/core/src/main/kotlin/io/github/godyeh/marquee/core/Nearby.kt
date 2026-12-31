package io.github.godyeh.marquee.core

import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** A Jellyfin server that answered on this network. Anything there can answer, so [address] is only what it says of itself. */
@Serializable
data class NearbyServer(
    @SerialName("Id") val id: String,
    @SerialName("Address") val address: String,
    @SerialName("Name") val name: String = "",
)

private const val QUESTION = "Who is JellyfinServer?"
private const val SEARCH_PORT = 7359
private const val SEARCH_MS = 3_000L

/** Asked again this often, because Wi-Fi loses a broadcast now and then. */
private const val AGAIN_MS = 1_000L

/** How long one wait for an answer lasts at most, so a search nobody needs any more ends soon. */
private const val WAIT_MS = 200L

/** Nobody has more servers than this at home, nor longer names: anything on the network can answer. */
private const val MOST = 12
private const val LONGEST_NAME = 60

/**
 * The Jellyfin servers on this network, each once and as soon as it answers. Over after [forMs]; without
 * a network, or when nobody answers, there are none, and it never fails.
 */
fun nearbyServers(forMs: Long = SEARCH_MS, to: () -> List<InetSocketAddress> = ::everyone): Flow<NearbyServer> = flow {
    val seen = HashSet<String>()
    DatagramSocket().use { socket ->
        socket.broadcast = true
        val question = QUESTION.toByteArray()
        val packet = DatagramPacket(ByteArray(8_192), 8_192)
        val began = System.nanoTime()
        var asked = 0
        while (true) {
            currentCoroutineContext().ensureActive()
            val gone = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - began)
            if (gone >= forMs) break
            if (gone >= asked * AGAIN_MS) {
                asked++
                // One way out of several may be closed (no network yet, a VPN).
                for (at in to()) runCatching { socket.send(DatagramPacket(question, question.size, at)) }
            }
            socket.soTimeout = minOf(WAIT_MS, forMs - gone).toInt()
            packet.length = packet.data.size
            try {
                socket.receive(packet)
            } catch (e: SocketTimeoutException) {
                continue
            }
            val server = nearbyServer(String(packet.data, packet.offset, packet.length)) ?: continue
            if (seen.add(server.id)) emit(server)
            if (seen.size == MOST) break
        }
    }
}.catch { e -> if (e !is IOException && e !is SecurityException) throw e }.flowOn(Dispatchers.IO)

/** What a server says of itself, or null when it isn't an answer to go by. */
private fun nearbyServer(text: String): NearbyServer? {
    val said = runCatching { MarqueeJson.decodeFromString(NearbyServer.serializer(), text) }.getOrNull() ?: return null
    val address = said.address.trim().trimEnd('/')
    if (said.id.isBlank() || address.toHttpUrlOrNull() == null) return null
    val name = said.name.trim().ifEmpty { "Jellyfin" }
    return said.copy(address = address, name = if (name.length > LONGEST_NAME) name.take(LONGEST_NAME - 1).trimEnd() + "…" else name)
}

/** Everyone on this network, and on each of them when there are several: the general address goes out on one only. */
private fun everyone(): List<InetSocketAddress> {
    val each = runCatching {
        NetworkInterface.getNetworkInterfaces().toList().flatMap { n -> runCatching { n.interfaceAddresses.mapNotNull { it.broadcast } }.getOrDefault(emptyList()) }
    }.getOrDefault(emptyList())
    return (each + InetAddress.getByAddress(ByteArray(4) { -1 })).distinct().map { InetSocketAddress(it, SEARCH_PORT) }
}
