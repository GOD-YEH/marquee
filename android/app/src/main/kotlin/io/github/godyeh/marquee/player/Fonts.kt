package io.github.godyeh.marquee.player

import android.util.Log
import io.github.peerless2012.ass.Ass
import java.io.IOException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okio.BufferedSource

class Font(val name: String, val bytes: ByteArray)

/**
 * The fonts that come inside a film, for its styled subtitles. They lie before the video in its file, and can be many times
 * what else it takes to begin. So the player is told that there are none ([Head]), and they come beside the video once it
 * plays, if such subtitles are on. Those wait for them: libass keeps to the font that it first drew a style in. After
 * [PATIENCE_MS] they show in what the phone has.
 */
class Fonts(val head: Head, private val scope: CoroutineScope, private val ok: OkHttpClient, private val request: Request) {
    private class Here(val fonts: List<Font>, val all: Boolean)

    private val here = MutableStateFlow(Here(emptyList(), false))
    private var bringing: Job? = null
    private var giving: Job? = null
    private var to: Ass? = null

    @Volatile private var call: Call? = null

    /** They're on their way: the video leaves them the connection. */
    @Volatile var coming = false
        private set

    /** The libass that has them, or has waited long enough. */
    @Volatile private var served: Ass? = null

    /** Whether what [ass] draws should wait. */
    fun due(ass: () -> Ass): Boolean = head.attached != null && served !== ass()

    /** Brings them, for [ass]. Another one (picture modes can take one) gets what's here already. */
    fun load(ass: Ass) {
        val place = head.attached ?: return
        if (bringing == null) {
            coming = true
            bringing = scope.launch(Dispatchers.IO) { bring(place) }
        }
        if (to === ass) return
        to = ass
        giving?.cancel()
        giving = scope.launch(Dispatchers.IO) {
            val patience = launch {
                delay(PATIENCE_MS)
                served = ass
            }
            var given = 0
            here.first {
                while (given < it.fonts.size) it.fonts[given++].let { font -> ass.addFont(font.name, font.bytes) }
                it.all
            }
            served = ass
            patience.cancel()
        }
    }

    private suspend fun bring(place: LongRange) {
        val fonts = ArrayList<Font>()
        var done = 0
        try {
            for (again in RETRY_MS) {
                delay(again)
                try {
                    val call = ok.newCall(request.newBuilder().header("Range", "bytes=${place.first}-${place.last}").build()).also { call = it }
                    call.execute().use { r ->
                        if (r.code != 206) return
                        fontsIn(r.body!!.source(), done) { font ->
                            done++
                            if (font == null) return@fontsIn
                            fonts += font
                            here.value = Here(fonts.toList(), false)
                        }
                    }
                    return
                } catch (e: IOException) {
                    Log.i("MarqueePlayer", "The film’s fonts broke off", e)
                }
            }
        } finally {
            coming = false
            here.value = Here(fonts.toList(), true)
        }
    }

    fun close() {
        coming = false
        bringing?.cancel()
        giving?.cancel()
        call?.cancel()
    }

    private companion object {
        const val PATIENCE_MS = 8_000L
        val RETRY_MS = longArrayOf(0, 1_000, 4_000)
    }
}

private const val FILE = 0x61A7L
private const val FILE_NAME = 0x466EL
private const val FILE_TYPE = 0x4660L
private const val FILE_DATA = 0x465CL
private const val FONT_MOST = 64L shl 20

/** By type or name, as files label them in all kinds of ways. */
private val fontish = Regex("ttf|otf|ttc|otc|truetype|opentype|font", RegexOption.IGNORE_CASE)

/** Goes through the attachments of a Matroska file as they come, without the first [but]: [found] gets each, or null for one that's no font. */
fun fontsIn(attachments: BufferedSource, but: Int = 0, found: (Font?) -> Unit) {
    var n = -1
    var name = ""
    var type = ""
    var bytes: ByteArray? = null
    fun over() {
        if (n >= but) found(bytes?.takeIf { fontish.containsMatchIn("$type $name") }?.let { Font(name, it) })
        name = ""
        type = ""
        bytes = null
    }
    attachments.vint(marked = true)
    attachments.vint(marked = false)
    while (!attachments.exhausted()) {
        val id = attachments.vint(marked = true)
        val size = attachments.vint(marked = false)
        when (id) {
            FILE -> {
                over()
                n++
            }
            FILE_NAME -> name = attachments.readUtf8(size).trimEnd('\u0000')
            FILE_TYPE -> type = attachments.readUtf8(size).trimEnd('\u0000')
            FILE_DATA -> if (n >= but && size <= FONT_MOST) bytes = attachments.readByteArray(size) else attachments.skip(size)
            else -> attachments.skip(size)
        }
    }
    over()
}

/** A number as Matroska writes them: how long it is shows in its first byte, and that mark is part of an element's name ([marked]). */
private fun BufferedSource.vint(marked: Boolean): Long {
    val first = readByte().toInt() and 0xFF
    val more = Integer.numberOfLeadingZeros(first) - 24
    if (more > 7) throw IOException("That’s no Matroska")
    var it = (if (marked) first else first and (0x7F shr more)).toLong()
    repeat(more) { _ -> it = it shl 8 or (readByte().toLong() and 0xFF) }
    return it
}
